import express, { Application } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { openApiSpec } from './config/swagger';
import { attachRequestId, httpLogger } from './middleware/requestLogger.middleware';
import { standardApiLimiter } from './middleware/rateLimit.middleware';
import { notFoundHandler, globalErrorHandler } from './middleware/error.middleware';
import { MonitoringService } from './modules/monitoring/monitoring.service';
import { ApiError } from './utils/ApiError';

// Domain Feature Routers
import authRoutes from './modules/auth/auth.routes';
import usersRoutes from './modules/users/users.routes';
import adminRoutes from './modules/admin/admin.routes';
import aiEngineRoutes from './modules/ai-engine/aiEngine.routes';
import aiBrainRoutes from './modules/ai-brain/aiBrain.routes';
import memoryRoutes from './modules/memory/memory.routes';
import projectsRoutes from './modules/projects/projects.routes';
import sweRoutes from './modules/software-engineering/swe.routes';
import githubRoutes from './modules/github/github.routes';
import techDiscoveryRoutes from './modules/technology-discovery/techDiscovery.routes';
import selfDevRoutes from './modules/self-development/selfDev.routes';
import monitoringRoutes from './modules/monitoring/monitoring.routes';
import subscriptionsRoutes from './modules/subscriptions/subscriptions.routes';

export function createApp(): Application {
  const app = express();

  app.set('trust proxy', 1);

  // 1. Correlation ID & Structured HTTP Logging
  app.use(attachRequestId);
  app.use(httpLogger);

  // 2. Runtime Telemetry Interceptor
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      MonitoringService.recordHttpRequest(res.statusCode, Date.now() - start);
    });
    next();
  });

  // 3. HTTP Security Headers
  app.use(
    helmet({
      contentSecurityPolicy: env.isProduction ? undefined : false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // 4. Strict CORS Origin Policy
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.corsOriginsList.includes(origin)) {
          return callback(null, true);
        }
        return callback(ApiError.forbidden(`CORS origin '${origin}' is not allowed`, 'CORS_BLOCKED'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    })
  );

  app.use(compression());

  // 5. Preserve raw Buffer specifically for Stripe webhook signature verification BEFORE express.json()
  app.use(`${env.API_PREFIX}/subscriptions/webhook`, express.raw({ type: 'application/json', limit: '256kb' }));

  // 6. Body Parsing with Strict Payload Size Limits
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // 7. Global Baseline Rate Limiter
  app.use(env.API_PREFIX, standardApiLimiter);

  // 8. Interactive OpenAPI / Swagger Documentation
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  app.get('/openapi.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });

  // 9. Mount All 13 Versioned API Modules under /api/v1
  const apiRouter = express.Router();

  apiRouter.use('/auth', authRoutes);
  apiRouter.use('/users', usersRoutes);
  apiRouter.use('/admin', adminRoutes);
  apiRouter.use('/ai', aiEngineRoutes);
  apiRouter.use('/brain', aiBrainRoutes);
  apiRouter.use('/memory', memoryRoutes);
  apiRouter.use('/projects', projectsRoutes);
  apiRouter.use('/swe', sweRoutes);
  apiRouter.use('/github', githubRoutes);
  apiRouter.use('/tech-discovery', techDiscoveryRoutes);
  apiRouter.use('/self-dev', selfDevRoutes);
  apiRouter.use('/monitoring', monitoringRoutes);
  apiRouter.use('/subscriptions', subscriptionsRoutes);

  app.use(env.API_PREFIX, apiRouter);

  // 10. 404 & Centralized Error Handling
  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
                       } is
