import { Prisma, SecuritySeverity } from '@prisma/client';
import { prisma } from '../database/prisma';
import { logger } from '../utils/logger';

export interface AuditEntryInput {
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

export interface SecurityEventInput {
  userId?: string | null;
  eventType: string;
  severity: SecuritySeverity;
  description: string;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}

export class AuditService {
  /**
   * Records an immutable audit trail entry for sensitive administrative or system actions.
   */
  static async logAction(input: AuditEntryInput): Promise<void> {
    try {
      await prisma.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId ?? null,
          details: (input.details as Prisma.InputJsonValue) ?? Prisma.JsonNull,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        },
      });
    } catch (error) {
      logger.error({ err: error, auditInput: input }, 'Failed to persist AuditLog entry');
    }
  }

  /**
   * Records a security event (e.g., brute-force lockout, unauthorized privilege attempt, sandbox violation).
   */
  static async logSecurityEvent(input: SecurityEventInput): Promise<void> {
    try {
      await prisma.securityEvent.create({
        data: {
          userId: input.userId ?? null,
          eventType: input.eventType,
          severity: input.severity,
          description: input.description,
          ipAddress: input.ipAddress ?? null,
          metadata: (input.metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        },
      });
      logger.warn({ securityEvent: input }, 'Security event recorded');
    } catch (error) {
      logger.error({ err: error, securityInput: input }, 'Failed to persist SecurityEvent entry');
    }
  }
}
