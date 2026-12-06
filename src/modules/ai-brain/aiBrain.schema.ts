import { z } from 'zod';

export const createBrainPlanSchema = z.object({
  body: z
    .object({
      goal: z.string().min(5, 'Goal must be at least 5 characters').max(4000),
      projectId: z.string().uuid('Invalid project ID').optional(),
      autoExecuteSafeSteps: z.boolean().optional().default(false),
    })
    .strict(),
});

export const planIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid plan ID'),
  }),
});

export const approveBrainTaskSchema = z.object({
  params: z.object({
    taskId: z.string().uuid('Invalid task ID'),
  }),
  body: z
    .object({
      approved: z.boolean(),
      notes: z.string().max(1000).optional(),
    })
    .strict(),
});
