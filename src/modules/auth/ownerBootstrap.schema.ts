import { z } from 'zod';

export const claimOwnerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(120, 'Full name cannot exceed 120 characters'),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address')
    .max(255)
    .toLowerCase(),
  password: z
    .string()
    .min(12, 'Owner password must be at least 12 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character'),
  bootstrapSecret: z
    .string()
    .min(16, 'Bootstrap secret is required')
    .max(512),
});

export type ClaimOwnerInput = z.infer<typeof claimOwnerSchema>;
