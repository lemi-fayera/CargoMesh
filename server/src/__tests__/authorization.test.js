import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { requireOrganizationRole } from '../middleware/auth.js';
import { errorHandler } from '../middleware/errorHandler.js';

describe('requireOrganizationRole middleware', () => {
  function createRoleTestApp(role) {
    const app = express();
    app.use((req, res, next) => {
      req.auth = {
        user: { _id: 'user-1' },
        organization: { _id: 'org-1' },
        membership: role ? { role } : null,
      };
      next();
    });

    app.get(
      '/owner-or-admin',
      requireOrganizationRole('organization_owner', 'organization_admin'),
      (req, res) => {
        res.status(200).json({ allowed: true });
      },
    );

    app.use(errorHandler);
    return app;
  }

  it('allows access when membership role is permitted', async () => {
    const ownerApp = createRoleTestApp('organization_owner');
    const res = await request(ownerApp).get('/owner-or-admin');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ allowed: true });
  });

  it('denies access with 403 when membership role lacks permission', async () => {
    const viewerApp = createRoleTestApp('viewer');
    const res = await request(viewerApp).get('/owner-or-admin');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('denies access with 403 when membership is missing', async () => {
    const noRoleApp = createRoleTestApp(null);
    const res = await request(noRoleApp).get('/owner-or-admin');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
