import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../utils/password.js';

describe('password hashing security', () => {
  it('distinguishes passwords that differ only after 72 ASCII bytes', async () => {
    const sharedPrefix = 'a'.repeat(72);
    const passwordA = `${sharedPrefix}secret-alpha`;
    const passwordB = `${sharedPrefix}secret-bravo`;

    const hashA = await hashPassword(passwordA, 10);

    expect(await verifyPassword(passwordA, hashA)).toBe(true);
    expect(await verifyPassword(passwordB, hashA)).toBe(false);
  });

  it('distinguishes multibyte UTF-8 passwords (Ethiopic and emojis) exceeding 72 UTF-8 bytes', async () => {
    const amharicPrefix = 'አ'.repeat(25); // 75 UTF-8 bytes
    const amharicA = `${amharicPrefix}በገደ`;
    const amharicB = `${amharicPrefix}ሰላም`;

    const amharicHash = await hashPassword(amharicA, 10);
    expect(await verifyPassword(amharicA, amharicHash)).toBe(true);
    expect(await verifyPassword(amharicB, amharicHash)).toBe(false);

    const emojiPrefix = '🚚'.repeat(19); // 76 UTF-8 bytes
    const emojiA = `${emojiPrefix}1`;
    const emojiB = `${emojiPrefix}2`;

    const emojiHash = await hashPassword(emojiA, 10);
    expect(await verifyPassword(emojiA, emojiHash)).toBe(true);
    expect(await verifyPassword(emojiB, emojiHash)).toBe(false);
  });

  it('performs dummy verification safely and returns false when passwordHash is missing', async () => {
    expect(await verifyPassword('any-password-1234', null)).toBe(false);
    expect(await verifyPassword('any-password-1234', '')).toBe(false);
  });
});
