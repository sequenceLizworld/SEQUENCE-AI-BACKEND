import { z } from 'zod';

export const projectParamSchema = z.object({
  params: z.object({
    projectId: z.string().uuid('Invalid project ID'),
  }),
});

export const proposeCodeChangeSchema = z.object({
  params: z.object({
    projectId: z.string().uuid('Invalid project ID'),
  }),
  body: z
    .object({
      filePath: z.string().min(1).max(300),
      instruction: z.string().min(5, 'Modification instruction is required').max(4000),
      proposedContent: z.string().max(524288).optional(),
    })
    .strict(),
});

export const approveCodeChangeSchema = z.object({
  params: z.object({
    projectId: z.string().uuid('Invalid project ID'),
    changeId: z.string().uuid('Invalid code change ID'),
  }),
  body: z
    .object({
      approved: z.boolean(),
    })
    .strict(),
});

export const runIsolatedTestsSchema = z.object({
  params: z.object({
    projectId: z.string().uuid('Invalid project ID'),
  }),
  body: z
    .object({
      suiteName: z.string().min(2).max(120).default('syntax-and-unit-check'),
      runner: z.enum(['node-check', 'python-syntax']).default('node-check'),
      entryFile: z.string().min(1).max(250),
    })
    .strict(),
});
