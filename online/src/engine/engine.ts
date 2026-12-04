import {
  CARDS, COSTS, INVESTMENT, MATCHDAY, NOT_IMPLEMENTED, PLAYER, PRESTIGE, RES, ROUNDS, STADIUM, TILE_RES,
  type Assets, type Die, type Fielded, type Manager, type MatchdayState, type PC, type Prompt, type Res, type State, type Task, type Tile, type TileType,
} from './types';

// ---------------------------------------------------------------- helpers
export class RuleError extends Error {}
const fail = (msg: string): never => { throw new RuleError(msg); };
const need = (cond: unknown, msg: string) => { if (!cond) fail(msg); };

function rand(s: State): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const d6 = (s: State) => 1 + Math.floor(rand(s) * 6);
function shuffle<T>(s: State, a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(s) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const log = (s: State, msg: string) => { s.log.push(msg); if (s.log.length > 300) s.log.splice(0, s.log.length - 300); };
const nm = (s: State, m: number) => s.managers[m].name;
const count = <T>(a: T[], x: T) => a.filter((y) => y === x).length;
const has = (m: Manager, inv: string) => m.invActive.includes(inv);

export const COLS = 4;
export function neighbours(i: number): number[] {
  const r = Math.floor(i / COLS), c = i % COLS, out: number[] = [];
  const add = (rr: number, cc: number) => { if (rr >= 0 && rr < 4 && cc >= 0 && cc < COLS) out.push(rr * COLS + cc); };
  add(r, c - 1); add(r, c + 1);
  const off = r % 2 === 0 ? -1 : 0; // even rows sit half a tile to the left of odd rows
  add(r - 1, c + off); add(r - 1, c + off + 1); add(r + 1, c + off); add(r + 1, c + off + 1);
  return out;
}
export const squadCap = (m: Manager) => (has(m, 'club_acquisition') ? 7 : 5);
export const hasAcademy = (s: State, m: number) => s.tiles.some((t) => t.academy === m);
export const current = (s: State) => s.order[s.turn];
export const transferWindow = (s: State) => s.phase === 'manage' && (s.round === 5 || s.round === 9);
export const canManage = (s: State, m: number) =>
  (s.phase === 'manage' || s.phase === 'finalManage') && !s.queue.length && !s.prompts.length && current(s) === m;

function drawCard(s: State, deck: string): string | null {
  if (!s.decks[deck].length && s.discards[deck].length) { s.decks[deck] = shuffle(s, s.discards[deck]); s.discards[deck] = []; }
  return s.decks[deck].pop() ?? null;
}
function drawPlayerCard(s: State, maxStar: number): PC | null {
  for (let i = 0; i < 200; i++) {
    const id = drawCard(s, 'player');
    if (!id) return null;
    if (PLAYER[id].stars <= maxStar) return { uid: s.uidNext++, id };
    s.discards.player.push(id);
  }
  return null;
}
function gain(s: State, m: number, res: Res, n: number, drawn = true) {
  if (n <= 0) return;
  if (drawn && res === 'gold' && s.recession && s.recession.by !== m) { log(s, `${nm(s, m)} cannot draw Gold during the Recession.`); return; }
  s.managers[m].res[res] += n;
}
function lose(s: State, m: number, res: Res, n: number): number {
  const k = Math.min(n, s.managers[m].res[res]);
  s.managers[m].res[res] -= k;
  return k;
}
export function canAfford(m: Manager, cost: Partial<Record<Res, number>>) { return RES.every((r) => m.res[r] >= (cost[r] ?? 0)); }
function pay(s: State, m: number, cost: Partial<Record<Res, number>>) {
  need(canAfford(s.managers[m], cost), 'You cannot afford that.');
  for (const r of RES) s.managers[m].res[r] -= cost[r] ?? 0;
}
export function buildCost(m: Manager, item: 'network' | 'academy', fans?: Res): Partial<Record<Res, number>> {
  const cost = { ...COSTS[item] };
  if (fans) {
    need(has(m, 'fan_volunteering'), 'You need Fan Volunteering for that.');
    need(fans !== 'fans' && (cost[fans] ?? 0) > 0, 'That resource is not part of the cost.');
    cost[fans]! -= 1; cost.fans = (cost.fans ?? 0) + 2;
  }
  return cost;
}
export function canBuildOn(s: State, m: number, i: number, anywhere = false): boolean {
  const t = s.tiles[i];
  if (!t || t.type === 'water' || t.stadium !== null || t.academy !== null || t.networks.includes(m)) return false;
  if (anywhere) return true;
  return neighbours(i).some((j) => { const n = s.tiles[j]; return n.stadium === m || n.academy === m || n.networks.includes(m); });
}
function removePlayer(s: State, m: number, uid: number): PC {
  const sq = s.managers[m].squad, i = sq.findIndex((p) => p.uid === uid);
  need(i >= 0, 'That Player is not in the squad.');
  const [pc] = sq.splice(i, 1);
  return pc;
}
const discardPlayer = (s: State, pc: PC) => s.discards.player.push(pc.id);
function prompt(s: State, player: number, kind: string, data: any = {}) { s.prompts.push({ id: s.promptSeq++, player, kind, data }); }
const releaseCost = (m: Manager, pc: PC) => Math.max(0, PLAYER[pc.id].stars - count(m.invActive, 'release_clause'));

// ---------------------------------------------------------------- setup
export interface Seat { id: string; name: string; bot: boolean }
export function createGame(seats: Seat[], seed = Date.now() % 2147483647): State {
  need(seats.length >= 2 && seats.length <= 6, 'The game needs 2 to 6 Managers.');
  const s: State = {
    seed, rng: seed | 0, managers: [], order: [], turn: 0, round: 1, phase: 'setup', tiles: [], decks: {}, discards: {}, uidNext: 1,
    queue: [], prompts: [], promptSeq: 1, md: null, lastMd: null, lastRoll: null, log: [], recession: null, auction: null, cup: null, winner: null, version: 0,
  };
  const expand = (a: { id: string; count?: number }[], skip: string[] = []) => a.flatMap((c) => (skip.includes(c.id) ? [] : Array(c.count ?? 1).fill(c.id)));
  s.decks = {
    player: shuffle(s, expand(CARDS.players)), matchday: shuffle(s, expand(CARDS.matchdays)),
    prestige: shuffle(s, expand(CARDS.prestige, NOT_IMPLEMENTED.prestige)), investment: shuffle(s, expand(CARDS.investments, NOT_IMPLEMENTED.investments)),
    stadium: shuffle(s, CARDS.stadiums.flatMap((c) => [c.id, c.id])),
  };
  s.discards = { player: [], matchday: [], prestige: [], investment: [], stadium: [] };
  const bag: TileType[] = shuffle(s, [...Array(6).fill('village'), ...Array(6).fill('market'), ...Array(6).fill('metropolis'), ...Array(3).fill('water')]).slice(0, 16);
  const tokens = shuffle(s, [2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12]);
  s.tiles = bag.map((type) => ({ type, token: type === 'water' ? null : tokens.pop()!, stadium: null, networks: [], academy: null }));
  s.managers = seats.map((p) => ({
    id: p.id, name: p.name, bot: p.bot, stadium: '', stadiumTile: -1, res: { gold: 3, staff: 0, grit: 0, fans: 0 }, squad: [], prestige: [], invHand: [], invActive: [],
    lp: 0, w: 0, d: 0, l: 0, bonusVP: 0, windowDraws: 0,
  }));
  s.order = shuffle(s, seats.map((_, i) => i));
  log(s, `Turn order: ${s.order.map((m) => nm(s, m)).join(', ')}.`);
  s.queue = [
    ...s.order.map((m) => ({ t: 'placeStadium', m })), ...[...s.order].reverse().map((m) => ({ t: 'placeNetwork', m })), { t: 'deal' }, { t: 'turnStart' },
  ];
  run(s);
  return s;
}

// ---------------------------------------------------------------- task runner
function run(s: State) {
  let guard = 0;
  while (!s.prompts.length && s.queue.length) {
    if (++guard > 5000) fail('Engine loop did not settle.');
    const t = s.queue.shift()!;
    TASKS[t.t](s, t);
  }
}
const front = (s: State, ...tasks: Task[]) => s.queue.unshift(...tasks);

function addPlayer(s: State, m: number, card: PC) {
  const mg = s.managers[m];
  if (mg.squad.length < squadCap(mg)) { mg.squad.push(card); log(s, `${mg.name} signs ${PLAYER[card.id].name} (${PLAYER[card.id].stars}★).`); }
  else prompt(s, m, 'handFull', { card });
}

function matchdayTasks(): Task[] {
  return [{ t: 'mdDraw' }, { t: 'window', stage: 'card' }, { t: 'mdSquad' }, { t: 'window', stage: 'pre' }, { t: 'mdRoll' }, { t: 'mdBonusDice' },
    { t: 'mdBonus' }, { t: 'window', stage: 'counter' }, { t: 'mdResult' }, { t: 'window', stage: 'after' }, { t: 'mdApply' }, { t: 'turnEnd' }];
}

const TASKS: Record<string, (s: State, t: Task) => void> = {
  placeStadium: (s, t) => prompt(s, t.m, 'placeStadium'),
  placeNetwork: (s, t) => prompt(s, t.m, 'placeNetwork'),
  deal(s) {
    for (const m of s.order) for (let i = 0; i < 3; i++) { const pc = drawPlayerCard(s, 2); if (pc) s.managers[m].squad.push(pc); }
    log(s, 'Each Manager draws three 1- or 2-Star Players and starts with 3 Gold.');
  },
  turnStart(s) {
    const m = current(s), mg = s.managers[m];
    s.phase = 'manage'; mg.windowDraws = 0; s.lastMd = null;
    log(s, `— Matchday ${s.round}: ${mg.name}'s turn —`);
    gain(s, m, 'fans', 1);
    gain(s, m, STADIUM[mg.stadium].provides, 1);
    gain(s, m, 'fans', count(mg.invActive, 'stadium_upgrade')); gain(s, m, 'grit', count(mg.invActive, 'community_programs'));
    gain(s, m, 'gold', count(mg.invActive, 'hospitality_suites')); gain(s, m, 'staff', count(mg.invActive, 'corporate_offices'));
    gain(s, m, TILE_RES[s.tiles[mg.stadiumTile].type]!, 1);
    const a = d6(s), b = d6(s), roll = a + b;
    s.lastRoll = [a, b];
    log(s, `${mg.name} rolls ${a} + ${b} = ${roll}.`);
    if (roll === 7) { prompt(s, m, 'seven'); return; }
    const draws: Task[] = [];
    s.tiles.forEach((tile) => {
      if (tile.token !== roll) return;
      const res = TILE_RES[tile.type]!;
      if (tile.stadium !== null) gain(s, tile.stadium, res, 2);
      for (const o of tile.networks) { gain(s, o, res, 1); draws.push({ t: 'drawPlayer', m: o, scouts: true }); }
      if (tile.academy !== null) { gain(s, tile.academy, res, 2); draws.push({ t: 'drawPlayer', m: tile.academy, scouts: true }); }
    });
    front(s, ...draws);
  },
  drawPlayer(s, t) {
    const mg = s.managers[t.m], max = t.max ?? (t.free || hasAcademy(s, t.m) ? 4 : 3);
    const first = drawPlayerCard(s, max);
    if (!first) return;
    if (t.scouts && has(mg, 'experienced_scouts')) {
      const second = drawPlayerCard(s, max);
      if (second) { prompt(s, t.m, 'pick', { type: 'player', cards: [first, second], min: 1, max: 1, why: 'Experienced Scouts: keep one Player.' }); return; }
    }
    addPlayer(s, t.m, first);
  },
  addPlayer: (s, t) => addPlayer(s, t.m, t.card),
  drawPrestige(s, t) {
    const mg = s.managers[t.m], a = drawCard(s, 'prestige');
    if (!a) return;
    const b = has(mg, 'club_ambassadors') ? drawCard(s, 'prestige') : null;
    if (b) prompt(s, t.m, 'pick', { type: 'prestige', cards: [a, b], min: 1, max: 1, why: 'Club Ambassadors: keep one Prestige Card.' });
    else mg.prestige.push(a);
    log(s, `${mg.name} draws a Prestige Card.`);
  },
  drawInvestment(s, t) {
    const mg = s.managers[t.m], a = drawCard(s, 'investment');
    if (!a) return;
    const b = has(mg, 'financial_advisors') ? drawCard(s, 'investment') : null;
    if (b) prompt(s, t.m, 'pick', { type: 'investment', cards: [a, b], min: 1, max: 1, why: 'Financial Advisors: keep one Investment Card.' });
    else mg.invHand.push(a);
    log(s, `${mg.name} draws an Investment Card.`);
    s.managers.forEach((o, i) => { if (i !== t.m) gain(s, i, 'gold', count(o.invActive, 'stock_portfolio')); });
  },
  // ---- matchday
  mdDraw(s) {
    s.phase = 'matchday';
    const card = drawCard(s, 'matchday')!;
    s.md = { manager: current(s), card, ratingMod: 0, crunch: false, shoddy: false, squad: [], ones: 0, rolled: false, uses: {} };
    log(s, `${nm(s, current(s))} draws ${MATCHDAY[card].name} (Win ${MATCHDAY[card].win}, Draw ${MATCHDAY[card].draw}).`);
  },
  window(s, t) {
    for (const m of s.order) if (windowCards(s, m, t.stage).length) prompt(s, m, 'window', { stage: t.stage });
  },
  mdSquad(s) {
    if (s.managers[s.md!.manager].squad.length) prompt(s, s.md!.manager, 'squad', {});
  },
  mdRoll(s) {
    const md = s.md!;
    rollSquad(s, md);
    const mg = s.managers[md.manager];
    for (const f of md.squad) {
      if (f.status !== 'injured' && f.status !== 'critical') continue;
      const options: string[] = [];
      if (mg.prestige.includes('peg_leg')) options.push('peg_leg');
      if (f.status === 'critical' && (mg.invHand.includes('medical_insurance') || mg.invActive.includes('medical_insurance'))) options.push('medical_insurance');
      if (options.length) prompt(s, md.manager, 'injury', { uid: f.uid, status: f.status, options });
    }
  },
  mdBonusDice(s) { finishInjuries(s, s.md!); rollBonusDice(s, s.md!); },
  mdBonus(s) { if (bonusOptions(s, s.md!).length) prompt(s, s.md!.manager, 'bonus', {}); },
  mdResult(s) {
    const md = s.md!, card = MATCHDAY[md.card];
    const pen = card.type === 'counter_attack' ? 4 : 3;
    md.score = computeScore(md);
    md.win = card.win + md.ratingMod + pen * md.ones; md.draw = card.draw + md.ratingMod + pen * md.ones;
    md.result = md.score >= md.win ? 'win' : md.score >= md.draw ? 'draw' : 'loss';
    if (md.result === 'loss' && md.draw - md.score < 6 && md.squad.some((f) => f.id === 'poacher' && f.status === 'ok')) { md.result = 'draw'; md.poacher = true; }
    log(s, `${nm(s, md.manager)} scores ${md.score} against Win ${md.win} / Draw ${md.draw}: ${md.result.toUpperCase()}${md.poacher ? ' (Poacher)' : ''}.`);
  },
  mdApply(s) {
    const md = s.md!, m = md.manager, mg = s.managers[m], card = MATCHDAY[md.card], r = md.result!;
    if (r === 'win') { mg.lp += 3; mg.w++; } else if (r === 'draw') { mg.lp += 1; mg.d++; } else mg.l++;
    if (card.type === 'derby_day') { if (r === 'win') gain(s, m, 'fans', 2); if (r === 'loss') lose(s, m, 'fans', 2); }
    if (card.type === 'grudge_match') { if (r === 'win') gain(s, m, 'grit', 2); if (r === 'loss') lose(s, m, 'grit', 2); if (r === 'draw') gain(s, m, 'grit', 1); }
    if (card.type === 'possession' && r === 'loss') lose(s, m, 'staff', 1);
    if (card.type === 'geigen_press' && r === 'loss') lose(s, m, 'grit', 1);
    if (card.type === 'dark_arts') {
      if (r === 'win') gain(s, m, 'grit', 1);
      if (r === 'loss' && mg.prestige.length) { const i = Math.floor(rand(s) * mg.prestige.length); s.discards.prestige.push(mg.prestige.splice(i, 1)[0]); log(s, `${mg.name} discards a Prestige Card.`); }
    }
    if (r === 'win') { gain(s, m, 'fans', count(mg.invActive, 'major_kit_deal')); gain(s, m, 'gold', count(mg.invActive, 'major_shirt_sponsorship')); }
    for (const f of md.squad) {
      if (f.status === 'withdrawn') continue;
      if (f.id === 'flair_forward' || f.id === 'star_forward') gain(s, m, 'fans', 1);
      if (f.id === 'captain') gain(s, m, 'grit', 1);
      if (f.id === 'charlatan' && f.base.some((d) => d.v === 6)) gain(s, m, 'grit', 1);
    }
    s.discards.matchday.push(md.card);
    s.lastMd = md; s.md = null;
    if (!mg.squad.length) front(s, { t: 'drawPlayer', m });
  },
  turnEnd(s) {
    const m = current(s);
    if (s.recession && s.recession.by === m) { if (s.recession.armed) { s.recession = null; log(s, 'The Recession ends.'); } else s.recession.armed = true; }
    s.turn++;
    if (s.turn >= s.order.length) { s.turn = 0; s.round++; }
    front(s, s.round > ROUNDS ? { t: 'leagueEnd' } : { t: 'turnStart' });
  },
  leagueEnd(s) {
    awardLeagueVP(s);
    s.phase = 'finalManage'; s.turn = 0; s.round = ROUNDS;
    log(s, 'The Great League is over. Each Manager takes one final Guild Management phase before the Kingdom Cup.');
  },
  // ---- cup
  cupStart(s) {
    s.phase = 'cup';
    const alive = standings(s);
    s.cup = { matches: [] };
    const n = alive.length, pairs: number[][] = [];
    if (n > 4) { const low = alive.slice(4 - (n - 4)); for (let i = 0; i < low.length / 2; i++) pairs.push([low[i], low[low.length - 1 - i]]); }
    front(s, { t: 'cupNext', alive, pairs, stage: 'Opening Round' });
  },
  cupNext(s, t) {
    let { alive, pairs, stage } = t as unknown as { alive: number[]; pairs: number[][]; stage: string };
    const last = s.cup!.matches[s.cup!.matches.length - 1];
    if (last && last.winner !== undefined && t.played) alive = alive.filter((m) => m !== (last.winner === last.a ? last.b : last.a));
    if (pairs.length) { const [a, b] = pairs[0]; front(s, { t: 'cupMatch', a, b, stage }, { t: 'cupNext', alive, pairs: pairs.slice(1), stage, played: true }); return; }
    if (alive.length <= 1) { front(s, { t: 'finish', champion: alive[0] }); return; }
    if (alive.length === 2) front(s, { t: 'cupNext', alive, pairs: [[alive[0], alive[1]]], stage: 'Final' });
    else if (alive.length === 3) front(s, { t: 'cupNext', alive, pairs: [[alive[1], alive[2]]], stage: 'Semifinal' });
    else { const sh = shuffle(s, [...alive]); front(s, { t: 'cupNext', alive, pairs: [[sh[0], sh[1]], [sh[2], sh[3]]], stage: 'Semifinal' }); }
  },
  cupMatch(s, t) {
    const mk = (m: number): MatchdayState => ({ manager: m, card: drawCard(s, 'matchday')!, ratingMod: 0, crunch: false, shoddy: false, squad: [], ones: 0, rolled: false, uses: {}, cup: true });
    s.cup!.matches.push({ stage: t.stage, a: t.a, b: t.b });
    s.cup!.pending = { a: mk(t.a), b: mk(t.b), match: s.cup!.matches.length - 1 };
    log(s, `Kingdom Cup ${t.stage}: ${nm(s, t.a)} v ${nm(s, t.b)}.`);
    for (const side of ['a', 'b'] as const) if (s.managers[t[side]].squad.length) prompt(s, t[side], 'squad', { cup: true, side });
    front(s, { t: 'cupResolve' });
  },
  cupResolve(s) {
    const p = s.cup!.pending!, match = s.cup!.matches[p.match], score: number[] = [];
    for (const md of [p.a, p.b]) {
      rollSquad(s, md); finishInjuries(s, md); rollBonusDice(s, md); autoBonus(s, md);
      md.score = computeScore(md) - 3 * md.ones;
      score.push(md.score);
      s.discards.matchday.push(md.card);
      if (!s.managers[md.manager].squad.length) { const pc = drawPlayerCard(s, hasAcademy(s, md.manager) ? 4 : 3); if (pc) s.managers[md.manager].squad.push(pc); }
    }
    let [x, y] = score, note = '';
    if (x === y) { x = d6(s) + d6(s) + d6(s); y = d6(s) + d6(s) + d6(s); note = `Penalty Shootout ${x}–${y}`; while (x === y) { x = d6(s); y = d6(s); note += `, then ${x}–${y}`; } }
    match.scoreA = score[0]; match.scoreB = score[1]; match.note = note; match.winner = x > y ? match.a : match.b;
    const w = s.managers[match.winner]; w.w++; s.managers[match.winner === match.a ? match.b : match.a].l++;
    log(s, `${nm(s, match.a)} ${score[0]} – ${score[1]} ${nm(s, match.b)}${note ? ` (${note})` : ''}. ${w.name} wins.`);
  },
  finish(s, t) {
    s.cup!.pending = undefined;
    for (const [i, mg] of s.managers.entries()) {
      mg.vp = mg.vp ?? {};
      if (i === t.champion) mg.vp['Kingdom Cup Champion'] = 3;
      if (mg.bonusVP) mg.vp['Prestige Cards'] = mg.bonusVP;
      mg.total = Object.values(mg.vp).reduce((a, b) => a + b, 0);
    }
    const key = (m: number) => { const g = s.managers[m]; return [g.total!, g.w, infrastructure(s, m), RES.reduce((a, r) => a + g.res[r], 0)]; };
    const rank = s.managers.map((_, i) => i).sort((a, b) => { const ka = key(a), kb = key(b); for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i]; return 0; });
    s.winner = rank[0]; s.phase = 'done';
    log(s, `${nm(s, t.champion)} wins the Kingdom Cup. ${nm(s, s.winner)} wins the season with ${s.managers[s.winner].total} Victory Points!`);
  },
};

