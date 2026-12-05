import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import * as database from '../config/database.js';

describe('API foundation endpoints', () => {
  const app = createApp({ corsOrigins: ['http://localhost:5173'] });

  it('GET /api/v1/health returns 200 when database is connected', async () => {
    vi.spyOn(database, 'getDatabaseStatus').mockReturnValue('connected');

    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'cargomesh-api',
      database: { status: 'connected' },
    });
    expect(typeof response.body.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(response.body.timestamp))).toBe(false);
  });

  it('GET /api/v1/health returns 503 degraded status when database is disconnected', async () => {
    vi.spyOn(database, 'getDatabaseStatus').mockReturnValue('disconnected');

    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      status: 'degraded',
      service: 'cargomesh-api',
      database: { status: 'disconnected' },
    });
  });

  it('returns 404 JSON error for unknown routes', async () => {
    const response = await request(app).get('/api/v1/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'The requested resource was not found.',
      },
    });
  });

  it('returns 400 JSON error for malformed JSON bodies without exposing stack traces', async () => {
    const response = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{invalid-json');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      },
    });
  });

  it('enforces configured CORS origins', async () => {
    vi.spyOn(database, 'getDatabaseStatus').mockReturnValue('connected');

    const allowed = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const blocked = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://untrusted.example');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('CORS_ORIGIN_DENIED');
  });
});
