import { Prisma, UserRole, AccountStatus, SecuritySeverity } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { AuditService } from '../../services/audit.service';
import { env } from '../../config/env';

export interface AdminContext {
  actorId: string;
  ipAddress?: string;
  userAgent?: string;
}

export class AdminService {
  static async getSystemStatus() {
    const [
      totalUsers,
      activeUsers,
      totalProjects,
      totalConversations,
      totalMemories,
      pendingProposals,
      unresolvedSecurityEvents,
      providers,
      modules,
      usageAgg,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { status: AccountStatus.ACTIVE } }),
      prisma.project.count(),
      prisma.conversation.count(),
      prisma.memory.count(),
      prisma.selfDevProposal.count({ where: { status: 'AWAITING_OWNER_APPROVAL' } }),
      prisma.securityEvent.count({ where: { resolved: false } }),
      prisma.aIProvider.findMany({
        include: { _count: { select: { models: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.systemModuleConfig.findMany({ orderBy: { moduleKey: 'asc' } }),
      prisma.aIUsageRecord.aggregate({
        _sum: {
          promptTokens: true,
          completionTokens: true,
          totalTokens: true,
          estimatedCostUsd: true,
        },
        _count: { id: true },
      }),
    ]);

    return {
      environment: env.NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryUsageMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      integrations: {
        geminiConfigured: env.isGeminiConfigured,
        githubOAuthConfigured: env.isGitHubOAuthConfigured,
        stripeConfigured: env.isStripeConfigured,
      },
      counts: {
        totalUsers,
        activeUsers,
        totalProjects,
        totalConversations,
        totalMemories,
        pendingSelfDevProposals: pendingProposals,
        unresolvedSecurityEvents,
      },
      aiUsageTotals: {
        totalRequests: usageAgg._count.id,
        promptTokens: usageAgg._sum.promptTokens ?? 0,
        completionTokens: usageAgg._sum.completionTokens ?? 0,
        totalTokens: usageAgg._sum.totalTokens ?? 0,
        estimatedCostUsd: Number((usageAgg._sum.estimatedCostUsd ?? 0).toFixed(6)),
      },
      providers,
      modules,
    };
  }

  static async listUsers(params: {
    role?: UserRole;
    status?: AccountStatus;
    search?: string;
    page: number;
    limit: number;
  }) {
    const where: Prisma.UserWhereInput = {
      ...(params.role ? { role: params.role } : {}),
      ...(params.status ? { status: params.status } : {}),
      ...(params.search
        ? {
            OR: [
              { email: { contains: params.search, mode: 'insensitive' } },
              { fullName: { contains: params.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          status: true,
          emailVerified: true,
          lastLoginAt: true,
          createdAt: true,
          _count: { select: { projects: true, conversations: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.user.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }

  static async updateUserRole(
    targetUserId: string,
    newRole: Exclude<UserRole, 'OWNER'>,
    ctx: AdminContext
  ) {
    const target = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) {
      throw ApiError.notFound('Target user not found');
    }

    if (target.role === UserRole.OWNER) {
      await AuditService.logSecurityEvent({
        userId: ctx.actorId,
        eventType: 'OWNER_ROLE_MODIFICATION_BLOCKED',
        severity: SecuritySeverity.CRITICAL,
        description: `Attempt to alter OWNER role on user ${target.email} was blocked.`,
        ipAddress: ctx.ipAddress,
      });
      throw ApiError.forbidden('The OWNER account role cannot be modified via API.', 'OWNER_IMMUTABLE');
    }

    const updated = await prisma.user.update({
      where: { id: targetUserId },
      data: { role: newRole },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        updatedAt: true,
      },
    });

    await AuditService.logAction({
      actorId: ctx.actorId,
      action: 'OWNER_UPDATED_USER_ROLE',
      resourceType: 'User',
      resourceId: targetUserId,
      details: { previousRole: target.role, newRole, targetEmail: target.email },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return updated;
  }

  static async updateUserStatus(
    targetUserId: string,
    newStatus: AccountStatus,
    reason: string | undefined,
    ctx: AdminContext
  ) {
    const target = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) {
      throw ApiError.notFound('Target user not found');
    }

    if (target.role === UserRole.OWNER) {
      throw ApiError.forbidden('The OWNER account status cannot be suspended or deactivated via API.');
    }

    const updated = await prisma.user.update({
      where: { id: targetUserId },
      data: { status: newStatus },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        updatedAt: true,
      },
    });

    // If suspended or deactivated, immediately revoke all active sessions
    if (newStatus === AccountStatus.SUSPENDED || newStatus === AccountStatus.DEACTIVATED) {
      await prisma.session.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await AuditService.logAction({
      actorId: ctx.actorId,
      action: 'OWNER_UPDATED_USER_STATUS',
      resourceType: 'User',
      resourceId: targetUserId,
      details: { previousStatus: target.status, newStatus, reason },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return updated;
  }

  static async listProviders() {
    return prisma.aIProvider.findMany({
      include: { models: { orderBy: { displayName: 'asc' } } },
      orderBy: { name: 'asc' },
    });
  }

  static async createProvider(
    data: {
      slug: string;
      name: string;
      isEnabled: boolean;
      baseUrl?: string;
      metadata?: Record<string, unknown>;
    },
    ctx: AdminContext
  ) {
    // Only mark configured if corresponding env key exists
    const isConfigured = data.slug === 'gemini' ? env.isGeminiConfigured : false;

    const provider = await prisma.aIProvider.create({
      data: {
        slug: data.slug,
        name: data.name,
        isEnabled: data.isEnabled,
        isConfigured,
        baseUrl: data.baseUrl ?? null,
        metadata: (data.metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      },
    });

    await AuditService.logAction({
      actorId: ctx.actorId,
      action: 'OWNER_CREATED_AI_PROVIDER',
      resourceType: 'AIProvider',
      resourceId: provider.id,
      details: { slug: provider.slug, name: provider.name, isConfigured },
      ipAddress: ctx.ipAddress,
    });

    return provider;
  }

  static async updateProvider(
    providerId: string,
    data: {
      name?: string;
      isEnabled?: boolean;
      baseUrl?: string | null;
      metadata?: Record<string, unknown>;
    },
    ctx: AdminContext
  ) {
    const existing = await prisma.aIProvider.findUnique({ where: { id: providerId } });
    if (!existing) {
      throw ApiError.notFound('AI Provider not found');
    }

    if (data.isEnabled && !existing.isConfigured && existing.slug !== 'gemini') {
      throw ApiError.badRequest(
        `Provider '${existing.name}' lacks server-side credentials/adapter activation and cannot be enabled yet.`,
        'PROVIDER_NOT_CONFIGURED'
      );
    }

    const updated = await prisma.aIProvider.update({
      where: { id: providerId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.isEnabled !== undefined ? { isEnabled: data.isEnabled } : {}),
        ...(data.baseUrl !== undefined ? { baseUrl: data.baseUrl } : {}),
        ...(data.metadata !== undefined ? { metadata: data.metadata as Prisma.InputJsonValue } : {}),
      },
    });

    await AuditService.logAction({
      actorId: ctx.actorId,
      action: 'OWNER_UPDATED_AI_PROVIDER',
      resourceType: 'AIProvider',
      resourceId: providerId,
      details: data,
      ipAddress: ctx.ipAddress,
    });

    return updated;
  }

  static async createModelConfig(
    data: {
      providerId: string;
      modelId: string;
      displayName: string;
      isDefault: boolean;
      isEnabled: boolean;
      supportsStreaming: boolean;
      supportsTools: boolean;
      maxContextTokens: number;
      maxOutputTokens: number;
      inputCostPer1M: number;
      outputCostPer1M: number;
    },
    ctx: AdminContext
  ) {
    const provider = await prisma.aIProvider.findUnique({ where: { id: data.providerId } });
    if (!provider) {
      throw ApiError.notFound('Parent AI Provider not found');
    }

    if (data.isDefault) {
      await prisma.aIModelConfig.updateMany({
        where: { isDefault: true },
        data: { isDefault: false },
      });
    }

    const model = await prisma.aIModelConfig.create({
      data,
    });

    await AuditService.logAction({
      actorId: ctx.actorId,
      action: 'OWNER_CREATED_AI_MODEL',
      resourceType: 'AIModelConfig',
      resourceId: model.id,
      details: { modelId: model.modelId, providerSlug: provider.slug },
      ipAddress: ctx.ipAddress,
    });

    return model;
  }

  static async listModules() {
    return prisma.systemModuleConfig.findMany({ orderBy: { moduleKey: 'asc' } });
  }

  static async toggleModule(
    moduleKey: string,
    isEnabled: boolean,
    config: Record<string, unknown> | undefined,
    ctx: AdminContext
  ) {
    const existing = await prisma.systemModuleConfig.findUnique({ where: { moduleKey } });
    if (!existing) {
      throw ApiError.notFound(`System module '${moduleKey}' not found`);
    }

    const updated = await prisma.systemModuleConfig.update({
      where: { moduleKey },
      data: {
        isEnabled,
        updatedBy: ctx.actorId,
        ...(config !== undefined ? { config: config as Prisma.InputJsonValue } : {}),
      },
    });

    await AuditService.logAction({
      actorId: ctx.actorId,
      action: isEnabled ? 'OWNER_ENABLED_MODULE' : 'OWNER_DISABLED_MODULE',
      resourceType: 'SystemModuleConfig',
      resourceId: existing.id,
      details: { moduleKey, isEnabled },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    return updated;
  }

  static async getUsageAnalytics(page: number, limit: number) {
    const [records, total, summaryByProvider] = await Promise.all([
      prisma.aIUsageRecord.findMany({
        include: {
          user: { select: { id: true, email: true, fullName: true } },
          provider: { select: { slug: true, name: true } },
          modelConfig: { select: { modelId: true, displayName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.aIUsageRecord.count(),
      prisma.aIUsageRecord.groupBy({
        by: ['providerId'],
        _sum: { totalTokens: true, estimatedCostUsd: true },
        _count: { id: true },
      }),
    ]);

    return {
      records,
      summaryByProvider,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getAuditLogs(page: number, limit: number) {
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        include: {
          actor: { select: { id: true, email: true, fullName: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.auditLog.count(),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getSecurityEvents(page: number, limit: number) {
    const [items, total] = await Promise.all([
      prisma.securityEvent.findMany({
        include: {
          user: { select: { id: true, email: true, fullName: true } },
        },
        orderBy: [{ resolved: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.securityEvent.count(),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async resolveSecurityEvent(eventId: string, ctx: AdminContext) {
    const event = await prisma.securityEvent.findUnique({ where: { id: eventId } });
    if (!event) {
      throw ApiError.notFound('Security event not found');
    }

    const updated = await prisma.securityEvent.update({
      where: { id: eventId },
      data: { resolved: true },
    });

    await AuditService.logAction({
      actorId: ctx.actorId,
      action: 'OWNER_RESOLVED_SECURITY_EVENT',
      resourceType: 'SecurityEvent',
      resourceId: eventId,
      details: { eventType: event.eventType, severity: event.severity },
      ipAddress: ctx.ipAddress,
    });

    return updated;
  }
}                                        }
