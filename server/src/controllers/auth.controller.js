import { ensureSessionCsrfToken, generateCsrfToken } from '../middleware/csrf.js';
import {
  buildSessionCookieOptions,
  destroySession,
  regenerateSession,
  saveSession,
  SESSION_COOKIE_NAME,
} from '../middleware/session.js';
import { authenticateUser, registerUserAndOrganization } from '../services/auth.service.js';
import { toSafeMembership, toSafeOrganization, toSafeUser } from '../utils/serializers.js';

export function createAuthController({ bcryptWorkFactor, nodeEnv = 'development' } = {}) {
  return {
    async getCsrfToken(req, res, next) {
      try {
        const csrfToken = ensureSessionCsrfToken(req);
        await saveSession(req);
        res.status(200).json({ csrfToken });
      } catch (error) {
        next(error);
      }
    },

    async register(req, res, next) {
      try {
        const result = await registerUserAndOrganization(req.body, { bcryptWorkFactor });

        await regenerateSession(req);
        req.session.userId = result.user.id;
        req.session.organizationId = result.organization.id;
        const csrfToken = generateCsrfToken();
        req.session.csrfToken = csrfToken;
        await saveSession(req);

        res.status(201).json({
          ...result,
          csrfToken,
        });
      } catch (error) {
        next(error);
      }
    },

    async login(req, res, next) {
      try {
        const result = await authenticateUser(req.body);

        await regenerateSession(req);
        req.session.userId = result.user.id;
        req.session.organizationId = result.organization.id;
        const csrfToken = generateCsrfToken();
        req.session.csrfToken = csrfToken;
        await saveSession(req);

        res.status(200).json({
          ...result,
          csrfToken,
        });
      } catch (error) {
        next(error);
      }
    },

    async logout(req, res, next) {
      try {
        await destroySession(req);
        res.clearCookie(SESSION_COOKIE_NAME, buildSessionCookieOptions({ nodeEnv }));
        res.status(200).json({ message: 'Logged out successfully.' });
      } catch (error) {
        next(error);
      }
    },

    async me(req, res, next) {
      try {
        const csrfToken = ensureSessionCsrfToken(req);
        await saveSession(req);

        res.status(200).json({
          user: toSafeUser(req.auth.user),
          organization: toSafeOrganization(req.auth.organization),
          membership: toSafeMembership(req.auth.membership),
          csrfToken,
        });
      } catch (error) {
        next(error);
      }
    },
  };
}