// ---------------------------------------------------------------- matchday maths
const ATTACKERS = ['sprinter', 'big_lad', 'winger', 'striker', 'flair_forward', 'poacher', 'star_forward'];
const DEFENDERS = ['defender', 'sweeper', 'skilled_defender', 'master_defender'];
const SIX_BONUS = ['winger', 'flair_forward', 'star_forward'];
const AURA: Record<string, number> = { midfielder: 1, engine: 2, sweeper: 1 };
const REROLLS: Record<string, number> = { defender: 1, skilled_defender: 2, master_defender: 2 };
const SAVES: Record<string, number> = { shot_stopper: 1, goalkeeper: 2, legendary_keeper: 2 };

function field(pc: PC): Fielded { return { uid: pc.uid, id: pc.id, mentor: pc.mentor, base: [], bonus: [], status: 'ok', baseSum: 0 }; }

function rollSquad(s: State, md: MatchdayState) {
  const mg = s.managers[md.manager];
  let medicine = count(mg.invActive, 'sports_medicine_centre');
  for (const f of md.squad) {
    if (f.status !== 'ok') continue;
    const def = PLAYER[f.id];
    let n = def.stars;
    while (n-- > 0) { const v = d6(s); f.base.push({ v }); let x = v; while (x === 6) { x = d6(s); f.base.push({ v: x, x: true }); } }
    md.ones += f.base.filter((d) => d.v === 1).length;
    f.baseSum = f.base.reduce((a, d) => a + d.v, 0);
    const grade = (shift: number) => (f.baseSum <= def.critical + shift ? 'critical' : f.baseSum <= def.injury + shift || (md.shoddy && f.base.some((d) => d.v === 1)) ? 'injured' : 'ok');
    const shift = md.crunch ? 1 : 0;
    let status = grade(shift);
    if (status !== 'ok' && medicine > 0 && grade(shift - 1) !== status) { status = grade(shift - 1); medicine--; log(s, `The Sports Medicine Centre treats ${def.name}.`); }
    f.status = status as Fielded['status'];
    log(s, `${def.name} rolls ${f.base.map((d) => d.v).join(', ')}${f.status !== 'ok' ? ` — ${f.status === 'critical' ? 'CRITICAL INJURY' : 'injured'}` : ''}.`);
  }
  md.rolled = true;
}
function finishInjuries(s: State, md: MatchdayState) {
  for (const f of md.squad) if (f.status === 'critical') {
    const sq = s.managers[md.manager].squad, i = sq.findIndex((p) => p.uid === f.uid);
    if (i >= 0) { discardPlayer(s, sq.splice(i, 1)[0]); log(s, `${PLAYER[f.id].name} is lost to a Critical Injury.`); }
  }
}
function rollBonusDice(s: State, md: MatchdayState) {
  const ok = md.squad.filter((f) => f.status === 'ok'), type = MATCHDAY[md.card].type;
  for (const f of ok) {
    const add = (n: number, src: number, why: string) => { for (let i = 0; i < Math.abs(n); i++) f.bonus.push({ v: Math.sign(n) * d6(s), src, why }); };
    add(PLAYER[f.id].matchups[type] ?? 0, f.uid, MATCHDAY[md.card].typeName);
    if (f.mentor) add(1, f.uid, 'Legendary Mentor');
    if (f.id === 'striker' && ok.some((o) => o.id === 'winger')) add(1, f.uid, 'alongside a Winger');
    for (const o of ok) {
      if (o.uid === f.uid) continue;
      if (o.id === 'playmaker' && ATTACKERS.includes(f.id)) add(1, o.uid, 'Playmaker');
      if (o.id === 'maestro' && ATTACKERS.includes(f.id)) add(2, o.uid, 'Maestro');
      if (o.id === 'legendary_keeper' && DEFENDERS.includes(f.id)) add(1, o.uid, 'Legendary Keeper');
    }
  }
  const mg = s.managers[md.manager];
  md.uses = { reroll_lowest: ok.reduce((a, f) => a + (REROLLS[f.id] ?? 0), 0), training_ground: has(mg, 'training_ground') ? 2 : 0 };
}
export function playerScore(md: MatchdayState, f: Fielded): number {
  if (f.status !== 'ok') return 0;
  const ok = md.squad.filter((o) => o.status === 'ok'), lowBlock = MATCHDAY[md.card].type === 'low_block' && !md.cup;
  let t = f.base.reduce((a, d) => a + (d.x && lowBlock ? Math.min(3, d.v) : d.v), 0);
  t += f.bonus.reduce((a, b) => a + b.v, 0);
  if (f.id === 'striker') t += 1;
  if (SIX_BONUS.includes(f.id)) t += 2 * f.base.filter((d) => d.v === 6).length;
  for (const o of ok) { t += AURA[o.id] ?? 0; if (o.id === 'goalkeeper' && DEFENDERS.includes(f.id)) t += 1; }
  return t;
}
export function computeScore(md: MatchdayState): number {
  const ok = md.squad.filter((f) => f.status === 'ok');
  let total = ok.reduce((a, f) => a + playerScore(md, f), 0);
  const saves = ok.reduce((a, f) => a + (SAVES[f.id] ?? 0), 0), ones = ok.reduce((a, f) => a + f.base.filter((d) => d.v === 1).length, 0);
  total += Math.min(saves, ones); // each save turns a 1 into a 2
  return total;
}
function rerollLowest(s: State, md: MatchdayState, f: Fielded, n = 1, highest = false) {
  const idx = f.base.map((_, i) => i).sort((a, b) => (highest ? f.base[b].v - f.base[a].v : f.base[a].v - f.base[b].v)).slice(0, n);
  for (const i of idx) { const v = d6(s); log(s, `${PLAYER[f.id].name} re-rolls a ${f.base[i].v} into a ${v}.`); f.base[i].v = v; if (v === 1) md.ones++; }
}
export function bonusOptions(s: State, md: MatchdayState): { key: string; label: string; uses: number; prestige?: boolean }[] {
  const out: { key: string; label: string; uses: number; prestige?: boolean }[] = [], mg = s.managers[md.manager];
  const ok = md.squad.filter((f) => f.status === 'ok');
  if (!ok.length) return out;
  if (md.uses.reroll_lowest > 0) out.push({ key: 'reroll_lowest', label: 'Defender: re-roll a Player\'s lowest die', uses: md.uses.reroll_lowest });
  if (md.uses.training_ground > 0) out.push({ key: 'training_ground', label: 'Training Ground: re-roll a Player\'s lowest die', uses: md.uses.training_ground });
  if (ok.some((f) => f.id === 'captain') && ok.some((f) => !f.captainUsed)) out.push({ key: 'captain', label: 'Captain: re-roll a Player\'s lowest die', uses: ok.filter((f) => !f.captainUsed).length });
  if (!md.cup) for (const id of ['o_a_r_orb_assistant_referee', 'motivational_speech']) if (mg.prestige.includes(id)) out.push({ key: id, label: `Play ${PRESTIGE[id].name}`, uses: 1, prestige: true });
  return out;
}
function useBonus(s: State, md: MatchdayState, key: string, uid: number) {
  const opt = bonusOptions(s, md).find((o) => o.key === key);
  need(opt, 'That bonus is not available.');
  const f = md.squad.find((x) => x.uid === uid && x.status === 'ok');
  if (!f) return fail('Choose one of your fielded Players.');
  const mg = s.managers[md.manager];
  if (key === 'reroll_lowest' || key === 'training_ground') { md.uses[key]--; rerollLowest(s, md, f); }
  else if (key === 'captain') { need(!f.captainUsed, 'The Captain already re-rolled for that Player.'); f.captainUsed = true; rerollLowest(s, md, f); }
  else {
    mg.prestige.splice(mg.prestige.indexOf(key), 1); s.discards.prestige.push(key);
    log(s, `${mg.name} plays ${PRESTIGE[key].name} on ${PLAYER[f.id].name}.`);
    if (key === 'motivational_speech') for (const d of f.base) d.v = Math.max(d.v, d6(s));
    else rerollLowest(s, md, f, 2);
  }
}
/** Used in Kingdom Cup matches, where bonuses are applied automatically: re-roll any die showing 1 or 2. */
function autoBonus(s: State, md: MatchdayState) {
  for (let i = 0; i < 12; i++) {
    const opt = bonusOptions(s, md).find((o) => !o.prestige);
    if (!opt) return;
    const c = md.squad.filter((f) => f.status === 'ok' && (opt.key !== 'captain' || !f.captainUsed) && Math.min(...f.base.map((d) => d.v)) <= 2);
    if (!c.length) return;
    useBonus(s, md, opt.key, c[0].uid);
  }
}
export function windowCards(s: State, m: number, stage: string): string[] {
  const md = s.md;
  if (!md) return [];
  const own = md.manager === m, hand = s.managers[m].prestige, live = md.squad.some((f) => f.status === 'ok');
  const ok = (id: string): boolean => {
    switch (id) {
      case 'expert_analysis': case 'rescheduling': return stage === 'card';
      case 'crunching_tackles': return stage === 'pre' && !own && !md.crunch && live;
      case 'shoddy_pitch': return stage === 'pre' && !own && !md.shoddy && live;
      case 'disciplinary_issue': case 'dragon_attack': return stage === 'pre' && !own && live;
      case 'man_marking': case 'o_a_r_orb_assistant_referee': return stage === 'counter' && !own && live;
      case 'clutch_moment': return stage === 'after' && own && md.result !== 'win' && !md.clutch;
      case 'violent_mob': return stage === 'after' && !own && md.squad.some((f) => s.managers[md.manager].squad.some((p) => p.uid === f.uid));
      default: return false;
    }
  };
  return [...new Set(hand)].filter(ok);
}
function playWindowCard(s: State, m: number, a: any) {
  const md = s.md!, mg = s.managers[m], id: string = a.play;
  need(windowCards(s, m, a.stage).includes(id), 'That card cannot be played now.');
  const target = () => md.squad.find((f) => f.uid === a.uid && f.status === 'ok') ?? fail('Choose one of the fielded Players.');
  const owner = s.managers[md.manager];
  let tf: Fielded | undefined;
  if (['disciplinary_issue', 'man_marking', 'o_a_r_orb_assistant_referee'].includes(id)) tf = target();
  mg.prestige.splice(mg.prestige.indexOf(id), 1); s.discards.prestige.push(id);
  log(s, `${mg.name} plays ${PRESTIGE[id].name}.`);
  switch (id) {
    case 'expert_analysis': { const delta = (d6(s) + d6(s)) * (a.dir === 'up' ? 1 : -1); md.ratingMod += delta; log(s, `Difficulty Ratings change by ${delta > 0 ? '+' : ''}${delta}.`); break; }
    case 'rescheduling': { s.discards.matchday.push(md.card); md.card = drawCard(s, 'matchday')!; md.ratingMod = 0; log(s, `New Matchday: ${MATCHDAY[md.card].name} (Win ${MATCHDAY[md.card].win}, Draw ${MATCHDAY[md.card].draw}).`); break; }
    case 'crunching_tackles': md.crunch = true; break;
    case 'shoddy_pitch': md.shoddy = true; break;
    case 'disciplinary_issue': {
      tf!.status = 'withdrawn'; log(s, `${PLAYER[tf!.id].name} is withdrawn.`);
      if (owner.squad.some((p) => !md.squad.some((f) => f.uid === p.uid))) prompt(s, md.manager, 'replace', {});
      break;
    }
    case 'dragon_attack': {
      const live = md.squad.filter((f) => f.status === 'ok').sort((x, y) => PLAYER[x.id].stars - PLAYER[y.id].stars)[0];
      md.squad.splice(md.squad.indexOf(live), 1); discardPlayer(s, removePlayer(s, md.manager, live.uid));
      log(s, `A dragon carries off ${PLAYER[live.id].name}.`);
      break;
    }
    case 'man_marking': for (const d of tf!.base) { const v = d6(s); if (v < d.v) { d.v = v; if (v === 1) md.ones++; } } log(s, `${PLAYER[tf!.id].name} is man-marked: ${tf!.base.map((d) => d.v).join(', ')}.`); break;
    case 'o_a_r_orb_assistant_referee': rerollLowest(s, md, tf!, 2, true); break;
    case 'clutch_moment': md.result = md.result === 'loss' ? 'draw' : 'win'; md.clutch = true; log(s, `Clutch Moment: the result becomes a ${md.result.toUpperCase()}.`); break;
    case 'violent_mob': {
      const c = md.squad.filter((f) => f.status !== 'withdrawn' && owner.squad.some((p) => p.uid === f.uid)).sort((x, y) => x.baseSum - y.baseSum)[0];
      if (c) { discardPlayer(s, removePlayer(s, md.manager, c.uid)); c.status = 'critical'; log(s, `A violent mob runs ${PLAYER[c.id].name} out of town.`); }
      break;
    }
  }
}

