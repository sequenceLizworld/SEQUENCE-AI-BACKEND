import { z } from 'zod';

export const createConversationSchema = z.object({
  body: z
    .object({
      title: z.string().min(1).max(200).optional(),
      projectId: z.string().uuid().optional(),
      modelId: z.string().min(2).max(120).optional(),
      systemPrompt: z.string().max(8000).optional(),
    })
    .strict(),
});

export const conversationIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid conversation ID'),
  }),
});

export const sendMessageSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid conversation ID'),
  }),
  body: z
    .object({
      content: z.string().min(1, 'Message content cannot be empty').max(32000),
      modelId: z.string().min(2).max(120).optional(),
      temperature: z.number().min(0).max(2).optional(),
      maxOutputTokens: z.number().int().min(1).max(32768).optional(),
      includeMemoryContext: z.boolean().optional().default(true),
    })
    .strict(),
});
