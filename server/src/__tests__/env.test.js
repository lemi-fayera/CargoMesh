import { describe, expect, it } from 'vitest';
import { validateEnv } from '../config/env.js';

describe('validateEnv', () => {
  it('parses valid environment configuration with defaults', () => {
    const config = validateEnv({
      MONGODB_URI: 'mongodb://localhost:27017/cargomesh',
      CORS_ORIGIN: 'http://localhost:5173, https://app.cargomesh.example/',
    });

    expect(config).toEqual({
      nodeEnv: 'development',
      port: 5000,
      mongodbUri: 'mongodb://localhost:27017/cargomesh',
      corsOrigins: ['http://localhost:5173', 'https://app.cargomesh.example'],
    });
  });

  it('rejects missing required variables and invalid port or wildcard CORS', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'staging',
        PORT: '70000',
        MONGODB_URI: '',
        CORS_ORIGIN: '*',
      }),
    ).toThrow(/Environment validation failed/);
  });

  it('rejects unsupported MONGODB_URI and CORS_ORIGIN schemes without leaking URI values', () => {
    let caughtError;
    try {
      validateEnv({
        MONGODB_URI: 'http://user:secret-password@localhost:27017/cargomesh',
        CORS_ORIGIN: 'ftp://localhost:5173',
      });
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError.message).toMatch(/MONGODB_URI must start with mongodb:\/\/ or mongodb\+srv:\/\//);
    expect(caughtError.message).toMatch(/must use http or https/);
    expect(caughtError.message).not.toContain('secret-password');
  });
});
