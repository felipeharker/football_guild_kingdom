import { act, bonusOptions, buildCost, canAfford, canBuildOn, canManage, current, squadCap, transferWindow, windowCards, RuleError } from './engine';
import { COSTS, INVESTMENT, MATCHDAY, PLAYER, PRESTIGE, RES, type Prompt, type State } from './types';

/** A simple automatic Manager. Returns the next action for `m`, or null if the game is not waiting on them. */
export function botAction(s: State, m: number, rnd: () => number = Math.random): any | null {
  const p = s.prompts.find((q) => q.player === m);
  if (p) return { type: 'answer', prompt: p.id, ...answerFor(s, m, p, rnd) };
  if (!canManage(s, m)) return null;
  return manageAction(s, m, rnd);
}
const pick = <T>(a: T[], rnd: () => number) => a[Math.floor(rnd() * a.length)];
const value = (id: string) => PLAYER[id].stars * 10 + PLAYER[id].injury * -0.1;

function answerFor(s: State, m: number, p: Prompt, rnd: () => number): any {
  const mg = s.managers[m];
  switch (p.kind) {
    case 'placeStadium': return { tile: pick(s.tiles.map((t, i) => (t.type !== 'water' && t.stadium === null ? i : -1)).filter((i) => i >= 0), rnd) };
    case 'placeNetwork': return { tile: pick(s.tiles.map((_, i) => i).filter((i) => canBuildOn(s, m, i, true)), rnd) };
    case 'seven': return { choice: mg.squad.length < squadCap(mg) && rnd() < 0.5 ? 'player' : 'prestige' };
    case 'pick': {
      const idx = p.data.cards.map((_: any, i: number) => i);
      if (p.data.type === 'player') idx.sort((a: number, b: number) => value(p.data.cards[b].id) - value(p.data.cards[a].id));
      return { picks: idx.slice(0, Math.max(p.data.min, Math.min(p.data.max, 1))) };
    }
    case 'overhaul': return { take: [], drop: [] };
    case 'handFull': {
      const worst = [...mg.squad].sort((a, b) => value(a.id) - value(b.id))[0];
      const cost = Math.max(0, PLAYER[worst.id].stars - mg.invActive.filter((x) => x === 'release_clause').length);
      return value(p.data.card.id) > value(worst.id) && mg.res.gold >= cost ? { discardUid: worst.uid } : { auction: true };
    }
    case 'bid': return { amount: Math.min(mg.res.gold, rnd() < 0.5 ? 0 : Math.floor(rnd() * (PLAYER[p.data.card.id].stars + 1))) };
    case 'squad': return { uids: [...mg.squad].sort((a, b) => value(b.id) - value(a.id)).slice(0, 3).map((q) => q.uid) };
    case 'window': {
      const cards = windowCards(s, m, p.data.stage), md = s.md!;
      if (!cards.length || rnd() < 0.3) return { pass: true };
      const id = cards[0], target = md.squad.filter((f) => f.status === 'ok')[0];
      if (id === 'expert_analysis') return { play: id, dir: md.manager === m ? 'down' : 'up' };
      if (id === 'rescheduling' && (md.manager !== m || MATCHDAY[md.card].tier < 3)) return { pass: true };
      return { play: id, uid: target?.uid };
    }
    case 'replace': { const c = mg.squad.find((q) => !s.md!.squad.some((f) => f.uid === q.uid)); return { uid: c ? c.uid : null }; }
    case 'injury': return { use: p.data.options[0] };
    case 'bonus': {
      const md = s.md!, opts = bonusOptions(s, md);
      for (const o of opts) {
        const c = md.squad.filter((f) => f.status === 'ok' && (o.key !== 'captain' || !f.captainUsed)).sort((a, b) => Math.min(...a.base.map((d) => d.v)) - Math.min(...b.base.map((d) => d.v)))[0];
        if (c && Math.min(...c.base.map((d) => d.v)) <= 2) return { ability: o.key, uid: c.uid };
      }
      return { done: true };
    }
    case 'audit': {
      const d: Record<string, number> = { gold: 0, staff: 0, grit: 0, fans: 0 }, have = { ...mg.res };
      for (let i = 0; i < p.data.count; i++) { const r = [...RES].sort((a, b) => have[b] - have[a])[0]; have[r]--; d[r]++; }
      return { discard: d };
    }
    case 'trade': return { accept: false };
    default: return {};
  }
}

function manageAction(s: State, m: number, rnd: () => number): any {
  const mg = s.managers[m];
  const tryAct = (a: any) => { try { act(s, m, a); return a; } catch (e) { if (e instanceof RuleError) return null; throw e; } };
  for (const id of mg.invHand) {
    if (id === 'medical_insurance') continue;
    const others = s.managers.map((_, i) => i).filter((i) => i !== m);
    const target = pick(others, rnd), tg = s.managers[target];
    const tiles = s.tiles.map((_, i) => i);
    const a = tryAct({ type: 'activate', id, target, inv: tg.invActive[0], tile: id === 'regional_partnership' ? pick(tiles.filter((i) => canBuildOn(s, m, i, true)), rnd) : mg.stadiumTile,
      token: (() => { const t = s.tiles[mg.stadiumTile].token ?? 6; return t + 1 === 7 ? 8 : Math.min(12, t + 1) === t ? t - 1 : t + 1; })() });
    if (a) return a;
  }
  for (const id of mg.prestige) {
    if (PRESTIGE[id].timing !== 'During your Guild Management Phase' || rnd() < 0.5) continue;
    const others = s.managers.map((_, i) => i).filter((i) => i !== m), target = pick(others, rnd), tg = s.managers[target];
    const tile = s.tiles.findIndex((t) => t.networks.includes(target) || (id === 'bandit_raid' && t.academy === target));
    const a = tryAct({ type: 'prestige', id, target, tile, uid: id === 'underhanded_deal' ? tg.squad[0]?.uid : [...mg.squad].sort((x, y) => value(x.id) - value(y.id))[0]?.uid });
    if (a && !(id === 'dark_ritual' && mg.squad.length < 3)) return a;
  }
  for (let i = 0; i < s.tiles.length; i++) if (s.tiles[i].networks.includes(m) && s.tiles[i].academy === null && canAfford(mg, buildCost(mg, 'academy'))) return { type: 'upgrade', tile: i };
  if (canAfford(mg, COSTS.network)) { const spots = s.tiles.map((_, i) => i).filter((i) => canBuildOn(s, m, i)); if (spots.length) return { type: 'build', tile: pick(spots, rnd) }; }
  if (transferWindow(s) && mg.windowDraws < 2 && canAfford(mg, COSTS.playerDraw) && rnd() < 0.7) return { type: 'craft', item: 'playerDraw' };
  if (canAfford(mg, COSTS.investment) && rnd() < 0.6) return { type: 'craft', item: 'investment' };
  if (canAfford(mg, COSTS.prestige) && rnd() < 0.6) return { type: 'craft', item: 'prestige' };
  for (const r of RES) if (mg.res[r] >= (r === 'fans' ? 7 : 7)) { const want = [...RES].filter((x) => x !== r).sort((a, b) => mg.res[a] - mg.res[b])[0]; return { type: 'exchange', give: r, get: want }; }
  return { type: 'endManage' };
}
export { INVESTMENT, current };
