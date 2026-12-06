import os from 'os';
import { TaskStatus } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { AIEngineService } from '../ai-engine/aiEngine.service';
import { env } from '../../config/env';

interface RuntimeTelemetry {
  startedAt: string;
  totalHttpRequests: number;
  failedHttpRequests: number;
  cumulativeResponseMs: number;
}

const telemetry: RuntimeTelemetry = {
  startedAt: new Date().toISOString(),
  totalHttpRequests: 0,
  failedHttpRequests: 0,
  cumulativeResponseMs: 0,
};

export class MonitoringService {
  static recordHttpRequest(statusCode: number, durationMs: number): void {
    telemetry.totalHttpRequests += 1;
    telemetry.cumulativeResponseMs += durationMs;
    if (statusCode >= 500) {
      telemetry.failedHttpRequests += 1;
    }
  }

  /**
   * Minimal public liveness probe (never reveals secrets, versions, or internal topology).
   */
  static getLivenessStatus() {
    return {
      status: 'ok',
      service: 'sequence-ai-backend',
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Public database readiness probe for container orchestrators and load balancers.
   */
  static async getReadinessStatus(): Promise<{ ready: boolean; database: string; timestamp: string }> {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return {
        ready: true,
        database: 'connected',
        timestamp: new Date().toISOString(),
      };
    } catch {
      return {
        ready: false,
        database: 'unreachable',
        timestamp: new Date().toISOString(),
      };
    }
  }

  /**
   * Detailed Super Admin Command Centre telemetry (OWNER / ADMIN only).
   * Distinguishes real measured values from unconfigured/unavailable services.
   */
  static async getCommandCentreMetrics() {
    const dbStart = Date.now();
    let dbConnected = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbConnected = true;
    } catch {
      dbConnected = false;
    }
    const dbLatencyMs = Date.now() - dbStart;

    const geminiAdapter = AIEngineService.getAdapter('gemini');
    const geminiConfigured = geminiAdapter.isConfigured();

    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      activeSessionsCount,
      recentLogins24h,
      unresolvedSecurityEvents,
      aiRequests24h,
      aiFailures24h,
      aiTokenTotals,
      pendingJobs,
      failedJobs,
      githubConnectionsCount,
      syncedReposCount,
      activeProjectsCount,
      pendingDevTasksCount,
      techCatalogCount,
      activeSubscriptionsCount,
      pendingSelfDevProposals,
    ] = await Promise.all([
      prisma.session.count({ where: { revokedAt: null, expiresAt: { gt: now } } }),
      prisma.auditLog.count({ where: { action: 'USER_LOGIN', createdAt: { gte: last24h } } }),
      prisma.securityEvent.count({ where: { resolved: false } }),
      prisma.aIUsageRecord.count({ where: { createdAt: { gte: last24h } } }),
      prisma.aIUsageRecord.count({ where: { createdAt: { gte: last24h }, success: false } }),
      prisma.aIUsageRecord.aggregate({
        _sum: { promptTokens: true, completionTokens: true, totalTokens: true, estimatedCostUsd: true },
      }),
      prisma.backgroundJob.count({ where: { status: TaskStatus.PENDING } }),
      prisma.backgroundJob.count({ where: { status: TaskStatus.FAILED } }),
      prisma.gitHubConnection.count({ where: { isActive: true } }),
      prisma.repositoryRecord.count(),
      prisma.project.count({ where: { status: 'ACTIVE' } }),
      prisma.developmentTask.count({
        where: { status: { in: [TaskStatus.PENDING, TaskStatus.IN_PROGRESS] } },
      }),
      prisma.techCatalogEntry.count(),
      prisma.userSubscription.count({ where: { status: 'ACTIVE' } }),
      prisma.selfDevProposal.count({ where: { status: 'AWAITING_OWNER_APPROVAL' } }),
    ]);

    const avgResponseMs =
      telemetry.totalHttpRequests > 0
        ? Number((telemetry.cumulativeResponseMs / telemetry.totalHttpRequests).toFixed(2))
        : 0;

    const mem = process.memoryUsage();

    return {
      capturedAt: now.toISOString(),
      backend: {
        status: 'operational',
        environment: env.NODE_ENV,
        startedAt: telemetry.startedAt,
        uptimeSeconds: Math.floor(process.uptime()),
        httpMetrics: {
          measuredSinceBoot: true,
          totalRequests: telemetry.totalHttpRequests,
          serverErrorCount: telemetry.failedHttpRequests,
          averageResponseTimeMs: avgResponseMs,
        },
        resources: {
          rssMemoryMb: Math.round(mem.rss / 1024 / 1024),
          heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
          cpuCount: os.cpus().length,
          loadAverage1m: Number(os.loadavg()[0].toFixed(2)),
        },
      },
      database: {
        connected: dbConnected,
        probeLatencyMs: dbLatencyMs,
      },
      aiProviders: {
        gemini: {
          configured: geminiConfigured,
          status: geminiConfigured ? 'CONFIGURED' : 'UNCONFIGURED_MISSING_API_KEY',
          requestsLast24h: aiRequests24h,
          failuresLast24h: aiFailures24h,
          measuredTokensAllTime: {
            promptTokens: aiTokenTotals._sum.promptTokens ?? 0,
            completionTokens: aiTokenTotals._sum.completionTokens ?? 0,
            totalTokens: aiTokenTotals._sum.totalTokens ?? 0,
            estimatedCostUsd: Number((aiTokenTotals._sum.estimatedCostUsd ?? 0).toFixed(6)),
          },
        },
      },
      securityAndAuth: {
        activeSessions: activeSessionsCount,
        successfulLoginsLast24h: recentLogins24h,
        unresolvedSecurityEvents,
      },
      subsystems: {
        backgroundJobs: { pending: pendingJobs, failed: failedJobs },
        githubIntegration: {
          oauthAppConfigured: env.isGitHubOAuthConfigured,
          activeAccountConnections: githubConnectionsCount,
          syncedRepositories: syncedReposCount,
        },
        softwareEngineering: {
          activeProjects: activeProjectsCount,
          openDevelopmentTasks: pendingDevTasksCount,
          pendingSelfDevProposals,
        },
        technologyDiscovery: {
          verifiedCatalogEntries: techCatalogCount,
        },
        billingAndSubscriptions: {
          paymentProviderConfigured: env.isStripeConfigured,
          billingMode: env.isStripeConfigured ? 'STRIPE_LIVE_OR_TEST_KEYS_PRESENT' : 'UNCONFIGURED_NO_LIVE_CHARGES',
          activePlanAssignments: activeSubscriptionsCount,
        },
      },
    };
  }
        }