// ---------------------------------------------------------------- scoring
export function standings(s: State): number[] {
  return s.managers.map((_, i) => i).sort((a, b) => {
    const x = s.managers[a], y = s.managers[b];
    return y.lp - x.lp || y.w - x.w || x.l - y.l || s.order.indexOf(a) - s.order.indexOf(b);
  });
}
const infrastructure = (s: State, m: number) => s.tiles.reduce((a, t) => a + (t.networks.includes(m) ? 1 : 0) + (t.academy === m ? 2 : 0), 0);
function awardLeagueVP(s: State) {
  const table = standings(s);
  const most = (f: (m: Manager) => number) => { const top = Math.max(...s.managers.map(f)); return top > 0 ? s.managers.map((m, i) => (f(m) === top ? i : -1)).filter((i) => i >= 0) : []; };
  const fans = most((m) => m.res.fans), market = most((m) => m.invActive.length);
  s.managers.forEach((mg, i) => {
    const vp: Record<string, number> = {};
    if (table[0] === i) vp['Great League Champion'] = 5;
    if (table[1] === i) vp['Great League Runner-Up'] = 2;
    if (fans.length === 1 && fans[0] === i) vp["Fans' Choice"] = 1;
    if (market.length === 1 && market[0] === i) vp['Market Growth'] = 1;
    if (RES.every((r) => mg.res[r] >= 2)) vp['Balanced Club'] = 2;
    const infra = infrastructure(s, i);
    if (infra) vp['Scouting Networks and Academies'] = infra;
    mg.vp = vp;
  });
  log(s, `${nm(s, table[0])} are Great League Champions.`);
}

