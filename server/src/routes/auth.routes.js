import { Router } from 'express';
import { createAuthController } from '../controllers/auth.controller.js';
import { requireAuth, requireOrganizationMembership } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { createAuthRateLimiter } from '../middleware/rateLimiter.js';

export function createAuthRouter({
  bcryptWorkFactor,
  nodeEnv = 'development',
  enableRateLimiting = true,
} = {}) {
  const router = Router();
  const controller = createAuthController({ bcryptWorkFactor, nodeEnv });

  const registerLimiter = createAuthRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    enabled: enableRateLimiting,
  });

  const loginLimiter = createAuthRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    enabled: enableRateLimiting,
  });

  router.get('/csrf-token', controller.getCsrfToken);
  router.post('/register', registerLimiter, requireCsrf, controller.register);
  router.post('/login', loginLimiter, requireCsrf, controller.login);
  router.post('/logout', requireCsrf, requireAuth, controller.logout);
  router.get('/me', requireAuth, requireOrganizationMembership, controller.me);

  return router;
}
