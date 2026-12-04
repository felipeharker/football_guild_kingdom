import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';

/** Where rooms are kept between restarts. Postgres when DATABASE_URL is set, otherwise JSON files in DATA_DIR. */
export interface Store { kind: string; loadAll(): Promise<any[]>; save(code: string, room: unknown): Promise<void>; remove(code: string): Promise<void> }

function fileStore(): Store {
  const dir = process.env.DATA_DIR || path.join(tmpdir(), 'fgk-rooms');
  mkdirSync(dir, { recursive: true });
  const file = (code: string) => path.join(dir, `${code.replace(/[^A-Z]/g, '')}.json`);
  return {
    kind: `files in ${dir}`,
    async loadAll() {
      return readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => { try { return [JSON.parse(readFileSync(path.join(dir, f), 'utf8'))]; } catch { return []; } });
    },
    async save(code, room) { const tmp = file(code) + '.tmp'; writeFileSync(tmp, JSON.stringify(room)); renameSync(tmp, file(code)); },
    async remove(code) { rmSync(file(code), { force: true }); },
  };
}

async function pgStore(url: string): Promise<Store> {
  const local = /localhost|127\.0\.0\.1/.test(url);
  const pool = new pg.Pool({ connectionString: url, max: 3, ssl: local ? undefined : { rejectUnauthorized: false } });
  pool.on('error', (e) => console.error('database connection error', e.message));
  await pool.query('create table if not exists fgk_rooms (code text primary key, data jsonb not null, updated_at timestamptz not null default now())');
  return {
    kind: 'Postgres',
    async loadAll() { return (await pool.query('select data from fgk_rooms')).rows.map((r) => r.data); },
    async save(code, room) {
      await pool.query('insert into fgk_rooms (code, data) values ($1, $2) on conflict (code) do update set data = excluded.data, updated_at = now()', [code, JSON.stringify(room)]);
    },
    async remove(code) { await pool.query('delete from fgk_rooms where code = $1', [code]); },
  };
}

export async function openStore(): Promise<Store> {
  const url = process.env.DATABASE_URL;
  if (url) { try { return await pgStore(url); } catch (e) { console.error('Could not open the database, falling back to files:', (e as Error).message); } }
  return fileStore();
}
