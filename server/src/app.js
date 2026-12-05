import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createSessionMiddleware } from './middleware/session.js';
import { createApiV1Router } from './routes/index.js';

/**
 * Create and configure the Express application without binding a network port.
 */
export function createApp({
  corsOrigins = [],
  sessionSecret,
  sessionStore,
  sessionMaxAgeMs = 24 * 60 * 60 * 1000,
  nodeEnv = process.env.NODE_ENV || 'development',
  bcryptWorkFactor,
  trustProxy = false,
  enableRateLimiting = nodeEnv !== 'test',
} = {}) {
  const app = express();
  const allowedOrigins = new Set(corsOrigins);

  if (trustProxy) {
    app.set('trust proxy', trustProxy);
  }

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      credentials: true,
      origin(origin, callback) {
        // Allow requests without an Origin header (e.g., curl, health checks, server-to-server)
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        const corsError = new Error('Origin is not allowed by CORS policy.');
        corsError.code = 'CORS_ORIGIN_DENIED';
        callback(corsError);
      },
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(
    createSessionMiddleware({
      secret: sessionSecret,
      store: sessionStore,
      nodeEnv,
      maxAgeMs: sessionMaxAgeMs,
    }),
  );

  app.use(
    '/api/v1',
    createApiV1Router({
      bcryptWorkFactor,
      nodeEnv,
      enableRateLimiting,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
