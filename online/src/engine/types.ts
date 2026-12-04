import cardsJson from './cards.json';

export type Res = 'gold' | 'staff' | 'grit' | 'fans';
export const RES: Res[] = ['gold', 'staff', 'grit', 'fans'];
export type TileType = 'village' | 'market' | 'metropolis' | 'water';
export const TILE_RES: Record<TileType, Res | null> = { village: 'grit', market: 'gold', metropolis: 'staff', water: null };

export interface PlayerDef { id: string; name: string; stars: number; injury: number; critical: number; matchups: Record<string, number>; rules: string[]; flavour: string; count: number }
export interface MatchdayDef { id: string; name: string; type: string; typeName: string; tier: number; venue: string; win: number; draw: number; rule: string; flavour: string; count: number }
export interface PrestigeDef { id: string; name: string; timing: string; text: string; count: number }
export interface InvestmentDef { id: string; name: string; text: string; oneTime: boolean; count: number }
export interface StadiumDef { id: string; name: string; provides: Res; flavour: string }

export const CARDS = cardsJson as unknown as {
  stadiums: StadiumDef[]; players: PlayerDef[]; matchdays: MatchdayDef[]; prestige: PrestigeDef[]; investments: InvestmentDef[];
};
const index = <T extends { id: string }>(a: T[]) => Object.fromEntries(a.map((c) => [c.id, c])) as Record<string, T>;
export const PLAYER = index(CARDS.players);
export const MATCHDAY = index(CARDS.matchdays);
export const PRESTIGE = index(CARDS.prestige);
export const INVESTMENT = index(CARDS.investments);
export const STADIUM = index(CARDS.stadiums);

/** Cards left out of the decks in this version because their effects are not implemented yet. */
export const NOT_IMPLEMENTED = { investments: ['mercenary_contract', 'facility_insurance'], prestige: [] as string[] };

export const COSTS: Record<string, Partial<Record<Res, number>>> = {
  network: { gold: 1, staff: 2 },
  academy: { gold: 2, grit: 2, staff: 1, fans: 1 },
  prestige: { grit: 2, fans: 1 },
  investment: { gold: 2, staff: 1 },
  playerDraw: { gold: 2, staff: 1 },
};

export interface PC { uid: number; id: string; mentor?: boolean }
export interface Manager {
  id: string; name: string; bot: boolean; stadium: string; stadiumTile: number;
  res: Record<Res, number>; squad: PC[]; prestige: string[]; invHand: string[]; invActive: string[];
  lp: number; w: number; d: number; l: number; bonusVP: number; windowDraws: number;
  vp?: Record<string, number>; total?: number;
  /** only present in views of other managers */
  prestigeCount?: number; invHandCount?: number;
}
export interface Tile { type: TileType; token: number | null; stadium: number | null; networks: number[]; academy: number | null }
export interface Die { v: number; x?: boolean }
export interface Fielded { uid: number; id: string; mentor?: boolean; base: Die[]; bonus: { v: number; src: number; why: string }[]; status: 'ok' | 'injured' | 'critical' | 'withdrawn'; baseSum: number; captainUsed?: boolean }
export interface MatchdayState {
  manager: number; card: string; ratingMod: number; crunch: boolean; shoddy: boolean; squad: Fielded[];
  ones: number; rolled: boolean; uses: Record<string, number>; score?: number; win?: number; draw?: number;
  result?: 'win' | 'draw' | 'loss'; clutch?: boolean; poacher?: boolean; cup?: boolean;
}
export interface Prompt { id: number; player: number; kind: string; data: any }
export interface Task { t: string; [k: string]: any }
export interface Assets { res?: Partial<Record<Res, number>>; players?: number[] }
export interface CupMatch { stage: string; a: number; b: number; winner?: number; scoreA?: number; scoreB?: number; note?: string }
export interface State {
  seed: number; rng: number; managers: Manager[]; order: number[]; turn: number; round: number;
  phase: 'setup' | 'manage' | 'matchday' | 'finalManage' | 'cup' | 'done';
  tiles: Tile[]; decks: Record<string, string[]>; discards: Record<string, string[]>; uidNext: number;
  queue: Task[]; prompts: Prompt[]; promptSeq: number; md: MatchdayState | null; lastMd: MatchdayState | null;
  lastRoll: number[] | null; log: string[]; recession: { by: number; armed: boolean } | null;
  auction: { card: PC; bids: Record<number, number>; from: number } | null;
  cup: { matches: CupMatch[]; pending?: { a: MatchdayState; b: MatchdayState; match: number } } | null;
  winner: number | null; you?: number; deckCounts?: Record<string, number>; version: number;
}
export const ROUNDS = 9;
