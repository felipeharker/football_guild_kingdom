import { useCallback, useEffect, useRef, useState } from 'react';
import type { State } from '../../src/engine';
import { isIdle } from './idle';

export interface RoomInfo { code: string; you: number; started: boolean; timer: boolean; seats: { name: string; bot: boolean; connected: boolean }[] }
export interface Chat { from: string; text: string }
const key = (code: string) => `fgk-token-${code}`;
/** Rooms this browser holds a seat in. */
export const myRooms = () => Object.keys(localStorage).filter((k) => k.startsWith('fgk-token-')).map((k) => k.slice(10));
/** The link that carries a Manager's seat to another browser or device. */
export const personalLink = (code: string) => `${location.origin}/?room=${code}&key=${localStorage.getItem(key(code)) ?? ''}`;
// A personal link was opened: remember the seat, then drop the key from the address bar.
{
  const q = new URLSearchParams(location.search), code = (q.get('room') ?? '').toUpperCase(), k = q.get('key');
  if (code && k) { localStorage.setItem(key(code), k); history.replaceState(null, '', `?room=${code}`); }
}

export function useGame() {
  const ws = useRef<WebSocket | null>(null);
  const want = useRef<{ code: string; name: string } | null>(null);
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [view, setView] = useState<State | null>(null);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(false);
  const [paused, setPaused] = useState(false);
  const [chat, setChat] = useState<Chat[]>([]);
  const [windowSeconds, setWindowSeconds] = useState(30);

  const inGame = useRef(false);
  inGame.current = !!room && view?.phase !== 'done';

  const raw = useCallback((msg: unknown) => { if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(msg)); }, []);
  useEffect(() => {
    let stop = false, timer: ReturnType<typeof setTimeout>;
    // An unused tab lets go of the server so it can sleep, and connects again when its Manager is back (idle.ts).
    let used = Date.now(), hiddenAt = document.hidden ? Date.now() : null, resting = false;
    const idle = () => isIdle({ now: Date.now(), used, hiddenAt, inGame: inGame.current });
    const rest = () => { if (resting) return; resting = true; setPaused(true); clearTimeout(timer); ws.current?.close(); };
    const back = () => { used = Date.now(); if (resting) { resting = false; setPaused(false); connect(); } };
    const onUse = () => { if (hiddenAt === null) back(); };
    const onShow = () => { if (document.hidden) hiddenAt ??= Date.now(); else { hiddenAt = null; back(); } };
    const connect = () => {
      const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      ws.current = sock;
      sock.onopen = () => {
        setOnline(true);
        const w = want.current;
        if (w) sock.send(JSON.stringify({ t: 'join', code: w.code, name: w.name, token: localStorage.getItem(key(w.code)) }));
      };
      sock.onclose = () => {
        if (ws.current !== sock) return; // a newer connection has taken over
        setOnline(false);
        if (stop || resting) return;
        if (idle()) rest(); else timer = setTimeout(connect, 1500);
      };
      sock.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.t === 'joined') { localStorage.setItem(key(m.code), m.token); want.current = { code: m.code, name: want.current?.name ?? '' }; history.replaceState(null, '', `?room=${m.code}`); }
        else if (m.t === 'room') setRoom(m);
        else if (m.t === 'state') { setView(m.view); setWindowSeconds(m.windowSeconds); }
        else if (m.t === 'chat') setChat((c) => [...c.slice(-80), m]);
        else if (m.t === 'error') { setError(m.msg); if (m.fatal) { if (want.current?.code && /No room/.test(m.msg)) localStorage.removeItem(key(want.current.code)); want.current = null; setRoom(null); setView(null); history.replaceState(null, '', location.pathname); } }
      };
    };
    connect();
    const watch = setInterval(() => { if (idle()) rest(); }, 30 * 1000);
    const uses = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];
    for (const e of uses) document.addEventListener(e, onUse, { capture: true, passive: true });
    document.addEventListener('visibilitychange', onShow);
    return () => {
      stop = true; clearTimeout(timer); clearInterval(watch);
      for (const e of uses) document.removeEventListener(e, onUse, { capture: true });
      document.removeEventListener('visibilitychange', onShow);
      ws.current?.close();
    };
  }, []);
  useEffect(() => { if (!error) return; const t = setTimeout(() => setError(''), 5000); return () => clearTimeout(t); }, [error]);

  return {
    room, view, error, online, paused, chat, windowSeconds, raw,
    create: (name: string) => { want.current = { code: '', name }; raw({ t: 'create', name }); },
    join: (code: string, name: string) => { code = code.toUpperCase().trim(); want.current = { code, name }; raw({ t: 'join', code, name, token: localStorage.getItem(key(code)) }); },
    leave: () => { want.current = null; setRoom(null); setView(null); history.replaceState(null, '', location.pathname); ws.current?.close(); },
    act: (action: unknown) => raw({ t: 'act', action }),
    answer: (prompt: number, data: object = {}) => raw({ t: 'act', action: { type: 'answer', prompt, ...data } }),
  };
}
export type Game = ReturnType<typeof useGame>;
