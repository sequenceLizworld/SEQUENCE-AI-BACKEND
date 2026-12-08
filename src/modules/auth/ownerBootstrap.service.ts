import crypto from 'node:crypto';
import argon2 from 'argon2';
import { prisma } from '../../db/prisma';
import { AppError } from '../../utils/appError';
import type { ClaimOwnerInput } from './ownerBootstrap.schema';

function getConfiguredBootstrapSecret(): string | null {
  const secret = process.env.OWNER_BOOTSTRAP_SECRET?.trim();
  if (!secret || secret.length < 32) {
    return null;
  }
  return secret;
}

function timingSafeSecretMatch(provided: string, expected: string): boolean {
  const providedHash = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedHash, expectedHash);
}

export async function getOwnerBootstrapStatus(): Promise<{
  ownerExists: boolean;
  claimAvailable: boolean;
}> {
  const ownerCount = await prisma.user.count({
    where: { role: 'OWNER' },
  });

  const ownerExists = ownerCount > 0;
  const claimAvailable = !ownerExists && getConfiguredBootstrapSecret() !== null;

  return {
    ownerExists,
    claimAvailable,
  };
}

export async function claimFirstPlatformOwner(
  input: ClaimOwnerInput,
  context: { ipAddress?: string; userAgent?: string }
) {
  const existingOwners = await prisma.user.count({
    where: { role: 'OWNER' },
  });

  if (existingOwners > 0) {
    await prisma.securityEvent.create({
      data: {
        eventType: 'OWNER_CLAIM_BLOCKED_ALREADY_EXISTS',
        severity: 'HIGH',
        description: `Rejected Owner claim attempt for ${input.email} because an Owner already exists.`,
        ipAddress: context.ipAddress ?? null,
      },
    });

    throw new AppError(
      409,
      'OWNER_ALREADY_EXISTS',
      'The platform Owner account has already been claimed. New accounts must register normally and await approval.'
    );
  }

  const expectedSecret = getConfiguredBootstrapSecret();
  if (!expectedSecret) {
    throw new AppError(
      503,
      'BOOTSTRAP_UNCONFIGURED',
      'OWNER_BOOTSTRAP_SECRET (minimum 32 characters) is not configured on the backend.'
    );
  }

  if (!timingSafeSecretMatch(input.bootstrapSecret, expectedSecret)) {
    await prisma.securityEvent.create({
      data: {
        eventType: 'OWNER_CLAIM_INVALID_SECRET',
        severity: 'HIGH',
        description: `Invalid bootstrap secret submitted during Owner claim attempt for ${input.email}.`,
        ipAddress: context.ipAddress ?? null,
      },
    });

    throw new AppError(
      401,
      'INVALID_BOOTSTRAP_SECRET',
      'The provided bootstrap secret is invalid.'
    );
  }

  const passwordHash = await argon2.hash(input.password, {
    type: argon2.argon2id,
  });

  return prisma.$transaction(
    async (tx) => {
      const concurrentOwners = await tx.user.count({
        where: { role: 'OWNER' },
      });

      if (concurrentOwners > 0) {
        throw new AppError(
          409,
          'OWNER_ALREADY_EXISTS',
          'Another request already claimed the platform Owner account.'
        );
      }

      const duplicateEmail = await tx.user.findUnique({
        where: { email: input.email },
      });

      if (duplicateEmail) {
        throw new AppError(
          409,
          'EMAIL_ALREADY_REGISTERED',
          'This email address is already registered.'
        );
      }

      const owner = await tx.user.create({
        data: {
          email: input.email,
          fullName: input.fullName,
          passwordHash,
          role: 'OWNER',
          isApproved: true,
          isSuspended: false,
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          isApproved: true,
          isSuspended: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: owner.id,
          action: 'OWNER_CLAIMED_FIRST_ACCOUNT',
          resourceType: 'User',
          resourceId: owner.id,
          status: 'SUCCESS',
          ipAddress: context.ipAddress ?? null,
          metadata: {
            email: owner.email,
            userAgent: context.userAgent ?? null,
          },
        },
      });

      return owner;
    },
    { isolationLevel: 'Serializable' }
  );
      }
