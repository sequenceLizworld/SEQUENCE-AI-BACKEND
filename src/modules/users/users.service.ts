import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { hashPassword, verifyPassword, validatePasswordStrength } from '../../utils/password';
import { AuditService } from '../../services/audit.service';

export class UsersService {
  static async getProfile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        role: true,
        status: true,
        emailVerified: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        subscription: {
          include: {
            plan: {
              select: {
                code: true,
                name: true,
                monthlyAiCredits: true,
                maxProjects: true,
                allowSelfDev: true,
              },
            },
          },
        },
        _count: {
          select: {
            projects: true,
            conversations: true,
            memories: true,
          },
        },
      },
    });

    if (!user) {
      throw ApiError.notFound('User profile not found');
    }

    return user;
  }

  static async updateProfile(userId: string, data: { fullName?: string; avatarUrl?: string | null }) {
    const updated = await prisma.user.update({
      where: { id: userId },
      data,
      select: {
        id: true,
        email: true,
        fullName: true,
        avatarUrl: true,
        role: true,
        status: true,
        emailVerified: true,
        updatedAt: true,
      },
    });

    await AuditService.logAction({
      actorId: userId,
      action: 'USER_PROFILE_UPDATED',
      resourceType: 'User',
      resourceId: userId,
      details: data,
    });

    return updated;
  }

  static async changePassword(
    userId: string,
    currentSessionId: string | undefined,
    currentPassword: string,
    newPassword: string
  ) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw ApiError.notFound('User not found');
    }

    const validCurrent = await verifyPassword(user.passwordHash, currentPassword);
    if (!validCurrent) {
      throw ApiError.unauthorized('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      throw ApiError.badRequest(strength.reason || 'Weak password', 'WEAK_PASSWORD');
    }

    const newHash = await hashPassword(newPassword);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: { passwordHash: newHash },
      }),
      // Revoke all other sessions except current
      prisma.session.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
        },
        data: { revokedAt: new Date() },
      }),
    ]);

    await AuditService.logAction({
      actorId: userId,
      action: 'USER_PASSWORD_CHANGED',
      resourceType: 'User',
      resourceId: userId,
    });
  }
        }
