import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  COSTS, INVESTMENT, MATCHDAY, PLAYER, PRESTIGE, RES, STADIUM, TILE_RES,
  bonusOptions, buildCost, canAfford, canBuildOn, canManage, computeScore, playerScore, squadCap, standings, transferWindow, windowCards,
  type Fielded, type Manager, type MatchdayState, type PC, type Prompt, type Res, type State,
} from '../../src/engine';
import { myRooms, personalLink, useGame, type Game } from './net';

const COLORS = ['#b3261e', '#1f5fa8', '#2e7d32', '#8e24aa', '#e08a00', '#00838f'];
const ICON: Record<Res, string> = { gold: '🪙', staff: '📜', grit: '💪', fans: '📣' };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const stars = (n: number) => '★'.repeat(n);
const costText = (c: Partial<Record<Res, number>>) => RES.filter((r) => c[r]).map((r) => `${c[r]}${ICON[r]}`).join(' ');

export function App() {
  const g = useGame();
  const params = new URLSearchParams(location.search);
  const urlCode = (params.get('room') ?? '').toUpperCase();
  useEffect(() => { if (g.online && !g.room && urlCode && localStorage.getItem(`fgk-token-${urlCode}`)) g.join(urlCode, ''); }, [g.online]);
  return (
    <>
      {!g.online && <div className="banner">{g.paused ? 'Paused while you were away. Touch the page to carry on.' : 'Connecting to the server… it can take a few seconds to wake.'}</div>}
      {g.error && <div className="toast">{g.error}</div>}
      {!g.room ? <Home g={g} urlCode={urlCode} /> : !g.view ? <Lobby g={g} /> : <Table g={g} s={g.view} />}
    </>
  );
}

function Home({ g, urlCode }: { g: Game; urlCode: string }) {
  const [name, setName] = useState(localStorage.getItem('fgk-name') ?? '');
  const [code, setCode] = useState(urlCode);
  const save = () => localStorage.setItem('fgk-name', name);
  return (
    <div className="home">
      <h1>Football Guild Kingdom</h1>
      <p className="sub">Build your Guild, field your Players, win the Great League and the Kingdom Cup.</p>
      <div className="panel">
        <label>Your Manager name<input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gustavo" /></label>
        <div className="row">
          <button disabled={!name.trim() || !g.online} onClick={() => { save(); g.create(name); }}>Create a room</button>
          <span>or</span>
          <input className="code" value={code} maxLength={4} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CODE" />
          <button disabled={!name.trim() || code.length !== 4 || !g.online} onClick={() => { save(); g.join(code, name); }}>Join</button>
        </div>
      </div>
      {myRooms().length > 0 && <div className="panel" style={{ marginTop: 14 }}><b>Your games</b>
        <div className="row">{myRooms().map((c) => <button key={c} className="ghost" disabled={!g.online} onClick={() => g.join(c, name)}>Room {c}</button>)}</div>
        <p className="hint">Games are saved. Come back to them whenever you like.</p></div>}
    </div>
  );
}

function MyLink({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return <p className="hint">To carry on from another device, open your personal link there. Keep it to yourself, it is your seat.{' '}
    <button className="small ghost" onClick={() => { navigator.clipboard?.writeText(personalLink(code)); setCopied(true); }}>{copied ? 'Copied' : 'Copy my personal link'}</button></p>;
}

function Lobby({ g }: { g: Game }) {
  const r = g.room!, host = r.you === 0, link = `${location.origin}/?room=${r.code}`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="home">
      <h1>Room {r.code}</h1>
      <div className="panel">
        <p>Share this link with your friends: <b>{link}</b>{' '}
          <button className="small" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); }}>{copied ? 'Copied' : 'Copy'}</button></p>
        <ol className="seats">
          {r.seats.map((s, i) => (
            <li key={i}><span className="dot" style={{ background: COLORS[i] }} /> {s.name} {s.bot ? '(bot)' : i === 0 ? '(host)' : ''} {i === r.you && '← you'}
              {host && i > 0 && <button className="small" onClick={() => g.raw({ t: 'removeSeat', seat: i })}>Remove</button>}</li>
          ))}
        </ol>
        {host ? (
          <div className="row">
            <button disabled={r.seats.length >= 6} onClick={() => g.raw({ t: 'addBot' })}>Add a bot</button>
            <button disabled={r.seats.length < 2} onClick={() => g.raw({ t: 'start' })}>Start the season</button>
          </div>
        ) : <p>Waiting for {r.seats[0].name} to start the season…</p>}
        <label><input type="checkbox" disabled={!host} checked={r.timer} onChange={(e) => g.raw({ t: 'settings', timer: e.target.checked })} />
          30-second timer on reactions. Leave it off for games played over several days: the game then waits for every decision.</label>
        <MyLink code={r.code} />
        <p className="hint">2 to 6 Managers. The tabletop rules are written for 4 to 6; bots can fill empty seats.</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ cards
