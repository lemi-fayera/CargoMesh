import crypto from 'node:crypto';
import { AppError } from '../utils/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function ensureSessionCsrfToken(req) {
  if (!req.session) {
    throw new AppError('Session store is unavailable.', {
      statusCode: 500,
      code: 'SESSION_UNAVAILABLE',
    });
  }

  if (typeof req.session.csrfToken !== 'string' || req.session.csrfToken.length < 32) {
    req.session.csrfToken = generateCsrfToken();
  }

  return req.session.csrfToken;
}

function tokensMatch(expectedToken, providedToken) {
  if (typeof expectedToken !== 'string' || typeof providedToken !== 'string') {
    return false;
  }

  const expectedBuffer = Buffer.from(expectedToken, 'utf8');
  const providedBuffer = Buffer.from(providedToken, 'utf8');

  if (expectedBuffer.length === 0 || expectedBuffer.length !== providedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}

/**
 * Validate the synchronizer CSRF token from X-CSRF-Token against the server-side session token.
 */
export function requireCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const sessionToken = req.session?.csrfToken;
  const headerToken = req.get('X-CSRF-Token');

  if (!tokensMatch(sessionToken, headerToken)) {
    next(
      new AppError('Invalid or missing CSRF token.', {
        statusCode: 403,
        code: 'INVALID_CSRF_TOKEN',
      }),
    );
    return;
  }

  next();
}
