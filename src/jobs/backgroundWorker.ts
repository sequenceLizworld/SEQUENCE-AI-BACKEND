import { TaskStatus } from '@prisma/client';
import { prisma } from '../database/prisma';
import { logger } from '../utils/logger';

export class BackgroundWorker {
  private static intervalHandle: NodeJS.Timeout | null = null;
  private static isProcessing = false;

  /**
   * Starts periodic background maintenance tasks:
   * - Purging expired memories
   * - Cleaning up expired sessions & tokens
   * - Processing queued BackgroundJob entries
   */
  static start(intervalMs = 60_000): void {
    if (this.intervalHandle) return;

    this.intervalHandle = setInterval(() => {
      void this.runCycle();
    }, intervalMs);

    logger.info({ intervalMs }, 'Background worker started');
  }

  static stop(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
      logger.info('Background worker stopped');
    }
  }

  static async runCycle(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      const now = new Date();

      // 1. Delete expired persistent memories
      const expiredMemories = await prisma.memory.deleteMany({
        where: {
          expiresAt: { lte: now },
        },
      });

      // 2. Delete expired sessions older than 24 hours past expiry
      const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const expiredSessions = await prisma.session.deleteMany({
        where: {
          expiresAt: { lte: cutoff },
        },
      });

      if (expiredMemories.count > 0 || expiredSessions.count > 0) {
        logger.info(
          {
            expiredMemoriesRemoved: expiredMemories.count,
            expiredSessionsRemoved: expiredSessions.count,
          },
          'Background retention cleanup completed'
        );
      }

      // 3. Process next pending BackgroundJob if queued
      const nextJob = await prisma.backgroundJob.findFirst({
        where: {
          status: TaskStatus.PENDING,
          scheduledAt: { lte: now },
        },
        orderBy: { scheduledAt: 'asc' },
      });

      if (nextJob) {
        await prisma.backgroundJob.update({
          where: { id: nextJob.id },
          data: {
            status: TaskStatus.IN_PROGRESS,
            startedAt: new Date(),
            attempts: { increment: 1 },
          },
        });

        try {
          const result = await this.executeJob(nextJob.jobType, nextJob.payload);
          await prisma.backgroundJob.update({
            where: { id: nextJob.id },
            data: {
              status: TaskStatus.COMPLETED,
              result: result as object,
              completedAt: new Date(),
            },
          });
        } catch (jobErr) {
          await prisma.backgroundJob.update({
            where: { id: nextJob.id },
            data: {
              status: TaskStatus.FAILED,
              error: jobErr instanceof Error ? jobErr.message : 'Unknown job error',
              completedAt: new Date(),
            },
          });
        }
      }
    } catch (error) {
      logger.error({ err: error }, 'Background worker cycle encountered an error');
    } finally {
      this.isProcessing = false;
    }
  }

  private static async executeJob(jobType: string, payload: unknown): Promise<Record<string, unknown>> {
    switch (jobType) {
      case 'MEMORY_RETENTION_SWEEP': {
        const deleted = await prisma.memory.deleteMany({
          where: { expiresAt: { lte: new Date() } },
        });
        return { deletedCount: deleted.count };
      }
      case 'SYSTEM_HEALTH_SNAPSHOT': {
        const [users, projects, memories] = await Promise.all([
          prisma.user.count(),
          prisma.project.count(),
          prisma.memory.count(),
        ]);
        return { users, projects, memories, capturedAt: new Date().toISOString() };
      }
      default:
        return { acknowledged: true, jobType, payloadReceived: Boolean(payload) };
    }
  }
          }
