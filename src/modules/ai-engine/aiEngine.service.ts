import { MessageRole } from '@prisma/client';
import { prisma } from '../../database/prisma';
import { ApiError } from '../../utils/ApiError';
import { AIProviderAdapter, AIChatMessage, AIGenerationResponse } from './adapters/base.adapter';
import { GeminiAdapter } from './adapters/gemini.adapter';
import { env } from '../../config/env';

const CONTEXT_HISTORY_LIMIT = 20;

export class AIEngineService {
  private static adapters: Map<string, AIProviderAdapter> = new Map<string, AIProviderAdapter>([
    ['gemini', new GeminiAdapter()],
  ]);

  /**
   * Registers an additional AI provider adapter at runtime without altering callers.
   */
  static registerAdapter(adapter: AIProviderAdapter): void {
    this.adapters.set(adapter.slug, adapter);
  }

  static getAdapter(slug: string): AIProviderAdapter {
    const adapter = this.adapters.get(slug);
    if (!adapter) {
      throw ApiError.serviceUnavailable(
        `No runtime adapter registered for AI provider '${slug}'.`,
        'PROVIDER_ADAPTER_MISSING'
      );
    }
    return adapter;
  }

  static async listAvailableModels() {
    const models = await prisma.aIModelConfig.findMany({
      where: {
        isEnabled: true,
        provider: { isEnabled: true },
      },
      include: {
        provider: {
          select: {
            slug: true,
            name: true,
            isConfigured: true,
          },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { displayName: 'asc' }],
    });

    return models.map((m) => {
      const adapter = this.adapters.get(m.provider.slug);
      return {
        ...m,
        operational: Boolean(adapter && adapter.isConfigured()),
      };
    });
  }

  private static async resolveModelAndProvider(requestedModelId?: string) {
    let modelConfig = requestedModelId
      ? await prisma.aIModelConfig.findUnique({
          where: { modelId: requestedModelId },
          include: { provider: true },
        })
      : await prisma.aIModelConfig.findFirst({
          where: { isDefault: true, isEnabled: true },
          include: { provider: true },
        });

    if (!modelConfig) {
      modelConfig = await prisma.aIModelConfig.findFirst({
        where: { isEnabled: true, provider: { isEnabled: true } },
        include: { provider: true },
      });
    }

    if (!modelConfig || !modelConfig.isEnabled || !modelConfig.provider.isEnabled) {
      throw ApiError.serviceUnavailable('No enabled AI model is currently available.', 'NO_ACTIVE_AI_MODEL');
    }

    const adapter = this.getAdapter(modelConfig.provider.slug);
    if (!adapter.isConfigured()) {
      throw ApiError.serviceUnavailable(
        `AI provider '${modelConfig.provider.name}' is not configured with server credentials.`,
        'AI_PROVIDER_UNCONFIGURED'
      );
    }

    return { modelConfig, provider: modelConfig.provider, adapter };
  }

  static async createConversation(
    userId: string,
    input: { title?: string; projectId?: string; modelId?: string; systemPrompt?: string }
  ) {
    if (input.projectId) {
      const project = await prisma.project.findFirst({
        where: { id: input.projectId, ownerId: userId },
      });
      if (!project) {
        throw ApiError.notFound('Project not found or access denied');
      }
    }

    let modelConfigId: string | null = null;
    if (input.modelId) {
      const model = await prisma.aIModelConfig.findUnique({ where: { modelId: input.modelId } });
      if (!model) {
        throw ApiError.badRequest(`Unknown modelId '${input.modelId}'`);
      }
      modelConfigId = model.id;
    }

    return prisma.conversation.create({
      data: {
        userId,
        projectId: input.projectId ?? null,
        modelId: modelConfigId,
        title: input.title?.trim() || 'New Conversation',
        systemPrompt: input.systemPrompt ?? null,
      },
      include: {
        model: { select: { modelId: true, displayName: true } },
      },
    });
  }

  static async listConversations(userId: string) {
    return prisma.conversation.findMany({
      where: { userId, isArchived: false },
      include: {
        model: { select: { modelId: true, displayName: true } },
        _count: { select: { messages: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  static async getConversationWithMessages(userId: string, conversationId: string) {
    const conversation = await prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      include: {
        model: { select: { modelId: true, displayName: true } },
        messages: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!conversation) {
      throw ApiError.notFound('Conversation not found');
    }

    return conversation;
  }

  static async deleteConversation(userId: string, conversationId: string) {
    const existing = await prisma.conversation.findFirst({
      where: { id: conversationId, userId },
    });

    if (!existing) {
      throw ApiError.notFound('Conversation not found');
    }

    await prisma.conversation.delete({ where: { id: conversationId } });
  }

  private static async buildPromptContext(
    userId: string,
    conversation: { id: string; projectId: string | null; systemPrompt: string | null },
    includeMemoryContext: boolean
  ): Promise<{ systemInstruction: string; history: AIChatMessage[] }> {
    const baseSystem = [
      'You are SEQUENCE AI, an enterprise-grade software engineering and reasoning assistant.',
      'Be accurate, concise, security-conscious, and transparent about tool or integration state.',
    ];

    if (conversation.systemPrompt) {
      baseSystem.push(`Conversation Instructions:\n${conversation.systemPrompt}`);
    }

    if (includeMemoryContext) {
      const relevantMemories = await prisma.memory.findMany({
        where: {
          userId,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          ...(conversation.projectId
            ? { OR: [{ projectId: conversation.projectId }, { projectId: null }] }
            : {}),
        },
        orderBy: [{ isPinned: 'desc' }, { importance: 'desc' }, { updatedAt: 'desc' }],
        take: 8,
      });

      if (relevantMemories.length > 0) {
        const memoryBlock = relevantMemories
          .map((m) => `- [${m.category}] ${m.title}: ${m.content}`)
          .join('\n');
        baseSystem.push(`Persistent User/Project Memory Context:\n${memoryBlock}`);
      }
    }

    const recentMessages = await prisma.message.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'desc' },
      take: CONTEXT_HISTORY_LIMIT,
    });

    const history: AIChatMessage[] = recentMessages.reverse().map((m) => ({
      role: m.role === MessageRole.ASSISTANT ? 'assistant' : m.role === MessageRole.SYSTEM ? 'system' : 'user',
      content: m.content,
    }));

    return {
      systemInstruction: baseSystem.join('\n\n'),
      history,
    };
  }

  /**
   * Direct inference helper for internal modules (AI Brain, SWE Engine, Self-Dev).
   */
  static async runDirectCompletion(params: {
    userId: string;
    operationType: string;
    prompt: string;
    systemInstruction?: string;
    modelId?: string;
    temperature?: number;
    maxOutputTokens?: number;
  }): Promise<AIGenerationResponse> {
    const { modelConfig, provider, adapter } = await this.resolveModelAndProvider(params.modelId);

    try {
      const result = await adapter.generate({
        modelId: modelConfig.modelId,
        messages: [{ role: 'user', content: params.prompt }],
        systemInstruction: params.systemInstruction,
        temperature: params.temperature,
        maxOutputTokens: params.maxOutputTokens,
      });

      const estimatedCostUsd =
        (result.promptTokens / 1_000_000) * modelConfig.inputCostPer1M +
        (result.completionTokens / 1_000_000) * modelConfig.outputCostPer1M;

      await prisma.aIUsageRecord.create({
        data: {
          userId: params.userId,
          providerId: provider.id,
          modelConfigId: modelConfig.id,
          operationType: params.operationType,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          totalTokens: result.totalTokens,
          estimatedCostUsd,
          latencyMs: result.latencyMs,
          success: true,
        },
      });

      return result;
    } catch (error) {
      await prisma.aIUsageRecord.create({
        data: {
          userId: params.userId,
          providerId: provider.id,
          modelConfigId: modelConfig.id,
          operationType: params.operationType,
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Unknown error',
        },
      });
      throw error;
    }
  }

  static async sendMessage(
    userId: string,
    conversationId: string,
    input: {
      content: string;
      modelId?: string;
      temperature?: number;
      maxOutputTokens?: number;
      includeMemoryContext?: boolean;
    }
  ) {
    const conversation = await prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      include: { model: true },
    });

    if (!conversation) {
      throw ApiError.notFound('Conversation not found');
    }

    // Check subscription AI credits
    const subscription = await prisma.userSubscription.findUnique({ where: { userId } });
    if (subscription && subscription.remainingAiCredits <= 0) {
      throw ApiError.forbidden('Monthly AI credit quota exhausted. Upgrade plan to continue.', 'QUOTA_EXCEEDED');
    }

    const { modelConfig, provider, adapter } = await this.resolveModelAndProvider(
      input.modelId || conversation.model?.modelId || env.GEMINI_DEFAULT_MODEL
    );

    // Persist user message
    const userMessage = await prisma.message.create({
      data: {
        conversationId,
        role: MessageRole.USER,
        content: input.content,
        tokenCount: Math.ceil(input.content.length / 4),
      },
    });

    const { systemInstruction, history } = await this.buildPromptContext(
      userId,
      conversation,
      input.includeMemoryContext ?? true
    );

    try {
      const aiResponse = await adapter.generate({
        modelId: modelConfig.modelId,
        messages: history,
        systemInstruction,
        temperature: input.temperature,
        maxOutputTokens: input.maxOutputTokens,
      });

      const assistantMessage = await prisma.message.create({
        data: {
          conversationId,
          role: MessageRole.ASSISTANT,
          content: aiResponse.content,
          tokenCount: aiResponse.completionTokens,
          metadata: {
            modelId: aiResponse.modelId,
            latencyMs: aiResponse.latencyMs,
            finishReason: aiResponse.finishReason ?? null,
          },
        },
      });

      // Auto-title conversation on first exchange
      if (conversation.title === 'New Conversation') {
        const autoTitle = input.content.slice(0, 60).trim() + (input.content.length > 60 ? '...' : '');
        await prisma.conversation.update({
          where: { id: conversationId },
          data: { title: autoTitle },
        });
      } else {
        await prisma.conversation.update({
          where: { id: conversationId },
          data: { updatedAt: new Date() },
        });
      }

      const estimatedCostUsd =
        (aiResponse.promptTokens / 1_000_000) * modelConfig.inputCostPer1M +
        (aiResponse.completionTokens / 1_000_000) * modelConfig.outputCostPer1M;

      await prisma.aIUsageRecord.create({
        data: {
          userId,
          providerId: provider.id,
          modelConfigId: modelConfig.id,
          conversationId,
          operationType: 'CHAT',
          promptTokens: aiResponse.promptTokens,
          completionTokens: aiResponse.completionTokens,
          totalTokens: aiResponse.totalTokens,
          estimatedCostUsd,
          latencyMs: aiResponse.latencyMs,
          success: true,
        },
      });

      if (subscription) {
        const creditsConsumed = Math.max(1, Math.ceil(aiResponse.totalTokens / 100));
        await prisma.userSubscription.update({
          where: { userId },
          data: {
            remainingAiCredits: Math.max(0, subscription.remainingAiCredits - creditsConsumed),
          },
        });
      }

      return {
        userMessage,
        assistantMessage,
        usage: {
          modelId: aiResponse.modelId,
          promptTokens: aiResponse.promptTokens,
          completionTokens: aiResponse.completionTokens,
          totalTokens: aiResponse.totalTokens,
          latencyMs: aiResponse.latencyMs,
        },
      };
    } catch (error) {
      await prisma.aIUsageRecord.create({
        data: {
          userId,
          providerId: provider.id,
          modelConfigId: modelConfig.id,
          conversationId,
          operationType: 'CHAT',
          success: false,
          errorMessage: error instanceof Error ? error.message : 'Generation error',
        },
      });
      throw error;
    }
  }

  static async *streamMessage(
    userId: string,
    conversationId: string,
    input: {
      content: string;
      modelId?: string;
      temperature?: number;
      maxOutputTokens?: number;
      includeMemoryContext?: boolean;
    }
  ) {
    const conversation = await prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      include: { model: true },
    });

    if (!conversation) {
      throw ApiError.notFound('Conversation not found');
    }

    const { modelConfig, provider, adapter } = await this.resolveModelAndProvider(
      input.modelId || conversation.model?.modelId || env.GEMINI_DEFAULT_MODEL
    );

    const userMessage = await prisma.message.create({
      data: {
        conversationId,
        role: MessageRole.USER,
        content: input.content,
        tokenCount: Math.ceil(input.content.length / 4),
      },
    });

    yield { type: 'user_message', data: userMessage };

    const { systemInstruction, history } = await this.buildPromptContext(
      userId,
      conversation,
      input.includeMemoryContext ?? true
    );

    const startTime = Date.now();
    let fullText = '';
    let finalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

    for await (const chunk of adapter.generateStream({
      modelId: modelConfig.modelId,
      messages: history,
      systemInstruction,
      temperature: input.temperature,
      maxOutputTokens: input.maxOutputTokens,
    })) {
      if (chunk.text) {
        fullText += chunk.text;
        yield { type: 'delta', text: chunk.text };
      }
      if (chunk.done && chunk.usage) {
        finalUsage = chunk.usage;
      }
    }

    const latencyMs = Date.now() - startTime;
    const assistantMessage = await prisma.message.create({
      data: {
        conversationId,
        role: MessageRole.ASSISTANT,
        content: fullText,
        tokenCount: finalUsage.completionTokens || Math.ceil(fullText.length / 4),
        metadata: { modelId: modelConfig.modelId, latencyMs, streamed: true },
      },
    });

    await prisma.aIUsageRecord.create({
      data: {
        userId,
        providerId: provider.id,
        modelConfigId: modelConfig.id,
        conversationId,
        operationType: 'CHAT_STREAM',
        promptTokens: finalUsage.promptTokens,
        completionTokens: finalUsage.completionTokens,
        totalTokens: finalUsage.totalTokens,
        latencyMs,
        success: true,
      },
    });

    yield { type: 'done', data: assistantMessage, usage: finalUsage };
  }
      }
