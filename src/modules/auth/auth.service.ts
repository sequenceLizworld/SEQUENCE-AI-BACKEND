import { UserRole, AccountStatus, SecuritySeverity } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { hashPassword, verifyPassword, validatePasswordStrength } from '../../utils/password';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  parseDurationToMs,
} from '../../utils/jwt';
import { generateSecureToken, sha256Hex } from '../../utils/crypto';
import { env } from '../../config/env';
import { AuditService } from '../../services/audit.service';

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

export class AuthService {
  /**
   * Registers a new STANDARD_USER.
   * Owner/Admin roles can NEVER be assigned through public registration.
   */
  static async register(
    input: { email: string; password: string; fullName: string },
    meta: RequestMeta
  ) {
    const strength = validatePasswordStrength(input.password);
    if (!strength.valid) {
      throw ApiError.badRequest(strength.reason || 'Weak password', 'WEAK_PASSWORD');
    }

    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw ApiError.conflict('An account with this email already exists', 'EMAIL_ALREADY_EXISTS');
    }

    const passwordHash = await hashPassword(input.password);

    const user = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        role: UserRole.STANDARD_USER,
        status: AccountStatus.ACTIVE,
        emailVerified: false,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    // Assign default FREE subscription plan if seeded
    const freePlan = await prisma.subscriptionPlan.findUnique({ where: { code: 'FREE' } });
    if (freePlan) {
      const nextMonth = new Date();
      nextMonth.setMonth(nextMonth.getMonth() + 1);

      await prisma.userSubscription.create({
        data: {
          userId: user.id,
          planId: freePlan.id,
          status: 'ACTIVE',
          remainingAiCredits: freePlan.monthlyAiCredits,
          currentPeriodEnd: nextMonth,
        },
      });
    }