// ---------------------------------------------------------------- prompt answers
function ownsAssets(s: State, m: number, a: Assets) {
  const mg = s.managers[m];
  for (const r of RES) { const n = a.res?.[r] ?? 0; need(Number.isInteger(n) && n >= 0 && mg.res[r] >= n, `${mg.name} does not have those resources.`); }
  for (const uid of a.players ?? []) need(mg.squad.some((p) => p.uid === uid), `${mg.name} does not have that Player.`);
}
function moveAssets(s: State, from: number, to: number, a: Assets) {
  for (const r of RES) { const n = a.res?.[r] ?? 0; s.managers[from].res[r] -= n; s.managers[to].res[r] += n; }
  for (const uid of a.players ?? []) s.managers[to].squad.push(removePlayer(s, from, uid));
}
const describe = (a: Assets) => [...RES.filter((r) => a.res?.[r]).map((r) => `${a.res![r]} ${r}`), ...(a.players?.length ? [`${a.players.length} Player(s)`] : [])].join(', ') || 'nothing';

function answer(s: State, m: number, a: any) {
  const i = s.prompts.findIndex((p) => p.id === a.prompt && p.player === m);
  need(i >= 0, 'That decision is no longer waiting for you.');
  const p = s.prompts[i], mg = s.managers[m];
  const close = () => { const j = s.prompts.indexOf(p); if (j >= 0) s.prompts.splice(j, 1); };
  switch (p.kind) {
    case 'placeStadium': {
      const t = s.tiles[a.tile];
      need(t && t.type !== 'water' && t.stadium === null, 'Choose an unoccupied land tile.');
      t.stadium = m; mg.stadiumTile = a.tile; mg.stadium = s.decks.stadium.pop()!;
      log(s, `${mg.name} builds ${STADIUM[mg.stadium].name} (provides ${STADIUM[mg.stadium].provides}).`);
      return close();
    }
    case 'placeNetwork': need(canBuildOn(s, m, a.tile, true), 'You cannot place a Scouting Network there.'); s.tiles[a.tile].networks.push(m); log(s, `${mg.name} places a Scouting Network.`); return close();
    case 'seven': {
      need(a.choice === 'prestige' || a.choice === 'player', 'Choose a Prestige Card or a Player.');
      close();
      front(s, a.choice === 'prestige' ? { t: 'drawPrestige', m } : { t: 'drawPlayer', m, max: 3 });
      return;
    }
    case 'pick': {
      const picks: number[] = [...new Set<number>(a.picks ?? [])];
      need(picks.length >= p.data.min && picks.length <= p.data.max && picks.every((x) => Number.isInteger(x) && x >= 0 && x < p.data.cards.length), 'Choose the right number of cards.');
      close();
      p.data.cards.forEach((c: any, k: number) => {
        const keep = picks.includes(k);
        if (p.data.type === 'player') { if (keep) front(s, { t: 'addPlayer', m, card: c }); else discardPlayer(s, c); }
        else if (p.data.type === 'prestige') { if (keep) mg.prestige.push(c); else s.discards.prestige.push(c); }
        else if (keep) mg.invHand.push(c); else s.discards.investment.push(c);
      });
      return;
    }
    case 'overhaul': {
      const take: number[] = [...new Set<number>(a.take ?? [])], drop: number[] = [...new Set<number>(a.drop ?? [])];
      need(take.length <= 3 && take.every((x) => x >= 0 && x < p.data.cards.length) && drop.every((u) => mg.squad.some((q) => q.uid === u)), 'Choose valid Players.');
      const size = mg.squad.length - drop.length + take.length;
      need(size >= 1 && size <= squadCap(mg), 'Your squad must end with 1 to ' + squadCap(mg) + ' Players.');
      for (const u of drop) discardPlayer(s, removePlayer(s, m, u));
      p.data.cards.forEach((c: PC, k: number) => { if (take.includes(k)) mg.squad.push(c); else discardPlayer(s, c); });
      log(s, `${mg.name} overhauls the squad.`);
      return close();
    }
    case 'handFull': {
      const card: PC = p.data.card;
      if (a.auction) {
        close();
        const bidders = s.order.filter((o) => o !== m && s.managers[o].squad.length < squadCap(s.managers[o]));
        if (!bidders.length) { discardPlayer(s, card); log(s, `${PLAYER[card.id].name} is discarded: nobody has room.`); return; }
        s.auction = { card, bids: {}, from: m };
        log(s, `${mg.name} cannot keep ${PLAYER[card.id].name} (${PLAYER[card.id].stars}★), who goes to auction.`);
        for (const o of bidders) prompt(s, o, 'bid', { card });
        return;
      }
      const old = mg.squad.find((q) => q.uid === a.discardUid) ?? fail('Choose a Player to discard, or send the new Player to auction.');
      const cost = releaseCost(mg, old);
      need(mg.res.gold >= cost, `Discarding ${PLAYER[old.id].name} costs ${cost} Gold.`);
      mg.res.gold -= cost; discardPlayer(s, removePlayer(s, m, old.uid)); mg.squad.push(card);
      log(s, `${mg.name} releases ${PLAYER[old.id].name} for ${cost} Gold and signs ${PLAYER[card.id].name}.`);
      return close();
    }
    case 'bid': {
      const amount = Math.floor(Number(a.amount) || 0);
      need(amount >= 0 && amount <= mg.res.gold, 'You cannot bid more Gold than you have.');
      s.auction!.bids[m] = amount; close();
      if (s.prompts.some((q) => q.kind === 'bid')) return;
      const au = s.auction!; s.auction = null;
      const start = s.order.indexOf(au.from);
      const ranked = Object.keys(au.bids).map(Number).filter((o) => au.bids[o] > 0)
        .sort((x, y) => au.bids[y] - au.bids[x] || ((s.order.indexOf(x) - start + 9) % 9) - ((s.order.indexOf(y) - start + 9) % 9));
      if (!ranked.length) { discardPlayer(s, au.card); log(s, `Nobody bids for ${PLAYER[au.card.id].name}.`); return; }
      const w = ranked[0]; s.managers[w].res.gold -= au.bids[w]; s.managers[w].squad.push(au.card);
      log(s, `${nm(s, w)} wins ${PLAYER[au.card.id].name} at auction for ${au.bids[w]} Gold.`);
      return;
    }
    case 'squad': {
      const uids: number[] = [...new Set<number>(a.uids ?? [])];
      need(uids.length >= 1 && uids.length <= 3 && uids.every((u) => mg.squad.some((q) => q.uid === u)), 'Field one to three of your Players.');
      const md = p.data.cup ? s.cup!.pending![p.data.side as 'a' | 'b'] : s.md!;
      md.squad = uids.map((u) => field(mg.squad.find((q) => q.uid === u)!));
      if (!p.data.cup) log(s, `${mg.name} fields ${md.squad.map((f) => PLAYER[f.id].name).join(', ')}.`);
      return close();
    }
    case 'window': {
      if (a.pass) return close();
      playWindowCard(s, m, { ...a, stage: p.data.stage });
      if (!windowCards(s, m, p.data.stage).length) close();
      return;
    }
    case 'replace': {
      const md = s.md!;
      if (a.uid != null) {
        const pc = mg.squad.find((q) => q.uid === a.uid && !md.squad.some((f) => f.uid === q.uid)) ?? fail('Choose a Player who is not already fielded.');
        md.squad.push(field(pc)); log(s, `${mg.name} brings on ${PLAYER[pc.id].name}.`);
      }
      return close();
    }
    case 'injury': {
      const f = s.md!.squad.find((x) => x.uid === p.data.uid)!;
      if (a.use) {
        need(p.data.options.includes(a.use), 'You cannot use that here.');
        if (a.use === 'peg_leg') { mg.prestige.splice(mg.prestige.indexOf('peg_leg'), 1); s.discards.prestige.push('peg_leg'); f.status = f.status === 'critical' ? 'injured' : 'ok'; }
        else { const hand = mg.invHand.includes('medical_insurance') ? mg.invHand : mg.invActive; hand.splice(hand.indexOf('medical_insurance'), 1); s.discards.investment.push('medical_insurance'); f.status = 'injured'; }
        log(s, `${mg.name} uses ${a.use === 'peg_leg' ? 'Peg Leg' : 'Medical Insurance'} on ${PLAYER[f.id].name}.`);
      }
      return close();
    }
    case 'bonus': {
      if (a.done) return close();
      useBonus(s, s.md!, a.ability, a.uid);
      if (!bonusOptions(s, s.md!).length) close();
      return;
    }
    case 'audit': {
      const d = a.discard ?? {};
      let total = 0;
      for (const r of RES) { const n = d[r] ?? 0; need(Number.isInteger(n) && n >= 0 && n <= mg.res[r], 'Choose resources you have.'); total += n; }
      need(total === p.data.count, `Discard exactly ${p.data.count} resources.`);
      for (const r of RES) mg.res[r] -= d[r] ?? 0;
      log(s, `${mg.name} discards ${p.data.count} resources in the League Audit.`);
      return close();
    }
    case 'trade': {
      close();
      const { from, give, get } = p.data as { from: number; give: Assets; get: Assets };
      if (!a.accept) { log(s, `${mg.name} declines ${nm(s, from)}'s offer.`); return; }
      ownsAssets(s, from, give); ownsAssets(s, m, get);
      moveAssets(s, from, m, give); moveAssets(s, m, from, get);
      for (const x of [from, m]) { const g = s.managers[x]; need(g.squad.length >= 1 && g.squad.length <= squadCap(g), `${g.name} must end with 1 to ${squadCap(g)} Players.`); }
      log(s, `${nm(s, from)} trades ${describe(give)} to ${mg.name} for ${describe(get)}.`);
      return;
    }
    default: fail('Unknown decision.');
  }
}

