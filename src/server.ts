import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { connectDatabase, disconnectDatabase } from './database/prisma';
import { BackgroundWorker } from './jobs/backgroundWorker';
import { logger } from './utils/logger';

let server: http.Server | null = null;
let isShuttingDown = false;

async function startServer(): Promise<void> {
  try {
    await connectDatabase();

    const app = createApp();
    server = http.createServer(app);

    server.listen(env.PORT, () => {
      logger.info(
        {
          port: env.PORT,
          apiPrefix: env.API_PREFIX,
          env: env.NODE_ENV,
          geminiConfigured: env.isGeminiConfigured,
          githubOAuthConfigured: env.isGitHubOAuthConfigured,
          stripeConfigured: env.isStripeConfigured,
        },
        `SEQUENCE AI Backend listening on port ${env.PORT}`
      );
    });

    if (!env.isTest) {
      BackgroundWorker.start(60_000);
    }
  } catch (error) {
    logger.fatal({ err: error }, 'Fatal startup error in SEQUENCE AI Backend');
    process.exit(1);
  }
}

async function gracefulShutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info({ signal }, 'Received shutdown signal; draining connections...');
  BackgroundWorker.stop();

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, 10_000);

  if (server) {
    server.close(async () => {
      clearTimeout(forceExitTimer);
      await disconnectDatabase();
      logger.info('SEQUENCE AI Backend shut down cleanly');
      process.exit(0);
    });
  } else {
    clearTimeout(forceExitTimer);
    await disconnectDatabase();
    process.exit(0);
  }
}

process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled Promise Rejection');
});

process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'Uncaught Exception');
  void gracefulShutdown('UNCAUGHT_EXCEPTION');
});

void startServer();
