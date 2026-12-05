import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ALLOWED_NODE_ENVS = new Set(['development', 'test', 'production']);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverEnvPath = path.resolve(__dirname, '../../.env');
const rootEnvPath = path.resolve(__dirname, '../../../.env');

/**
 * Load environment variables from server/.env or root .env without overwriting
 * variables already provided by the host process.
 */
export function loadEnvFiles() {
  for (const candidate of [serverEnvPath, rootEnvPath]) {
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate, quiet: true });
    }
  }
}

/**
 * Parse and validate required runtime environment variables.
 * Never logs or returns secret values inside error messages.
 */
export function validateEnv(source = process.env) {
  const errors = [];

  const nodeEnv = (source.NODE_ENV || 'development').trim();
  if (!ALLOWED_NODE_ENVS.has(nodeEnv)) {
    errors.push('NODE_ENV must be one of: development, test, production.');
  }

  const rawPort = source.PORT === undefined || source.PORT === '' ? '5000' : String(source.PORT).trim();
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push('PORT must be an integer between 1 and 65535.');
  }

  const mongodbUri = typeof source.MONGODB_URI === 'string' ? source.MONGODB_URI.trim() : '';
  if (!mongodbUri) {
    errors.push('MONGODB_URI is required.');
  } else if (!/^mongodb(\+srv)?:\/\/.+/.test(mongodbUri)) {
    errors.push('MONGODB_URI must start with mongodb:// or mongodb+srv://.');
  }

  const rawCorsOrigin = typeof source.CORS_ORIGIN === 'string' ? source.CORS_ORIGIN.trim() : '';
  const corsOrigins = [];
  if (!rawCorsOrigin) {
    errors.push('CORS_ORIGIN is required (comma-separated http/https origins).');
  } else {
    const entries = rawCorsOrigin
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    if (entries.length === 0) {
      errors.push('CORS_ORIGIN must include at least one valid origin.');
    }

    for (const entry of entries) {
      if (entry === '*') {
        errors.push('CORS_ORIGIN cannot be a wildcard "*"; specify explicit origin URLs.');
        continue;
      }

      try {
        const parsed = new URL(entry);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          errors.push(`CORS_ORIGIN entry "${entry}" must use http or https.`);
        } else {
          corsOrigins.push(parsed.origin);
        }
      } catch {
        errors.push(`CORS_ORIGIN entry "${entry}" is not a valid URL.`);
      }
    }
  }

  if (errors.length > 0) {
    const err = new Error(`Environment validation failed:\n- ${errors.join('\n- ')}`);
    err.code = 'ENV_VALIDATION_ERROR';
    throw err;
  }

  return {
    nodeEnv,
    port,
    mongodbUri,
    corsOrigins,
  };
}

/**
 * Convenience helper to load .env files and return validated config.
 */
export function loadAndValidateEnv() {
  loadEnvFiles();
  return validateEnv(process.env);
}
