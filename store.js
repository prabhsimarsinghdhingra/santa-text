// Persistence: Postgres (DATABASE_URL) > SQLite file (node:sqlite) > JSON file. State is one JSON snapshot in a kv table.
const fs = require('fs');
const db = { users: {}, groups: {}, tokens: {}, stats: { messagesIn: 0, messagesOut: 0 } };
let backend = { name: 'memory', write: async () => {} };
async function init() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false } });
    await pool.query('create table if not exists kv(k text primary key, v jsonb not null)');
    const r = await pool.query("select v from kv where k='state'");
    if (r.rows[0]) Object.assign(db, r.rows[0].v);
    backend = { name: 'postgres', write: (s) => pool.query("insert into kv(k,v) values('state',$1::jsonb) on conflict (k) do update set v=$1::jsonb", [s]) };
  } else {
    try {
      const { DatabaseSync } = require('node:sqlite');
      const d = new DatabaseSync(process.env.DB_FILE || './santa.db');
      d.exec('create table if not exists kv(k text primary key, v text not null)');
      const row = d.prepare("select v from kv where k='state'").get();
      if (row) Object.assign(db, JSON.parse(row.v));
      backend = { name: 'sqlite', write: async (s) => d.prepare("insert or replace into kv(k,v) values('state',?)").run(s) };
    } catch (_) {
      const f = process.env.DATA_FILE || './data.json';
      try { Object.assign(db, JSON.parse(fs.readFileSync(f, 'utf8'))); } catch (__) {}
      backend = { name: 'json-file', write: async (s) => fs.writeFileSync(f, s) };
    }
  }
}
let t = null;
function save() { clearTimeout(t); t = setTimeout(() => backend.write(JSON.stringify(db)).catch((e) => console.error('save failed', e.message)), 300); }
async function flush() { clearTimeout(t); await backend.write(JSON.stringify(db)); }
module.exports = { db, save, init, flush, name: () => backend.name };
