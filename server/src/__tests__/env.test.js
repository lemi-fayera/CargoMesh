import { describe, expect, it } from 'vitest';
import { validateEnv } from '../config/env.js';

const VALID_SECRET = '0123456789abcdef0123456789abcdef';

describe('validateEnv', () => {
  it('parses valid environment configuration with defaults', () => {
    const config = validateEnv({
      MONGODB_URI: 'mongodb://localhost:27017/cargomesh',
      CORS_ORIGIN: 'http://localhost:5173, https://app.cargomesh.example/',
      SESSION_SECRET: VALID_SECRET,
    });

    expect(config).toEqual({
      nodeEnv: 'development',
      port: 5000,
      mongodbUri: 'mongodb://localhost:27017/cargomesh',
      corsOrigins: ['http://localhost:5173', 'https://app.cargomesh.example'],
      sessionSecret: VALID_SECRET,
      sessionTtlSeconds: 24 * 3600,
      sessionMaxAgeMs: 24 * 3600 * 1000,
      bcryptWorkFactor: 12,
      trustProxy: false,
    });
  });

  it('rejects missing required variables and invalid port, secret, or wildcard CORS', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'staging',
        PORT: '70000',
        MONGODB_URI: '',
        CORS_ORIGIN: '*',
        SESSION_SECRET: 'too-short',
      }),
    ).toThrow(/Environment validation failed/);
  });

  it('rejects unsupported MONGODB_URI and CORS_ORIGIN schemes without leaking secret values', () => {
    let caughtError;
    try {
      validateEnv({
        MONGODB_URI: 'http://user:secret-password@localhost:27017/cargomesh',
        CORS_ORIGIN: 'ftp://localhost:5173',
        SESSION_SECRET: 'super-secret-value-that-must-not-leak',
        BCRYPT_WORK_FACTOR: '4',
      });
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError.message).toMatch(/MONGODB_URI must start with mongodb:\/\/ or mongodb\+srv:\/\//);
    expect(caughtError.message).toMatch(/must use http or https/);
    expect(caughtError.message).toMatch(/BCRYPT_WORK_FACTOR must be an integer between 10 and 14/);
    expect(caughtError.message).not.toContain('secret-password');
    expect(caughtError.message).not.toContain('super-secret-value-that-must-not-leak');
  });
});
