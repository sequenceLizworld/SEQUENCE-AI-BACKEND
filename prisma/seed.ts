import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);

  // 1. Seed AI Providers
  const geminiProvider = await prisma.aIProvider.upsert({
    where: { slug: 'gemini' },
    update: { isConfigured: geminiConfigured },
    create: {
      slug: 'gemini',
      name: 'Google Gemini',
      isEnabled: true,
      isConfigured: geminiConfigured,
      baseUrl: 'https://generativelanguage.googleapis.com',
      metadata: { sdk: '@google/genai', supportsStreaming: true },
    },
  });

  await prisma.aIProvider.upsert({
    where: { slug: 'openai' },
    update: {},
    create: {
      slug: 'openai',
      name: 'OpenAI (Adapter Ready)',
      isEnabled: false,
      isConfigured: false,
      baseUrl: 'https://api.openai.com/v1',
      metadata: { status: 'Awaiting provider adapter activation & OPENAI_API_KEY' },
    },
  });

  await prisma.aIProvider.upsert({
    where: { slug: 'anthropic' },
    update: {},
    create: {
      slug: 'anthropic',
      name: 'Anthropic Claude (Adapter Ready)',
      isEnabled: false,
      isConfigured: false,
      baseUrl: 'https://api.anthropic.com/v1',
      metadata: { status: 'Awaiting provider adapter activation & ANTHROPIC_API_KEY' },
    },
  });

  // 2. Seed Gemini Models
  await prisma.aIModelConfig.upsert({
    where: { modelId: 'gemini-2.5-flash' },
    update: {},
    create: {
      providerId: geminiProvider.id,
      modelId: 'gemini-2.5-flash',
      displayName: 'Gemini 2.5 Flash',
      isDefault: true,
      isEnabled: true,
      supportsStreaming: true,
      supportsTools: true,
      maxContextTokens: 1048576,
      maxOutputTokens: 8192,
      inputCostPer1M: 0.15,
      outputCostPer1M: 0.60,
    },
  });

  await prisma.aIModelConfig.upsert({
    where: { modelId: 'gemini-2.5-pro' },
    update: {},
    create: {
      providerId: geminiProvider.id,
      modelId: 'gemini-2.5-pro',
      displayName: 'Gemini 2.5 Pro',
      isDefault: false,
      isEnabled: true,
      supportsStreaming: true,
      supportsTools: true,
      maxContextTokens: 2097152,
      maxOutputTokens: 8192,
      inputCostPer1M: 1.25,
      outputCostPer1M: 5.00,
    },
  });

  // 3. Seed System Modules
  const modules = [
    { moduleKey: 'ai_engine', displayName: 'AI Engine', description: 'Core AI orchestration and provider routing' },
    { moduleKey: 'ai_brain', displayName: 'AI Brain', description: 'Task planning, decomposition, and multi-step reasoning' },
    { moduleKey: 'memory', displayName: 'Persistent Memory', description: 'Long-term user and project memory storage' },
    { moduleKey: 'software_engineering', displayName: 'Software Engineering Engine', description: 'Code analysis, test execution, and patch generation' },
    { moduleKey: 'github', displayName: 'GitHub Integration', description: 'Repository sync, branches, commits, and pull requests' },
    { moduleKey: 'tech_discovery', displayName: 'AI Technology Discovery', description: 'Verified catalog of AI models, tools, and frameworks' },
    { moduleKey: 'self_development', displayName: 'Controlled Self-Development', description: 'Owner-gated autonomous codebase inspection and proposals' },
    { moduleKey: 'subscriptions', displayName: 'Subscriptions & Billing', description: 'Plan tiers, AI credit quotas, and payment readiness' },
  ];

  for (const mod of modules) {
    await prisma.systemModuleConfig.upsert({
      where: { moduleKey: mod.moduleKey },
      update: {},
      create: { ...mod, isEnabled: true },
    });
  }

  // 4. Seed Subscription Plans
  await prisma.subscriptionPlan.upsert({
    where: { code: 'FREE' },
    update: {},
    create: {
      code: 'FREE',
      name: 'Starter Free',
      description: 'Core AI chat, persistent memory, and up to 3 projects.',
      monthlyPriceUsd: 0,
      monthlyAiCredits: 1000,
      maxProjects: 3,
      allowSelfDev: false,
    },
  });

  await prisma.subscriptionPlan.upsert({
    where: { code: 'PRO' },
    update: {},
    create: {
      code: 'PRO',
      name: 'Builder Pro',
      description: 'Extended AI Brain task orchestration, GitHub sync, and 25 projects.',
      monthlyPriceUsd: 29,
      monthlyAiCredits: 25000,
      maxProjects: 25,
      allowSelfDev: false,
    },
  });

  await prisma.subscriptionPlan.upsert({
    where: { code: 'ENTERPRISE' },
    update: {},
    create: {
      code: 'ENTERPRISE',
      name: 'Enterprise Platform',
      description: 'High-volume AI credits, priority execution, and custom governance.',
      monthlyPriceUsd: 199,
      monthlyAiCredits: 200000,
      maxProjects: 500,
      allowSelfDev: true,
    },
  });

  // 5. Seed Verified AI Technology Discovery Entries
  await prisma.techCatalogEntry.upsert({
    where: { name: 'Google Gemini API' },
    update: {},
    create: {
      name: 'Google Gemini API',
      category: 'LLM_API',
      description: 'Multimodal foundation models accessible via @google/genai SDK with function calling and streaming.',
      officialWebsite: 'https://ai.google.dev',
      sourceRepository: 'https://github.com/googleapis/js-genai',
      license: 'Proprietary API / Apache-2.0 SDK',
      commercialUseAllowed: true,
      licenseNotes: 'Subject to Google APIs Terms of Service and Gemini API Additional Terms.',
      apiAvailable: true,
      pricingSummary: 'Free tier rate-limited; Pay-as-you-go token pricing for production.',
      hardwareRequirements: 'Cloud API (no local GPU required)',
      compatibility: ['Node.js', 'Python', 'REST'],
      securityConsiderations: 'Store GEMINI_API_KEY strictly server-side; enforce prompt/output validation.',
      integrationNotes: 'Primary active provider in SEQUENCE AI.',
    },
  });

  await prisma.techCatalogEntry.upsert({
    where: { name: 'PostgreSQL + pgvector' },
    update: {},
    create: {
      name: 'PostgreSQL + pgvector',
      category: 'DATABASE',
      description: 'Relational database with open-source vector similarity search extension.',
      officialWebsite: 'https://www.postgresql.org',
      sourceRepository: 'https://github.com/pgvector/pgvector',
      license: 'PostgreSQL License',
      commercialUseAllowed: true,
      licenseNotes: 'Permissive open-source license allowing unrestricted commercial use.',
      apiAvailable: false,
      pricingSummary: 'Free open-source software; managed hosting varies by cloud provider.',
      hardwareRequirements: '2+ vCPU, 4GB+ RAM recommended for production',
      compatibility: ['Prisma', 'Node.js', 'Python', 'Docker'],
      securityConsiderations: 'Enforce TLS connections, least-privilege roles, and parameterized queries.',
      integrationNotes: 'Core persistence layer for SEQUENCE AI.',
    },
  });
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