function PlayerCard({ pc, onClick, selected, small, extra }: { pc: PC; onClick?: () => void; selected?: boolean; small?: boolean; extra?: ReactNode }) {
  const d = PLAYER[pc.id];
  return (
    <div className={`card player s${d.stars} ${selected ? 'sel' : ''} ${onClick ? 'click' : ''} ${small ? 'small' : ''}`} onClick={onClick} title={d.flavour}>
      <div className="cname">{d.name}{pc.mentor && ' 🎓'}</div>
      <div className="stars">{stars(d.stars)}</div>
      <div className="inj">Injury {d.injury} ({d.critical})</div>
      {!small && Object.entries(d.matchups).map(([k, v]) => <div key={k} className={v > 0 ? 'plus' : 'minus'}>{v > 0 ? '+' : '−'}{Math.abs(v)}D6 {k.replace(/_/g, ' ')}</div>)}
      {!small && d.rules.map((r, i) => <div key={i} className="rule">{r}</div>)}
      {extra}
    </div>
  );
}
function TextCard({ kind, name, text, sub, children }: { kind: string; name: string; text: string; sub?: string; children?: ReactNode }) {
  return <div className={`card text ${kind}`}><div className="cname">{name}</div>{sub && <div className="timing">{sub}</div>}<div className="rule">{text}</div>{children}</div>;
}
function ResRow({ res }: { res: Record<Res, number> }) {
  return <span className="res">{RES.map((r) => <span key={r} title={cap(r)}>{ICON[r]}{res[r]}</span>)}</span>;
}

