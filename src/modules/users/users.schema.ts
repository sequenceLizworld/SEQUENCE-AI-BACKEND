import { z } from 'zod';

export const updateProfileSchema = z.object({
  body: z
    .object({
      fullName: z.string().min(2).max(120).trim().optional(),
      avatarUrl: z.string().url('Invalid avatar URL').max(500).nullable().optional(),
    })
    .strict(),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128),
  }),
});
