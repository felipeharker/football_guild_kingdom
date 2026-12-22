/**
 * Says when nobody is using this page, so an open tab does not keep the server awake: its container sleeps, and
 * costs nothing, only once no page is connected.
 */
const MINUTE = 60_000;
export const HIDDEN_MS = 5 * MINUTE;
export const STILL_MS = 10 * MINUTE;
/**
 * While a game is on, a page stays connected this long after its Manager last touched it. Without a database a game
 * lives only as long as the container runs, so letting go sooner would lose it.
 */
export const IN_GAME_MS = 12 * 60 * MINUTE;

export interface Presence { now: number; used: number; hiddenAt: number | null; inGame: boolean }
export function isIdle({ now, used, hiddenAt, inGame }: Presence): boolean {
  if (inGame) return now - used >= IN_GAME_MS;
  return now - used >= STILL_MS || (hiddenAt !== null && now - hiddenAt >= HIDDEN_MS);
}
