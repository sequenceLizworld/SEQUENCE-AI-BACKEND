export interface AIChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AIGenerationRequest {
  modelId: string;
  messages: AIChatMessage[];
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface AIGenerationResponse {
  content: string;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  finishReason?: string;
  latencyMs: number;
}

export interface AIStreamChunk {
  text: string;
  done: boolean;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface AIProviderAdapter {
  readonly slug: string;
  readonly name: string;

  /**
   * Returns true only when genuine server-side credentials exist for this provider.
   */
  isConfigured(): boolean;

  /**
   * Verifies live reachability and credential validity.
   */
  checkHealth(): Promise<{ healthy: boolean; latencyMs: number; message: string }>;

  /**
   * Synchronous text/chat generation.
   */
  generate(request: AIGenerationRequest): Promise<AIGenerationResponse>;

  /**
   * Server-Sent Events / async iterable streaming generation.
   */
  generateStream(request: AIGenerationRequest): AsyncGenerator<AIStreamChunk, void, unknown>;
}
