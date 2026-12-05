import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFound.js';
import apiV1Router from './routes/index.js';

/**
 * Create and configure the Express application without binding a network port.
 */
export function createApp({ corsOrigins = [] } = {}) {
  const app = express();
  const allowedOrigins = new Set(corsOrigins);

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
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

  app.use('/api/v1', apiV1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
