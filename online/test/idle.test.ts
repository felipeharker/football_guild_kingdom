import { describe, expect, it } from 'vitest';
import { HIDDEN_MS, IN_GAME_MS, STILL_MS, isIdle } from '../client/src/idle';

describe('an unused page', () => {
  const page = { now: 0, used: 0, hiddenAt: null as number | null, inGame: false };
  it('is idle after a while in the background', () => {
    expect(isIdle({ ...page, hiddenAt: 0, now: HIDDEN_MS - 1 })).toBe(false);
    expect(isIdle({ ...page, hiddenAt: 0, now: HIDDEN_MS })).toBe(true);
  });
  it('is idle on screen only when nobody touches it', () => {
    expect(isIdle({ ...page, now: STILL_MS - 1 })).toBe(false);
    expect(isIdle({ ...page, now: STILL_MS })).toBe(true);
    expect(isIdle({ ...page, used: STILL_MS, now: STILL_MS + 1 })).toBe(false);
  });
  it('holds on much longer during a game, even in the background', () => {
    expect(isIdle({ ...page, inGame: true, hiddenAt: 0, now: IN_GAME_MS - 1 })).toBe(false);
    expect(isIdle({ ...page, inGame: true, hiddenAt: 0, now: IN_GAME_MS })).toBe(true);
  });
});
