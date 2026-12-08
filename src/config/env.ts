import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  API_PREFIX: z.string().min(1).default('/api/v1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be a 64-character hex string (32 bytes)'),

  OWNER_BOOTSTRAP_SECRET: z
    .string()
    .min(32, 'OWNER_BOOTSTRAP_SECRET must be at least 32 characters when set')
    .optional()
    .default(''),

  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3000'),

  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_DEFAULT_MODEL: z.string().default('gemini-2.5-flash'),

  GITHUB_CLIENT_ID: z.string().optional().default(''),
  GITHUB_CLIENT_SECRET: z.string().optional().default(''),
  GITHUB_CALLBACK_URL: z.string().optional().default('http://localhost:4000/api/v1/github/oauth/callback'),

  STRIPE_SECRET_KEY: z.string().optional().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(''),

  SANDBOX_ROOT_DIR: z.string().default('/tmp/sequence-ai-sandbox'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment configuration:', JSON.stringify(parsed.error.format(), null, 2));
  process.exit(1);
}

export const env = {
  ...parsed.data,
  corsOriginsList: parsed.data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  isProduction: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
  isOwnerBootstrapConfigured: parsed.data.OWNER_BOOTSTRAP_SECRET.trim().length >= 32,
  isGeminiConfigured: parsed.data.GEMINI_API_KEY.trim().length > 0,
  isGitHubOAuthConfigured:
    parsed.data.GITHUB_CLIENT_ID.trim().length > 0 && parsed.data.GITHUB_CLIENT_SECRET.trim().length > 0,
  isStripeConfigured: parsed.data.STRIPE_SECRET_KEY.trim().length > 0,
};
