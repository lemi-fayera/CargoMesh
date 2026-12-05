import mongoose from 'mongoose';

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let listenersRegistered = false;

function registerConnectionListeners() {
  if (listenersRegistered) {
    return;
  }
  listenersRegistered = true;

  mongoose.connection.on('error', (error) => {
    const message = error instanceof Error ? error.message : 'Unknown database error';
    console.error(`[database] MongoDB connection error: ${message}`);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[database] MongoDB disconnected.');
  });

  mongoose.connection.on('reconnected', () => {
    console.log('[database] MongoDB reconnected.');
  });
}

/**
 * Connect to MongoDB via Mongoose with bounded server selection timeout.
 */
export async function connectDatabase(mongodbUri) {
  registerConnectionListeners();
  await mongoose.connect(mongodbUri, {
    serverSelectionTimeoutMS: 5000,
  });
}

/**
 * Gracefully close the active Mongoose connection if open.
 */
export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

/**
 * Return a safe human-readable database connection status without exposing URIs.
 */
export function getDatabaseStatus() {
  return READY_STATE_LABELS[mongoose.connection.readyState] ?? 'unknown';
}
