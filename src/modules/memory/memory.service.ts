import { MemoryCategory, Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { AuditService } from '../../services/audit.service';

export class MemoryService {
  static async createMemory(
    userId: string,
    userRole: UserRole,
    input: {
      category: MemoryCategory;
      title: string;
      content: string;
      projectId?: string;
      tags?: string[];
      importance?: number;
      isPinned?: boolean;
      retentionDays?: number;
      metadata?: Record<string, unknown>;
    }
  ) {
    // Only OWNER can write SYSTEM_KNOWLEDGE or APPROVED_INSTRUCTION records
    if (
      (input.category === MemoryCategory.SYSTEM_KNOWLEDGE ||
        input.category === MemoryCategory.APPROVED_INSTRUCTION) &&
      userRole !== UserRole.OWNER
    ) {
      throw ApiError.forbidden(
        `Only the platform OWNER can create ${input.category} memory records.`,
        'OWNER_MEMORY_CATEGORY_RESTRICTED'
      );
    }

    if (input.projectId) {
      const project = await prisma.project.findFirst({
        where: { id: input.projectId, ownerId: userId },
      });
      if (!project) {
        throw ApiError.notFound('Project not found or access denied');
      }
    }

    const expiresAt = input.retentionDays
      ? new Date(Date.now() + input.retentionDays * 24 * 60 * 60 * 1000)
      : null;

    const memory = await prisma.memory.create({
      data: {
        userId,
        projectId: input.projectId ?? null,
        category: input.category,
        title: input.title,
        content: input.content,
        tags: input.tags ?? [],
        importance: input.importance ?? 5,
        isPinned: input.isPinned ?? false,
        expiresAt,
        metadata: (input.metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'MEMORY_CREATED',
      resourceType: 'Memory',
      resourceId: memory.id,
      details: { category: memory.category, title: memory.title, hasRetentionExpiry: Boolean(expiresAt) },
    });

    return memory;
  }

  static async listMemories(
    userId: string,
    filters: {
      category?: MemoryCategory;
      projectId?: string;
      pinnedOnly?: boolean;
      page: number;
      limit: number;
    }
  ) {
    const now = new Date();
    const where: Prisma.MemoryWhereInput = {
      AND: [
        {
          OR: [{ userId }, { category: MemoryCategory.SYSTEM_KNOWLEDGE }],
        },
        {
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        ...(filters.category ? [{ category: filters.category }] : []),
        ...(filters.projectId ? [{ projectId: filters.projectId }] : []),
        ...(filters.pinnedOnly ? [{ isPinned: true }] : []),
      ],
    };

    const [items, total] = await Promise.all([
      prisma.memory.findMany({
        where,
        orderBy: [{ isPinned: 'desc' }, { importance: 'desc' }, { updatedAt: 'desc' }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.memory.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.ceil(total / filters.limit),
      },
    };
  }

  static async searchMemories(
    userId: string,
    params: {
      q: string;
      category?: MemoryCategory;
      projectId?: string;
      limit: number;
    }
  ) {
    const now = new Date();
    return prisma.memory.findMany({
      where: {
        AND: [
          {
            OR: [{ userId }, { category: MemoryCategory.SYSTEM_KNOWLEDGE }],
          },
          {
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          {
            OR: [
              { title: { contains: params.q, mode: 'insensitive' } },
              { content: { contains: params.q, mode: 'insensitive' } },
              { tags: { has: params.q.toLowerCase() } },
            ],
          },
          ...(params.category ? [{ category: params.category }] : []),
          ...(params.projectId ? [{ projectId: params.projectId }] : []),
        ],
      },
      orderBy: [{ isPinned: 'desc' }, { importance: 'desc' }, { updatedAt: 'desc' }],
      take: params.limit,
    });
  }

  static async updateMemory(
    userId: string,
    userRole: UserRole,
    memoryId: string,
    data: {
      title?: string;
      content?: string;
      tags?: string[];
      importance?: number;
      isPinned?: boolean;
      retentionDays?: number | null;
    }
  ) {
    const existing = await prisma.memory.findUnique({ where: { id: memoryId } });
    if (!existing) {
      throw ApiError.notFound('Memory record not found');
    }

    if (existing.userId !== userId && userRole !== UserRole.OWNER) {
      throw ApiError.forbidden('You do not have permission to modify this memory record.');
    }

    const expiresAt =
      data.retentionDays === undefined
        ? undefined
        : data.retentionDays === null
          ? null
          : new Date(Date.now() + data.retentionDays * 24 * 60 * 60 * 1000);

    const updated = await prisma.memory.update({
      where: { id: memoryId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.content !== undefined ? { content: data.content } : {}),
        ...(data.tags !== undefined ? { tags: data.tags } : {}),
        ...(data.importance !== undefined ? { importance: data.importance } : {}),
        ...(data.isPinned !== undefined ? { isPinned: data.isPinned } : {}),
        ...(expiresAt !== undefined ? { expiresAt } : {}),
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'MEMORY_UPDATED',
      resourceType: 'Memory',
      resourceId: memoryId,
    });

    return updated;
  }

  static async deleteMemory(userId: string, userRole: UserRole, memoryId: string) {
    const existing = await prisma.memory.findUnique({ where: { id: memoryId } });
    if (!existing) {
      throw ApiError.notFound('Memory record not found');
    }

    if (existing.userId !== userId && userRole !== UserRole.OWNER) {
      throw ApiError.forbidden('You do not have permission to delete this memory record.');
    }

    await prisma.memory.delete({ where: { id: memoryId } });

    await AuditService.logAction({
      actorId: userId,
      action: 'MEMORY_DELETED',
      resourceType: 'Memory',
      resourceId: memoryId,
      details: { title: existing.title, category: existing.category },
    });
  }
  }
