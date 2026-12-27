import { getPool, many, one, tx } from './db.js';
import { raise, refreshDeadlines, resolve } from './alerts.js';
import { computeShift, vname } from './core.js';

/** Jedan proces u datom trenutku, i kad pm2 vrti više kopija. */
async function locked(id, fn) {
  const c = await getPool().connect();
  try {
    if (!(await c.query('SELECT pg_try_advisory_lock($1) AS ok', [id])).rows[0].ok) return;
    try { await fn(); } finally { await c.query('SELECT pg_advisory_unlock($1)', [id]); }
  } finally { c.release(); }
}

export async function checkOpenShifts() {
  const set = await one('SELECT * FROM fleet.settings');
  const open = await many(`SELECT s.*, v.name, v.plate, d.full_name,
      (SELECT max(recorded_at) FROM fleet.gps_points g WHERE g.shift_id = s.id) AS last_point,
      (SELECT max(last_seen_at) FROM fleet.devices x WHERE x.driver_id = s.driver_id AND x.revoked_at IS NULL) AS seen
    FROM fleet.shifts s JOIN fleet.vehicles v ON v.id = s.vehicle_id JOIN fleet.drivers d ON d.id = s.driver_id WHERE s.ended_at IS NULL`);
  for (const s of open) {
    await tx(async (c) => {
      const base = { vehicle_id: s.vehicle_id, driver_id: s.driver_id, shift_id: s.id };
      const seen = Math.max(s.started_at.getTime(), s.seen?.getTime() || 0);
      const hours = (Date.now() - s.started_at) / 3600e3;
      const quietMin = (Date.now() - (s.last_point || s.started_at)) / 60e3;
      if (hours > set.max_shift_hours && quietMin >= 60) {
        const end = s.last_point || new Date();
        await c.query(`UPDATE fleet.shifts SET status = 'auto_zatvorena', ended_at = $2, close_reason = 'zaboravljena smjena' WHERE id = $1 AND ended_at IS NULL`, [s.id, end]);
        await computeShift(c, s.id);
        await resolve(c, `signal:${s.id}`);
        await resolve(c, `zaboravljena:${s.id}`);
        await raise(c, { ...base, kind: 'smjena', key: `kilometraza:${s.id}`, title: 'Upiši krajnju kilometražu', message: `${s.full_name} nije završio smjenu na ${vname(s)}, pa ju je sistem zatvorio` });
        return;
      }
      if (hours > set.max_shift_hours) await raise(c, { ...base, kind: 'smjena', key: `zaboravljena:${s.id}`, title: 'Predugačka smjena', message: `${s.full_name}, ${vname(s)}: ${Math.round(hours)} h` });
      const silent = (Date.now() - seen) / 60e3;
      if (silent >= set.signal_lost_minutes) await raise(c, { ...base, kind: 'signal', key: `signal:${s.id}`, title: 'Nema GPS signala', message: `${s.full_name}, ${vname(s)}: telefon se ne javlja` });
      else await resolve(c, `signal:${s.id}`);
    });
  }
}

/** Traccar ostatak tačaka nekad pošalje tek kad se sljedeći put upali. */
export async function recomputeLate() {
  const rows = await many(`SELECT s.id FROM fleet.shifts s WHERE s.ended_at > now() - interval '7 days'
    AND s.point_count <> (SELECT count(*) FROM fleet.gps_points g WHERE g.shift_id = s.id)`);
  for (const r of rows) await tx((c) => computeShift(c, r.id));
  return rows.length;
}

export async function daily() {
  await getPool().query('SELECT fleet.ensure_gps_partitions(2)');
  await getPool().query('SELECT fleet.drop_old_gps_partitions()');
  await tx(refreshDeadlines);
}

export async function startFleetJobs() {
  // bez migracije modul miruje, a ostatak ERP-a radi normalno
  const ready = await one(`SELECT to_regclass('fleet.work_orders') AS t`).catch(() => null);
  if (!ready?.t) { console.warn('Vozni park: baza nije pripremljena (npm run fleet:migrate).'); return; }
  const run = (id, name, fn) => locked(id, fn).catch((e) => console.error(`Fleet posao ${name}:`, e.message));
  const every = (min, id, name, fn) => { run(id, name, fn); setInterval(() => run(id, name, fn), min * 60e3).unref(); };
  every(5, 727411, 'smjene', checkOpenShifts);
  every(15, 727412, 'zakašnjele tačke', recomputeLate);
  every(6 * 60, 727413, 'rokovi', daily);
}
