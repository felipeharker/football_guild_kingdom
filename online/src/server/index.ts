import express from 'express';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { act, botAction, createGame, viewFor, waitingOn, RuleError, type State } from '../engine';
import { openStore } from './store';

interface Seat { token: string; name: string; bot: boolean; ws?: WebSocket; gone?: number }
interface Settings { timer: boolean }
interface Room { code: string; seats: Seat[]; state: State | null; touched: number; nextBot: number; windows: Record<number, number>; settings: Settings }

const BOT_NAMES = ['Baron von Boot', 'Lady Offside', 'Sir Nutmeg', 'The Gaffer', 'Dame Hattrick', 'Old Man Volley'];
const BOT_DELAY = Number(process.env.BOT_DELAY) || 900, WINDOW_SECONDS = 30, IDLE_DAYS = 60, DONE_DAYS = 14;
const rooms = new Map<string, Room>();
const store = await openStore();
for (const r of await store.loadAll()) if (r?.code) rooms.set(r.code, { ...r, nextBot: 0, windows: {}, settings: { timer: !!r.settings?.timer } });
console.log(`Rooms are saved to ${store.kind}; ${rooms.size} loaded.`);

// Every change is written out within a couple of seconds, and again on shutdown, so a restart or deploy loses nothing.
const dirty = new Set<string>();
const plain = (r: Room) => ({ code: r.code, state: r.state, touched: r.touched, settings: r.settings, seats: r.seats.map(({ ws, gone, ...s }) => s) });
let flushing = false;
async function flush() {
  if (flushing) return;
  flushing = true;
  for (const code of [...dirty]) {
    dirty.delete(code);
    const room = rooms.get(code);
    try { if (room) await store.save(code, plain(room)); else await store.remove(code); }
    catch (e) { console.error('save failed', code, (e as Error).message); dirty.add(code); break; }
  }
  flushing = false;
}
setInterval(flush, 2000);
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, async () => { await flush(); process.exit(0); });

