import WebSocket from 'ws';
import { botAction } from '../src/engine';
function client(name: string, code?: string) {
  return new Promise<any>((resolve) => {
    const ws = new WebSocket('ws://localhost:3999/ws'); const c: any = { ws, name, views: 0, errors: [] };
    ws.on('open', () => ws.send(JSON.stringify(code ? { t: 'join', code, name } : { t: 'create', name })));
    ws.on('message', (raw: any) => { const m = JSON.parse(String(raw));
      if (m.t === 'joined') { c.code = m.code; resolve(c); }
      if (m.t === 'room') c.room = m;
      if (m.t === 'error') c.errors.push(m.msg);
      if (m.t === 'state') { c.view = m.view; c.views++;
        const v = m.view, me = v.you; if (v.phase === 'done') return;
        const p = v.prompts.find((x: any) => x.player === me && x.kind);
        let a: any = null;
        if (p && p.data && Object.keys(p.data).length >= 0 && v.prompts.some((x: any) => x.player === me)) a = botAction(v, me);
        else if (!v.prompts.length && !v.queue.length && v.order[v.turn] === me && (v.phase === 'manage' || v.phase === 'finalManage')) a = { type: 'endManage' };
        if (a && c.lastV !== v.version) { c.lastV = v.version; setTimeout(() => ws.send(JSON.stringify({ t: 'act', action: a })), 5); }
      } });
  });
}
const a = await client('Felipe'); const b = await client('Gus', a.code);
a.ws.send(JSON.stringify({ t: 'addBot' })); a.ws.send(JSON.stringify({ t: 'addBot' }));
await new Promise((r) => setTimeout(r, 200)); a.ws.send(JSON.stringify({ t: 'start' }));
const t0 = Date.now();
while (Date.now() - t0 < 240000 && a.view?.phase !== 'done') await new Promise((r) => setTimeout(r, 500));
console.log('phase', a.view?.phase, 'round', a.view?.round, 'views', a.views, 'errors', [...new Set([...a.errors, ...b.errors])], 'winner', a.view?.winner, a.view?.managers.map((m: any) => [m.name, m.total, m.lp]));
console.log(a.view?.log.slice(-4));
process.exit(0);
