import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const DEFAULT_BCRYPT_WORK_FACTOR = 12;

/**
 * Domain-separated SHA-256 pre-hash producing a fixed 44-byte ASCII base64 string.
 * Prevents bcrypt's 72-byte input truncation and eliminates collisions on long or multibyte passwords.
 */
function prepareBcryptInput(plaintext) {
  if (typeof plaintext !== 'string') {
    throw new TypeError('Password must be a string.');
  }

  return crypto
    .createHash('sha256')
    .update('cargomesh:pw:v1:', 'utf8')
    .update(plaintext, 'utf8')
    .digest('base64');
}

// Precomputed bcrypt hash matching prepareBcryptInput(...) for constant-cost unknown-email checks.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  prepareBcryptInput('cargomesh-dummy-timing-guard-value'),
  DEFAULT_BCRYPT_WORK_FACTOR,
);

/**
 * Hash a plaintext password safely using SHA-256 pre-hashing + bcrypt.
 */
export async function hashPassword(plaintext, workFactor = DEFAULT_BCRYPT_WORK_FACTOR) {
  return bcrypt.hash(prepareBcryptInput(plaintext), workFactor);
}

/**
 * Compare a plaintext password against a stored bcrypt hash.
 */
export async function verifyPassword(plaintext, passwordHash) {
  const hashToCheck =
    typeof passwordHash === 'string' && passwordHash.length > 0
      ? passwordHash
      : DUMMY_PASSWORD_HASH;
  return bcrypt.compare(prepareBcryptInput(plaintext), hashToCheck);
}
