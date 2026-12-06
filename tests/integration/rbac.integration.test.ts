import request from 'supertest';
import { UserRole } from '@prisma/client';
import { createApp } from '../../src/app';
import { prisma } from '../../src/database/prisma';
import { hashPassword } from '../../src/utils/password';
import { resetTestDatabase } from '../setup';

const app = createApp();

describe('Role-Based Access Control & Owner Governance Integration', () => {
  let ownerToken: string;
  let memberToken: string;
  let memberId: string;

  beforeEach(async () => {
    await resetTestDatabase();

    await prisma.user.create({
      data: {
        email: 'owner@sequence-ai.local',
        passwordHash: await hashPassword('OwnerStrongPass#2026'),
        fullName: 'Platform Owner',
        role: UserRole.OWNER,
        isApproved: true,
      },
    });

    const member = await prisma.user.create({
      data: {
        email: 'member@sequence-ai.local',
        passwordHash: await hashPassword('MemberStrongPass#2026'),
        fullName: 'Approved Member',
        role: UserRole.APPROVED_USER,
        isApproved: true,
      },
    });
    memberId = member.id;

    const ownerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'owner@sequence-ai.local',
      password: 'OwnerStrongPass#2026',
    });
    ownerToken = ownerLogin.body.data.tokens.accessToken;

    const memberLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'member@sequence-ai.local',
      password: 'MemberStrongPass#2026',
    });
    memberToken = memberLogin.body.data.tokens.accessToken;
  });

  it('blocks non-OWNER users from Super Admin monitoring metrics and module toggles', async () => {
    const metricsDenied = await request(app)
      .get('/api/v1/monitoring/metrics')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(metricsDenied.status).toBe(403);

    const toggleDenied = await request(app)
      .patch('/api/v1/admin/modules/github')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ isEnabled: false });
    expect(toggleDenied.status).toBe(403);

    const metricsAllowed = await request(app)
      .get('/api/v1/monitoring/metrics')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(metricsAllowed.status).toBe(200);
    expect(metricsAllowed.body.data.backend.status).toBe('operational');
  });

  it('allows OWNER to suspend a user and immediately invalidates access', async () => {
    const suspendRes = await request(app)
      .patch(`/api/v1/admin/users/${memberId}/suspend`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ suspended: true, reason: 'Policy compliance test' });

    expect(suspendRes.status).toBe(200);

    const memberAttempt = await request(app)
      .get('/api/v1/users/profile')
      .set('Authorization', `Bearer ${memberToken}`);
    expect(memberAttempt.status).toBe(403);
  });
});
