import { getDatabaseStatus } from '../config/database.js';

/**
 * Report API availability, database connection status, and server timestamp.
 */
export function getHealth(req, res) {
  const dbStatus = getDatabaseStatus();
  const isConnected = dbStatus === 'connected';

  res.status(isConnected ? 200 : 503).json({
    status: isConnected ? 'ok' : 'degraded',
    service: 'cargomesh-api',
    database: {
      status: dbStatus,
    },
    timestamp: new Date().toISOString(),
  });
}
