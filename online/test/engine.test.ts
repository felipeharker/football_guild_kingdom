import { describe, expect, it } from 'vitest';
import { act, botAction, computeScore, createGame, neighbours, viewFor, waitingOn, RuleError, RES, type State } from '../src/engine';

function rng(seed: number) { let x = seed | 0; return () => { x = (x * 1664525 + 1013904223) | 0; return (x >>> 0) / 4294967296; }; }
function playOut(n: number, seed: number): State {
  let s = createGame(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Bot ' + (i + 1), bot: true })), seed);
  const r = rng(seed);
  for (let step = 0; s.phase !== 'done'; step++) {
    if (step > 20000) throw new Error('game did not finish: ' + s.phase + ' ' + JSON.stringify(s.prompts[0]) + s.log.slice(-5).join('|'));
    const who = waitingOn(s);
    expect(who.length).toBeGreaterThan(0);
    const a = botAction(s, who[0], r);
    if (!a) throw new Error('bot had no action in ' + s.phase + ' ' + JSON.stringify(s.prompts));
    s = act(s, who[0], a);
    for (const m of s.managers) {
      for (const k of RES) expect(m.res[k]).toBeGreaterThanOrEqual(0);
      expect(m.squad.length).toBeLessThanOrEqual(7);
    }
  }
  return s;
}

describe('engine', () => {
  it('hex neighbours are symmetric', () => {
    for (let i = 0; i < 16; i++) for (const j of neighbours(i)) expect(neighbours(j)).toContain(i);
    expect(neighbours(5).length).toBe(6);
  });
  it('plays full seasons with 2 to 6 bot Managers', () => {
    const totals: number[] = [];
    for (let n = 2; n <= 6; n++) for (let seed = 1; seed <= 40; seed++) {
      const s = playOut(n, seed * 7919 + n);
      expect(s.winner).not.toBeNull();
      expect(s.managers.every((m) => m.w + m.d + m.l >= 9)).toBe(true);
      const uids = s.managers.flatMap((m) => m.squad.map((p) => p.uid));
      expect(new Set(uids).size).toBe(uids.length);
      totals.push(s.managers[s.winner!].total!);
    }
    expect(Math.max(...totals)).toBeGreaterThan(5);
  }, 120000);
  it('is deterministic for a seed', () => {
    expect(playOut(4, 42).log).toEqual(playOut(4, 42).log);
  });
  it('rejects illegal actions without changing state', () => {
    const s = createGame([{ id: 'a', name: 'A', bot: false }, { id: 'b', name: 'B', bot: false }], 5);
    const p = s.prompts[0];
    expect(p.kind).toBe('placeStadium');
    const other = 1 - p.player;
    expect(() => act(s, other, { type: 'answer', prompt: p.id, tile: 0 })).toThrow(RuleError);
    expect(() => act(s, p.player, { type: 'endManage' })).toThrow(RuleError);
    expect(s.version).toBe(0);
  });
  it('hides other Managers hands and the decks', () => {
    let s = playOut(3, 99);
    const v = viewFor(s, 0);
    expect(v.decks).toEqual({});
    expect(v.managers[1].prestige).toEqual([]);
    expect(v.managers[1].prestigeCount).toBe(s.managers[1].prestige.length);
  });
  it('scores a matchday with auras, sixes and saves', () => {
    const md: any = { card: 'possession_i_home', squad: [
      { uid: 1, id: 'winger', status: 'ok', base: [{ v: 6 }, { v: 1, x: true }, { v: 4 }], bonus: [] },
      { uid: 2, id: 'midfielder', status: 'ok', base: [{ v: 3 }, { v: 3 }], bonus: [] },
      { uid: 3, id: 'shot_stopper', status: 'injured', base: [{ v: 1 }, { v: 1 }], bonus: [] },
    ] };
    // winger 11 + 2 (one six) + 1 aura; midfielder 6 + 1 aura; injured keeper adds nothing
    expect(computeScore(md)).toBe(21);
  });
});