    // Generate email verification token
    const rawVerifyToken = generateSecureToken(32);
    const verifyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(rawVerifyToken),
        expiresAt: verifyExpiresAt,
      },
    });

    await AuditService.logAction({
      actorId: user.id,
      action: 'USER_REGISTERED',
      resourceType: 'User',
      resourceId: user.id,
      details: { email: user.email, role: user.role },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      user,
      // Returned only in non-production environments for automated testing / local verification
      ...(env.isProduction ? {} : { verificationTokenPreview: rawVerifyToken }),
    };
  }

  /**
   * Authenticates credentials, enforces brute-force lockout protection,
   * creates a stateful Session record, and issues Access + Refresh JWTs.
   */
  static async login(input: { email: string; password: string }, meta: RequestMeta) {
    const user = await prisma.user.findUnique({ where: { email: input.email } });

    if (!user) {
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await AuditService.logSecurityEvent({
        userId: user.id,
        eventType: 'LOCKED_ACCOUNT_LOGIN_ATTEMPT',
        severity: SecuritySeverity.MEDIUM,
        description: `Login attempted on locked account ${user.email}`,
        ipAddress: meta.ipAddress,
      });
      throw ApiError.tooManyRequests(
        'Account is temporarily locked due to multiple failed login attempts. Try again later.',
        'ACCOUNT_LOCKED'
      );
    }

    if (user.status === AccountStatus.SUSPENDED || user.status === AccountStatus.DEACTIVATED) {
      throw ApiError.forbidden(`Account is ${user.status.toLowerCase()}`, 'ACCOUNT_RESTRICTED');
    }

    const passwordMatches = await verifyPassword(user.passwordHash, input.password);

    if (!passwordMatches) {
      const nextFailures = user.failedLoginAttempts + 1;
      const shouldLock = nextFailures >= MAX_FAILED_LOGIN_ATTEMPTS;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: nextFailures,
          lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_DURATION_MS) : null,
        },
      });

      if (shouldLock) {
        await AuditService.logSecurityEvent({
          userId: user.id,
          eventType: 'BRUTE_FORCE_LOCKOUT',
          severity: SecuritySeverity.HIGH,
          description: `Account ${user.email} locked after ${nextFailures} failed login attempts`,
          ipAddress: meta.ipAddress,
        });
      }

      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const refreshDurationMs = parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN);
    const expiresAt = new Date(Date.now() + refreshDurationMs);

    // Create session first with placeholder hash, then update with signed token digest
    const session = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: sha256Hex(generateSecureToken(32)),
        userAgent: meta.userAgent ?? null,
        ipAddress: meta.ipAddress ?? null,
        expiresAt,
      },
    });

    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      sessionId: session.id,
    });

    const refreshToken = signRefreshToken({
      sub: user.id,
      sessionId: session.id,
    });

    await prisma.session.update({
      where: { id: session.id },
      data: { refreshTokenHash: sha256Hex(refreshToken) },
    });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });

    await AuditService.logAction({
      actorId: user.id,
      action: 'USER_LOGIN',
      resourceType: 'Session',
      resourceId: session.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        status: user.status,
        emailVerified: user.emailVerified,
      },
      tokens: {
        accessToken,
        refreshToken,
        expiresIn: env.JWT_ACCESS_EXPIRES_IN,
      },
      sessionId: session.id,
    };
  }

  /**
   * Performs refresh token rotation with reuse detection.
   * If a revoked or mismatched refresh token is presented, the entire session is invalidated.
   */
  static async refreshTokens(rawRefreshToken: string, meta: RequestMeta) {
    let decoded;
    try {
      decoded = verifyRefreshToken(rawRefreshToken);
    } catch {
      throw ApiError.unauthorized('Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN');
    }

    const session = await prisma.session.findUnique({
      where: { id: decoded.sessionId },
      include: { user: true },
    });

    if (!session || !session.user) {
      throw ApiError.unauthorized('Session not found', 'SESSION_NOT_FOUND');
    }

    const incomingHash = sha256Hex(rawRefreshToken);

    // Token reuse / theft detection
    if (session.revokedAt || session.refreshTokenHash !== incomingHash) {
      await prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });

      await AuditService.logSecurityEvent({
        userId: session.userId,
        eventType: 'REFRESH_TOKEN_REUSE_DETECTED',
        severity: SecuritySeverity.CRITICAL,
        description: `Potential token replay detected on session ${session.id}; session revoked.`,
        ipAddress: meta.ipAddress,
      });

      throw ApiError.unauthorized('Refresh token invalidated due to security policy', 'TOKEN_REUSE_DETECTED');
    }

    if (session.expiresAt < new Date()) {
      throw ApiError.unauthorized('Refresh token expired', 'REFRESH_TOKEN_EXPIRED');
    }

    if (session.user.status === AccountStatus.SUSPENDED || session.user.status === AccountStatus.DEACTIVATED) {
      throw ApiError.forbidden('Account is restricted', 'ACCOUNT_RESTRICTED');
    }

    const newAccessToken = signAccessToken({
      sub: session.user.id,
      email: session.user.email,
      role: session.user.role,
      sessionId: session.id,
    });

    const newRefreshToken = signRefreshToken({
      sub: session.user.id,
      sessionId: session.id,
    });

    const newExpiresAt = new Date(Date.now() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN));

    await prisma.session.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: sha256Hex(newRefreshToken),
        expiresAt: newExpiresAt,
        ipAddress: meta.ipAddress ?? session.ipAddress,
        userAgent: meta.userAgent ?? session.userAgent,
      },
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    };
  }

  /**
   * Logs out the current session or all sessions for the authenticated user.
   */
  static async logout(
    userId: string,
    currentSessionId: string | undefined,
    allSessions: boolean,
    meta: RequestMeta
  ) {
    if (allSessions) {
      await prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } else if (currentSessionId) {
      await prisma.session.updateMany({
        where: { id: currentSessionId, userId },
        data: { revokedAt: new Date() },
      });
    }

    await AuditService.logAction({
      actorId: userId,
      action: allSessions ? 'USER_LOGOUT_ALL_SESSIONS' : 'USER_LOGOUT',
      resourceType: 'Session',
      resourceId: currentSessionId ?? null,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  static async verifyEmail(rawToken: string) {
    const tokenHash = sha256Hex(rawToken);
    const record = await prisma.emailVerificationToken.findUnique({ where: { tokenHash } });

    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw ApiError.badRequest('Invalid or expired email verification token', 'INVALID_VERIFICATION_TOKEN');
    }

    await prisma.$transaction([
      prisma.emailVerificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: record.userId },
        data: { emailVerified: true },
      }),
    ]);

    return { verified: true };
  }

  static async requestPasswordReset(email: string, meta: RequestMeta) {
    const user = await prisma.user.findUnique({ where: { email } });

    // Always return generic success message to prevent email enumeration
    if (!user) {
      return {
        message: 'If an account with that email exists, password reset instructions have been generated.',
      };
    }

    const rawToken = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(rawToken),
        expiresAt,
      },
    });

    await AuditService.logAction({
      actorId: user.id,
      action: 'PASSWORD_RESET_REQUESTED',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: meta.ipAddress,
    });

    return {
      message: 'If an account with that email exists, password reset instructions have been generated.',
      ...(env.isProduction ? {} : { resetTokenPreview: rawToken }),
    };
  }

  static async resetPassword(rawToken: string, newPassword: string, meta: RequestMeta) {
    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      throw ApiError.badRequest(strength.reason || 'Weak password', 'WEAK_PASSWORD');
    }

    const tokenHash = sha256Hex(rawToken);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });

    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw ApiError.badRequest('Invalid or expired password reset token', 'INVALID_RESET_TOKEN');
    }

    const passwordHash = await hashPassword(newPassword);

    await prisma.$transaction([
      prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: record.userId },
        data: {
          passwordHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      }),
      // Revoke all active sessions on password reset
      prisma.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await AuditService.logAction({
      actorId: record.userId,
      action: 'PASSWORD_RESET_COMPLETED',
      resourceType: 'User',
      resourceId: record.userId,
      ipAddress: meta.ipAddress,
    });

    return { reset: true };
  }

  static async listUserSessions(userId: string) {
    return prisma.session.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async revokeSession(userId: string, sessionId: string) {
    const session = await prisma.session.findFirst({
      where: { id: sessionId, userId },
    });

    if (!session) {
      throw ApiError.notFound('Session not found');
    }

    await prisma.session.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });
  }
      }
