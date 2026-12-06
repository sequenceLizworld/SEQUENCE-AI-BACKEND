/**
 * One-Time Owner Super Admin Bootstrap Script
 * Usage:
 *   BOOTSTRAP_OWNER_EMAIL="owner@domain.com" BOOTSTRAP_OWNER_PASSWORD="StrongPassword123!" npm run bootstrap:owner
 *
 * Security Guarantees:
 * - Never hardcodes credentials.
 * - Refuses to overwrite an existing OWNER account unless explicitly confirmed.
 * - Records an immutable AuditLog entry.
 */
import dotenv from 'dotenv';
dotenv.config();

import { PrismaClient, UserRole, AccountStatus } from '@prisma/client';
import argon2 from 'argon2';

const prisma = new PrismaClient();

async function bootstrapOwner() {
  const email = process.env.BOOTSTRAP_OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_OWNER_PASSWORD;
  const fullName = process.env.BOOTSTRAP_OWNER_NAME?.trim() || 'Platform Owner';

  if (!email || !password) {
    console.error('ERROR: BOOTSTRAP_OWNER_EMAIL and BOOTSTRAP_OWNER_PASSWORD must be set in environment.');
    process.exit(1);
  }

  if (password.length < 12) {
    console.error('ERROR: BOOTSTRAP_OWNER_PASSWORD must be at least 12 characters long.');
    process.exit(1);
  }

  const existingOwner = await prisma.user.findFirst({
    where: { role: UserRole.OWNER },
  });

  if (existingOwner) {
    console.error(`ABORTED: An OWNER account already exists (${existingOwner.email}).`);
    console.error('For security reasons, multiple owners cannot be bootstrapped via CLI.');
    process.exit(1);
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });

  const freePlan = await prisma.subscriptionPlan.findUnique({ where: { code: 'ENTERPRISE' } });

  const owner = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      fullName,
      role: UserRole.OWNER,
      status: AccountStatus.ACTIVE,
      emailVerified: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
    },
    create: {
      email,
      passwordHash,
      fullName,
      role: UserRole.OWNER,
      status: AccountStatus.ACTIVE,
      emailVerified: true,
    },
  });

  if (freePlan) {
    const nextMonth = new Date();
    nextMonth.setMonth(nextMonth.getMonth() + 1);

    await prisma.userSubscription.upsert({
      where: { userId: owner.id },
      update: { planId: freePlan.id, status: 'ACTIVE', remainingAiCredits: freePlan.monthlyAiCredits },
      create: {
        userId: owner.id,
        planId: freePlan.id,
        status: 'ACTIVE',
        remainingAiCredits: freePlan.monthlyAiCredits,
        currentPeriodEnd: nextMonth,
      },
    });
  }

  await prisma.auditLog.create({
    data: {
      actorId: owner.id,
      action: 'OWNER_BOOTSTRAPPED',
      resourceType: 'User',
      resourceId: owner.id,
      details: { email: owner.email, method: 'CLI_BOOTSTRAP' },
    },
  });

  console.log(`SUCCESS: Owner account provisioned for ${owner.email} (ID: ${owner.id}).`);
  console.log('IMPORTANT: Unset BOOTSTRAP_OWNER_PASSWORD from your environment immediately.');
}

bootstrapOwner()
  .catch((err) => {
    console.error('Bootstrap failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
