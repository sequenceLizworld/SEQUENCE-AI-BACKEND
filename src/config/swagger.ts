import { env } from './env';

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'SEQUENCE AI Backend API',
    version: '1.0.0',
    description:
      'Production REST & SSE API powering SEQUENCE AI: AI Engine, AI Brain, Persistent Memory, Software Engineering Engine, GitHub Integration, AI Tech Discovery, Controlled Self-Development, Super Admin Controls, and Subscriptions.',
  },
  servers: [
    {
      url: `http://localhost:${env.PORT}${env.API_PREFIX}`,
      description: 'Local Development Server',
    },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string', example: 'Invalid request payload' },
              details: { type: 'object', nullable: true },
            },
          },
          requestId: { type: 'string' },
        },
      },
    },
  },
  security: [{ BearerAuth: [] }],
  tags: [
    { name: 'Auth', description: 'Registration, login, session rotation, password reset' },
    { name: 'Users', description: 'Current user profile and account settings' },
    { name: 'Admin', description: 'Owner & Administrator platform governance' },
    { name: 'AI Engine', description: 'Provider-agnostic AI conversations and streaming' },
    { name: 'AI Brain', description: 'Task decomposition, DAG planning, and execution' },
    { name: 'Memory', description: 'Persistent PostgreSQL memory management' },
    { name: 'Projects', description: 'Software projects, files, and task tracking' },
    { name: 'Software Engineering', description: 'Code analysis, patch proposals, and isolated testing' },
    { name: 'GitHub', description: 'GitHub OAuth/PAT connections, repositories, branches, commits, PRs' },
    { name: 'Technology Discovery', description: 'Verified catalog of AI models, tools, and frameworks' },
    { name: 'Self-Development', description: 'Owner-gated autonomous codebase inspection and proposals' },
    { name: 'Monitoring', description: 'Health checks, readiness probes, and platform metrics' },
    { name: 'Subscriptions', description: 'Plans, AI credits, and Stripe payment readiness' },
  ],
  paths: {
    '/monitoring/health': {
      get: {
        tags: ['Monitoring'],
        summary: 'Public liveness check',
        security: [],
        responses: { '200': { description: 'Service is alive' } },
      },
    },
    '/monitoring/ready': {
      get: {
        tags: ['Monitoring'],
        summary: 'Database readiness probe',
        security: [],
        responses: { '200': { description: 'Database connected' }, '503': { description: 'Database unavailable' } },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new Standard User account',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password', 'fullName'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', minLength: 10 },
                  fullName: { type: 'string', minLength: 2 },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'User registered' }, '409': { description: 'Email already registered' } },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate and receive access + refresh tokens',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Authenticated' }, '401': { description: 'Invalid credentials' } },
      },
    },
    '/ai/conversations': {
      get: { tags: ['AI Engine'], summary: 'List user conversations', responses: { '200': { description: 'OK' } } },
      post: { tags: ['AI Engine'], summary: 'Create a new conversation', responses: { '201': { description: 'Created' } } },
    },
    '/ai/conversations/{id}/messages': {
      post: {
        tags: ['AI Engine'],
        summary: 'Send message and get AI completion',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Assistant reply generated' } },
      },
    },
    '/brain/plans': {
      post: { tags: ['AI Brain'], summary: 'Generate a structured multi-step task plan', responses: { '201': { description: 'Plan created' } } },
      get: { tags: ['AI Brain'], summary: 'List user execution plans', responses: { '200': { description: 'OK' } } },
    },
    '/memory': {
      post: { tags: ['Memory'], summary: 'Store persistent memory record', responses: { '201': { description: 'Created' } } },
      get: { tags: ['Memory'], summary: 'List accessible memories', responses: { '200': { description: 'OK' } } },
    },
    '/projects': {
      post: { tags: ['Projects'], summary: 'Create software project', responses: { '201': { description: 'Created' } } },
      get: { tags: ['Projects'], summary: 'List user projects', responses: { '200': { description: 'OK' } } },
    },
    '/admin/status': {
      get: { tags: ['Admin'], summary: 'Owner/Admin system overview', responses: { '200': { description: 'OK' } } },
    },
  },
};
