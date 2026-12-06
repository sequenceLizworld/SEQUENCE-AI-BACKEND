import { Request, Response, NextFunction } from 'express';
import { UserRole, AccountStatus } from '@prisma/client';
import { verifyAccessToken } from '../utils/jwt';
import { prisma } from '../database/prisma';
import { ApiError } from '../utils/ApiError';

const ROLE_HIERARCHY: Record<UserRole, number> = {
  OWNER: 100,
  ADMIN: 75,
  APPROVED_USER: 50,
  STANDARD_USER: 25,
};

/**
 * Verifies Bearer JWT access token, confirms active DB session & user account status,
 * and attaches req.user.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw ApiError.unauthorized('Missing or malformed Authorization header');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw ApiError.unauthorized('Empty bearer token');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw ApiError.unauthorized('Invalid or expired access token', 'TOKEN_EXPIRED_OR_INVALID');
    }

    const session = await prisma.session.findUnique({
      where: { id: payload.sessionId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            status: true,
            emailVerified: true,
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw ApiError.unauthorized('Session has been revoked or expired', 'SESSION_INVALID');
    }

    if (!session.user) {
      throw ApiError.unauthorized('User account no longer exists');
    }

    if (session.user.status === AccountStatus.SUSPENDED || session.user.status === AccountStatus.DEACTIVATED) {
      throw ApiError.forbidden(`Account is ${session.user.status.toLowerCase()}`, 'ACCOUNT_RESTRICTED');
    }

    req.user = {
      id: session.user.id,
      email: session.user.email,
      fullName: session.user.fullName,
      role: session.user.role,
      status: session.user.status,
      emailVerified: session.user.emailVerified,
      sessionId: session.id,
    };

    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Enforces explicit allowed roles (exact match against allowed list).
 */
export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(ApiError.unauthorized());
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        ApiError.forbidden(
          `Access denied. Required role: ${allowedRoles.join(' or ')}`,
          'INSUFFICIENT_ROLE'
        )
      );
    }

    next();
  };
}

/**
 * Enforces a minimum hierarchical privilege level (OWNER > ADMIN > APPROVED_USER > STANDARD_USER).
 */
export function requireMinRole(minRole: UserRole) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(ApiError.unauthorized());
    }

    const userWeight = ROLE_HIERARCHY[req.user.role] ?? 0;
    const minWeight = ROLE_HIERARCHY[minRole] ?? 100;

    if (userWeight < minWeight) {
      return next(
        ApiError.forbidden(`Minimum privilege level required: ${minRole}`, 'INSUFFICIENT_PRIVILEGE')
      );
    }

    next();
  };
}

/**
 * Strict Owner-only guard for Super Admin & Self-Development operations.
 */
export const requireOwner = requireRoles(UserRole.OWNER);

/**
 * Checks whether a dynamic system module is currently enabled by the Owner.
 */
export function requireModuleEnabled(moduleKey: string) {
  return async (_req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const mod = await prisma.systemModuleConfig.findUnique({
        where: { moduleKey },
      });

      if (mod && !mod.isEnabled) {
        throw ApiError.serviceUnavailable(
          `The '${mod.displayName}' module is currently disabled by the platform owner.`,
          'MODULE_DISABLED'
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
            }
