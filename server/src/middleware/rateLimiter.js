import rateLimit from 'express-rate-limit';

/**
 * Create a rate limiter for sensitive authentication endpoints.
 */
export function createAuthRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 15,
  enabled = true,
} = {}) {
  if (!enabled) {
    return (req, res, next) => next();
  }

  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(req, res) {
      res.status(429).json({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many authentication attempts. Please try again later.',
        },
      });
    },
  });
}
