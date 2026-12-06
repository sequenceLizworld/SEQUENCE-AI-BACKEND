import request from 'supertest';
import { createApp } from '../../src/app';
import { prisma } from '../../src/database/prisma';
import { resetTestDatabase } from '../setup';

const app = createApp();

describe('Authentication & Session Lifecycle Integration', () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it('registers a user in pending state, prevents login until approved, and supports login/refresh/logout once approved', async () => {
    const registerRes = await request(app).post('/api/v1/auth/register').send({
      email: 'developer@sequence-ai.local',
      password: 'ValidStrongPass#2026',
      fullName: 'Lead Developer',
    });

    expect(registerRes.status).toBe(201);
    expect(registerRes.body.data.isApproved).toBe(false);

    // Unapproved user login must be blocked
    const blockedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'developer@sequence-ai.local',
      password: 'ValidStrongPass#2026',
    });
    expect(blockedLogin.status).toBe(403);

    // Approve user directly in test DB
    await prisma.user.update({
      where: { email: 'developer@sequence-ai.local' },
      data: { isApproved: true },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'developer@sequence-ai.local',
      password: 'ValidStrongPass#2026',
    });

    expect(loginRes.status).toBe(200);
    const { accessToken, refreshToken } = loginRes.body.data.tokens;
    expect(accessToken).toBeDefined();
    expect(refreshToken).toBeDefined();

    // Authenticated /me check
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.email).toBe('developer@sequence-ai.local');

    // Token refresh rotation
    const refreshRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.tokens.accessToken).toBeDefined();
    expect(refreshRes.body.data.tokens.refreshToken).not.toBe(refreshToken);

    // Reusing rotated refresh token must fail
    const replayRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
    expect(replayRes.status).toBe(401);

    // Logout revokes active session
    const newAccessToken = refreshRes.body.data.tokens.accessToken;
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${newAccessToken}`);
    expect(logoutRes.status).toBe(200);

    const postLogoutMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${newAccessToken}`);
    expect(postLogoutMe.status).toBe(401);
  });
});
