import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../middleware/errorHandler.js';

describe('errorHandler middleware', () => {
  function createTestApp(routeHandler) {
    const app = express();
    app.get('/test', routeHandler);
    app.use(errorHandler);
    return app;
  }

  it('masks 5xx internal error messages and never leaks stack traces', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createTestApp(() => {
      const err = new Error('mongodb://admin:supersecret@10.0.0.5:27017 failed');
      err.code = 'MONGO_SECRET_LEAK';
      throw err;
    });

    const response = await request(app).get('/test');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('supersecret');
    expect(response.body.error.stack).toBeUndefined();
    expect(consoleSpy).toHaveBeenCalledTimes(1);
  });

  it('returns structured 4xx error responses for operational errors', async () => {
    const app = createTestApp((req, res, next) => {
      const err = new Error('Invalid shipment filter.');
      err.statusCode = 422;
      err.code = 'VALIDATION_ERROR';
      next(err);
    });

    const response = await request(app).get('/test');

    expect(response.status).toBe(422);
    expect(response.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid shipment filter.',
      },
    });
  });

  it('handles null or non-object errors without crashing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createTestApp((req, res, next) => {
      next('unexpected string failure');
    });

    const response = await request(app).get('/test');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
  });
});