// ---------------------------------------------------------------- guild management actions
function otherManager(s: State, m: number, target: any): number {
  need(Number.isInteger(target) && target >= 0 && target < s.managers.length && target !== m, 'Choose another Manager.');
  return target;
}
function manage(s: State, m: number, a: any) {
  need(canManage(s, m), 'It is not your Guild Management phase.');
  const mg = s.managers[m];
  switch (a.type) {
    case 'build': {
      need(canBuildOn(s, m, a.tile), 'You cannot build a Scouting Network there.');
      pay(s, m, buildCost(mg, 'network', a.fans)); s.tiles[a.tile].networks.push(m);
      return log(s, `${mg.name} builds a Scouting Network.`);
    }
    case 'upgrade': {
      const t = s.tiles[a.tile];
      need(t && t.networks.includes(m) && t.academy === null, 'You need a Scouting Network there to upgrade.');
      pay(s, m, buildCost(mg, 'academy', a.fans)); t.networks = []; t.academy = m;
      return log(s, `${mg.name} upgrades a Scouting Network to an Academy.`);
    }
    case 'craft': {
      if (a.item === 'prestige') { need(s.decks.prestige.length + s.discards.prestige.length, 'No Prestige Cards are left.'); pay(s, m, COSTS.prestige); front(s, { t: 'drawPrestige', m }); }
      else if (a.item === 'investment') { need(s.decks.investment.length + s.discards.investment.length, 'No Investment Cards are left.'); pay(s, m, COSTS.investment); front(s, { t: 'drawInvestment', m }); }
      else if (a.item === 'playerDraw') {
        need(transferWindow(s), 'Player Draws are only available in the Transfer Windows (Matchdays 5 and 9).');
        need(mg.windowDraws < 2, 'You may craft at most two Player Draws per Transfer Window.');
        pay(s, m, COSTS.playerDraw); mg.windowDraws++;
        const cards = [drawPlayerCard(s, 4), drawPlayerCard(s, 4)].filter(Boolean);
        if (cards.length) prompt(s, m, 'pick', { type: 'player', cards, min: 1, max: 1, why: 'Player Draw: keep one Player.' });
      } else fail('Unknown item.');
      return;
    }
    case 'exchange': {
      need(RES.includes(a.give) && RES.includes(a.get) && a.give !== a.get, 'Choose two different resources.');
      pay(s, m, { [a.give]: a.give === 'fans' ? 3 : 4 }); gain(s, m, a.get, 1, false);
      return log(s, `${mg.name} exchanges ${a.give} for 1 ${a.get}.`);
    }
    case 'sell': {
      need(transferWindow(s), 'Players can only be sold in the Transfer Windows.'); need(mg.squad.length > 1, 'You must keep at least one Player.');
      const pc = removePlayer(s, m, a.uid); discardPlayer(s, pc); gain(s, m, 'gold', PLAYER[pc.id].stars, false);
      return log(s, `${mg.name} sells ${PLAYER[pc.id].name} for ${PLAYER[pc.id].stars} Gold.`);
    }
    case 'release': {
      need(mg.squad.length > 1, 'You must keep at least one Player.');
      const pc = mg.squad.find((q) => q.uid === a.uid) ?? fail('Choose one of your Players.');
      pay(s, m, { gold: releaseCost(mg, pc) }); discardPlayer(s, removePlayer(s, m, pc.uid));
      return log(s, `${mg.name} releases ${PLAYER[pc.id].name}.`);
    }
    case 'offerTrade': {
      const to = otherManager(s, m, a.to), give: Assets = a.give ?? {}, get: Assets = a.get ?? {};
      ownsAssets(s, m, give); ownsAssets(s, to, get);
      prompt(s, to, 'trade', { from: m, give, get });
      return log(s, `${mg.name} offers ${nm(s, to)} ${describe(give)} for ${describe(get)}.`);
    }
    case 'activate': return activate(s, m, a);
    case 'prestige': return playPrestige(s, m, a);
    case 'endManage': {
      if (s.phase === 'manage') { front(s, ...matchdayTasks()); return; }
      s.turn++;
      if (s.turn >= s.order.length) { s.turn = 0; front(s, { t: 'cupStart' }); }
      return;
    }
    default: fail('Unknown action.');
  }
}
function activate(s: State, m: number, a: any) {
  const mg = s.managers[m], id: string = a.id, i = mg.invHand.indexOf(id);
  need(i >= 0, 'You do not hold that Investment Card.');
  const def = INVESTMENT[id];
  let target = -1;
  // validate before the card leaves the hand
  if (id === 'lawsuit' || id === 'financial_regulation') target = otherManager(s, m, a.target);
  if (id === 'financial_regulation') need(s.managers[target].invActive.includes(a.inv), 'Choose one of their active Investment Cards.');
  if (id === 'local_investment') {
    const t = s.tiles[a.tile];
    need(t && t.token !== null && Number.isInteger(a.token) && a.token >= 2 && a.token <= 12 && a.token !== 7 && a.token !== t.token && Math.abs(a.token - t.token) <= 2, 'Choose a tile and a new number within 2 of the old one (not 7).');
  }
  if (id === 'regional_partnership') need(canBuildOn(s, m, a.tile, true), 'You cannot build there.');
  mg.invHand.splice(i, 1);
  if (def.oneTime) s.discards.investment.push(id); else mg.invActive.push(id);
  log(s, `${mg.name} activates ${def.name}.`);
  switch (id) {
    case 'marketing_campaign': gain(s, m, 'fans', 4); break;
    case 'shareholder_buy_in': gain(s, m, 'gold', 5); break;
    case 'wage_balancing': gain(s, m, 'gold', mg.squad.length); break;
    case 'lawsuit': { const g = lose(s, target, 'gold', 2); lose(s, target, 'staff', 2); const r = d6(s); if (r >= 3) gain(s, m, 'gold', g, false); log(s, `Lawsuit roll: ${r}. ${r >= 3 ? `${mg.name} is awarded ${g} Gold.` : 'The Gold is lost.'}`); break; }
    case 'league_fines': {
      let targets: number[] = Array.isArray(a.targets) ? [...new Set<number>(a.targets)].filter((o) => o !== m && s.managers[o]) : [];
      if (!targets.length) targets = s.order.filter((o) => o !== m && s.managers[o].res.gold > 0);
      for (const o of targets.slice(0, 3)) gain(s, m, 'gold', lose(s, o, 'gold', 1), false);
      break;
    }
    case 'financial_regulation': { const g = s.managers[target]; g.invActive.splice(g.invActive.indexOf(a.inv), 1); s.discards.investment.push(a.inv); log(s, `${g.name} loses ${INVESTMENT[a.inv].name}.`); break; }
    case 'local_investment': s.tiles[a.tile].token = a.token; break;
    case 'regional_partnership': s.tiles[a.tile].networks.push(m); break;
    case 'squad_overhaul': { const cards = [0, 1, 2, 3].map(() => drawPlayerCard(s, 2)).filter(Boolean); if (cards.length) prompt(s, m, 'overhaul', { cards }); break; }
  }
}
function playPrestige(s: State, m: number, a: any) {
  const mg = s.managers[m], id: string = a.id, i = mg.prestige.indexOf(id);
  need(i >= 0, 'You do not hold that Prestige Card.');
  need(PRESTIGE[id].timing === 'During your Guild Management Phase', 'That card cannot be played during Guild Management.');
  const strip: Record<string, Res> = { financial_irregularities: 'gold', dressing_room_scandal: 'grit', cost_cutting: 'staff', hooliganism: 'fans' };
  let target = -1, pc: PC | undefined;
  if (strip[id] || ['points_deduction', 'bandit_raid', 'greener_grass', 'underhanded_deal'].includes(id)) target = otherManager(s, m, a.target);
  const tile: Tile | undefined = s.tiles[a.tile];
  if (id === 'bandit_raid') need(tile && (tile.networks.includes(target) || tile.academy === target), 'Choose one of their Scouting Networks or Academies.');
  if (id === 'greener_grass') need(tile && tile.networks.includes(target), 'Choose one of their Scouting Networks.');
  if (id === 'legendary_mentor' || id === 'dark_ritual') pc = mg.squad.find((q) => q.uid === a.uid) ?? fail('Choose one of your Players.');
  if (id === 'underhanded_deal') {
    const tg = s.managers[target];
    pc = tg.squad.find((q) => q.uid === a.uid) ?? fail('Choose one of their Players.');
    need(tg.squad.length > 1, 'You cannot take their last Player.');
    need(mg.res.gold >= PLAYER[pc.id].stars, `That costs ${PLAYER[pc.id].stars} Gold.`);
  }
  mg.prestige.splice(i, 1); s.discards.prestige.push(id);
  log(s, `${mg.name} plays ${PRESTIGE[id].name}${target >= 0 ? ` on ${nm(s, target)}` : ''}.`);
  if (strip[id]) { lose(s, target, strip[id], 3); return; }
  switch (id) {
    case 'victory_point': mg.bonusVP += 1; break;
    case 'victory_points': mg.bonusVP += 2; break;
    case 'points_deduction': s.managers[target].lp -= 2; break;
    case 'recession': s.recession = { by: m, armed: false }; break;
    case 'league_audit': s.managers.forEach((g, k) => { const total = RES.reduce((x, r) => x + g.res[r], 0); if (total >= 8) prompt(s, k, 'audit', { count: Math.floor(total / 2) }); }); break;
    case 'bandit_raid': if (tile!.academy === target) { tile!.academy = null; tile!.networks.push(target); } else tile!.networks.splice(tile!.networks.indexOf(target), 1); break;
    case 'greener_grass': {
      tile!.networks.splice(tile!.networks.indexOf(target), 1);
      if (tile!.networks.includes(m)) { tile!.networks = []; tile!.academy = m; log(s, 'The two Scouting Networks combine into an Academy.'); } else tile!.networks.push(m);
      break;
    }
    case 'legendary_mentor': pc!.mentor = true; break;
    case 'local_tryouts': { const cards = [0, 1, 2, 3].map(() => drawPlayerCard(s, 4)).filter(Boolean); if (cards.length) prompt(s, m, 'pick', { type: 'player', cards, min: 0, max: 2, why: 'Local Tryouts: keep up to two Players.' }); break; }
    case 'dark_ritual': {
      const stars = PLAYER[pc!.id].stars; discardPlayer(s, removePlayer(s, m, pc!.uid));
      const cards = Array.from({ length: stars * 2 }, () => drawPlayerCard(s, 4)).filter(Boolean);
      if (cards.length) prompt(s, m, 'pick', { type: 'player', cards, min: 1, max: 1, why: 'Dark Ritual: keep one Player.' });
      break;
    }
    case 'underhanded_deal': mg.res.gold -= PLAYER[pc!.id].stars; front(s, { t: 'addPlayer', m, card: removePlayer(s, target, pc!.uid) }); break;
  }
}

