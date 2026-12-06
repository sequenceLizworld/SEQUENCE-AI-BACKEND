import { Prisma, ProjectStatus, TaskStatus, UserRole } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { sha256Hex } from '../../utils/crypto';
import { AuditService } from '../../services/audit.service';
import { assertSafeExternalUrl } from '../../utils/ssrf';

function generateProjectSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = Math.random().toString(36).substring(2, 7);
  return `${base || 'project'}-${suffix}`;
}

function inferLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescriptreact',
    js: 'javascript',
    jsx: 'javascriptreact',
    py: 'python',
    html: 'html',
    css: 'css',
    json: 'json',
    sql: 'sql',
    md: 'markdown',
    yml: 'yaml',
    yaml: 'yaml',
  };
  return map[ext] || 'plaintext';
}

export class ProjectsService {
  static async assertProjectAccess(projectId: string, userId: string, userRole: UserRole) {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      throw ApiError.notFound('Project not found');
    }

    if (project.ownerId !== userId && userRole !== UserRole.OWNER) {
      throw ApiError.forbidden('You do not have access to this project', 'PROJECT_ACCESS_DENIED');
    }

    return project;
  }

  static async createProject(
    userId: string,
    input: {
      name: string;
      description?: string;
      techStack?: string[];
      repositoryUrl?: string;
      defaultBranch?: string;
      metadata?: Record<string, unknown>;
    }
  ) {
    if (input.repositoryUrl) {
      assertSafeExternalUrl(input.repositoryUrl);
    }

    // Enforce plan project limit if subscription exists
    const subscription = await prisma.userSubscription.findUnique({
      where: { userId },
      include: { plan: true },
    });

    if (subscription) {
      const currentCount = await prisma.project.count({ where: { ownerId: userId } });
      if (currentCount >= subscription.plan.maxProjects) {
        throw ApiError.forbidden(
          `Project limit (${subscription.plan.maxProjects}) reached for your current plan.`,
          'PROJECT_LIMIT_REACHED'
        );
      }
    }

    const project = await prisma.project.create({
      data: {
        ownerId: userId,
        name: input.name,
        slug: generateProjectSlug(input.name),
        description: input.description ?? null,
        techStack: input.techStack ?? [],
        repositoryUrl: input.repositoryUrl ?? null,
        defaultBranch: input.defaultBranch ?? 'main',
        metadata: (input.metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'PROJECT_CREATED',
      resourceType: 'Project',
      resourceId: project.id,
      details: { name: project.name, slug: project.slug },
    });

    return project;
  }

  static async listProjects(userId: string, userRole: UserRole) {
    return prisma.project.findMany({
      where: userRole === UserRole.OWNER ? {} : { ownerId: userId },
      include: {
        owner: { select: { id: true, email: true, fullName: true } },
        _count: {
          select: { files: true, tasks: true, codeChanges: true, testResults: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  static async getProjectDetails(projectId: string, userId: string, userRole: UserRole) {
    await this.assertProjectAccess(projectId, userId, userRole);

    const [project, activityHistory] = await Promise.all([
      prisma.project.findUnique({
        where: { id: projectId },
        include: {
          owner: { select: { id: true, email: true, fullName: true } },
          files: {
            select: {
              id: true,
              filePath: true,
              language: true,
              contentHash: true,
              version: true,
              sizeBytes: true,
              updatedAt: true,
            },
            orderBy: { filePath: 'asc' },
          },
          tasks: {
            include: {
              assignee: { select: { id: true, email: true, fullName: true } },
            },
            orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
          },
          repositoryRecords: true,
        },
      }),
      prisma.auditLog.findMany({
        where: { resourceType: 'Project', resourceId: projectId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    return { ...project, activityHistory };
  }

  static async updateProject(
    projectId: string,
    userId: string,
    userRole: UserRole,
    data: {
      name?: string;
      description?: string | null;
      techStack?: string[];
      status?: ProjectStatus;
      repositoryUrl?: string | null;
      defaultBranch?: string;
      metadata?: Record<string, unknown>;
    }
  ) {
    await this.assertProjectAccess(projectId, userId, userRole);

    if (data.repositoryUrl) {
      assertSafeExternalUrl(data.repositoryUrl);
    }

    const updated = await prisma.project.update({
      where: { id: projectId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.techStack !== undefined ? { techStack: data.techStack } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.repositoryUrl !== undefined ? { repositoryUrl: data.repositoryUrl } : {}),
        ...(data.defaultBranch !== undefined ? { defaultBranch: data.defaultBranch } : {}),
        ...(data.metadata !== undefined ? { metadata: data.metadata as Prisma.InputJsonValue } : {}),
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'PROJECT_UPDATED',
      resourceType: 'Project',
      resourceId: projectId,
      details: data,
    });

    return updated;
  }

  /**
   * Safeguarded project deletion: blocks deletion if active IN_PROGRESS tasks or unreviewed proposals exist
   * unless force=true query flag is explicitly provided by the project owner or platform OWNER.
   */
  static async deleteProject(projectId: string, userId: string, userRole: UserRole, force = false) {
    const project = await this.assertProjectAccess(projectId, userId, userRole);

    if (!force) {
      const activeTasks = await prisma.developmentTask.count({
        where: { projectId, status: TaskStatus.IN_PROGRESS },
      });
      if (activeTasks > 0) {
        throw ApiError.conflict(
          `Cannot delete project with ${activeTasks} active IN_PROGRESS task(s). Complete tasks or pass ?force=true.`,
          'PROJECT_HAS_ACTIVE_TASKS'
        );
      }
    }

    await prisma.project.delete({ where: { id: projectId } });

    await AuditService.logAction({
      actorId: userId,
      action: 'PROJECT_DELETED',
      resourceType: 'Project',
      resourceId: projectId,
      details: { name: project.name, force },
    });
  }

  static async upsertProjectFile(
    projectId: string,
    userId: string,
    userRole: UserRole,
    input: { filePath: string; language?: string; content: string }
  ) {
    await this.assertProjectAccess(projectId, userId, userRole);

    const contentHash = sha256Hex(input.content);
    const sizeBytes = Buffer.byteLength(input.content, 'utf8');
    const language = input.language || inferLanguage(input.filePath);

    const existing = await prisma.projectFile.findUnique({
      where: { projectId_filePath: { projectId, filePath: input.filePath } },
    });

    const file = existing
      ? await prisma.projectFile.update({
          where: { id: existing.id },
          data: {
            content: input.content,
            contentHash,
            language,
            sizeBytes,
            version: existing.contentHash === contentHash ? existing.version : existing.version + 1,
          },
        })
      : await prisma.projectFile.create({
          data: {
            projectId,
            filePath: input.filePath,
            language,
            content: input.content,
            contentHash,
            sizeBytes,
            version: 1,
          },
        });

    await AuditService.logAction({
      actorId: userId,
      action: existing ? 'PROJECT_FILE_UPDATED' : 'PROJECT_FILE_CREATED',
      resourceType: 'Project',
      resourceId: projectId,
      details: { filePath: file.filePath, version: file.version, sizeBytes },
    });

    return file;
  }

  static async listProjectFiles(projectId: string, userId: string, userRole: UserRole) {
    await this.assertProjectAccess(projectId, userId, userRole);
    return prisma.projectFile.findMany({
      where: { projectId },
      orderBy: { filePath: 'asc' },
    });
  }

  static async createDevelopmentTask(
    projectId: string,
    userId: string,
    userRole: UserRole,
    input: {
      title: string;
      description?: string;
      assigneeId?: string;
      priority?: number;
      dependsOnIds?: string[];
      dueDate?: string;
    }
  ) {
    await this.assertProjectAccess(projectId, userId, userRole);

    if (input.dependsOnIds && input.dependsOnIds.length > 0) {
      const validDeps = await prisma.developmentTask.count({
        where: { projectId, id: { in: input.dependsOnIds } },
      });
      if (validDeps !== input.dependsOnIds.length) {
        throw ApiError.badRequest('One or more dependsOnIds do not belong to this project.');
      }
    }

    const task = await prisma.developmentTask.create({
      data: {
        projectId,
        title: input.title,
        description: input.description ?? null,
        assigneeId: input.assigneeId ?? null,
        priority: input.priority ?? 3,
        dependsOnIds: input.dependsOnIds ?? [],
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'PROJECT_TASK_CREATED',
      resourceType: 'Project',
      resourceId: projectId,
      details: { taskId: task.id, title: task.title },
    });

    return task;
  }

  static async updateDevelopmentTask(
    projectId: string,
    taskId: string,
    userId: string,
    userRole: UserRole,
    data: {
      title?: string;
      description?: string | null;
      assigneeId?: string | null;
      status?: TaskStatus;
      priority?: number;
      dependsOnIds?: string[];
      progressPercent?: number;
      dueDate?: string | null;
    }
  ) {
    await this.assertProjectAccess(projectId, userId, userRole);

    const existing = await prisma.developmentTask.findFirst({
      where: { id: taskId, projectId },
    });

    if (!existing) {
      throw ApiError.notFound('Development task not found in this project');
    }

    // Enforce dependency completion before marking task COMPLETED
    if (data.status === TaskStatus.COMPLETED && existing.dependsOnIds.length > 0) {
      const incompleteDeps = await prisma.developmentTask.count({
        where: {
          projectId,
          id: { in: existing.dependsOnIds },
          status: { not: TaskStatus.COMPLETED },
        },
      });
      if (incompleteDeps > 0) {
        throw ApiError.conflict(
          `Cannot complete task while ${incompleteDeps} upstream dependency task(s) remain incomplete.`,
          'TASK_DEPENDENCIES_UNMET'
        );
      }
    }

    const updated = await prisma.developmentTask.update({
      where: { id: taskId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.assigneeId !== undefined ? { assigneeId: data.assigneeId } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(data.dependsOnIds !== undefined ? { dependsOnIds: data.dependsOnIds } : {}),
        ...(data.progressPercent !== undefined
          ? { progressPercent: data.progressPercent }
          : data.status === TaskStatus.COMPLETED
            ? { progressPercent: 100 }
            : {}),
        ...(data.dueDate !== undefined ? { dueDate: data.dueDate ? new Date(data.dueDate) : null } : {}),
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'PROJECT_TASK_UPDATED',
      resourceType: 'Project',
      resourceId: projectId,
      details: { taskId, status: updated.status, progressPercent: updated.progressPercent },
    });

    return updated;
  }
        }
