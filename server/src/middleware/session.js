import crypto from 'node:crypto';
import session from 'express-session';

export const SESSION_COOKIE_NAME = 'cargomesh.sid';

export function buildSessionCookieOptions({ nodeEnv = 'development', maxAgeMs } = {}) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: nodeEnv === 'production',
    path: '/',
    ...(typeof maxAgeMs === 'number' ? { maxAge: maxAgeMs } : {}),
  };
}

export function createSessionMiddleware({
  secret,
  store,
  nodeEnv = 'development',
  maxAgeMs = 24 * 60 * 60 * 1000,
} = {}) {
  const resolvedSecret =
    secret ||
    (nodeEnv === 'test' || process.env.NODE_ENV === 'test'
      ? crypto.randomBytes(32).toString('hex')
      : null);

  if (!resolvedSecret) {
    throw new Error('SESSION_SECRET is required to initialize session middleware.');
  }

  return session({
    name: SESSION_COOKIE_NAME,
    secret: resolvedSecret,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: buildSessionCookieOptions({ nodeEnv, maxAgeMs }),
  });
}

export function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

export function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

export function destroySession(req) {
  return new Promise((resolve, reject) => {
    req.session.destroy((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