// ------------------------------------------------------------------ parameter picker for targeted cards
type Field = 'target' | 'tile' | 'uid' | 'inv' | 'token' | 'dir';
const PARAMS: Record<string, Field[]> = {
  financial_irregularities: ['target'], dressing_room_scandal: ['target'], cost_cutting: ['target'], hooliganism: ['target'], points_deduction: ['target'],
  bandit_raid: ['target', 'tile'], greener_grass: ['target', 'tile'], legendary_mentor: ['uid'], dark_ritual: ['uid'], underhanded_deal: ['target', 'uid'],
  lawsuit: ['target'], financial_regulation: ['target', 'inv'], local_investment: ['tile', 'token'], regional_partnership: ['tile'],
  expert_analysis: ['dir'], disciplinary_issue: ['uid'], man_marking: ['uid'], o_a_r_orb_assistant_referee: ['uid'], motivational_speech: ['uid'],
};
interface Ask { id: string; title: string; text: string; send: (p: Record<string, any>) => void }
function ParamModal({ s, ask, close }: { s: State; ask: Ask; close: () => void }) {
  const me = s.you!, fields = PARAMS[ask.id] ?? [];
  const [p, setP] = useState<Record<string, any>>({});
  const set = (k: string, v: any) => setP((o) => ({ ...o, [k]: v }));
  const others = s.managers.map((_, i) => i).filter((i) => i !== me);
  const tileLabel = (i: number) => `Tile ${i + 1}: ${cap(s.tiles[i].type)}${s.tiles[i].token ? `, number ${s.tiles[i].token}` : ''}`;
  const tiles = s.tiles.map((_, i) => i).filter((i) => {
    const t = s.tiles[i];
    if (ask.id === 'bandit_raid') return t.networks.includes(p.target) || t.academy === p.target;
    if (ask.id === 'greener_grass') return t.networks.includes(p.target);
    if (ask.id === 'regional_partnership') return canBuildOn(s, me, i, true);
    return t.token !== null;
  });
  const md = s.md;
  const players: PC[] = ask.id === 'underhanded_deal' ? (s.managers[p.target]?.squad ?? [])
    : md && ['disciplinary_issue', 'man_marking', 'o_a_r_orb_assistant_referee', 'motivational_speech'].includes(ask.id) ? md.squad.filter((f) => f.status === 'ok') : s.managers[me].squad;
  const tok = p.tile !== undefined ? s.tiles[p.tile]?.token : null;
  const ready = fields.every((f) => p[f] !== undefined && p[f] !== '');
  return (
    <div className="modal" onClick={close}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <h3>{ask.title}</h3>
        <p>{ask.text}</p>
        {fields.map((f) => (
          <label key={f}>
            {f === 'target' && <>Manager<select value={p.target ?? ''} onChange={(e) => set('target', Number(e.target.value))}><option value="" disabled>Choose…</option>{others.map((i) => <option key={i} value={i}>{s.managers[i].name}</option>)}</select></>}
            {f === 'tile' && <>Tile<select value={p.tile ?? ''} onChange={(e) => set('tile', Number(e.target.value))}><option value="" disabled>Choose…</option>{tiles.map((i) => <option key={i} value={i}>{tileLabel(i)}</option>)}</select></>}
            {f === 'uid' && <>Player<select value={p.uid ?? ''} onChange={(e) => set('uid', Number(e.target.value))}><option value="" disabled>Choose…</option>{players.map((q) => <option key={q.uid} value={q.uid}>{PLAYER[q.id].name} ({stars(PLAYER[q.id].stars)})</option>)}</select></>}
            {f === 'inv' && <>Their Investment<select value={p.inv ?? ''} onChange={(e) => set('inv', e.target.value)}><option value="" disabled>Choose…</option>{[...new Set(s.managers[p.target]?.invActive ?? [])].map((i) => <option key={i} value={i}>{INVESTMENT[i].name}</option>)}</select></>}
            {f === 'token' && <>New number<select value={p.token ?? ''} onChange={(e) => set('token', Number(e.target.value))}><option value="" disabled>Choose…</option>{tok != null && [-2, -1, 1, 2].map((d) => tok + d).filter((n) => n >= 2 && n <= 12 && n !== 7).map((n) => <option key={n} value={n}>{n}</option>)}</select></>}
            {f === 'dir' && <>Difficulty<select value={p.dir ?? ''} onChange={(e) => set('dir', e.target.value)}><option value="" disabled>Choose…</option><option value="down">Reduce by 2D6</option><option value="up">Increase by 2D6</option></select></>}
          </label>
        ))}
        <div className="row"><button disabled={!ready} onClick={() => { ask.send(p); close(); }}>Confirm</button><button className="ghost" onClick={close}>Cancel</button></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ board
function Board({ s, onTile, canClick }: { s: State; onTile: (i: number) => void; canClick: (i: number) => boolean }) {
  return (
    <div className="board">
      {s.tiles.map((t, i) => {
        const r = Math.floor(i / 4), c = i % 4, ok = canClick(i);
        return (
          <div key={i} className={`hex ${ok ? 'ok' : ''}`} style={{ left: c * 112 + (r % 2 ? 56 : 0), top: r * 116 }} onClick={() => ok && onTile(i)}
            title={`Tile ${i + 1}: ${cap(t.type)}${TILE_RES[t.type] ? ` (provides ${TILE_RES[t.type]})` : ''}`}>
            <img src={`/tiles/${t.type}.webp`} alt={t.type} />
            <span className="tno">{i + 1}</span>
            {t.token !== null && <span className={`token ${t.token === 6 || t.token === 8 ? 'hot' : ''} ${s.lastRoll && s.lastRoll[0] + s.lastRoll[1] === t.token ? 'hit' : ''}`}>{t.token}</span>}
            <span className="marks">
              {t.stadium !== null && <b className="mark stadium" style={{ background: COLORS[t.stadium] }} title={`${s.managers[t.stadium].name}'s Stadium`}>🏟</b>}
              {t.academy !== null && <b className="mark" style={{ background: COLORS[t.academy] }} title={`${s.managers[t.academy].name}'s Academy`}>A</b>}
              {t.networks.map((m) => <b key={m} className="mark net" style={{ background: COLORS[m] }} title={`${s.managers[m].name}'s Scouting Network`}>S</b>)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ matchday display
function Dice({ f }: { f: Fielded }) {
  return <div className="dice">{f.base.map((d, i) => <span key={i} className={`die ${d.x ? 'x' : ''} ${d.v === 1 ? 'one' : ''} ${d.v === 6 ? 'six' : ''}`}>{d.v}</span>)}
    {f.bonus.map((b, i) => <span key={'b' + i} className={`die bonus ${b.v < 0 ? 'neg' : ''}`} title={b.why}>{b.v > 0 ? '+' : ''}{b.v}</span>)}</div>;
}
function MatchdayView({ s, md, title }: { s: State; md: MatchdayState; title?: string }) {
  const c = MATCHDAY[md.card], pen = c.type === 'counter_attack' ? 4 : 3;
  const win = md.win ?? c.win + md.ratingMod + pen * md.ones, draw = md.draw ?? c.draw + md.ratingMod + pen * md.ones;
  const score = md.rolled ? computeScore(md) - (md.cup ? 3 * md.ones : 0) : null;
  return (
    <div className="md">
      <div className="mdhead">
        <b>{title ?? `${s.managers[md.manager].name}'s Matchday`}</b> — {c.typeName} {['I', 'II', 'III', 'IV', 'V'][c.tier - 1]} ({cap(c.venue)})
        {!md.cup && <span className="ratings"> Win {win} · Draw {draw}{md.ones > 0 && ` (+${pen * md.ones} from ${md.ones} one${md.ones > 1 ? 's' : ''})`}</span>}
        {md.crunch && <span className="tag">Crunching Tackles</span>}{md.shoddy && <span className="tag">Shoddy Pitch</span>}
      </div>
      {!md.cup && c.rule && <div className="rule">{c.rule}</div>}
      <div className="fielded">
        {md.squad.map((f) => (
          <PlayerCard key={f.uid} pc={f} small extra={<>
            <Dice f={f} />
            <div className={`status ${f.status}`}>{f.status === 'ok' ? (md.rolled ? `= ${playerScore(md, f)}` : 'fielded') : f.status === 'critical' ? 'Critical Injury' : cap(f.status)}</div>
          </>} />
        ))}
        {!md.squad.length && <i>No Players fielded yet.</i>}
      </div>
      {score !== null && <div className="score">Total <b>{score}</b>{md.cup && md.ones > 0 && ` (−${3 * md.ones} for ones)`} {md.result && <span className={`result ${md.result}`}>{md.result.toUpperCase()}{md.poacher && ' (Poacher)'}{md.clutch && ' (Clutch Moment)'}</span>}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ prompts
function Countdown({ id, seconds }: { id: number; seconds: number }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => { setLeft(seconds); const t = setInterval(() => setLeft((x) => Math.max(0, x - 1)), 1000); return () => clearInterval(t); }, [id]);
  return <span className="count">{left}s</span>;
}
function PromptPanel({ g, s, p, setAsk }: { g: Game; s: State; p: Prompt; setAsk: (a: Ask) => void }) {
  const me = s.managers[s.you!], [sel, setSel] = useState<number[]>([]), [sel2, setSel2] = useState<number[]>([]), [num, setNum] = useState<Record<string, number>>({});
  useEffect(() => { setSel([]); setSel2([]); setNum({}); }, [p.id]);
  const tog = (set: typeof setSel, max: number) => (x: number) => set((o) => (o.includes(x) ? o.filter((y) => y !== x) : o.length < max ? [...o, x] : max === 1 ? [x] : o));
  const ans = (data: object) => g.answer(p.id, data);
  switch (p.kind) {
    case 'placeStadium': return <div className="prompt"><h3>Place your Stadium</h3><p>Click a highlighted land tile. The tile gives you one of its resources every turn.</p></div>;
    case 'placeNetwork': return <div className="prompt"><h3>Place a Scouting Network</h3><p>Click a highlighted tile. When its number is rolled you draw a resource and a Player.</p></div>;
    case 'seven': return <div className="prompt"><h3>You rolled a 7</h3><div className="row"><button onClick={() => ans({ choice: 'prestige' })}>Draw a Prestige Card</button><button onClick={() => ans({ choice: 'player' })}>Draw a Player (up to 3★)</button></div></div>;
    case 'pick': return (
      <div className="prompt"><h3>{p.data.why}</h3>
        <div className="cards">{p.data.cards.map((c: any, i: number) => p.data.type === 'player'
          ? <PlayerCard key={i} pc={c} selected={sel.includes(i)} onClick={() => tog(setSel, p.data.max)(i)} />
          : <div key={i} className={`wrap click ${sel.includes(i) ? 'sel' : ''}`} onClick={() => tog(setSel, p.data.max)(i)}>{p.data.type === 'prestige'
            ? <TextCard kind="prestige" name={PRESTIGE[c].name} sub={PRESTIGE[c].timing} text={PRESTIGE[c].text} /> : <TextCard kind="investment" name={INVESTMENT[c].name} sub={INVESTMENT[c].oneTime ? 'One-time use' : 'Ongoing'} text={INVESTMENT[c].text} />}</div>)}</div>
        <button disabled={sel.length < p.data.min} onClick={() => ans({ picks: sel })}>Keep {sel.length} card{sel.length === 1 ? '' : 's'}</button></div>
    );
    case 'overhaul': return (
      <div className="prompt"><h3>Squad Overhaul</h3><p>Choose up to three new Players to take, and the Players they replace.</p>
        <div className="cards">{p.data.cards.map((c: PC, i: number) => <PlayerCard key={i} pc={c} selected={sel.includes(i)} onClick={() => tog(setSel, 3)(i)} />)}</div>
        <p>Replace:</p>
        <div className="cards">{me.squad.map((c) => <PlayerCard key={c.uid} pc={c} small selected={sel2.includes(c.uid)} onClick={() => tog(setSel2, 7)(c.uid)} />)}</div>
        <button onClick={() => ans({ take: sel, drop: sel2 })}>Confirm</button></div>
    );
    case 'handFull': {
      const rc = me.invActive.filter((x) => x === 'release_clause').length;
      return (
        <div className="prompt"><h3>Your squad is full</h3><p>Release a Player to make room, or send the new Player to auction.</p>
          <div className="cards"><PlayerCard pc={p.data.card} /></div>
          <div className="cards">{me.squad.map((c) => { const cost = Math.max(0, PLAYER[c.id].stars - rc); return <PlayerCard key={c.uid} pc={c} small extra={<button className="small" disabled={me.res.gold < cost} onClick={() => ans({ discardUid: c.uid })}>Release ({cost}🪙)</button>} />; })}</div>
          <button onClick={() => ans({ auction: true })}>Send the new Player to auction</button></div>
      );
    }
    case 'bid': return (
      <div className="prompt"><h3>Auction</h3><p>Place a sealed bid in Gold. The highest bid wins; bid 0 to pass.</p>
        <div className="cards"><PlayerCard pc={p.data.card} /></div>
        <div className="row"><input type="number" min={0} max={me.res.gold} value={num.bid ?? 0} onChange={(e) => setNum({ bid: Math.max(0, Math.min(me.res.gold, Number(e.target.value))) })} />
          <button onClick={() => ans({ amount: num.bid ?? 0 })}>Bid {num.bid ?? 0}🪙</button></div></div>
    );
    case 'squad': {
      const md = p.data.cup ? s.cup!.pending![p.data.side as 'a' | 'b'] : s.md!, type = MATCHDAY[md.card].type;
      return (
        <div className="prompt"><h3>{p.data.cup ? 'Kingdom Cup: field your squad' : 'Field your squad'}</h3><p>Choose up to three Players for {MATCHDAY[md.card].typeName}.</p>
          <div className="cards">{me.squad.map((c) => <PlayerCard key={c.uid} pc={c} selected={sel.includes(c.uid)} onClick={() => tog(setSel, 3)(c.uid)}
            extra={PLAYER[c.id].matchups[type] ? <div className={PLAYER[c.id].matchups[type] > 0 ? 'plus' : 'minus'}><b>{PLAYER[c.id].matchups[type] > 0 ? 'Bonus' : 'Penalty'} in this match</b></div> : null} />)}</div>
          <button disabled={!sel.length} onClick={() => ans({ uids: sel })}>Field {sel.length} Player{sel.length === 1 ? '' : 's'}</button></div>
      );
    }
    case 'window': {
      const cards = windowCards(s, s.you!, p.data.stage);
      const label: Record<string, string> = { card: 'A Matchday Card was drawn', pre: 'Before the dice are rolled', counter: 'After the bonuses', after: 'After the Matchday' };
      return (
        <div className="prompt"><h3>{label[p.data.stage]}: play a Prestige Card? {g.windowSeconds > 0 && <Countdown id={p.id} seconds={g.windowSeconds} />}</h3>
          <div className="cards">{cards.map((id) => <TextCard key={id} kind="prestige" name={PRESTIGE[id].name} sub={PRESTIGE[id].timing} text={PRESTIGE[id].text}>
            <button className="small" onClick={() => (PARAMS[id] ? setAsk({ id, title: PRESTIGE[id].name, text: PRESTIGE[id].text, send: (x) => ans({ play: id, ...x }) }) : ans({ play: id }))}>Play</button></TextCard>)}</div>
          <button onClick={() => ans({ pass: true })}>Pass</button></div>
      );
    }
    case 'replace': return (
      <div className="prompt"><h3>Your Player was withdrawn</h3><p>You may bring on a replacement.</p>
        <div className="cards">{me.squad.filter((c) => !s.md!.squad.some((f) => f.uid === c.uid)).map((c) => <PlayerCard key={c.uid} pc={c} small onClick={() => ans({ uid: c.uid })} />)}</div>
        <button className="ghost" onClick={() => ans({ uid: null })}>No replacement</button></div>
    );
    case 'injury': { const f = s.md!.squad.find((x) => x.uid === p.data.uid)!; return (
      <div className="prompt"><h3>{PLAYER[f.id].name} {p.data.status === 'critical' ? 'has a Critical Injury' : 'is injured'}</h3>
        <div className="row">{p.data.options.map((o: string) => <button key={o} onClick={() => ans({ use: o })}>Use {o === 'peg_leg' ? 'Peg Leg' : 'Medical Insurance'}</button>)}
          <button className="ghost" onClick={() => ans({ use: null })}>Accept the injury</button></div></div>
    ); }
    case 'bonus': {
      const md = s.md!, opts = bonusOptions(s, md);
      return (
        <div className="prompt"><h3>Apply your bonuses</h3><p>Re-rolls replace the Player's lowest die and you must keep the new roll. A new 1 raises the Difficulty.</p>
          {opts.map((o) => <div key={o.key} className="row"><span>{o.label} ({o.uses} left):</span>
            {md.squad.filter((f) => f.status === 'ok' && (o.key !== 'captain' || !f.captainUsed)).map((f) => <button key={f.uid} className="small" onClick={() => ans({ ability: o.key, uid: f.uid })}>{PLAYER[f.id].name}</button>)}</div>)}
          <button onClick={() => ans({ done: true })}>Done</button></div>
      );
    }
    case 'audit': { const total = RES.reduce((a, r) => a + (num[r] ?? 0), 0); return (
      <div className="prompt"><h3>League Audit</h3><p>Discard exactly {p.data.count} resources.</p>
        <div className="row">{RES.map((r) => <label key={r}>{ICON[r]}<input type="number" min={0} max={me.res[r]} value={num[r] ?? 0} onChange={(e) => setNum((o) => ({ ...o, [r]: Math.max(0, Math.min(me.res[r], Number(e.target.value))) }))} /></label>)}</div>
        <button disabled={total !== p.data.count} onClick={() => ans({ discard: num })}>Discard {total} of {p.data.count}</button></div>
    ); }
    case 'trade': {
      const from = s.managers[p.data.from], show = (a: any, owner: Manager) => <span>{RES.filter((r) => a.res?.[r]).map((r) => `${a.res[r]}${ICON[r]} `)}{(a.players ?? []).map((u: number) => { const q = owner.squad.find((x) => x.uid === u); return q ? `${PLAYER[q.id].name} (${stars(PLAYER[q.id].stars)}) ` : ''; })}{!RES.some((r) => a.res?.[r]) && !(a.players ?? []).length && 'nothing'}</span>;
      return (
        <div className="prompt"><h3>{from.name} offers a trade</h3><p>You get: {show(p.data.give, from)}</p><p>You give: {show(p.data.get, me)}</p>
          <div className="row"><button onClick={() => ans({ accept: true })}>Accept</button><button className="ghost" onClick={() => ans({ accept: false })}>Decline</button></div></div>
      );
    }
    default: return null;
  }
}

function TradeModal({ g, s, close }: { g: Game; s: State; close: () => void }) {
  const me = s.you!, others = s.managers.map((_, i) => i).filter((i) => i !== me);
  const [to, setTo] = useState(others[0]), [give, setGive] = useState<Record<string, number>>({}), [get, setGet] = useState<Record<string, number>>({});
  const [gp, setGp] = useState<number[]>([]), [tp, setTp] = useState<number[]>([]);
  const tog = (set: typeof setGp) => (x: number) => set((o) => (o.includes(x) ? o.filter((y) => y !== x) : [...o, x]));
  const side = (m: Manager, val: Record<string, number>, set: typeof setGive, ps: number[], setPs: typeof setGp) => (<>
    <div className="row">{RES.map((r) => <label key={r}>{ICON[r]}<input type="number" min={0} max={m.res[r]} value={val[r] ?? 0} onChange={(e) => set((o) => ({ ...o, [r]: Math.max(0, Math.min(m.res[r], Number(e.target.value))) }))} /></label>)}</div>
    <div className="cards">{m.squad.map((c) => <PlayerCard key={c.uid} pc={c} small selected={ps.includes(c.uid)} onClick={() => tog(setPs)(c.uid)} />)}</div></>);
  return (
    <div className="modal" onClick={close}><div className="panel wide" onClick={(e) => e.stopPropagation()}>
      <h3>Offer a trade</h3>
      <label>To<select value={to} onChange={(e) => { setTo(Number(e.target.value)); setTp([]); setGet({}); }}>{others.map((i) => <option key={i} value={i}>{s.managers[i].name}</option>)}</select></label>
      <h4>You give</h4>{side(s.managers[me], give, setGive, gp, setGp)}
      <h4>You get from {s.managers[to].name}</h4>{side(s.managers[to], get, setGet, tp, setTp)}
      <div className="row"><button onClick={() => { g.act({ type: 'offerTrade', to, give: { res: give, players: gp }, get: { res: get, players: tp } }); close(); }}>Send offer</button><button className="ghost" onClick={close}>Cancel</button></div>
    </div></div>
  );
}

// ------------------------------------------------------------------ table
function Table({ g, s }: { g: Game; s: State }) {
  const you = s.you!, me = s.managers[you];
  const [ask, setAsk] = useState<Ask | null>(null), [trade, setTrade] = useState(false), [tileMenu, setTileMenu] = useState<number | null>(null), [open, setOpen] = useState<number | null>(null);
  const [linked, setLinked] = useState(false);
  const [exch, setExch] = useState<{ give: Res; get: Res }>({ give: 'fans', get: 'gold' }), [text, setText] = useState('');
  const myPrompt = s.prompts.find((p) => p.player === you), managing = canManage(s, you), table = useMemo(() => standings(s), [s]);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => { logRef.current?.scrollTo(0, 1e9); }, [s.log.length, g.chat.length]);
  useEffect(() => { setTileMenu(null); }, [s.version]);
  const waiting = s.phase === 'done' ? [] : s.prompts.length ? [...new Set(s.prompts.map((p) => p.player))] : [s.order[s.turn]];
  const placing = myPrompt?.kind === 'placeStadium' || myPrompt?.kind === 'placeNetwork';
  const canClick = (i: number) => {
    const t = s.tiles[i];
    if (myPrompt?.kind === 'placeStadium') return t.type !== 'water' && t.stadium === null;
    if (myPrompt?.kind === 'placeNetwork') return canBuildOn(s, you, i, true);
    return managing && (canBuildOn(s, you, i) || (t.networks.includes(you) && t.academy === null));
  };
  const onTile = (i: number) => (placing ? g.answer(myPrompt!.id, { tile: i }) : setTileMenu(i));
  const fanVol = me.invActive.includes('fan_volunteering');
  const buildButtons = (i: number) => {
    const item = s.tiles[i].networks.includes(you) ? 'academy' : 'network', type = item === 'academy' ? 'upgrade' : 'build';
    const base = buildCost(me, item);
    return (<>
      <button disabled={!canAfford(me, base)} onClick={() => g.act({ type, tile: i })}>{item === 'academy' ? 'Upgrade to Academy' : 'Build Scouting Network'} ({costText(base)})</button>
      {fanVol && RES.filter((r) => r !== 'fans' && base[r]).map((r) => { const c = buildCost(me, item, r); return <button key={r} className="small" disabled={!canAfford(me, c)} onClick={() => g.act({ type, tile: i, fans: r })}>…paying {costText(c)}</button>; })}
    </>);
  };
  const play = (kind: 'prestige' | 'activate', id: string, name: string, textOf: string) =>
    PARAMS[id] ? setAsk({ id, title: name, text: textOf, send: (p) => g.act({ type: kind, id, ...p }) }) : g.act({ type: kind, id });
  const phaseText = s.phase === 'done' ? 'Season over' : s.phase === 'cup' ? 'Kingdom Cup' : s.phase === 'finalManage' ? 'Final Guild Management' : s.phase === 'setup' ? 'Setting up the Kingdom' : `Matchday ${s.round} of 9${transferWindow(s) ? ' · Transfer Window' : ''}`;
  const cupMd = s.cup?.pending;

  return (
    <div className="table">
      <header>
        <b>Football Guild Kingdom</b><span>{phaseText}</span>
        {s.lastRoll && s.phase !== 'setup' && <span>Roll: {s.lastRoll[0]} + {s.lastRoll[1]} = <b>{s.lastRoll[0] + s.lastRoll[1]}</b></span>}
        {s.recession && <span className="tag">Recession</span>}
        <span className="grow" />
        <span>{waiting.length ? <>Waiting on {waiting.map((m) => <b key={m} style={{ color: COLORS[m] }}> {m === you ? 'you' : s.managers[m].name}</b>)}</> : 'Final whistle'}</span>
        <span className="code">Room {g.room!.code}</span>
        <button className="small" onClick={() => { navigator.clipboard?.writeText(personalLink(g.room!.code)); setLinked(true); }}>{linked ? 'Link copied' : 'My link'}</button>
        <button className="small" onClick={g.leave} title="The game is saved. Come back any time.">Leave</button>
      </header>

      <div className="cols">
        <section className="left">
          <Board s={s} onTile={onTile} canClick={canClick} />
          {tileMenu !== null && managing && <div className="prompt"><h3>Tile {tileMenu + 1}</h3><div className="row">{buildButtons(tileMenu)}<button className="ghost" onClick={() => setTileMenu(null)}>Close</button></div></div>}
          <div className="legend">🏟 Stadium · S Scouting Network · A Academy · Village gives 💪 Grit · Market gives 🪙 Gold · Metropolis gives 📜 Staff</div>
        </section>

        <section className="mid">
          {s.phase === 'done' && (
            <div className="prompt final"><h2>🏆 {s.managers[s.winner!].name} wins the season!</h2>
              <table><tbody>{[...s.managers.keys()].sort((a, b) => s.managers[b].total! - s.managers[a].total!).map((m) => <tr key={m}><td style={{ color: COLORS[m] }}><b>{s.managers[m].name}</b></td><td><b>{s.managers[m].total} VP</b></td>
                <td>{Object.entries(s.managers[m].vp ?? {}).map(([k, v]) => `${k} ${v}`).join(' · ')}</td></tr>)}</tbody></table></div>
          )}
          {myPrompt && <PromptPanel g={g} s={s} p={myPrompt} setAsk={setAsk} />}
          {!myPrompt && s.prompts.length > 0 && <div className="prompt quiet">Waiting for {[...new Set(s.prompts.map((p) => s.managers[p.player].name))].join(', ')}…</div>}
          {s.md && <MatchdayView s={s} md={s.md} />}
          {!s.md && s.lastMd && s.phase !== 'cup' && s.phase !== 'done' && <MatchdayView s={s} md={s.lastMd} title={`Last result: ${s.managers[s.lastMd.manager].name}`} />}
          {cupMd && <><MatchdayView s={s} md={cupMd.a} title={`Cup: ${s.managers[cupMd.a.manager].name}`} /><MatchdayView s={s} md={cupMd.b} title={`Cup: ${s.managers[cupMd.b.manager].name}`} /></>}
          {s.cup && s.cup.matches.length > 0 && <div className="cup"><h3>Kingdom Cup</h3>{s.cup.matches.map((m, i) => <div key={i}>{m.stage}: <b style={{ color: COLORS[m.a] }}>{s.managers[m.a].name}</b> {m.scoreA ?? ''} – {m.scoreB ?? ''} <b style={{ color: COLORS[m.b] }}>{s.managers[m.b].name}</b> {m.note && `(${m.note})`} {m.winner !== undefined && `→ ${s.managers[m.winner].name}`}</div>)}</div>}

          {managing && (
            <div className="prompt actions"><h3>{s.phase === 'finalManage' ? 'Your final Guild Management' : 'Manage your Guild'}</h3>
              <div className="row">
                <button disabled={!canAfford(me, COSTS.prestige)} onClick={() => g.act({ type: 'craft', item: 'prestige' })}>Prestige Card ({costText(COSTS.prestige)})</button>
                <button disabled={!canAfford(me, COSTS.investment)} onClick={() => g.act({ type: 'craft', item: 'investment' })}>Investment Card ({costText(COSTS.investment)})</button>
                {transferWindow(s) && <button disabled={!canAfford(me, COSTS.playerDraw) || me.windowDraws >= 2} onClick={() => g.act({ type: 'craft', item: 'playerDraw' })}>Player Draw ({costText(COSTS.playerDraw)})</button>}
                <button onClick={() => setTrade(true)}>Offer a trade</button>
              </div>
              <div className="row">Exchange {exch.give === 'fans' ? 3 : 4}
                <select value={exch.give} onChange={(e) => setExch({ ...exch, give: e.target.value as Res })}>{RES.map((r) => <option key={r} value={r}>{ICON[r]} {cap(r)}</option>)}</select> for 1
                <select value={exch.get} onChange={(e) => setExch({ ...exch, get: e.target.value as Res })}>{RES.map((r) => <option key={r} value={r}>{ICON[r]} {cap(r)}</option>)}</select>
                <button className="small" disabled={exch.give === exch.get || me.res[exch.give] < (exch.give === 'fans' ? 3 : 4)} onClick={() => g.act({ type: 'exchange', ...exch })}>Exchange</button>
              </div>
              <p className="hint">Click a highlighted tile to build a Scouting Network ({costText(COSTS.network)}) or upgrade to an Academy ({costText(COSTS.academy)}).</p>
              <button className="primary" onClick={() => g.act({ type: 'endManage' })}>{s.phase === 'finalManage' ? 'Finish' : 'Play your Matchday →'}</button>
            </div>
          )}

          <div className="hand">
            <h3 style={{ color: COLORS[you] }}>{me.name} <ResRow res={me.res} /> <small>{me.stadium && `${STADIUM[me.stadium].name} (${ICON[STADIUM[me.stadium].provides]})`}</small></h3>
            <div className="cards">
              {me.squad.map((c) => <PlayerCard key={c.uid} pc={c} extra={managing && me.squad.length > 1 ? <div className="row">
                {transferWindow(s) && <button className="small" onClick={() => g.act({ type: 'sell', uid: c.uid })}>Sell +{PLAYER[c.id].stars}🪙</button>}
                <button className="small ghost" onClick={() => confirm(`Release ${PLAYER[c.id].name}?`) && g.act({ type: 'release', uid: c.uid })}>Release</button></div> : null} />)}
            </div>
            <div className="cards">
              {me.prestige.map((id, i) => <TextCard key={id + i} kind="prestige" name={PRESTIGE[id].name} sub={PRESTIGE[id].timing} text={PRESTIGE[id].text}>
                {managing && PRESTIGE[id].timing === 'During your Guild Management Phase' && <button className="small" onClick={() => play('prestige', id, PRESTIGE[id].name, PRESTIGE[id].text)}>Play</button>}</TextCard>)}
              {me.invHand.map((id, i) => <TextCard key={id + i} kind="investment" name={INVESTMENT[id].name} sub={INVESTMENT[id].oneTime ? 'One-time use · in hand' : 'In hand'} text={INVESTMENT[id].text}>
                {managing && id !== 'medical_insurance' && <button className="small" onClick={() => play('activate', id, INVESTMENT[id].name, INVESTMENT[id].text)}>Activate</button>}</TextCard>)}
              {me.invActive.map((id, i) => <TextCard key={'a' + id + i} kind="investment active" name={INVESTMENT[id].name} sub="Active" text={INVESTMENT[id].text} />)}
            </div>
          </div>
        </section>

        <section className="right">
          <table className="league"><thead><tr><th>Manager</th><th>Pts</th><th>W-D-L</th><th>Resources</th><th title="Players / Prestige / Investments in hand">Cards</th></tr></thead>
            <tbody>{table.map((m) => { const x = s.managers[m], seat = g.room!.seats[m]; return (
              <tr key={m} className={waiting.includes(m) ? 'turn' : ''} onClick={() => setOpen(open === m ? null : m)}>
                <td><span className="dot" style={{ background: COLORS[m] }} /> {x.name}{seat?.bot ? ' 🤖' : !seat?.connected ? ' 💤' : ''}</td><td><b>{x.lp}</b></td><td>{x.w}-{x.d}-{x.l}</td><td><ResRow res={x.res} /></td>
                <td>{x.squad.length}/{m === you ? x.prestige.length : x.prestigeCount}/{m === you ? x.invHand.length : x.invHandCount}</td></tr>); })}</tbody></table>
          {open !== null && <div className="other"><b style={{ color: COLORS[open] }}>{s.managers[open].name}</b> {s.managers[open].stadium && `· ${STADIUM[s.managers[open].stadium].name}`}
            <div className="cards">{s.managers[open].squad.map((c) => <PlayerCard key={c.uid} pc={c} small />)}</div>
            {s.managers[open].invActive.length > 0 && <div>Active: {s.managers[open].invActive.map((i) => INVESTMENT[i].name).join(', ')}</div>}</div>}
          <p className="hint">Click a Manager to see their squad. Decks: {Object.entries(s.deckCounts ?? {}).filter(([k]) => k !== 'stadium').map(([k, v]) => `${k} ${v}`).join(' · ')}</p>
          <div className="log" ref={logRef}>{s.log.map((l, i) => <div key={i} className={l.startsWith('—') ? 'sep' : ''}>{l}</div>)}{g.chat.map((c, i) => <div key={'c' + i} className="chat"><b>{c.from}:</b> {c.text}</div>)}</div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) g.raw({ t: 'chat', text }); setText(''); }}><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Chat with the table…" maxLength={300} /><button className="small">Send</button></form>
        </section>
      </div>
      {ask && <ParamModal s={s} ask={ask} close={() => setAsk(null)} />}
      {trade && <TradeModal g={g} s={s} close={() => setTrade(false)} />}
    </div>
  );
}
