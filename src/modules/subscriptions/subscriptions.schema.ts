import { z } from 'zod';

export const createCheckoutSchema = z.object({
  body: z
    .object({
      planCode: z.string().min(2).max(40).toUpperCase(),
      successUrl: z.string().url().max(500),
      cancelUrl: z.string().url().max(500),
    })
    .strict(),
});

export const cancelSubscriptionSchema = z.object({
  body: z
    .object({
      reason: z.string().max(500).optional(),
    })
    .strict()
    .optional(),
});

export const createPlanAdminSchema = z.object({
  body: z
    .object({
      code: z.string().min(2).max(40).toUpperCase(),
      name: z.string().min(2).max(100),
      description: z.string().min(5).max(1000),
      monthlyPriceUsd: z.number().min(0),
      monthlyAiCredits: z.number().int().min(0),
      maxProjects: z.number().int().min(1),
      allowSelfDev: z.boolean().default(false),
      stripePriceId: z.string().max(120).optional(),
    })
    .strict(),
});
