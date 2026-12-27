import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import express, { Router } from 'express';
import { getPool } from './db.js';

// Prijem GPS tačaka sa telefona. Bez ERP prijave: telefon ima svoj token koji može SAMO slati tačke.
const SQL = readFileSync(new URL('./sql/ingest_point.sql', import.meta.url), 'utf8');
export const tokenHash = (token) => createHash('sha256').update(String(token)).digest();

const n = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const clamp = (v, lo, hi) => (v === null ? null : Math.min(hi, Math.max(lo, v)));

/** Traccar forma/URL (brzina u čvorovima) ili JSON (m/s, baterija 0..1). null = nema upotrebljive tačke. */
export function parsePoint(input) {
  const body = input || {};
  const loc = body.location;
  const src = loc
    ? { token: body.device_id, ts: loc.timestamp, lat: loc.coords?.latitude, lon: loc.coords?.longitude, mps: n(loc.coords?.speed), acc: loc.coords?.accuracy,
      bearing: loc.coords?.heading, batt: n(loc.battery?.level) === null ? null : n(loc.battery.level) * 100, mock: loc.mock === true }
    : { token: body.id ?? body.deviceid, ts: body.timestamp, lat: body.lat, lon: body.lon, mps: n(body.speed) === null ? null : n(body.speed) * 0.514444,
      acc: body.accuracy, bearing: body.bearing ?? body.heading, batt: n(body.batt), mock: ['true', '1', true].includes(body.mock) };
  const raw = n(src.ts);
  const at = raw !== null ? new Date(raw < 1e11 ? raw * 1000 : raw) : new Date(src.ts);
  const lat = n(src.lat); const lon = n(src.lon);
  const ok = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)
    && !Number.isNaN(at.getTime()) && at.getTime() > Date.UTC(2020, 0, 1);
  const battery = n(src.batt) === null ? null : Math.round(clamp(n(src.batt), 0, 100));
  return {
    token: src.token ? String(src.token) : '', battery,
    point: ok ? {
      at, lat, lon, speed: n(src.mps) !== null && n(src.mps) >= 0 ? n(src.mps) : null, // -1 = čip ne zna brzinu
      acc: n(src.acc) !== null && n(src.acc) >= 0 ? n(src.acc) : null,
      bearing: n(src.bearing) !== null && n(src.bearing) >= 0 && n(src.bearing) <= 360 ? Math.round(n(src.bearing)) : null,
      mock: src.mock,
    } : null,
  };
}

const buckets = new Map();
function limited(key) {
  const sec = Math.floor(Date.now() / 1000);
  if (buckets.size > 1000) for (const [k, b] of buckets) if (b.sec !== sec) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.sec !== sec) { buckets.set(key, { sec, count: 1 }); return false; }
  b.count += 1;
  return b.count > 50;
}

/** Telefon briše tačku tek na 2xx i ne ide na sljedeću dok je ne dobije: loša tačka = 200, pad baze = 503. */
export async function storePoint({ token, battery, point }) {
  if (!token) return 401;
  const hash = tokenHash(token);
  if (limited(hash.toString('hex'))) return 429;
  const pool = getPool();
  try {
    if (!point) {
      const r = await pool.query('UPDATE fleet.devices SET last_seen_at = now(), last_battery = coalesce($2, last_battery) WHERE token_sha256 = $1 AND revoked_at IS NULL', [hash, battery]);
      return r.rowCount ? 200 : 401;
    }
    const params = [hash, point.at, point.lat, point.lon, point.speed, point.acc, point.bearing, point.mock, battery];
    let r;
    try {
      r = await pool.query(SQL, params);
    } catch (e) {
      if (!/partition/.test(e.message)) throw e;
      await pool.query('SELECT fleet.ensure_gps_partitions(2)'); // novi mjesec, a dnevni posao nije radio
      r = await pool.query(SQL, params);
    }
    return r.rows[0].device_ok ? 200 : 401;
  } catch (e) {
    if (/^2[23]/.test(String(e.code || ''))) { console.warn('Fleet GPS: odbačena neispravna tačka', e.code); return 200; }
    console.error('Fleet GPS upis:', e.message);
    return 503;
  }
}

const router = Router();
router.all('/traccar', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
  const body = req.body && Object.keys(req.body).length ? req.body : null;
  res.sendStatus(await storePoint(parsePoint(body?.location ? body : { ...req.query, ...body })));
});
export default router;
