import { GoogleGenAI } from '@google/genai';
import {
  AIProviderAdapter,
  AIGenerationRequest,
  AIGenerationResponse,
  AIStreamChunk,
} from './base.adapter';
import { env } from '../../../config/env';
import { ApiError } from '../../../utils/ApiError';
import { logger } from '../../../utils/logger';

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2;

export class GeminiAdapter implements AIProviderAdapter {
  public readonly slug = 'gemini';
  public readonly name = 'Google Gemini';
  private client: GoogleGenAI | null = null;

  constructor() {
    if (env.isGeminiConfigured) {
      this.client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    }
  }

  public isConfigured(): boolean {
    return Boolean(this.client && env.isGeminiConfigured);
  }

  private getClient(): GoogleGenAI {
    if (!this.client || !env.isGeminiConfigured) {
      throw ApiError.serviceUnavailable(
        'Google Gemini provider is not configured on the server. Set GEMINI_API_KEY in environment variables.',
        'GEMINI_NOT_CONFIGURED'
      );
    }
    return this.client;
  }

  private buildContents(request: AIGenerationRequest) {
    return request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
  }

  private buildSystemInstruction(request: AIGenerationRequest): string | undefined {
    const systemMsgs = request.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content.trim())
      .filter(Boolean);

    if (request.systemInstruction) {
      systemMsgs.unshift(request.systemInstruction.trim());
    }

    return systemMsgs.length > 0 ? systemMsgs.join('\n\n') : undefined;
  }

  public async checkHealth(): Promise<{ healthy: boolean; latencyMs: number; message: string }> {
    if (!this.isConfigured()) {
      return {
        healthy: false,
        latencyMs: 0,
        message: 'GEMINI_API_KEY is not configured in server environment.',
      };
    }

    const start = Date.now();
    try {
      const ai = this.getClient();
      const response = await ai.models.generateContent({
        model: env.GEMINI_DEFAULT_MODEL,
        contents: 'Reply with OK',
        config: { maxOutputTokens: 8, temperature: 0 },
      });

      return {
        healthy: Boolean(response.text),
        latencyMs: Date.now() - start,
        message: 'Gemini API reachable and authenticated.',
      };
    } catch (error) {
      return {
        healthy: false,
        latencyMs: Date.now() - start,
        message: error instanceof Error ? error.message : 'Gemini health check failed',
      };
    }
  }

  public async generate(request: AIGenerationRequest): Promise<AIGenerationResponse> {
    const ai = this.getClient();
    const contents = this.buildContents(request);
    const systemInstruction = this.buildSystemInstruction(request);
    const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    let lastError: unknown;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const startTime = Date.now();
      try {
        const apiPromise = ai.models.generateContent({
          model: request.modelId || env.GEMINI_DEFAULT_MODEL,
          contents,
          config: {
            ...(systemInstruction ? { systemInstruction } : {}),
            temperature: request.temperature ?? 0.4,
            maxOutputTokens: request.maxOutputTokens ?? 4096,
          },
        });

        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error(`Gemini request timed out after ${timeoutMs}ms`)), timeoutMs);
        });

        const response = await Promise.race([apiPromise, timeoutPromise]);
        const latencyMs = Date.now() - startTime;

        const text = response.text ?? '';
        const usageMeta = response.usageMetadata;
        const promptTokens = usageMeta?.promptTokenCount ?? Math.ceil(JSON.stringify(contents).length / 4);
        const completionTokens = usageMeta?.candidatesTokenCount ?? Math.ceil(text.length / 4);
        const totalTokens = usageMeta?.totalTokenCount ?? promptTokens + completionTokens;

        return {
          content: text,
          modelId: request.modelId || env.GEMINI_DEFAULT_MODEL,
          promptTokens,
          completionTokens,
          totalTokens,
          finishReason: response.candidates?.[0]?.finishReason,
          latencyMs,
        };
      } catch (error) {
        lastError = error;
        logger.warn({ attempt, err: error, modelId: request.modelId }, 'Gemini generation attempt failed');
        if (attempt < MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
        }
      }
    }

    throw ApiError.serviceUnavailable(
      `AI generation failed after retries: ${lastError instanceof Error ? lastError.message : 'Unknown provider error'}`,
      'AI_PROVIDER_ERROR'
    );
  }

  public async *generateStream(request: AIGenerationRequest): AsyncGenerator<AIStreamChunk, void, unknown> {
    const ai = this.getClient();
    const contents = this.buildContents(request);
    const systemInstruction = this.buildSystemInstruction(request);

    try {
      const stream = await ai.models.generateContentStream({
        model: request.modelId || env.GEMINI_DEFAULT_MODEL,
        contents,
        config: {
          ...(systemInstruction ? { systemInstruction } : {}),
          temperature: request.temperature ?? 0.4,
          maxOutputTokens: request.maxOutputTokens ?? 4096,
        },
      });

      let promptTokens = 0;
      let completionTokens = 0;
      let totalTokens = 0;

      for await (const chunk of stream) {
        if (chunk.usageMetadata) {
          promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
          completionTokens = chunk.usageMetadata.candidatesTokenCount ?? completionTokens;
          totalTokens = chunk.usageMetadata.totalTokenCount ?? totalTokens;
        }

        const text = chunk.text ?? '';
        if (text) {
          yield { text, done: false };
        }
      }

      yield {
        text: '',
        done: true,
        usage: { promptTokens, completionTokens, totalTokens },
      };
    } catch (error) {
      throw ApiError.serviceUnavailable(
        `AI streaming failed: ${error instanceof Error ? error.message : 'Unknown streaming error'}`,
        'AI_STREAM_ERROR'
      );
    }
  }
  }
