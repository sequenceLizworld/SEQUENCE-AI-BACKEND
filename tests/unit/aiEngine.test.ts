import { AIEngineService } from '../../src/modules/ai-engine/aiEngine.service';
import { prisma } from '../../src/database/prisma';
import { resetTestDatabase } from '../setup';
import { hashPassword } from '../../src/utils/password';
import { UserRole } from '@prisma/client';

describe('AI Engine Provider & Conversation Handling', () => {
  let userId: string;

  beforeEach(async () => {
    await resetTestDatabase();
    const user = await prisma.user.create({
      data: {
        email: 'ai-tester@sequence-ai.local',
        passwordHash: await hashPassword('StrongPass#2026'),
        fullName: 'AI Tester',
        role: UserRole.APPROVED_USER,
        isApproved: true,
      },
    });
    userId = user.id;
  });

  it('reports accurate Gemini provider configuration status without leaking secrets', async () => {
    const status = await AIEngineService.getProviderStatus();
    expect(status.defaultProvider).toBe('gemini');
    expect(status.providers).toHaveLength(1);
    expect(status.providers[0].name).toBe('gemini');
    expect(JSON.stringify(status)).not.toContain('AIza');
  });

  it('fails honestly with 503 AI_PROVIDER_UNCONFIGURED when GEMINI_API_KEY is absent', async () => {
    const adapter = AIEngineService.getAdapter('gemini');
    if (!adapter.isConfigured()) {
      await expect(
        AIEngineService.sendChatMessage(userId, {
          message: 'Explain SEQUENCE AI architecture.',
        })
      ).rejects.toMatchObject({
        statusCode: 503,
        code: 'AI_PROVIDER_UNCONFIGURED',
      });
    }
  });

  it('creates and lists isolated user AI conversations', async () => {
    const conv = await prisma.aIConversation.create({
      data: {
        userId,
        title: 'Architecture Review',
      },
    });

    const list = await AIEngineService.listUserConversations(userId);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(conv.id);
  });
});
