// The game moved from football-guild-kingdom.onrender.com to guild.felipeharker.org (2026-12-22).
// A visit to the old address's front page is sent on to the new one, for as long as the new one
// answers. A room's link stays where it is: a game is kept by the server it was started on, so
// one begun at the old address is finished there.
const OLD_HOST = 'football-guild-kingdom.onrender.com';
const HOME = 'https://guild.felipeharker.org';

/** On the old address: send the visitor on. Resolves to true if it did. */
export async function forwardFromOldAddress(): Promise<boolean> {
  if (location.hostname !== OLD_HOST) return false;
  if (new URLSearchParams(location.search).has('room')) return false;
  try {
    await fetch(`${HOME}/health`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(4000) });
  } catch {
    return false; // the new address can't be reached: the game is played here as before
  }
  location.replace(HOME + location.pathname + location.search + location.hash);
  return true;
}
