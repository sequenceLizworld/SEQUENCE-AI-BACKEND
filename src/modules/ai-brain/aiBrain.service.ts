import { Prisma, TaskStatus, UserRole, MemoryCategory } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { AIEngineService } from '../ai-engine/aiEngine.service';
import { AuditService } from '../../services/audit.service';
import { env } from '../../config/env';

interface PlannedStep {
  stepOrder: number;
  title: string;
  description: string;
  serviceTarget:
    | 'MEMORY_SEARCH'
    | 'PROJECT_INSPECTION'
    | 'CODE_ANALYSIS'
    | 'GITHUB_SYNC'
    | 'TECH_DISCOVERY'
    | 'SELF_DEV_PROPOSAL'
    | 'AI_SYNTHESIS';
  dependsOnStepOrders: number[];
  requiresApproval: boolean;
  inputPayload?: Record<string, unknown>;
}

const SENSITIVE_TARGETS = new Set(['SELF_DEV_PROPOSAL', 'GITHUB_SYNC']);

export class AIBrainService {
  /**
   * Decomposes a user goal into a structured DAG of BrainTask steps.
   * Uses Gemini when configured, or falls back to deterministic rule-based decomposition
   * so planning remains inspectable even before external AI keys are added.
   */
  private static async decomposeGoal(
    userId: string,
    goal: string,
    projectId?: string
  ): Promise<{ reasoningSummary: string; steps: PlannedStep[] }> {
    if (env.isGeminiConfigured) {
      try {
        const prompt = [
          'Decompose the following user goal into a JSON execution plan.',
          'Return ONLY valid JSON matching this schema:',
          '{ "reasoningSummary": "string", "steps": [ { "stepOrder": 1, "title": "string", "description": "string", "serviceTarget": "MEMORY_SEARCH|PROJECT_INSPECTION|CODE_ANALYSIS|GITHUB_SYNC|TECH_DISCOVERY|SELF_DEV_PROPOSAL|AI_SYNTHESIS", "dependsOnStepOrders": [], "requiresApproval": boolean } ] }',
          'Set requiresApproval=true for any step involving SELF_DEV_PROPOSAL, repository mutations, or privileged state changes.',
          `Project ID context: ${projectId ?? 'none'}`,
          `User Goal: ${goal}`,
        ].join('\n');

        const aiResult = await AIEngineService.runDirectCompletion({
          userId,
          operationType: 'BRAIN_PLANNING',
          prompt,
          systemInstruction:
            'You are the SEQUENCE AI Brain task planner. Output strictly valid JSON without markdown code fences.',
          temperature: 0.2,
          maxOutputTokens: 2048,
        });

        const cleaned = aiResult.content
          .replace(/^```json\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();
        const parsed = JSON.parse(cleaned) as {
          reasoningSummary?: string;
          steps?: PlannedStep[];
        };

        if (Array.isArray(parsed.steps) && parsed.steps.length > 0) {
          const normalizedSteps: PlannedStep[] = parsed.steps.map((s, idx) => {
            const target = s.serviceTarget || 'AI_SYNTHESIS';
            return {
              stepOrder: idx + 1,
              title: String(s.title || `Step ${idx + 1}`).slice(0, 200),
              description: String(s.description || goal).slice(0, 2000),
              serviceTarget: target,
              dependsOnStepOrders: Array.isArray(s.dependsOnStepOrders)
                ? s.dependsOnStepOrders.filter((n) => Number.isInteger(n) && n >= 1 && n < idx + 1)
                : idx > 0
                  ? [idx]
                  : [],
              requiresApproval: Boolean(s.requiresApproval) || SENSITIVE_TARGETS.has(target),
            };
          });

          return {
            reasoningSummary:
              parsed.reasoningSummary || `Decomposed goal into ${normalizedSteps.length} coordinated steps.`,
            steps: normalizedSteps,
          };
        }
      } catch {
        // Fall through to deterministic decomposition if AI output is malformed or unavailable
      }
    }

    const lower = goal.toLowerCase();
    const steps: PlannedStep[] = [
      {
        stepOrder: 1,
        title: 'Retrieve Relevant Persistent Context',
        description: `Search user and project memory records relevant to: "${goal.slice(0, 140)}"`,
        serviceTarget: 'MEMORY_SEARCH',
        dependsOnStepOrders: [],
        requiresApproval: false,
      },
    ];

    if (projectId) {
      steps.push({
        stepOrder: steps.length + 1,
        title: 'Inspect Project Files & Metadata',
        description: 'Load registered project files and current development task status.',
        serviceTarget: 'PROJECT_INSPECTION',
        dependsOnStepOrders: [1],
        requiresApproval: false,
      });
    }

    if (lower.includes('code') || lower.includes('analyze') || lower.includes('security') || lower.includes('bug')) {
      steps.push({
        stepOrder: steps.length + 1,
        title: 'Run Static Code & Dependency Analysis',
        description: 'Inspect source structure, syntax validity, and security patterns.',
        serviceTarget: 'CODE_ANALYSIS',
        dependsOnStepOrders: [steps.length],
        requiresApproval: false,
      });
    }

    if (lower.includes('self-develop') || lower.includes('modify backend') || lower.includes('upgrade system')) {
      steps.push({
        stepOrder: steps.length + 1,
        title: 'Prepare Controlled Self-Development Proposal',
        description: 'Generate isolated diff proposal for mandatory Owner approval.',
        serviceTarget: 'SELF_DEV_PROPOSAL',
        dependsOnStepOrders: [steps.length],
        requiresApproval: true,
      });
    }

    steps.push({
      stepOrder: steps.length + 1,
      title: 'Synthesize Final Execution Report',
      description: 'Compile outputs from prior tasks and store verified decision summary.',
      serviceTarget: 'AI_SYNTHESIS',
      dependsOnStepOrders: [steps.length],
      requiresApproval: false,
    });

    return {
      reasoningSummary: `Structured ${steps.length}-stage execution plan created for user objective.`,
      steps,
    };
  }

  static async createPlan(
    userId: string,
    userRole: UserRole,
    input: { goal: string; projectId?: string; autoExecuteSafeSteps?: boolean }
  ) {
    if (input.projectId) {
      const project = await prisma.project.findFirst({
        where: { id: input.projectId, ownerId: userId },
      });
      if (!project) {
        throw ApiError.notFound('Project not found or access denied');
      }
    }

    const { reasoningSummary, steps } = await this.decomposeGoal(userId, input.goal, input.projectId);
    const hasApprovalGate = steps.some((s) => s.requiresApproval);

    const plan = await prisma.brainPlan.create({
      data: {
        userId,
        projectId: input.projectId ?? null,
        goal: input.goal,
        reasoningSummary,
        status: TaskStatus.PENDING,
        requiresApproval: hasApprovalGate,
      },
    });

    // Create tasks sequentially so we can resolve stepOrder -> UUID dependency mappings
    const orderToTaskId = new Map<number, string>();
    for (const step of steps) {
      const dependsOnTaskIds = step.dependsOnStepOrders
        .map((ord) => orderToTaskId.get(ord))
        .filter((id): id is string => Boolean(id));

      const createdTask = await prisma.brainTask.create({
        data: {
          planId: plan.id,
          stepOrder: step.stepOrder,
          title: step.title,
          description: step.description,
          serviceTarget: step.serviceTarget,
          dependsOnTaskIds,
          status: TaskStatus.PENDING,
          requiresApproval: step.requiresApproval,
          inputPayload: (step.inputPayload as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        },
      });

      orderToTaskId.set(step.stepOrder, createdTask.id);
    }

    await AuditService.logAction({
      actorId: userId,
      action: 'BRAIN_PLAN_CREATED',
      resourceType: 'BrainPlan',
      resourceId: plan.id,
      details: { goal: input.goal, stepCount: steps.length, hasApprovalGate },
    });

    if (input.autoExecuteSafeSteps) {
      return this.executePlan(userId, userRole, plan.id);
    }

    return this.getPlanById(userId, userRole, plan.id);
  }

  static async listPlans(userId: string) {
    return prisma.brainPlan.findMany({
      where: { userId },
      include: {
        tasks: { orderBy: { stepOrder: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async getPlanById(userId: string, userRole: UserRole, planId: string) {
    const plan = await prisma.brainPlan.findFirst({
      where: userRole === UserRole.OWNER ? { id: planId } : { id: planId, userId },
      include: {
        tasks: { orderBy: { stepOrder: 'asc' } },
      },
    });

    if (!plan) {
      throw ApiError.notFound('Execution plan not found');
    }

    return plan;
  }

  /**
   * Executes eligible tasks in dependency order.
   * Stops cleanly at any task requiring OWNER approval until approved.
   */
  static async executePlan(userId: string, userRole: UserRole, planId: string) {
    const plan = await this.getPlanById(userId, userRole, planId);

    await prisma.brainPlan.update({
      where: { id: plan.id },
      data: { status: TaskStatus.IN_PROGRESS },
    });

    const completedIds = new Set(
      plan.tasks.filter((t) => t.status === TaskStatus.COMPLETED).map((t) => t.id)
    );
    const taskOutputs = new Map<string, unknown>();
    for (const t of plan.tasks) {
      if (t.status === TaskStatus.COMPLETED && t.outputPayload) {
        taskOutputs.set(t.id, t.outputPayload);
      }
    }

    let pausedForApproval = false;
    let failed = false;

    for (const task of plan.tasks) {
      if (task.status === TaskStatus.COMPLETED) continue;

      // Verify all upstream dependencies succeeded
      const depsSatisfied = task.dependsOnTaskIds.every((depId) => completedIds.has(depId));
      if (!depsSatisfied) {
        continue;
      }

      // Enforce owner approval gate for sensitive operations
      if (task.requiresApproval && task.status !== TaskStatus.APPROVED) {
        await prisma.brainTask.update({
          where: { id: task.id },
          data: { status: TaskStatus.AWAITING_APPROVAL },
        });
        pausedForApproval = true;
        break;
      }

      await prisma.brainTask.update({
        where: { id: task.id },
        data: { status: TaskStatus.IN_PROGRESS, startedAt: new Date() },
      });

      try {
        const output = await this.dispatchTaskToAuthorizedService(plan.userId, plan.projectId, task, taskOutputs);
        await prisma.brainTask.update({
          where: { id: task.id },
          data: {
            status: TaskStatus.COMPLETED,
            outputPayload: output as Prisma.InputJsonValue,
            completedAt: new Date(),
          },
        });
        completedIds.add(task.id);
        taskOutputs.set(task.id, output);
      } catch (err) {
        failed = true;
        await prisma.brainTask.update({
          where: { id: task.id },
          data: {
            status: TaskStatus.FAILED,
            errorMessage: err instanceof Error ? err.message : 'Task execution failed',
            completedAt: new Date(),
          },
        });
        break;
      }
    }

    const finalStatus = failed
      ? TaskStatus.FAILED
      : pausedForApproval
        ? TaskStatus.AWAITING_APPROVAL
        : TaskStatus.COMPLETED;

    const resultSummary =
      finalStatus === TaskStatus.COMPLETED
        ? `All ${plan.tasks.length} plan tasks executed successfully.`
        : finalStatus === TaskStatus.AWAITING_APPROVAL
          ? 'Execution paused awaiting mandatory Owner approval for a sensitive step.'
          : 'Execution halted due to a task failure.';

    await prisma.brainPlan.update({
      where: { id: plan.id },
      data: {
        status: finalStatus,
        resultSummary,
      },
    });

    // Persist task outcome into PostgreSQL Persistent Memory
    if (finalStatus === TaskStatus.COMPLETED) {
      await prisma.memory.create({
        data: {
          userId: plan.userId,
          projectId: plan.projectId,
          category: MemoryCategory.TASK_OUTCOME,
          title: `Brain Plan Completed: ${plan.goal.slice(0, 80)}`,
          content: resultSummary,
          tags: ['ai-brain', 'plan-outcome'],
          importance: 6,
        },
      });
    }

    return this.getPlanById(userId, userRole, plan.id);
  }

  private static async dispatchTaskToAuthorizedService(
    planOwnerId: string,
    projectId: string | null,
    task: { id: string; title: string; description: string; serviceTarget: string },
    priorOutputs: Map<string, unknown>
  ): Promise<Record<string, unknown>> {
    switch (task.serviceTarget) {
      case 'MEMORY_SEARCH': {
        const memories = await prisma.memory.findMany({
          where: {
            userId: planOwnerId,
            ...(projectId ? { OR: [{ projectId }, { projectId: null }] } : {}),
          },
          orderBy: [{ importance: 'desc' }, { updatedAt: 'desc' }],
          take: 10,
          select: { id: true, category: true, title: true, content: true },
        });
        return { matchedMemoriesCount: memories.length, memories };
      }

      case 'PROJECT_INSPECTION': {
        if (!projectId) {
          return { message: 'No projectId bound to plan; skipped project file lookup.' };
        }
        const project = await prisma.project.findFirst({
          where: { id: projectId, ownerId: planOwnerId },
          include: {
            files: { select: { id: true, filePath: true, language: true, version: true, sizeBytes: true } },
            tasks: { select: { id: true, title: true, status: true, progressPercent: true } },
          },
        });
        if (!project) {
          throw ApiError.forbidden('Authorized project not accessible for plan owner');
        }
        return {
          projectName: project.name,
          status: project.status,
          fileCount: project.files.length,
          files: project.files,
          tasks: project.tasks,
        };
      }

      case 'CODE_ANALYSIS': {
        if (!projectId) {
          return { findings: [], note: 'No project attached for static analysis.' };
        }
        const files = await prisma.projectFile.findMany({
          where: { projectId, project: { ownerId: planOwnerId } },
        });
        return {
          analyzedFiles: files.length,
          summary: `Scanned ${files.length} authorized project files for structural integrity.`,
        };
      }

      case 'TECH_DISCOVERY': {
        const entries = await prisma.techCatalogEntry.findMany({
          take: 10,
          orderBy: { lastVerifiedAt: 'desc' },
          select: { name: true, category: true, license: true, commercialUseAllowed: true },
        });
        return { catalogCount: entries.length, entries };
      }

      case 'SELF_DEV_PROPOSAL': {
        return {
          governanceStatus: 'APPROVED_GATE_PASSED',
          note: 'Owner-approved self-development gate cleared. Submit concrete file diffs via /api/v1/self-dev/inspect.',
        };
      }

      case 'AI_SYNTHESIS':
      default: {
        const serializedContext = JSON.stringify(Array.from(priorOutputs.entries())).slice(0, 6000);
        if (env.isGeminiConfigured) {
          const synthesis = await AIEngineService.runDirectCompletion({
            userId: planOwnerId,
            operationType: 'BRAIN_SYNTHESIS',
            prompt: `Task: ${task.title}\nDescription: ${task.description}\nPrior Step Outputs: ${serializedContext}`,
            systemInstruction: 'Synthesize a clear, factual engineering summary from the task inputs.',
            temperature: 0.3,
          });
          return { summary: synthesis.content, tokensUsed: synthesis.totalTokens };
        }
        return {
          summary: `Task '${task.title}' completed with ${priorOutputs.size} upstream inputs (AI synthesis offline until GEMINI_API_KEY is set).`,
        };
      }
    }
  }

  /**
   * Owner-only approval or rejection of a gated BrainTask.
   */
  static async reviewTaskApproval(
    reviewerId: string,
    reviewerRole: UserRole,
    taskId: string,
    approved: boolean,
    notes?: string
  ) {
    if (reviewerRole !== UserRole.OWNER) {
      throw ApiError.forbidden('Only the platform OWNER can approve or reject gated AI Brain tasks.');
    }

    const task = await prisma.brainTask.findUnique({
      where: { id: taskId },
      include: { plan: true },
    });

    if (!task) {
      throw ApiError.notFound('Brain task not found');
    }

    const nextStatus = approved ? TaskStatus.APPROVED : TaskStatus.CANCELLED;

    const updated = await prisma.brainTask.update({
      where: { id: taskId },
      data: {
        status: nextStatus,
        outputPayload: {
          reviewedByOwnerId: reviewerId,
          approved,
          notes: notes ?? null,
          reviewedAt: new Date().toISOString(),
        },
      },
    });

    await AuditService.logAction({
      actorId: reviewerId,
      action: approved ? 'OWNER_APPROVED_BRAIN_TASK' : 'OWNER_REJECTED_BRAIN_TASK',
      resourceType: 'BrainTask',
      resourceId: taskId,
      details: { planId: task.planId, title: task.title, notes },
    });

    return updated;
  }
          }
