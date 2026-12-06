import { z } from 'zod';
import { UserRole, AccountStatus } from '@prisma/client';

// Owner role cannot be granted via HTTP API; only ADMIN, APPROVED_USER, STANDARD_USER
const assignableRoles = [UserRole.ADMIN, UserRole.APPROVED_USER, UserRole.STANDARD_USER] as const;

export const listUsersQuerySchema = z.object({
  query: z.object({
    role: z.nativeEnum(UserRole).optional(),
    status: z.nativeEnum(AccountStatus).optional(),
    search: z.string().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  }),
});

export const updateUserRoleSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid user ID'),
  }),
  body: z
    .object({
      role: z.enum(assignableRoles, {
        errorMap: () => ({
          message: 'Role must be ADMIN, APPROVED_USER, or STANDARD_USER. OWNER cannot be assigned via API.',
        }),
      }),
    })
    .strict(),
});

export const updateUserStatusSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid user ID'),
  }),
  body: z
    .object({
      status: z.nativeEnum(AccountStatus),
      reason: z.string().max(500).optional(),
    })
    .strict(),
});

export const createProviderSchema = z.object({
  body: z
    .object({
      slug: z
        .string()
        .min(2)
        .max(50)
        .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
      name: z.string().min(2).max(100),
      isEnabled: z.boolean().default(false),
      baseUrl: z.string().url().optional(),
      metadata: z.record(z.unknown()).optional(),
    })
    .strict(),
});

export const updateProviderSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid provider ID'),
  }),
  body: z
    .object({
      name: z.string().min(2).max(100).optional(),
      isEnabled: z.boolean().optional(),
      baseUrl: z.string().url().nullable().optional(),
      metadata: z.record(z.unknown()).optional(),
    })
    .strict(),
});

export const createModelSchema = z.object({
  body: z
    .object({
      providerId: z.string().uuid('Invalid provider ID'),
      modelId: z.string().min(2).max(120),
      displayName: z.string().min(2).max(120),
      isDefault: z.boolean().default(false),
      isEnabled: z.boolean().default(true),
      supportsStreaming: z.boolean().default(true),
      supportsTools: z.boolean().default(true),
      maxContextTokens: z.number().int().positive().default(128000),
      maxOutputTokens: z.number().int().positive().default(8192),
      inputCostPer1M: z.number().min(0).default(0),
      outputCostPer1M: z.number().min(0).default(0),
    })
    .strict(),
});

export const toggleModuleSchema = z.object({
  params: z.object({
    key: z.string().min(2).max(80),
  }),
  body: z
    .object({
      isEnabled: z.boolean(),
      config: z.record(z.unknown()).optional(),
    })
    .strict(),
});

export const resolveSecurityEventSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid security event ID'),
  }),
});

export const paginationQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  }),
});
