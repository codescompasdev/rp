// Izvršava src/fleet/sql/NNN_*.sql redom, svaki jednom. Ponovno pokretanje ne radi ništa.
import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { getPool } from '../src/fleet/db.js';

const dir = new URL('../src/fleet/sql/', import.meta.url);
const pool = getPool();
const c = await pool.connect();
try {
  await c.query('SELECT pg_advisory_lock(727401)');
  // u šemi fleet, a ne public: "prisma db push" bi tabelu u public obrisao
  await c.query('CREATE SCHEMA IF NOT EXISTS fleet');
  await c.query('CREATE TABLE IF NOT EXISTS fleet.schema_migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await c.query('SELECT name FROM fleet.schema_migrations')).rows.map((r) => r.name));
  for (const name of (await readdir(dir)).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort()) {
    if (done.has(name)) { console.log(`već urađeno: ${name}`); continue; }
    await c.query(await readFile(new URL(name, dir), 'utf8'));
    await c.query('INSERT INTO fleet.schema_migrations(name) VALUES ($1)', [name]);
    console.log(`izvršeno: ${name}`);
  }
  console.log('Baza voznog parka je spremna.');
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  console.error('GREŠKA:', e.message);
  process.exitCode = 1;
} finally {
  c.release();
  await pool.end();
}
