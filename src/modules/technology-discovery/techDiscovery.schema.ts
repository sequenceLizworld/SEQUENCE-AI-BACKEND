import { z } from 'zod';

export const listTechCatalogQuerySchema = z.object({
  query: z.object({
    category: z.string().max(60).optional(),
    search: z.string().max(120).optional(),
    commercialOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    apiAvailable: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  }),
});

export const techEntryIdParamSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid technology catalog entry ID'),
  }),
});

export const createTechEntrySchema = z.object({
  body: z
    .object({
      name: z.string().min(2).max(150).trim(),
      category: z.string().min(2).max(60).trim(),
      description: z.string().min(10).max(4000),
      officialWebsite: z.string().url('Official website must be a valid URL').max(500),
      sourceRepository: z.string().url().max(500).optional(),
      license: z.string().min(2).max(120),
      // Nullable boolean: null means license/commercial terms have NOT yet been verified
      commercialUseAllowed: z.boolean().nullable().default(null),
      licenseNotes: z.string().max(2000).optional(),
      apiAvailable: z.boolean().default(false),
      pricingSummary: z.string().min(2).max(1000),
      hardwareRequirements: z.string().max(1000).optional(),
      compatibility: z.array(z.string().min(1).max(60)).max(25).optional().default([]),
      securityConsiderations: z.string().max(2000).optional(),
      integrationNotes: z.string().max(2000).optional(),
    })
    .strict(),
});

export const updateTechEntrySchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid technology catalog entry ID'),
  }),
  body: z
    .object({
      category: z.string().min(2).max(60).trim().optional(),
      description: z.string().min(10).max(4000).optional(),
      officialWebsite: z.string().url().max(500).optional(),
      sourceRepository: z.string().url().max(500).nullable().optional(),
      license: z.string().min(2).max(120).optional(),
      commercialUseAllowed: z.boolean().nullable().optional(),
      licenseNotes: z.string().max(2000).nullable().optional(),
      apiAvailable: z.boolean().optional(),
      pricingSummary: z.string().min(2).max(1000).optional(),
      hardwareRequirements: z.string().max(1000).nullable().optional(),
      compatibility: z.array(z.string().min(1).max(60)).max(25).optional(),
      securityConsiderations: z.string().max(2000).nullable().optional(),
      integrationNotes: z.string().max(2000).nullable().optional(),
    })
    .strict(),
});

export const compareTechEntriesSchema = z.object({
  body: z
    .object({
      ids: z.array(z.string().uuid()).min(2, 'Provide at least 2 entry IDs to compare').max(6),
    })
    .strict(),
});