// ---------------------------------------------------------------- public API
/** Applies an action for manager `m` and returns the new state. Throws RuleError (state untouched) if the action is illegal. */
export function act(state: State, m: number, action: any): State {
  const s: State = structuredClone(state);
  need(s.phase !== 'done', 'The game is over.');
  if (action.type === 'answer') answer(s, m, action); else manage(s, m, action);
  run(s);
  s.version++;
  return s;
}
/** Managers the game is currently waiting on. */
export function waitingOn(s: State): number[] {
  if (s.phase === 'done') return [];
  if (s.prompts.length) return [...new Set(s.prompts.map((p) => p.player))];
  return [current(s)];
}
/** What one manager is allowed to see. */
export function viewFor(state: State, m: number): State {
  const s: State = structuredClone(state);
  s.you = m;
  s.deckCounts = Object.fromEntries(Object.entries(s.decks).map(([k, v]) => [k, v.length]));
  s.decks = {}; s.discards = {}; s.queue = s.queue.map((t) => ({ t: t.t })); s.rng = 0; s.seed = 0;
  s.managers.forEach((g, i) => { if (i !== m) { g.prestigeCount = g.prestige.length; g.invHandCount = g.invHand.length; g.prestige = []; g.invHand = []; } });
  s.prompts = s.prompts.map((p) => (p.player === m ? p : { id: p.id, player: p.player, kind: p.kind, data: p.kind === 'trade' ? { from: p.data.from } : {} }));
  if (s.auction) s.auction.bids = Object.fromEntries(Object.keys(s.auction.bids).map((k) => [k, -1]));
  if (s.cup?.pending) for (const side of ['a', 'b'] as const) if (s.cup.pending[side].manager !== m && !s.cup.pending[side].rolled) s.cup.pending[side].squad = [];
  return s;
}
export type { Prompt, Die };
