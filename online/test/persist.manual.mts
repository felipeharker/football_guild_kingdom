// Manual check: a game survives a server restart and a seat can be picked up with its key. Usage: npx tsx test/persist.manual.mts (server on :3999)
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
const env = { ...process.env, PORT: '3999', BOT_DELAY: '1', DATA_DIR: process.env.DATA_DIR ?? '/tmp/fgk-persist-test' };
const boot = () => new Promise<any>((res) => { const p = spawn('node', ['dist/server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] }); p.stdout.on('data', (d) => { process.stdout.write(d); if (String(d).includes('server on')) res(p); }); });
const open = (join: object) => new Promise<any>((res) => { const ws = new WebSocket('ws://localhost:3999/ws'); const c: any = { ws }; ws.on('open', () => ws.send(JSON.stringify(join)));
  ws.on('message', (r) => { const m = JSON.parse(String(r)); if (m.t === 'joined') Object.assign(c, m); if (m.t === 'state') c.view = m.view; if (m.t === 'error') c.error = m.msg; if (m.t === 'room') { c.room = m; setTimeout(() => res(c), 150); } }); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let srv = await boot();
const a = await open({ t: 'create', name: 'Felipe' });
a.ws.send(JSON.stringify({ t: 'addBot' })); await wait(100); a.ws.send(JSON.stringify({ t: 'start' })); await wait(1500);
const before = a.view; console.log('before restart: version', before.version, 'waiting prompt', before.prompts.map((p: any) => p.kind));
a.ws.close(); await wait(3000);
console.log('after 3s away, version still', (await open({ t: 'join', code: a.code, token: a.token })).view.version, '(no bot played for the human)');
srv.kill('SIGTERM'); await wait(800); srv = await boot();
const b = await open({ t: 'join', code: a.code, name: 'ignored', token: a.token }); await wait(300);
console.log('after restart: version', b.view?.version, 'seat', b.room.you, 'same log length', b.view?.log.length === before.log.length);
srv.kill('SIGTERM'); process.exit(0);
