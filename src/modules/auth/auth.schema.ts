import { z } from 'zod';

// Strictly forbid any "role" field in public registration
export const registerSchema = z.object({
  body: z
    .object({
      email: z.string().email('Valid email address is required').max(255).transform((v) => v.trim().toLowerCase()),
      password: z.string().min(10, 'Password must be at least 10 characters').max(128),
      fullName: z.string().min(2, 'Full name must be at least 2 characters').max(120).trim(),
    })
    .strict(),
});

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Valid email address is required').transform((v) => v.trim().toLowerCase()),
    password: z.string().min(1, 'Password is required').max(128),
  }),
});

export const refreshTokenSchema = z.object({
  body: z.object({
    refreshToken: z.string().min(10, 'Refresh token is required'),
  }),
});

export const logoutSchema = z.object({
  body: z
    .object({
      refreshToken: z.string().optional(),
      allSessions: z.boolean().optional().default(false),
    })
    .optional(),
});

export const verifyEmailSchema = z.object({
  body: z.object({
    token: z.string().min(16, 'Verification token is required'),
  }),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().email('Valid email address is required').transform((v) => v.trim().toLowerCase()),
  }),
});

export const resetPasswordSchema = z.object({
  body: z.object({
    token: z.string().min(16, 'Reset token is required'),
    newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128),
  }),
});

export const revokeSessionSchema = z.object({
  params: z.object({
    sessionId: z.string().uuid('Invalid session ID'),
  }),
});
