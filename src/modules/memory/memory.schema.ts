import { z } from 'zod';
import { MemoryCategory } from '@prisma/client';

export const createMemorySchema = z.object({
  body: z
    .object({
      category: z.nativeEnum(MemoryCategory),
      title: z.string().min(2).max(200).trim(),
      content: z.string().min(1).max(16000),
      projectId: z.string().uuid().optional(),
      tags: z.array(z.string().min(1).max(40)).max(20).optional().default([]),
      importance: z.number().int().min(1).max(10).optional().default(5),
      isPinned: z.boolean().optional().default(false),
      retentionDays: z.number().int().min(1).max(3650).optional(),
      metadata: z.record(z.unknown()).optional(),
    })
    .strict(),
});

export const listMemoriesQuerySchema = z.object({
  query: z.object({
    category: z.nativeEnum(MemoryCategory).optional(),
    projectId: z.string().uuid().optional(),
    pinnedOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  }),
});

export const searchMemoriesQuerySchema = z.object({
  query: z.object({
    q: z.string().min(1, 'Search query q is required').max(200),
    category: z.nativeEnum(MemoryCategory).optional(),
    projectId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
});

export const updateMemorySchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid memory ID'),
  }),
  body: z
    .object({
      title: z.string().min(2).max(200).trim().optional(),
      content: z.string().min(1).max(16000).optional(),
      tags: z.array(z.string().min(1).max(40)).max(20).optional(),
      importance: z.number().int().min(1).max(10).optional(),
      isPinned: z.boolean().optional(),
      retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
    })
    .strict(),
});

export const memoryIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid memory ID'),
  }),
});
