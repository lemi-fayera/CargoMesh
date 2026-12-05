import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDatabaseStatus } from '../config/database.js';

describe('database status helper', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [0, 'disconnected'],
    [1, 'connected'],
    [2, 'connecting'],
    [3, 'disconnecting'],
    [99, 'unknown'],
  ])('maps Mongoose readyState %i to "%s"', (readyState, expectedLabel) => {
    vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(readyState);
    expect(getDatabaseStatus()).toBe(expectedLabel);
  });
});
