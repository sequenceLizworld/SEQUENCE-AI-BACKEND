import { prisma } from '../src/database/prisma';

/**
 * Safeguard: refuse to execute automated test cleanup against a database
 * whose URL does not clearly target a test environment.
 */
beforeAll(async () => {
  const dbUrl = process.env.DATABASE_URL || '';
  if (process.env.NODE_ENV !== 'test' || !dbUrl.toLowerCase().includes('test')) {
    throw new Error(
      `Refusing to run destructive test suite: NODE_ENV must be "test" and DATABASE_URL must target a dedicated test database (received NODE_ENV="${process.env.NODE_ENV}", DATABASE_URL="${dbUrl}").`
    );
  }
  await prisma.$connect();
});

export async function resetTestDatabase(): Promise<void> {
  await prisma.auditLog.deleteMany();
  await prisma.securityEvent.deleteMany();
  await prisma.backgroundJob.deleteMany();
  await prisma.selfDevProposal.deleteMany();
  await prisma.paymentRecord.deleteMany();
  await prisma.userSubscription.deleteMany();
  await prisma.subscriptionPlan.deleteMany();
  await prisma.techCatalogEntry.deleteMany();
  await prisma.repositoryRecord.deleteMany();
  await prisma.gitHubConnection.deleteMany();
  await prisma.testResult.deleteMany();
  await prisma.codeChangeRecord.deleteMany();
  await prisma.developmentTask.deleteMany();
  await prisma.projectFile.deleteMany();
  await prisma.project.deleteMany();
  await prisma.brainTask.deleteMany();
  await prisma.brainPlan.deleteMany();
  await prisma.memory.deleteMany();
  await prisma.aIUsageRecord.deleteMany();
  await prisma.aIMessage.deleteMany();
  await prisma.aIConversation.deleteMany();
  await prisma.systemSetting.deleteMany();
  await prisma.moduleToggle.deleteMany();
  await prisma.session.deleteMany();
  await prisma.user.deleteMany();
}

afterAll(async () => {
  await prisma.$disconnect();
});
