import request from 'supertest';
import { UserRole } from '@prisma/client';
import { createApp } from '../../src/app';
import { prisma } from '../../src/database/prisma';
import { hashPassword } from '../../src/utils/password';
import { encryptSecret } from '../../src/utils/crypto';
import { resetTestDatabase } from '../setup';

const app = createApp();

describe('GitHub Token Security & Controlled Self-Development Governance', () => {
  let ownerToken: string;
  let ownerId: string;
  let memberToken: string;

  beforeEach(async () => {
    await resetTestDatabase();

    const owner = await prisma.user.create({
      data: {
        email: 'owner-gov@sequence-ai.local',
        passwordHash: await hashPassword('OwnerGovPass#2026'),
        fullName: 'Governance Owner',
        role: UserRole.OWNER,
        isApproved: true,
      },
    });
    ownerId = owner.id;

    await prisma.user.create({
      data: {
        email: 'member-gov@sequence-ai.local',
        passwordHash: await hashPassword('MemberGovPass#2026'),
        fullName: 'Governance Member',
        role: UserRole.APPROVED_USER,
        isApproved: true,
      },
    });

    const ownerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'owner-gov@sequence-ai.local',
      password: 'OwnerGovPass#2026',
    });
    ownerToken = ownerLogin.body.data.tokens.accessToken;

    const memberLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'member-gov@sequence-ai.local',
      password: 'MemberGovPass#2026',
    });
    memberToken = memberLogin.body.data.tokens.accessToken;
  });

  it('never exposes encrypted or raw GitHub tokens in connection listing responses', async () => {
    const conn = await prisma.gitHubConnection.create({
      data: {
        userId: ownerId,
        githubUserId: '998877',
        githubUsername: 'sequence-owner',
        encryptedToken: encryptSecret('ghp_SuperSecretTokenNeverExposed12345'),
        scopes: ['repo', 'read:user'],
      },
    });

    const res = await request(app)
      .get('/api/v1/github/connections')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe(conn.id);
    expect(res.body.data[0].encryptedToken).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('ghp_SuperSecretTokenNeverExposed12345');
  });

  it('enforces OWNER approval before applying self-development proposals and blocks protected core files', async () => {
    // Non-owner cannot inspect/propose self-development
    const memberDenied = await request(app)
      .post('/api/v1/self-dev/inspect')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        title: 'Unauthorized attempt',
        rationale: 'Testing RBAC enforcement on self-development',
        targetFiles: ['src/utils/logger.ts'],
      });
    expect(memberDenied.status).toBe(403);

    // Owner cannot modify protected auth middleware via runtime self-dev
    const protectedBlocked = await request(app)
      .post('/api/v1/self-dev/inspect')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Attempt protected file edit',
        rationale: 'Should be blocked by protected core file list',
        targetFiles: ['src/middleware/auth.middleware.ts'],
        proposedModifications: [
          {
            filePath: 'src/middleware/auth.middleware.ts',
            proposedContent: '// malicious override',
          },
        ],
      });
    expect(protectedBlocked.status).toBe(403);

    // Owner creates valid proposal on a temporary docs file
    const inspectRes = await request(app)
      .post('/api/v1/self-dev/inspect')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'Add automated self-dev test note',
        rationale: 'Verify proposal approval, apply, and rollback lifecycle safely',
        targetFiles: ['docs/SELF_DEV_TEST_ARTIFACT.md'],
        proposedModifications: [
          {
            filePath: 'docs/SELF_DEV_TEST_ARTIFACT.md',
            proposedContent: '# Verified Self-Development Proposal Artifact\n',
          },
        ],
        runSandboxVerification: true,
      });

    expect(inspectRes.status).toBe(201);
    const proposalId = inspectRes.body.data.id;
    expect(inspectRes.body.data.status).toBe('AWAITING_OWNER_APPROVAL');

    // Applying before approval must fail
    const prematureApply = await request(app)
      .post(`/api/v1/self-dev/proposals/${proposalId}/apply`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ confirmOwnerExecution: true });
    expect(prematureApply.status).toBe(403);

    // Owner approves proposal
    const approveRes = await request(app)
      .post(`/api/v1/self-dev/proposals/${proposalId}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reviewNotes: 'Approved during integration test' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('APPROVED');

    // Owner applies proposal
    const applyRes = await request(app)
      .post(`/api/v1/self-dev/proposals/${proposalId}/apply`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ confirmOwnerExecution: true });
    expect(applyRes.status).toBe(200);
    expect(applyRes.body.data.status).toBe('APPLIED');

    // Owner rolls back proposal cleanly
    const rollbackRes = await request(app)
      .post(`/api/v1/self-dev/proposals/${proposalId}/rollback`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(rollbackRes.status).toBe(200);
    expect(rollbackRes.body.data.status).toBe('ROLLED_BACK');
  });
});
