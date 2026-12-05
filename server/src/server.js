import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { loadAndValidateEnv } from './config/env.js';

let server;
let shutdownPromise = null;
let targetExitCode = 0;

/**
 * Perform an idempotent, controlled shutdown of the HTTP server and MongoDB connection.
 * Repeated calls await the same shutdown sequence and escalate exitCode if a fatal error occurs.
 */
export function shutdown(signal, exitCode = 0) {
  if (exitCode !== 0) {
    targetExitCode = exitCode;
  }

  if (shutdownPromise) {
    if (exitCode !== 0 && server) {
      server.closeAllConnections?.();
    }
    return shutdownPromise;
  }

  console.log(`[server] Received ${signal}. Shutting down gracefully...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[server] Forced shutdown after timeout.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  shutdownPromise = (async () => {
    let shutdownFailed = false;

    try {
      if (server?.listening) {
        const closePromise = new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });

        if (targetExitCode !== 0) {
          server.closeAllConnections?.();
        } else {
          server.closeIdleConnections?.();
        }

        await closePromise;
      }
    } catch (error) {
      shutdownFailed = true;
      console.error(`[server] Error closing HTTP server: ${error.message}`);
    }

    try {
      await disconnectDatabase();
    } catch (error) {
      shutdownFailed = true;
      console.error(`[server] Error disconnecting database: ${error.message}`);
    } finally {
      clearTimeout(forceExitTimer);
    }

    const finalExitCode = shutdownFailed ? 1 : targetExitCode;
    console.log('[server] Shutdown complete.');
    process.exit(finalExitCode);
  })();

  return shutdownPromise;
}

/**
 * Register process-level signal and fatal error handlers.
 */
export function registerProcessHandlers(targetProcess = process) {
  targetProcess.on('SIGINT', () => void shutdown('SIGINT', 0));
  targetProcess.on('SIGTERM', () => void shutdown('SIGTERM', 0));
  targetProcess.on('unhandledRejection', (reason) => {
    const message = reason instanceof Error ? reason.message : 'Unknown unhandled rejection';
    console.error(`[process] Unhandled rejection: ${message}`);
  });
  targetProcess.on('uncaughtException', (error) => {
    const message = error instanceof Error ? error.message : 'Unknown uncaught exception';
    console.error(`[process] Uncaught exception: ${message}`);
    void shutdown('uncaughtException', 1);
  });
}

/**
 * Validate environment, connect to MongoDB, and start the HTTP server.
 */
export async function startServer() {
  let config;
  try {
    config = loadAndValidateEnv();
  } catch (error) {
    console.error(`[startup] ${error.message}`);
    process.exit(1);
    return null;
  }

  try {
    await connectDatabase(config.mongodbUri);
    console.log('[database] Connected to MongoDB.');
  } catch (error) {
    console.error(`[database] Failed to connect to MongoDB: ${error.message}`);
    process.exit(1);
    return null;
  }

  if (shutdownPromise) {
    await disconnectDatabase().catch(() => {});
    return null;
  }

  const app = createApp({ corsOrigins: config.corsOrigins });

  try {
    server = app.listen(config.port);
    await new Promise((resolve, reject) => {
      const onListening = () => {
        server.off('error', onError);
        console.log(`[server] CargoMesh API listening on port ${config.port} (${config.nodeEnv})`);
        resolve();
      };
      const onError = (error) => {
        server.off('listening', onListening);
        reject(error);
      };
      server.once('listening', onListening);
      server.once('error', onError);
    });
  } catch (error) {
    console.error(`[server] Failed to start HTTP server: ${error.message}`);
    await disconnectDatabase().catch(() => {});
    process.exit(1);
    return null;
  }

  if (shutdownPromise && server?.listening) {
    server.close(() => {});
    server.closeAllConnections?.();
  }

  return server;
}

const isEntryPoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  registerProcessHandlers();
  startServer();
}
