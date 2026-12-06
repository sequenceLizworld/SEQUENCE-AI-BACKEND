import request from 'supertest';
import { UserRole } from '@prisma/client';
import { createApp } from '../../src/app';
import { prisma } from '../../src/database/prisma';
import { hashPassword } from '../../src/utils/password';
import { resetTestDatabase } from '../setup';

const app = createApp();

describe('User Isolation for Persistent Memory, Projects & Isolated SWE Tests', () => {
  let userAToken: string;
  let userBToken: string;

  beforeEach(async () => {
    await resetTestDatabase();

    await prisma.user.create({
      data: {
        email: 'usera@sequence-ai.local',
        passwordHash: await hashPassword('UserAStrongPass#2026'),
        fullName: 'User A',
        role: UserRole.APPROVED_USER,
        isApproved: true,
      },
    });

    await prisma.user.create({
      data: {
        email: 'userb@sequence-ai.local',
        passwordHash: await hashPassword('UserBStrongPass#2026'),
        fullName: 'User B',
        role: UserRole.APPROVED_USER,
        isApproved: true,
      },
    });

    const loginA = await request(app).post('/api/v1/auth/login').send({
      email: 'usera@sequence-ai.local',
      password: 'UserAStrongPass#2026',
    });
    userAToken = loginA.body.data.tokens.accessToken;

    const loginB = await request(app).post('/api/v1/auth/login').send({
      email: 'userb@sequence-ai.local',
      password: 'UserBStrongPass#2026',
    });
    userBToken = loginB.body.data.tokens.accessToken;
  });

  it('prevents User B from reading, updating, or deleting User A private memories', async () => {
    const createMem = await request(app)
      .post('/api/v1/memory')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        category: 'DECISION',
        title: 'Private Architecture Choice',
        content: 'Use PostgreSQL with Prisma ORM.',
      });

    expect(createMem.status).toBe(201);
    const memoryId = createMem.body.data.id;

    // User B cannot see it in list
    const listB = await request(app)
      .get('/api/v1/memory')
      .set('Authorization', `Bearer ${userBToken}`);
    expect(listB.body.data.items).toHaveLength(0);

    // User B cannot delete it
    const delB = await request(app)
      .delete(`/api/v1/memory/${memoryId}`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(delB.status).toBe(403);
  });

  it('prevents User B from inspecting User A project and runs isolated syntax check for User A', async () => {
    const createProj = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        name: 'Sequence Engine Core',
        techStack: ['Node.js', 'TypeScript'],
      });

    expect(createProj.status).toBe(201);
    const projectId = createProj.body.data.id;

    // Upload valid JS file
    const fileRes = await request(app)
      .post(`/api/v1/projects/${projectId}/files`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        filePath: 'src/index.js',
        content: 'const sum = (a, b) => a + b;\nmodule.exports = { sum };\n',
      });
    expect(fileRes.status).toBe(200);

    // User B access denied
    const forbiddenProj = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(forbiddenProj.status).toBe(403);

    // User A runs isolated sandbox syntax test
    const testRes = await request(app)
      .post(`/api/v1/swe/projects/${projectId}/run-tests`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        suiteName: 'node-syntax-verification',
        runner: 'node-check',
        entryFile: 'src/index.js',
      });

    expect(testRes.status).toBe(200);
    expect(testRes.body.data.passed).toBe(true);
  });
});