const send = (ws: WebSocket | undefined, msg: unknown) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };
function broadcast(room: Room) {
  room.touched = Date.now(); dirty.add(room.code);
  room.seats.forEach((seat, i) => {
    send(seat.ws, { t: 'room', code: room.code, you: i, started: !!room.state, timer: room.settings.timer, seats: room.seats.map((s) => ({ name: s.name, bot: s.bot, connected: s.bot || !!s.ws })) });
    if (room.state) send(seat.ws, { t: 'state', view: viewFor(room.state, i), windowSeconds: room.settings.timer ? WINDOW_SECONDS : 0 });
  });
}
function newCode(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) { const code = Array.from(randomBytes(4), (b) => abc[b % abc.length]).join(''); if (!rooms.has(code)) return code; }
}
const cleanName = (n: unknown) => String(n ?? '').replace(/[^\p{L}\p{N} .'_-]/gu, '').trim().slice(0, 20) || 'Manager';

function handle(ws: WebSocket, ctx: { room?: Room; seat?: number }, msg: any) {
  if (msg.t === 'create') {
    const room: Room = { code: newCode(), seats: [], state: null, touched: Date.now(), nextBot: 0, windows: {}, settings: { timer: false } };
    rooms.set(room.code, room);
    msg = { t: 'join', code: room.code, name: msg.name };
  }
  if (msg.t === 'join') {
    const room = rooms.get(String(msg.code ?? '').toUpperCase().trim());
    if (!room) return send(ws, { t: 'error', msg: 'No room with that code. It may have expired.', fatal: true });
    let i = room.seats.findIndex((s) => !s.bot && s.token === msg.token);
    if (i < 0) {
      if (room.state) return send(ws, { t: 'error', msg: 'That game has already started.', fatal: true });
      if (room.seats.length >= 6) return send(ws, { t: 'error', msg: 'That room is full.', fatal: true });
      room.seats.push({ token: randomBytes(16).toString('hex'), name: cleanName(msg.name), bot: false });
      i = room.seats.length - 1;
    }
    const seat = room.seats[i];
    if (seat.ws && seat.ws !== ws) seat.ws.close();
    seat.ws = ws; seat.gone = undefined; ctx.room = room; ctx.seat = i;
    send(ws, { t: 'joined', code: room.code, token: seat.token });
    return broadcast(room);
  }
  const room = ctx.room, me = ctx.seat;
  if (!room || me === undefined) return send(ws, { t: 'error', msg: 'Join a room first.' });
  if (msg.t === 'chat') {
    const text = String(msg.text ?? '').slice(0, 300).trim();
    if (text) room.seats.forEach((s) => send(s.ws, { t: 'chat', from: room.seats[me].name, text }));
    return;
  }
  if (!room.state) {
    if (me !== 0) return send(ws, { t: 'error', msg: 'Only the host can change the room.' });
    if (msg.t === 'addBot' && room.seats.length < 6) room.seats.push({ token: '', name: BOT_NAMES.find((n) => !room.seats.some((s) => s.name === n))!, bot: true });
    else if (msg.t === 'removeSeat' && msg.seat > 0 && room.seats[msg.seat]) { room.seats[msg.seat].ws?.close(); room.seats.splice(msg.seat, 1); }
    else if (msg.t === 'settings') {
      room.settings = { timer: !!msg.timer };
    }
    else if (msg.t === 'start') {
      if (room.seats.length < 2) return send(ws, { t: 'error', msg: 'Add at least one more Manager or bot.' });
      room.state = createGame(room.seats.map((s, i) => ({ id: String(i), name: s.name, bot: s.bot })), randomBytes(4).readUInt32LE() % 2147483647);
      room.nextBot = Date.now() + BOT_DELAY;
    }
    // seats may have shifted: re-point every connection at its seat
    return broadcast(room);
  }
  if (msg.t === 'act') {
    try { room.state = act(room.state, me, msg.action); room.nextBot = Date.now() + BOT_DELAY; broadcast(room); }
    catch (e) { if (e instanceof RuleError) send(ws, { t: 'error', msg: e.message }); else { console.error(e); send(ws, { t: 'error', msg: 'Something went wrong on the server.' }); } }
  }
}

// One loop drives bots, absent Managers and reaction-window timeouts for every room.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const s = room.state;
    if (now - room.touched > (s?.phase === 'done' ? DONE_DAYS : IDLE_DAYS) * 86400e3) { rooms.delete(room.code); dirty.add(room.code); continue; }
    if (!s || s.phase === 'done') continue;
    for (const p of s.prompts) if (p.kind === 'window' && !(p.id in room.windows)) room.windows[p.id] = now;
    const waiting = waitingOn(s);
    let actor = -1, action: any = null;
    for (const m of waiting) {
      const seat = room.seats[m];
      // Bots only ever play bot seats. A human seat waits for its human, however long that takes.
      if (seat.bot) { if (now >= room.nextBot) { actor = m; action = botAction(s, m); break; } continue; }
      const w = room.settings.timer && s.prompts.find((p) => p.player === m && p.kind === 'window');
      if (w && now - room.windows[w.id] > WINDOW_SECONDS * 1000) { actor = m; action = { type: 'answer', prompt: w.id, pass: true }; break; }
    }
    if (actor < 0 || !action) continue;
    try { room.state = act(s, actor, action); }
    catch (e) {
      console.error('automatic action failed', e);
      // never let a stuck bot freeze the table: fall back to the safest legal move
      try { room.state = act(s, actor, s.prompts.some((p) => p.player === actor) ? botAction(s, actor, () => 0.99) : { type: 'endManage' }); } catch { continue; }
    }
    room.nextBot = now + BOT_DELAY;
    if (Object.keys(room.windows).length > 200) room.windows = {};
    broadcast(room);
  }
}, 250);

const app = express();
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');
app.get('/health', (_req, res) => { res.json({ ok: true, rooms: rooms.size, storage: store.kind.split(' ')[0] }); });
app.use(express.static(dist));
app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
wss.on('connection', (ws) => {
  const ctx: { room?: Room; seat?: number } = {};
  ws.on('message', (raw) => {
    let msg: any;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (ctx.room && ctx.seat !== undefined && ctx.room.seats[ctx.seat]?.ws !== ws) { // seats shifted after a removal
      ctx.seat = ctx.room.seats.findIndex((s) => s.ws === ws);
      if (ctx.seat < 0) { ctx.room = undefined; ctx.seat = undefined; }
    }
    try { handle(ws, ctx, msg); } catch (e) { console.error(e); }
  });
  ws.on('close', () => {
    const seat = ctx.room?.seats.find((s) => s.ws === ws);
    if (seat && ctx.room) { seat.ws = undefined; seat.gone = Date.now(); const touched = ctx.room.touched; broadcast(ctx.room); ctx.room.touched = touched; }
  });
});
const port = Number(process.env.PORT) || 3000;
server.listen(port, () => console.log(`Football Guild Kingdom server on :${port}`));
