import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { pinUpdate } from '../routes/auth.js';
import { errorResponse, fail, insert, many, one, pick, tx, update } from './db.js';
import { EVENT_KINDS, RULES, refreshDeadlines, resolve } from './alerts.js';
import { addOdometer, arrive, audit, closeOrder, completeFuel, computeShift, endShift, lastOdometer, nextCode, openOrder, reportDefect, saveFuel, startShift, toNumber, waitingParts } from './core.js';
import { computeTripStats } from './tripStats.js';
import { tokenHash } from './ingest.js';
import { findRoute, searchPlaces } from './nav.js';
import { UPLOAD_DIR, receive, savePhoto } from './uploads.js';

const prisma = new PrismaClient();
const router = Router();
const h = (fn) => async (req, res) => {
  try {
    const data = await fn(req, res);
    if (!res.headersSent) res.json({ data });
  } catch (e) {
    const [status, body] = errorResponse(e);
    if (status === 500) console.error('Fleet:', e);
    res.status(status).json(body);
  }
};
const isManager = (req) => ['admin', 'manager', 'fleet'].includes(req.userRole);
const manager = (req, res, next) => (isManager(req) ? next() : res.status(403).json({ error: 'Samo voditelj voznog parka i vlasnik.' }));
const actor = (req) => req.userName || req.userId;
const myDriver = (req, c) => one('SELECT * FROM fleet.drivers WHERE erp_user_id = $1 AND archived_at IS NULL', [req.userId], c);
async function needDriver(req, c) {
  const d = await myDriver(req, c);
  if (!d) throw fail('Tvoj nalog nije povezan sa vozačem. Javi se voditelju.', 403);
  return d;
}
const id = (req, name = 'id') => {
  if (!/^\d{1,15}$/.test(req.params[name])) throw fail('Zapis ne postoji.', 404);
  return Number(req.params[name]);
};
const need = (row, what = 'Zapis') => { if (!row) throw fail(`${what} ne postoji.`, 404); return row; };
const uuid = (v) => { if (!v) return randomUUID(); if (!/^[0-9a-f-]{36}$/i.test(v)) throw fail('Neispravan unos.'); return v; };
const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? v : null);
const TZ = `(SELECT timezone FROM fleet.settings)`;
const KM = `coalesce(s.end_odometer_km - s.start_odometer_km, round((coalesce(s.gps_distance_m,0)+coalesce(s.gap_distance_m,0))/1000.0,1))`;

// Pređeno do sada u otvorenoj smjeni; račun iz svih tačaka, pa se pamti minut
const progressCache = new Map();
async function progress(shiftId) {
  const hit = progressCache.get(shiftId);
  if (hit && Date.now() - hit.at < 60e3) return hit.value;
  if (progressCache.size > 200) progressCache.clear();
  const pts = await many('SELECT recorded_at, lat, lon, speed_mps, accuracy_m FROM fleet.gps_points WHERE shift_id = $1', [shiftId]);
  const r = computeTripStats(pts.map((p) => ({ t: p.recorded_at.getTime(), lat: p.lat, lon: p.lon, speed: p.speed_mps, acc: p.accuracy_m })));
  const value = { km: Math.round((r.distanceM + r.gapDistanceM) / 1000), stops: r.stops.length, points: pts.length };
  progressCache.set(shiftId, { at: Date.now(), value });
  return value;
}

const VEHICLES = `SELECT v.*, o.km AS odometer, sh.id AS shift_id, sh.started_at AS shift_started, d.id AS driver_id, d.full_name AS driver_name,
    df.description AS blocked_by, wo.status AS order_status,
    (SELECT row_to_json(x) FROM (SELECT name, status, km_left, days_left FROM fleet.v_service_status WHERE vehicle_id = v.id
       ORDER BY (status='kasni') DESC, (status='uskoro') DESC, least(coalesce(km_left,1e9)/250.0, coalesce(days_left,1e9)) LIMIT 1) x) AS next_service,
    (SELECT row_to_json(x) FROM (SELECT valid_until, days_left, status FROM fleet.v_document_status WHERE vehicle_id = v.id AND kind = 'Registracija' ORDER BY valid_until DESC LIMIT 1) x) AS registration
  FROM fleet.vehicles v
  LEFT JOIN fleet.v_vehicle_odometer o ON o.vehicle_id = v.id
  LEFT JOIN fleet.shifts sh ON sh.vehicle_id = v.id AND sh.ended_at IS NULL
  LEFT JOIN fleet.drivers d ON d.id = sh.driver_id
  LEFT JOIN LATERAL (SELECT description FROM fleet.defects WHERE vehicle_id = v.id AND severity = 'ne_voziti' AND status <> 'rijesen' LIMIT 1) df ON true
  LEFT JOIN LATERAL (SELECT status FROM fleet.work_orders WHERE vehicle_id = v.id AND status IN ('u_radu','ceka_dijelove') ORDER BY (status='u_radu') DESC LIMIT 1) wo ON true
  WHERE v.archived_at IS NULL`;

/* ===================================================================== vozač */

router.get('/me', h(async (req) => {
  const driver = await myDriver(req);
  const settings = await one('SELECT privacy_notice_version, privacy_notice_text, speed_limit_kmh FROM fleet.settings');
  if (!driver) return { driver: null };
  const ack = await one('SELECT 1 FROM fleet.privacy_acks WHERE driver_id = $1 AND notice_version = $2', [driver.id, settings.privacy_notice_version]);
  const shift = await one('SELECT s.*, v.name, v.plate, v.tank_l FROM fleet.shifts s JOIN fleet.vehicles v ON v.id = s.vehicle_id WHERE s.driver_id = $1 AND s.ended_at IS NULL', [driver.id]);
  const devices = await many('SELECT id, kind, label, last_seen_at, last_battery FROM fleet.devices WHERE driver_id = $1 AND revoked_at IS NULL ORDER BY id DESC', [driver.id]);
  const vehicles = (await many(`${VEHICLES} ORDER BY v.name`)).map((v) => ({ id: v.id, name: v.name, plate: v.plate, odometer: v.odometer, status: v.status, driver_name: v.driver_name, shift_started: v.shift_started, blocked_by: v.blocked_by }));
  const last = await one('SELECT vehicle_id FROM fleet.shifts WHERE driver_id = $1 ORDER BY started_at DESC LIMIT 1', [driver.id]);
  const defects = await many(`SELECT d.id, d.description, d.status, v.name AS vehicle, w.status AS order_status, w.planned_on FROM fleet.defects d JOIN fleet.vehicles v ON v.id = d.vehicle_id
    LEFT JOIN fleet.work_orders w ON w.defect_id = d.id WHERE d.driver_id = $1 AND (d.status <> 'rijesen' OR d.resolved_at > now() - interval '3 days') ORDER BY d.id DESC LIMIT 5`, [driver.id]);
  let live = null;
  if (shift) {
    const lp = await one('SELECT recorded_at, lat, lon FROM fleet.vehicle_live WHERE shift_id = $1', [shift.id]);
    live = { ...(await progress(shift.id)), last_point: lp?.recorded_at ?? null, lat: lp?.lat ?? null, lon: lp?.lon ?? null };
  }
  return { driver: { id: driver.id, full_name: driver.full_name }, notice: { version: settings.privacy_notice_version, text: settings.privacy_notice_text, acknowledged: Boolean(ack) }, shift, live, devices, vehicles, last_vehicle_id: last?.vehicle_id ?? null, defects };
}));

router.post('/me/ack', h(async (req) => {
  const d = await needDriver(req);
  await one('INSERT INTO fleet.privacy_acks (driver_id, notice_version) SELECT $1, privacy_notice_version FROM fleet.settings ON CONFLICT DO NOTHING RETURNING 1', [d.id]);
  return { ok: true };
}));

router.get('/nav/places', h(async (req) => { await needDriver(req); return many('SELECT id, name, kind, lat, lon FROM fleet.places WHERE archived_at IS NULL ORDER BY name'); }));
router.get('/nav/search', h(async (req) => { await needDriver(req); return searchPlaces(req.query.q); }));
router.post('/nav/route', h(async (req) => { await needDriver(req); return findRoute(req.body?.from, req.body?.to); }));

router.post('/devices', h(async (req) => {
  const d = await needDriver(req);
  const kind = req.body?.kind === 'web' ? 'web' : 'traccar';
  const token = randomBytes(32).toString('base64url');
  await tx(async (c) => {
    // novi token istog tipa zamjenjuje stari (izgubljen ili ponovo povezan telefon)
    await c.query('UPDATE fleet.devices SET revoked_at = now() WHERE driver_id = $1 AND kind = $2 AND revoked_at IS NULL', [d.id, kind]);
    await insert(c, 'devices', { driver_id: d.id, kind, label: String(req.body?.label || '').slice(0, 80) || null, token_sha256: tokenHash(token) });
  });
  return { token }; // jedini put kad se token vidi; u bazi je samo otisak
}));
router.delete('/devices/:id', h(async (req) => {
  const row = need(await one('SELECT * FROM fleet.devices WHERE id = $1', [id(req)]), 'Telefon');
  if (!isManager(req) && (await needDriver(req)).id !== row.driver_id) throw fail('Telefon ne postoji.', 404);
  await one('UPDATE fleet.devices SET revoked_at = now() WHERE id = $1 RETURNING id', [row.id]);
  return { ok: true };
}));

router.post('/shifts/start', h((req) => tx(async (c) => {
  const b = req.body || {};
  let driver;
  if (isManager(req) && b.driver_id) driver = need(await one('SELECT * FROM fleet.drivers WHERE id = $1 AND archived_at IS NULL', [b.driver_id], c), 'Vozač');
  else driver = await needDriver(req, c);
  if (!(await one('SELECT 1 FROM fleet.privacy_acks a JOIN fleet.settings s ON s.privacy_notice_version = a.notice_version WHERE a.driver_id = $1', [driver.id], c))) {
    throw fail(isManager(req) && b.driver_id ? 'Vozač još nije potvrdio obavještenje o praćenju na svom telefonu.' : 'Prvo pročitaj i potvrdi obavještenje o praćenju.', 409);
  }
  const override = isManager(req) ? String(b.override_reason || '').trim() : '';
  try {
    return await startShift(c, { driver, vehicleId: Number(b.vehicle_id) || 0, odometer: toNumber(b.odometer_km, 'kilometraža'), actor: actor(req), override });
  } catch (e) {
    if (e.code === '23P01') throw fail('Neko je upravo uzeo ovo vozilo. Osvježi pa pogledaj ko ga vozi.', 409);
    throw e;
  }
})));

async function ownShift(req, c) {
  const s = need(await one('SELECT * FROM fleet.shifts WHERE id = $1', [id(req)], c), 'Vožnja');
  if (!isManager(req) && (await needDriver(req, c)).id !== s.driver_id) throw fail('Vožnja ne postoji.', 404);
  return s;
}
router.post('/shifts/:id/end', h((req) => tx(async (c) => endShift(c, { shift: await ownShift(req, c), odometer: toNumber(req.body?.odometer_km, 'kilometraža'), note: String(req.body?.note || '').trim() || null, actor: actor(req) }))
  .then((r) => { progressCache.delete(r.id); return tx(refreshDeadlines).then(() => r); })));

router.patch('/shifts/:id/odometer', manager, h((req) => tx(async (c) => {
  const s = await ownShift(req, c);
  if (!s.ended_at) throw fail('Smjena još traje.');
  const v = toNumber(req.body?.end_odometer_km, 'krajnja kilometraža');
  const row = await update(c, 'shifts', s.id, { end_odometer_km: v });
  await c.query(`UPDATE fleet.odometer_readings SET voided_at = now() WHERE source = 'smjena_kraj' AND ref_id = $1 AND voided_at IS NULL`, [s.id]);
  await addOdometer(c, s.vehicle_id, v, 'smjena_kraj', s.id, actor(req), s.ended_at);
  await audit(c, actor(req), 'shift.odometer', 'shift', s.id, { end_odometer_km: s.end_odometer_km }, { end_odometer_km: v });
  await resolve(c, `kilometraza:${s.id}`, actor(req));
  if (s.point_count) await computeShift(c, s.id);
  return row;
})));

router.get('/shifts', h(async (req) => {
  const driverId = isManager(req) ? Number(req.query.driver) || null : (await needDriver(req)).id;
  return many(`SELECT s.id, s.vehicle_id, s.driver_id, s.status, s.started_at, s.ended_at, ${KM} AS km, s.avg_moving_kmh, s.moving_s, s.stopped_s, s.end_odometer_km, v.name, v.plate, d.full_name,
      (SELECT count(*) FROM fleet.shift_stops x WHERE x.shift_id = s.id) AS stops
    FROM fleet.shifts s JOIN fleet.vehicles v ON v.id = s.vehicle_id JOIN fleet.drivers d ON d.id = s.driver_id
    WHERE ($1::bigint IS NULL OR s.driver_id = $1) AND ($2::bigint IS NULL OR s.vehicle_id = $2)
      AND ($3::date IS NULL OR (s.started_at AT TIME ZONE ${TZ})::date >= $3) AND ($4::date IS NULL OR (s.started_at AT TIME ZONE ${TZ})::date <= $4)
    ORDER BY s.started_at DESC LIMIT 500`, [driverId, Number(req.query.vehicle) || null, ymd(req.query.from), ymd(req.query.to)]);
}));
router.get('/shifts/:id', h(async (req) => {
  const own = await ownShift(req);
  if (isManager(req)) await tx((c) => audit(c, actor(req), 'track.view', 'shift', own.id));
  const s = await one(`SELECT s.*, ${KM} AS km, v.name, v.plate, d.full_name FROM fleet.shifts s JOIN fleet.vehicles v ON v.id = s.vehicle_id JOIN fleet.drivers d ON d.id = s.driver_id WHERE s.id = $1`, [own.id]);
  const scope = isManager(req) ? '' : ` AND driver_id = ${own.driver_id}`;
  const [stops, fuel, defects, set, prev, next] = await Promise.all([
    many('SELECT st.*, p.name AS place, p.kind AS place_kind FROM fleet.shift_stops st LEFT JOIN fleet.places p ON p.id = st.place_id WHERE shift_id = $1 ORDER BY seq', [s.id]),
    many('SELECT * FROM fleet.fuel_entries WHERE shift_id = $1 AND deleted_at IS NULL ORDER BY fueled_at', [s.id]),
    many('SELECT * FROM fleet.defects WHERE shift_id = $1 ORDER BY id', [s.id]),
    one('SELECT speed_limit_kmh FROM fleet.settings'),
    one(`SELECT id FROM fleet.shifts WHERE vehicle_id = $1 AND started_at < $2${scope} ORDER BY started_at DESC LIMIT 1`, [s.vehicle_id, s.started_at]),
    one(`SELECT id FROM fleet.shifts WHERE vehicle_id = $1 AND started_at > $2${scope} ORDER BY started_at LIMIT 1`, [s.vehicle_id, s.started_at]),
  ]);
  if (!s.ended_at) { // smjena u toku: ruta do sada, bez upisa
    const pts = await many('SELECT recorded_at, lat, lon, speed_mps, accuracy_m FROM fleet.gps_points WHERE shift_id = $1', [s.id]);
    const r = computeTripStats(pts.map((p) => ({ t: p.recorded_at.getTime(), lat: p.lat, lon: p.lon, speed: p.speed_mps, acc: p.accuracy_m })), { speedLimitKmh: set.speed_limit_kmh });
    Object.assign(s, { km: Math.round((r.distanceM + r.gapDistanceM) / 100) / 10, gps_distance_m: r.distanceM, gap_distance_m: r.gapDistanceM, moving_s: r.movingS, stopped_s: r.stoppedS, gap_s: r.gapS, avg_moving_kmh: r.avgMovingKmh, max_kmh: r.maxKmh, overspeed_s: r.overspeedS, track: { t0: r.startT ?? null, segments: r.segments } });
  }
  return { ...s, stops, fuel, defects, speed_limit_kmh: set.speed_limit_kmh, prev_id: prev?.id ?? null, next_id: next?.id ?? null };
}));

const FUEL = ['kind', 'payment', 'receipt_no', 'receipt_key', 'station'];
async function fuelData(req, c, existing) {
  const b = req.body || {};
  const driver = isManager(req) ? need(await one('SELECT * FROM fleet.drivers WHERE id = $1', [b.driver_id ?? existing?.driver_id ?? 0], c), 'Vozač') : await needDriver(req, c);
  const money = completeFuel({ liters: toNumber(b.liters, 'litri', { required: false }), unit_price: toNumber(b.unit_price, 'cijena', { required: false }), total: toNumber(b.total, 'iznos', { required: false }) });
  if (!money.liters) throw fail('Upiši: litri.');
  const at = b.fueled_at ? new Date(b.fueled_at) : existing?.fueled_at || new Date();
  if (Number.isNaN(at.getTime()) || at > new Date(Date.now() + 5 * 60e3)) throw fail('Vrijeme sipanja nije ispravno.');
  if (!isManager(req) && !existing && at < new Date(Date.now() - 7 * 864e5)) throw fail('Sipanje je starije od 7 dana. Upisuje ga voditelj.');
  return { ...(existing ? {} : { client_uuid: uuid(b.client_uuid) }), ...pick(b, FUEL), kind: b.kind === 'adblue' ? 'adblue' : 'gorivo', vehicle_id: Number(b.vehicle_id ?? existing?.vehicle_id) || 0, driver_id: driver.id,
    fueled_at: at, ...money, odometer_km: toNumber(b.odometer_km, 'kilometraža'), full_tank: b.full_tank === true };
}
router.post('/fuel', h((req) => tx(async (c) => need(await saveFuel(c, await fuelData(req, c), { actor: actor(req), manual: isManager(req) }))).then(async (r) => { await tx(refreshDeadlines); return r; })));
async function ownFuel(req, c) {
  const f = need(await one('SELECT * FROM fleet.fuel_entries WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id(req)], c), 'Sipanje');
  if (!isManager(req)) {
    if ((await needDriver(req, c)).id !== f.driver_id) throw fail('Sipanje ne postoji.', 404);
    if (Date.now() - f.created_at > 864e5) throw fail('Prošlo je 24 sata. Ispravku radi voditelj.', 403);
  }
  return f;
}
router.patch('/fuel/:id', h((req) => tx(async (c) => {
  const old = await ownFuel(req, c);
  const row = await saveFuel(c, await fuelData(req, c, old), { actor: actor(req), existing: old, manual: isManager(req) });
  await audit(c, actor(req), 'fuel.update', 'fuel', old.id, old, row);
  return row;
})));
router.delete('/fuel/:id', h((req) => tx(async (c) => {
  const old = await ownFuel(req, c);
  await update(c, 'fuel_entries', old.id, { deleted_at: new Date() });
  await c.query(`UPDATE fleet.odometer_readings SET voided_at = now() WHERE source = 'gorivo' AND ref_id = $1 AND voided_at IS NULL`, [old.id]);
  await resolve(c, `gorivo:${old.id}`, actor(req));
  await audit(c, actor(req), 'fuel.delete', 'fuel', old.id, old);
  return { ok: true };
})));
router.post('/fuel/:id/approve', manager, h((req) => tx(async (c) => {
  const f = need(await one(`UPDATE fleet.fuel_entries SET review_status = 'odobreno' WHERE id = $1 AND deleted_at IS NULL RETURNING *`, [id(req)], c), 'Sipanje');
  await resolve(c, `gorivo:${f.id}`, actor(req));
  await audit(c, actor(req), 'fuel.approve', 'fuel', f.id, { review_reason: f.review_reason });
  return f;
})));

router.post('/defects', h((req) => tx(async (c) => {
  const b = req.body || {};
  const driver = await myDriver(req, c);
  if (!driver && !isManager(req)) throw fail('Tvoj nalog nije povezan sa vozačem.', 403);
  if (!String(b.description || '').trim()) throw fail('Opiši kratko šta ne valja.');
  const shift = driver && await one('SELECT id FROM fleet.shifts WHERE driver_id = $1 AND vehicle_id = $2 AND ended_at IS NULL', [driver.id, Number(b.vehicle_id) || 0], c);
  need(await one('SELECT 1 FROM fleet.vehicles WHERE id = $1 AND archived_at IS NULL', [Number(b.vehicle_id) || 0], c), 'Vozilo');
  return reportDefect(c, { client_uuid: uuid(b.client_uuid), vehicle_id: Number(b.vehicle_id), driver_id: driver?.id ?? null, shift_id: shift?.id ?? null, ...pick(b, ['category', 'photo_key']), description: String(b.description).trim().slice(0, 1000), severity: ['nisko', 'srednje', 'ne_voziti'].includes(b.severity) ? b.severity : 'srednje' }, actor(req));
})));

router.post('/uploads', receive, h(async (req) => {
  if (!isManager(req)) await needDriver(req);
  return { key: await savePhoto(req.file) };
}));
router.get('/uploads/:key', h(async (req, res) => {
  const { key } = req.params;
  if (!/^[0-9a-f]{36}\.jpg$/.test(key)) throw fail('Slika ne postoji.', 404);
  if (!isManager(req)) {
    const d = await needDriver(req);
    need(await one('SELECT 1 FROM fleet.fuel_entries WHERE receipt_key = $1 AND driver_id = $2 UNION SELECT 1 FROM fleet.defects WHERE photo_key = $1 AND driver_id = $2', [key, d.id]), 'Slika');
  }
  res.set('Cache-Control', 'private, max-age=86400');
  await new Promise((ok, no) => { res.sendFile(path.join(UPLOAD_DIR, key), (e) => (e ? no(fail('Slika ne postoji.', 404)) : ok())); });
}));

/* =================================================================== voditelj */
router.use(manager);

router.get('/overview', h(async () => {
  const [vehicles, live, alerts, today, costs, waiting, docs, health] = await Promise.all([
    many(`${VEHICLES} ORDER BY v.name`),
    many('SELECT l.*, v.name, v.plate, d.full_name, s.ended_at FROM fleet.vehicle_live l JOIN fleet.vehicles v ON v.id = l.vehicle_id AND v.archived_at IS NULL JOIN fleet.drivers d ON d.id = l.driver_id JOIN fleet.shifts s ON s.id = l.shift_id'),
    many(`SELECT * FROM fleet.alerts WHERE resolved_at IS NULL ORDER BY (severity='hitno') DESC, (severity='info'), created_at DESC LIMIT 30`),
    one(`SELECT coalesce(sum(${KM}),0) AS km FROM fleet.shifts s WHERE s.ended_at IS NOT NULL AND (s.ended_at AT TIME ZONE ${TZ})::date = fleet.today()`),
    many(`SELECT kind, sum(amount) AS amount FROM fleet.v_costs WHERE at >= date_trunc('month', fleet.today()::timestamp) AT TIME ZONE ${TZ} GROUP BY 1`),
    one(`SELECT count(DISTINCT vehicle_id) FILTER (WHERE status = 'ceka_dijelove') AS vehicles, (SELECT count(*) FROM fleet.purchases WHERE status = 'naruceno') AS ordered FROM fleet.work_orders`),
    one(`SELECT count(*) AS n, min(days_left) AS nearest FROM fleet.v_document_status d LEFT JOIN fleet.vehicles v ON v.id = d.vehicle_id LEFT JOIN fleet.drivers r ON r.id = d.driver_id WHERE days_left <= 30 AND v.archived_at IS NULL AND r.archived_at IS NULL`),
    one(`SELECT to_regclass('fleet.gps_points_' || to_char(now() AT TIME ZONE 'UTC' + interval '1 month','YYYYMM')) IS NOT NULL AS ok`),
  ]);
  const shifts = [];
  for (const v of vehicles.filter((x) => x.shift_id)) {
    const l = live.find((x) => x.shift_id === v.shift_id);
    shifts.push({ id: v.shift_id, vehicle_id: v.id, name: v.name, plate: v.plate, driver_name: v.driver_name, started_at: v.shift_started, live: l || null, ...(await progress(v.shift_id)) });
  }
  return { vehicles, live, shifts, alerts, today_km: Math.round(today.km + shifts.reduce((a, s) => a + s.km, 0)), costs, waiting, docs, gps_storage_ok: health.ok };
}));

/* ---------- vozila */
const VEHICLE = ['name', 'make', 'model', 'plate', 'vin', 'year', 'category', 'fuel_kind', 'tank_l', 'gross_weight_kg', 'norm_l_100km', 'status', 'notes'];
const vehicleData = (b) => { const d = pick(b, VEHICLE); if (d.plate) d.plate = d.plate.toUpperCase(); if (d.vin) d.vin = d.vin.toUpperCase(); return d; };
router.get('/vehicles', h(() => many(`${VEHICLES} ORDER BY v.name`)));
router.post('/vehicles', h((req) => tx(async (c) => {
  const d = vehicleData(req.body);
  if (!d.name || !d.plate) throw fail('Upiši naziv i tablice.');
  const v = await insert(c, 'vehicles', { ...d, make: d.make || d.name.split(' ')[0] });
  const start = toNumber(req.body.odometer_km, 'kilometraža', { required: false });
  if (start !== null) await addOdometer(c, v.id, start, 'pocetno', null, actor(req));
  return v;
})));
router.patch('/vehicles/:id', h((req) => tx(async (c) => {
  const old = need(await one('SELECT * FROM fleet.vehicles WHERE id = $1', [id(req)], c), 'Vozilo');
  const row = await update(c, 'vehicles', old.id, vehicleData(req.body));
  await audit(c, actor(req), 'vehicle.update', 'vehicle', old.id, old, row);
  return row;
})));
router.post('/vehicles/:id/odometer', h((req) => tx(async (c) => {
  const v = need(await one('SELECT id FROM fleet.vehicles WHERE id = $1', [id(req)], c), 'Vozilo');
  const before = await lastOdometer(c, v.id);
  const row = await addOdometer(c, v.id, toNumber(req.body?.km, 'kilometraža'), 'rucno', null, actor(req));
  await audit(c, actor(req), 'vehicle.odometer', 'vehicle', v.id, { km: before }, { km: row.km });
  await refreshDeadlines(c);
  return row;
})));
router.delete('/vehicles/:id', h((req) => tx(async (c) => {
  if (await one('SELECT 1 FROM fleet.shifts WHERE vehicle_id = $1 AND ended_at IS NULL', [id(req)], c)) throw fail('Vozilo je na putu. Prvo završi smjenu.', 409);
  need(await update(c, 'vehicles', id(req), { archived_at: new Date() }), 'Vozilo');
  await audit(c, actor(req), 'vehicle.archive', 'vehicle', id(req));
  await refreshDeadlines(c);
  return { ok: true };
})));
router.get('/vehicles/:id', h(async (req) => {
  const v = need(await one(`${VEHICLES} AND v.id = $1`, [id(req)]), 'Vozilo');
  const [drivers, plans, documents, defects, parts, records, cons, year, perKm, tyres] = await Promise.all([
    many('SELECT * FROM fleet.v_vehicle_drivers WHERE vehicle_id = $1 ORDER BY last_at DESC', [v.id]),
    many('SELECT s.*, p.interval_km, p.interval_months, p.baseline_km, p.baseline_on FROM fleet.v_service_status s JOIN fleet.service_plans p ON p.id = s.plan_id WHERE s.vehicle_id = $1 ORDER BY s.name', [v.id]),
    many('SELECT * FROM fleet.v_document_status WHERE vehicle_id = $1 ORDER BY valid_until', [v.id]),
    many(`SELECT d.*, w.id AS order_id, w.code AS order_code FROM fleet.defects d LEFT JOIN fleet.work_orders w ON w.defect_id = d.id WHERE d.vehicle_id = $1 AND d.status <> 'rijesen' ORDER BY d.id DESC`, [v.id]),
    many(`SELECT wp.*, o.title, o.kind, o.id AS order_id, o.code AS order_code, r.odometer_km, r.performed_on, pu.code AS purchase_code, pa.name AS partner FROM fleet.work_order_parts wp
      JOIN fleet.work_orders o ON o.id = wp.order_id LEFT JOIN fleet.service_records r ON r.id = o.record_id LEFT JOIN fleet.purchases pu ON pu.id = wp.purchase_id LEFT JOIN fleet.partners pa ON pa.id = pu.partner_id
      WHERE o.vehicle_id = $1 AND wp.installed_at IS NOT NULL ORDER BY wp.installed_at DESC`, [v.id]),
    many('SELECT * FROM fleet.service_records WHERE vehicle_id = $1 AND deleted_at IS NULL ORDER BY performed_on DESC, id DESC', [v.id]),
    one(`SELECT round(sum(liters)*100/nullif(sum(km),0),1) AS l100 FROM (SELECT * FROM fleet.v_fuel_consumption WHERE vehicle_id = $1 ORDER BY end_at DESC LIMIT 10) x`, [v.id]),
    one(`SELECT coalesce(sum(parts_cost),0) AS parts, coalesce(sum(labor_cost),0) AS labor, count(*) AS n FROM fleet.service_records WHERE vehicle_id = $1 AND deleted_at IS NULL AND performed_on >= date_trunc('year', fleet.today())`, [v.id]),
    one(`SELECT (SELECT sum(amount) FROM fleet.v_costs WHERE vehicle_id = $1 AND at > now() - interval '12 months') / nullif((SELECT sum(${KM}) FROM fleet.shifts s WHERE s.vehicle_id = $1 AND s.started_at > now() - interval '12 months'),0) AS v`, [v.id]),
    many(`SELECT * FROM fleet.tyres WHERE vehicle_id = $1 ORDER BY position`, [v.id]),
  ]);
  return { ...v, drivers, plans, documents, defects, parts, records, l100: cons.l100, spent: year, cost_per_km: perKm.v, tyres };
}));
router.get('/costs', h(async (req) => {
  const from = ymd(req.query.from); const to = ymd(req.query.to);
  if (!from || !to) throw fail('Izaberi period.');
  const range = `at >= ($1::date::timestamp AT TIME ZONE ${TZ}) AND at < (($2::date + 1)::timestamp AT TIME ZONE ${TZ})`;
  const [months, vehicles, drivers] = await Promise.all([
    many(`SELECT to_char(at AT TIME ZONE ${TZ}, 'YYYY-MM') AS month, sum(amount) FILTER (WHERE kind='gorivo') AS fuel, sum(amount) FILTER (WHERE kind<>'gorivo') AS other FROM fleet.v_costs WHERE ${range} GROUP BY 1 ORDER BY 1`, [from, to]),
    many(`SELECT v.id, v.name, v.plate, k.km, k.shifts, f.liters, c.* FROM fleet.vehicles v
      LEFT JOIN (SELECT vehicle_id, sum(${KM}) AS km, count(*) AS shifts FROM fleet.shifts s WHERE ended_at IS NOT NULL AND (started_at AT TIME ZONE ${TZ})::date BETWEEN $1 AND $2 GROUP BY 1) k ON k.vehicle_id = v.id
      LEFT JOIN (SELECT vehicle_id, sum(liters) AS liters FROM fleet.fuel_entries WHERE deleted_at IS NULL AND kind='gorivo' AND (fueled_at AT TIME ZONE ${TZ})::date BETWEEN $1 AND $2 GROUP BY 1) f ON f.vehicle_id = v.id
      LEFT JOIN (SELECT vehicle_id, sum(amount) FILTER (WHERE kind='gorivo') AS gorivo, sum(amount) FILTER (WHERE kind='dijelovi') AS dijelovi, sum(amount) FILTER (WHERE kind='gume') AS gume,
        sum(amount) FILTER (WHERE kind='servis') AS servis, sum(amount) FILTER (WHERE kind='registracije') AS registracije, sum(amount) AS total FROM fleet.v_costs WHERE ${range} GROUP BY 1) c ON c.vehicle_id = v.id
      WHERE k.km > 0 OR c.total > 0 ORDER BY c.total / nullif(k.km,0) DESC NULLS LAST, c.total DESC NULLS LAST`, [from, to]),
    many(`SELECT d.id, d.full_name, count(*) AS shifts, sum(${KM}) AS km, sum(s.moving_s) AS moving_s,
        (SELECT sum(liters) FROM fleet.fuel_entries f WHERE f.driver_id = d.id AND f.deleted_at IS NULL AND f.kind='gorivo' AND (f.fueled_at AT TIME ZONE ${TZ})::date BETWEEN $1 AND $2) AS liters
      FROM fleet.shifts s JOIN fleet.drivers d ON d.id = s.driver_id WHERE s.ended_at IS NOT NULL AND (s.started_at AT TIME ZONE ${TZ})::date BETWEEN $1 AND $2 GROUP BY d.id ORDER BY km DESC NULLS LAST`, [from, to]),
  ]);
  return { months, vehicles, drivers };
}));

/* ---------- vozači (i njihova prijava PIN-om) */
const DRIVER = ['full_name', 'phone', 'licence_no', 'licence_categories'];
router.get('/drivers', h(() => many(`SELECT d.*, v.name AS vehicle, s.id AS shift_id, dev.last_seen_at, dev.last_battery, dev.id AS device_id, dev.kind AS device_kind,
    (SELECT sum(${KM.replaceAll('s.', 'm.')}) FROM fleet.shifts m WHERE m.driver_id = d.id AND m.ended_at IS NOT NULL AND m.started_at >= date_trunc('month', fleet.today()::timestamp) AT TIME ZONE ${TZ}) AS month_km,
    (SELECT json_agg(json_build_object('id', x.id, 'kind', x.kind, 'valid_until', x.valid_until, 'days_left', x.days_left, 'status', x.status) ORDER BY x.valid_until) FROM fleet.v_document_status x WHERE x.driver_id = d.id) AS documents,
    EXISTS (SELECT 1 FROM fleet.privacy_acks a JOIN fleet.settings z ON z.privacy_notice_version = a.notice_version WHERE a.driver_id = d.id) AS acknowledged
  FROM fleet.drivers d LEFT JOIN fleet.shifts s ON s.driver_id = d.id AND s.ended_at IS NULL LEFT JOIN fleet.vehicles v ON v.id = s.vehicle_id
  LEFT JOIN LATERAL (SELECT * FROM fleet.devices x WHERE x.driver_id = d.id AND x.revoked_at IS NULL ORDER BY (x.kind = 'traccar') DESC, x.last_seen_at DESC NULLS LAST LIMIT 1) dev ON true
  WHERE d.archived_at IS NULL ORDER BY d.full_name`)));
router.post('/drivers', h(async (req) => {
  const d = pick(req.body, DRIVER);
  if (!d.full_name) throw fail('Upiši ime i prezime.');
  if (!req.body.pin) throw fail('Upiši PIN (4 do 6 cifara) kojim se vozač prijavljuje.');
  const pin = await pinUpdate(req.body.pin).catch((e) => { throw fail(e.message); });
  const user = await prisma.user.create({ data: { name: d.full_name, email: `vozac-${randomBytes(6).toString('hex')}@vozac.milkus`, role: 'driver', passwordHash: await bcrypt.hash(randomBytes(24).toString('hex'), 10), ...pin } });
  try {
    return await tx((c) => insert(c, 'drivers', { ...d, erp_user_id: user.id }));
  } catch (e) {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    throw e;
  }
}));
router.patch('/drivers/:id', h(async (req) => {
  const old = need(await one('SELECT * FROM fleet.drivers WHERE id = $1 AND archived_at IS NULL', [id(req)]), 'Vozač');
  const d = pick(req.body, DRIVER);
  if (req.body.pin || (d.full_name && d.full_name !== old.full_name)) {
    const pin = req.body.pin ? await pinUpdate(req.body.pin, old.erp_user_id).catch((e) => { throw fail(e.message); }) : {};
    // samo nalog vozača: voditelj ne smije ovim putem mijenjati PIN vlasniku
    const r = await prisma.user.updateMany({ where: { id: old.erp_user_id || '', role: 'driver' }, data: { ...pin, ...(d.full_name ? { name: d.full_name } : {}) } });
    if (!r.count && req.body.pin) throw fail('Vozač nema svoju prijavu.');
  }
  return tx((c) => update(c, 'drivers', old.id, d));
}));
router.delete('/drivers/:id', h(async (req) => {
  const d = need(await one('SELECT * FROM fleet.drivers WHERE id = $1 AND archived_at IS NULL', [id(req)]), 'Vozač');
  if (await one('SELECT 1 FROM fleet.shifts WHERE driver_id = $1 AND ended_at IS NULL', [d.id])) throw fail('Vozač je u smjeni. Prvo završi smjenu.', 409);
  await tx(async (c) => {
    await update(c, 'drivers', d.id, { archived_at: new Date(), active: false, erp_user_id: null });
    await c.query('UPDATE fleet.devices SET revoked_at = now() WHERE driver_id = $1 AND revoked_at IS NULL', [d.id]);
    await audit(c, actor(req), 'driver.archive', 'driver', d.id);
    await refreshDeadlines(c);
  });
  if (d.erp_user_id) await prisma.user.deleteMany({ where: { id: d.erp_user_id, role: 'driver' } });
  return { ok: true };
}));

/* ---------- gorivo */
router.get('/fuel', h((req) => many(`SELECT f.*, v.name, v.plate, v.tank_l, d.full_name, c.l_100km FROM fleet.fuel_entries f JOIN fleet.vehicles v ON v.id = f.vehicle_id JOIN fleet.drivers d ON d.id = f.driver_id
  LEFT JOIN fleet.v_fuel_consumption c ON c.entry_id = f.id WHERE f.deleted_at IS NULL AND ($1::bigint IS NULL OR f.vehicle_id = $1) ORDER BY f.fueled_at DESC LIMIT 1000`, [Number(req.query.vehicle) || null])));

/* ---------- nalozi */
const ORDER_KIND = ['title', 'kind', 'partner_id', 'planned_on', 'note', 'labor_cost'];
router.get('/orders', h(async () => ({
  orders: await many(`SELECT o.*, v.name, v.plate, d.severity, dr.full_name AS reported_by, p.name AS partner, r.total_cost,
      (SELECT count(*) FROM fleet.work_order_parts x WHERE x.order_id = o.id) AS parts,
      (SELECT count(*) FROM fleet.purchases x WHERE x.order_id = o.id AND x.status IN ('trazeno','naruceno')) AS waiting,
      (SELECT min(expected_on) FROM fleet.purchases x WHERE x.order_id = o.id AND x.status = 'naruceno') AS expected_on
    FROM fleet.work_orders o JOIN fleet.vehicles v ON v.id = o.vehicle_id LEFT JOIN fleet.defects d ON d.id = o.defect_id LEFT JOIN fleet.drivers dr ON dr.id = d.driver_id
    LEFT JOIN fleet.partners p ON p.id = o.partner_id LEFT JOIN fleet.service_records r ON r.id = o.record_id
    WHERE o.status <> 'otkazan' AND (o.closed_at IS NULL OR o.closed_at > now() - interval '60 days') ORDER BY o.closed_at DESC NULLS FIRST, o.id DESC`),
  due: await many(`SELECT s.*, v.name AS vname, v.plate FROM fleet.v_service_status s JOIN fleet.vehicles v ON v.id = s.vehicle_id WHERE v.archived_at IS NULL
    ORDER BY (s.status='kasni') DESC, (s.status='uskoro') DESC, least(coalesce(s.km_left,1e9)/250.0, coalesce(s.days_left,1e9)) LIMIT 100`),
})));
router.post('/orders', h((req) => tx(async (c) => {
  const d = pick(req.body, ORDER_KIND);
  if (!d.title) throw fail('Upiši šta se radi.');
  const o = await insert(c, 'work_orders', { ...d, code: await nextCode(c, 'work_orders'), vehicle_id: Number(req.body.vehicle_id) || 0, created_by: actor(req) });
  for (const p of [].concat(req.body.plan_ids || [])) {
    need(await one('SELECT 1 FROM fleet.service_plans WHERE id = $1 AND vehicle_id = $2', [p, o.vehicle_id], c), 'Plan servisa');
    await insert(c, 'work_order_plans', { order_id: o.id, plan_id: p });
  }
  return o;
})));
router.get('/orders/:id', h(async (req) => {
  const o = need(await one(`SELECT o.*, v.name, v.plate, km.km AS odometer, d.description AS defect, d.severity, d.photo_key, d.reported_at, dr.full_name AS reported_by, p.name AS partner, r.odometer_km AS done_km, r.parts_cost, r.total_cost
    FROM fleet.work_orders o JOIN fleet.vehicles v ON v.id = o.vehicle_id LEFT JOIN fleet.v_vehicle_odometer km ON km.vehicle_id = v.id LEFT JOIN fleet.defects d ON d.id = o.defect_id
    LEFT JOIN fleet.drivers dr ON dr.id = d.driver_id LEFT JOIN fleet.partners p ON p.id = o.partner_id LEFT JOIN fleet.service_records r ON r.id = o.record_id WHERE o.id = $1`, [id(req)]), 'Nalog');
  const [parts, plans] = await Promise.all([
    many(`SELECT wp.*, pu.code AS purchase_code, pu.status AS purchase_status, pu.expected_on, pu.ordered_at, pu.arrived_at, pu.created_at AS requested_at, pu.price_total AS purchase_price, pa.name AS partner, p.last_price, s.stock
      FROM fleet.work_order_parts wp LEFT JOIN fleet.purchases pu ON pu.id = wp.purchase_id LEFT JOIN fleet.partners pa ON pa.id = pu.partner_id LEFT JOIN fleet.parts p ON p.id = wp.part_id LEFT JOIN fleet.v_part_stock s ON s.id = wp.part_id WHERE wp.order_id = $1 ORDER BY wp.id`, [o.id]),
    many('SELECT p.id, p.name FROM fleet.work_order_plans w JOIN fleet.service_plans p ON p.id = w.plan_id WHERE w.order_id = $1', [o.id]),
  ]);
  return { ...o, parts, plans };
}));
router.patch('/orders/:id', h((req) => tx(async (c) => {
  const o = await openOrder(c, id(req));
  const d = pick(req.body, ORDER_KIND);
  if (['prijavljeno', 'ceka_dijelove', 'u_radu'].includes(req.body.status)) d.status = req.body.status;
  if (o.defect_id && d.status === 'u_radu') await update(c, 'defects', o.defect_id, { status: 'u_radu' });
  return update(c, 'work_orders', o.id, d);
})));
router.post('/orders/:id/cancel', h((req) => tx(async (c) => {
  const o = await openOrder(c, id(req));
  if (await waitingParts(c, o.id)) throw fail('Prvo otkaži naručene dijelove za ovaj nalog.', 409);
  if (o.defect_id) {
    await c.query(`UPDATE fleet.defects SET status = 'rijesen', resolved_at = now() WHERE id = $1`, [o.defect_id]);
    await resolve(c, `kvar:${o.defect_id}`, actor(req));
  }
  // stigli a neugrađeni dijelovi ne smiju nestati: idu u magacin
  for (const p of await many(`SELECT * FROM fleet.purchases WHERE order_id = $1 AND status = 'stiglo'`, [o.id], c)) {
    const partId = p.part_id || (await insert(c, 'parts', { name: p.name, catalog_no: p.catalog_no, unit: p.unit, last_price: p.price_total === null ? null : Math.round((p.price_total / p.qty) * 100) / 100 })).id;
    await update(c, 'purchases', p.id, { part_id: partId });
    await insert(c, 'part_moves', { part_id: partId, qty: p.qty, reason: 'povrat', order_id: o.id, purchase_id: p.id, created_by: actor(req) });
  }
  await audit(c, actor(req), 'order.cancel', 'order', o.id, null, { reason: req.body?.reason || null });
  return update(c, 'work_orders', o.id, { status: 'otkazan', closed_at: new Date() });
})));
router.post('/orders/:id/close', h((req) => tx(async (c) => {
  const row = await closeOrder(c, id(req), { odometer: toNumber(req.body?.odometer_km, 'kilometraža', { required: false }), labor: toNumber(req.body?.labor_cost, 'cijena rada', { required: false }) ?? 0, description: String(req.body?.description || '').trim(), actor: actor(req) });
  await refreshDeadlines(c);
  return row;
})));
router.post('/orders/:id/parts', h((req) => tx(async (c) => {
  const o = await openOrder(c, id(req));
  const p = need(await one('SELECT * FROM fleet.v_part_stock WHERE id = $1', [Number(req.body?.part_id) || 0], c), 'Dio');
  const qty = toNumber(req.body?.qty, 'količina', { min: 0.01 });
  if (qty > p.available) throw fail(`Na stanju je slobodno samo ${p.available} ${p.unit}.`, 409);
  const row = await insert(c, 'work_order_parts', { order_id: o.id, part_id: p.id, name: p.name, qty, unit: p.unit });
  await refreshDeadlines(c);
  return row;
})));
router.delete('/orders/:id/parts/:line', h((req) => tx(async (c) => {
  await openOrder(c, id(req));
  need(await one('DELETE FROM fleet.work_order_parts WHERE id = $1 AND order_id = $2 AND purchase_id IS NULL RETURNING id', [id(req, 'line'), id(req)], c), 'Dio');
  return { ok: true };
})));
router.delete('/records/:id', h((req) => tx(async (c) => {
  const r = need(await one('UPDATE fleet.service_records SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING *', [id(req)], c), 'Servis');
  await c.query(`UPDATE fleet.odometer_readings SET voided_at = now() WHERE source = 'servis' AND ref_id = $1`, [r.id]);
  await audit(c, actor(req), 'service.delete', 'service', r.id, r);
  await refreshDeadlines(c);
  return { ok: true };
})));

const PLAN = ['name', 'interval_km', 'interval_months', 'baseline_km', 'baseline_on', 'warn_km', 'warn_days'];
router.post('/plans', h((req) => tx(async (c) => {
  const d = pick(req.body, PLAN);
  if (!d.name) throw fail('Upiši naziv servisa.');
  const row = await insert(c, 'service_plans', { ...d, vehicle_id: Number(req.body.vehicle_id) || 0, baseline_km: d.baseline_km ?? (await lastOdometer(c, Number(req.body.vehicle_id) || 0)) ?? 0, baseline_on: d.baseline_on ?? (await one('SELECT fleet.today() AS d', [], c)).d });
  await refreshDeadlines(c);
  return row;
})));
router.patch('/plans/:id', h((req) => tx(async (c) => { const r = need(await update(c, 'service_plans', id(req), pick(req.body, PLAN)), 'Plan'); await refreshDeadlines(c); return r; })));
router.delete('/plans/:id', h((req) => tx(async (c) => { need(await update(c, 'service_plans', id(req), { active: false }), 'Plan'); await refreshDeadlines(c); return { ok: true }; })));

/* ---------- dijelovi i nabavka */
const PART = ['name', 'spec', 'catalog_no', 'category', 'unit', 'min_qty', 'fits', 'last_price'];
router.get('/parts', h(() => many('SELECT * FROM fleet.v_part_stock ORDER BY name')));
router.post('/parts', h((req) => tx(async (c) => {
  const d = pick(req.body, PART);
  if (!d.name) throw fail('Upiši naziv dijela.');
  const p = await insert(c, 'parts', d);
  const start = toNumber(req.body.stock, 'količina', { required: false });
  if (start) await insert(c, 'part_moves', { part_id: p.id, qty: start, reason: 'popis', created_by: actor(req) });
  await refreshDeadlines(c);
  return p;
})));
router.patch('/parts/:id', h((req) => tx(async (c) => { const r = need(await update(c, 'parts', id(req), pick(req.body, PART)), 'Dio'); await refreshDeadlines(c); return r; })));
router.delete('/parts/:id', h((req) => tx(async (c) => {
  const p = need(await one('SELECT stock FROM fleet.v_part_stock WHERE id = $1', [id(req)], c), 'Dio');
  if (p.stock !== 0) throw fail('Dio je još na stanju. Prvo popisom stavi stanje na 0.', 409);
  await update(c, 'parts', id(req), { archived_at: new Date() });
  await refreshDeadlines(c);
  return { ok: true };
})));
// popis: upiše se koliko stvarno ima, a sistem knjiži razliku
router.post('/parts/:id/count', h((req) => tx(async (c) => {
  need(await one('SELECT id FROM fleet.parts WHERE id = $1 FOR UPDATE', [id(req)], c), 'Dio');
  const { stock } = await one('SELECT stock FROM fleet.v_part_stock WHERE id = $1', [id(req)], c);
  const diff = Math.round((toNumber(req.body?.stock, 'količina') - stock) * 100) / 100;
  if (diff) await insert(c, 'part_moves', { part_id: id(req), qty: diff, reason: 'popis', note: String(req.body?.note || '') || null, created_by: actor(req) });
  await refreshDeadlines(c);
  return { ok: true };
})));

const PURCHASE = ['part_id', 'name', 'catalog_no', 'qty', 'unit', 'purpose', 'vehicle_id', 'reason', 'partner_id', 'price_total', 'expected_on', 'warranty_months'];
router.get('/purchases', h(() => many(`SELECT p.*, v.name AS vname, v.plate, pa.name AS partner, pa.phone AS partner_phone, o.code AS order_code, o.title AS order_title, fleet.today() - p.expected_on AS late_days
  FROM fleet.purchases p LEFT JOIN fleet.vehicles v ON v.id = p.vehicle_id LEFT JOIN fleet.partners pa ON pa.id = p.partner_id LEFT JOIN fleet.work_orders o ON o.id = p.order_id
  WHERE p.status <> 'otkazano' ORDER BY (p.status IN ('trazeno','naruceno')) DESC, p.id DESC LIMIT 1000`)));
router.post('/purchases', h((req) => tx(async (c) => {
  const d = pick(req.body, PURCHASE);
  if (d.part_id) { const p = need(await one('SELECT * FROM fleet.parts WHERE id = $1', [d.part_id], c), 'Dio'); d.name = d.name || p.name; d.unit = p.unit; d.catalog_no = d.catalog_no ?? p.catalog_no; }
  if (!d.name) throw fail('Upiši koji dio treba.');
  toNumber(d.qty, 'količina', { min: 0.01 });
  let order = null;
  if (req.body.order_id) { order = await openOrder(c, Number(req.body.order_id)); d.vehicle_id = order.vehicle_id; d.reason = d.reason || order.title; }
  if (['kvar', 'servis'].includes(d.purpose) && !d.vehicle_id) throw fail('Izaberi vozilo za koje je dio.');
  const p = await insert(c, 'purchases', { ...d, code: await nextCode(c, 'purchases'), order_id: order?.id ?? null, status: d.partner_id ? 'naruceno' : 'trazeno', ordered_at: d.partner_id ? new Date() : null, created_by: actor(req) });
  if (order) {
    await insert(c, 'work_order_parts', { order_id: order.id, part_id: p.part_id, purchase_id: p.id, name: p.name, qty: p.qty, unit: p.unit });
    await update(c, 'work_orders', order.id, { status: 'ceka_dijelove' });
  }
  return p;
})));
const lockPurchase = async (req, c) => need(await one('SELECT * FROM fleet.purchases WHERE id = $1 FOR UPDATE', [id(req)], c), 'Nabavka');
router.patch('/purchases/:id', h((req) => tx(async (c) => {
  const p = await lockPurchase(req, c);
  const d = pick(req.body, ['partner_id', 'price_total', 'expected_on', 'warranty_months', 'catalog_no', 'reason']);
  if (p.status === 'trazeno' && d.partner_id) Object.assign(d, { status: 'naruceno', ordered_at: new Date() });
  if (!['trazeno', 'naruceno'].includes(p.status)) throw fail('Nabavka je već primljena.', 409);
  const row = await update(c, 'purchases', p.id, d);
  await refreshDeadlines(c);
  return row;
})));
router.post('/purchases/:id/arrive', h((req) => tx(async (c) => {
  const row = await arrive(c, await lockPurchase(req, c), { price: toNumber(req.body?.price_total, 'cijena', { required: false }), actor: actor(req) });
  await refreshDeadlines(c);
  return row;
})));
router.post('/purchases/:id/cancel', h((req) => tx(async (c) => {
  const p = await lockPurchase(req, c);
  if (!['trazeno', 'naruceno'].includes(p.status)) throw fail('Nabavka je već primljena.', 409);
  await c.query('DELETE FROM fleet.work_order_parts WHERE purchase_id = $1', [p.id]);
  const row = await update(c, 'purchases', p.id, { status: 'otkazano' });
  if (p.order_id && !(await waitingParts(c, p.order_id))) await c.query(`UPDATE fleet.work_orders SET status = 'prijavljeno' WHERE id = $1 AND status = 'ceka_dijelove'`, [p.order_id]);
  await refreshDeadlines(c);
  return row;
})));

/* ---------- gume */
const POSITION = /^[1-6][LR][vu]?$/; // osovina, strana, vanjska/unutrašnja
router.get('/tyres', h(async () => ({
  tyres: await many(`SELECT t.*, v.name AS vname, v.plate, o.km - t.fitted_km AS run_km FROM fleet.tyres t LEFT JOIN fleet.vehicles v ON v.id = t.vehicle_id LEFT JOIN fleet.v_vehicle_odometer o ON o.vehicle_id = t.vehicle_id WHERE t.status <> 'otpisana' ORDER BY t.vehicle_id, t.position, t.id`),
  events: await many(`SELECT e.*, t.brand, v.name AS vname, v.plate FROM fleet.tyre_events e JOIN fleet.tyres t ON t.id = e.tyre_id LEFT JOIN fleet.vehicles v ON v.id = e.vehicle_id ORDER BY e.id DESC LIMIT 100`),
  warn_mm: (await one('SELECT tyre_warn_mm FROM fleet.settings')).tyre_warn_mm,
  year: await one(`SELECT (SELECT coalesce(sum(price_total),0) FROM fleet.purchases WHERE purpose='gume' AND arrived_at >= date_trunc('year', fleet.today())) + (SELECT coalesce(sum(cost),0) FROM fleet.tyre_events WHERE created_at >= date_trunc('year', fleet.today())) AS cost`),
})));
const TYRE = ['brand', 'size', 'dot', 'season'];
router.post('/tyres', h((req) => tx(async (c) => {
  const count = Math.min(24, Math.max(1, Number(req.body?.count) || 1));
  if (!String(req.body?.brand || '').trim()) throw fail('Upiši marku gume.');
  const out = [];
  for (let i = 0; i < count; i += 1) out.push(await insert(c, 'tyres', { ...pick(req.body, TYRE), tread_mm: toNumber(req.body.tread_mm, 'šara', { required: false }) }));
  return out;
})));
router.patch('/tyres/:id', h((req) => tx(async (c) => need(await update(c, 'tyres', id(req), pick(req.body, TYRE)), 'Guma'))));
router.post('/tyres/:id/:action(mount|unmount|measure|repair|scrap)', h((req) => tx(async (c) => {
  const t = need(await one('SELECT * FROM fleet.tyres WHERE id = $1 FOR UPDATE', [id(req)], c), 'Guma');
  if (t.status === 'otpisana') throw fail('Guma je otpisana.', 409);
  const b = req.body || {};
  const today = (await one('SELECT fleet.today() AS d', [], c)).d;
  const mm = toNumber(b.tread_mm, 'šara', { required: req.params.action === 'measure' });
  const measured = mm === null ? {} : { tread_mm: mm, measured_on: today };
  const veh = req.params.action === 'mount' ? Number(b.vehicle_id) || 0 : t.vehicle_id;
  const odo = veh ? await lastOdometer(c, veh) : null;
  const ev = (kind, extra = {}) => insert(c, 'tyre_events', { tyre_id: t.id, kind, vehicle_id: veh, position: t.position, tread_mm: mm ?? t.tread_mm, km: odo, cost: toNumber(b.cost, 'cijena', { required: false }), note: String(b.note || '') || null, created_by: actor(req), ...extra });
  let row;
  if (req.params.action === 'mount') {
    if (!POSITION.test(b.position || '')) throw fail('Izaberi mjesto gume na vozilu.');
    row = await update(c, 'tyres', t.id, { status: 'na_vozilu', vehicle_id: veh, position: b.position, fitted_on: today, fitted_km: odo, ...measured });
    await ev('stavljena', { position: b.position });
  } else if (req.params.action === 'unmount' || req.params.action === 'scrap') {
    const scrap = req.params.action === 'scrap';
    row = await update(c, 'tyres', t.id, { status: scrap ? 'otpisana' : 'magacin', vehicle_id: null, position: null, ...measured });
    await ev(scrap ? 'otpis' : 'skinuta');
  } else if (req.params.action === 'measure') { row = await update(c, 'tyres', t.id, measured); await ev('mjerenje'); } else { row = t; await ev('popravka'); }
  await refreshDeadlines(c);
  return row;
})));

/* ---------- dobavljači, dokumenti, mjesta */
const PARTNER = ['name', 'kind', 'contact', 'phone', 'city', 'note', 'payment_days'];
router.get('/partners', h(() => many(`SELECT p.*, coalesce(x.n,0) AS purchases, coalesce(x.total,0) AS total, x.late, x.days,
    (SELECT json_agg(y) FROM (SELECT id, code, name, price_total, arrived_at, ordered_at, status FROM fleet.purchases WHERE partner_id = p.id AND status <> 'otkazano' ORDER BY id DESC LIMIT 8) y) AS recent
  FROM fleet.partners p LEFT JOIN (SELECT partner_id, count(*) AS n, sum(price_total) FILTER (WHERE arrived_at IS NOT NULL AND arrived_at >= date_trunc('year', fleet.today())) AS total,
    count(*) FILTER (WHERE (arrived_at AT TIME ZONE ${TZ})::date > expected_on OR (status = 'naruceno' AND expected_on < fleet.today())) AS late, round(avg(extract(epoch FROM arrived_at - ordered_at)/86400)) AS days
    FROM fleet.purchases WHERE status <> 'otkazano' GROUP BY 1) x ON x.partner_id = p.id WHERE p.archived_at IS NULL ORDER BY x.n DESC NULLS LAST, p.name`)));
const DOC = ['kind', 'number', 'valid_until', 'warn_days', 'file_key', 'cost'];
router.get('/documents', h(() => many(`SELECT d.*, v.name AS vname, v.plate, dr.full_name FROM fleet.v_document_status d LEFT JOIN fleet.vehicles v ON v.id = d.vehicle_id LEFT JOIN fleet.drivers dr ON dr.id = d.driver_id
  WHERE v.archived_at IS NULL AND dr.archived_at IS NULL ORDER BY d.valid_until`)));
router.post('/documents', h((req) => tx(async (c) => {
  const d = { ...pick(req.body, DOC), vehicle_id: req.body.vehicle_id || null, driver_id: req.body.driver_id || null };
  if (!d.kind) throw fail('Izaberi vrstu dokumenta.');
  if (!ymd(d.valid_until)) throw fail('Upiši do kada važi.');
  if (Boolean(d.vehicle_id) === Boolean(d.driver_id)) throw fail('Izaberi vozilo ili vozača.');
  // produženje: isti dokument sa novim rokom zamjenjuje stari
  await c.query('UPDATE fleet.documents SET replaced_at = now() WHERE kind = $1 AND vehicle_id IS NOT DISTINCT FROM $2 AND driver_id IS NOT DISTINCT FROM $3 AND replaced_at IS NULL', [d.kind, d.vehicle_id, d.driver_id]);
  const row = await insert(c, 'documents', d);
  await refreshDeadlines(c);
  return row;
})));
router.delete('/documents/:id', h((req) => tx(async (c) => { need(await update(c, 'documents', id(req), { replaced_at: new Date() }), 'Dokument'); await refreshDeadlines(c); return { ok: true }; })));
router.get('/places', h(() => many('SELECT * FROM fleet.places WHERE archived_at IS NULL ORDER BY name')));
const PLACE = ['name', 'kind', 'lat', 'lon', 'radius_m'];
for (const [route, table, fields, what] of [['partners', 'partners', PARTNER, 'Dobavljač'], ['places', 'places', PLACE, 'Mjesto']]) {
  router.post(`/${route}`, h((req) => tx((c) => { const d = pick(req.body, fields); if (!d.name) throw fail('Upiši naziv.'); return insert(c, table, d); })));
  router.patch(`/${route}/:id`, h((req) => tx(async (c) => need(await update(c, table, id(req), pick(req.body, fields)), what))));
  router.delete(`/${route}/:id`, h((req) => tx(async (c) => { need(await update(c, table, id(req), { archived_at: new Date() }), what); return { ok: true }; })));
}

/* ---------- obavještenja i podešavanja */
router.get('/alerts', h(() => many(`SELECT * FROM fleet.alerts WHERE resolved_at IS NULL OR resolved_at > now() - interval '14 days' ORDER BY (resolved_at IS NULL) DESC, (severity='hitno') DESC, created_at DESC LIMIT 200`)));
router.post('/alerts/:id/resolve', h((req) => tx(async (c) => {
  const a = need(await one('SELECT * FROM fleet.alerts WHERE id = $1', [id(req)], c), 'Obavještenje');
  if (!EVENT_KINDS.includes(a.kind)) throw fail('Ovo se zatvara samo, kad se uradi ono što traži.', 409);
  return resolve(c, a.dedupe_key, actor(req));
})));
router.get('/settings', h(() => one('SELECT * FROM fleet.settings')));
router.patch('/settings', h((req) => tx(async (c) => {
  const old = await one('SELECT * FROM fleet.settings FOR UPDATE', [], c);
  const d = pick(req.body, ['speed_limit_kmh', 'signal_lost_minutes', 'tyre_warn_mm', 'gps_retention_months', 'privacy_notice_text']);
  if (Array.isArray(req.body.rules_off)) d.rules_off = req.body.rules_off.filter((r) => RULES.includes(r));
  if (d.privacy_notice_text === null) throw fail('Obavještenje vozačima ne smije biti prazno.');
  // novi tekst = nova verzija, pa ga svaki vozač mora ponovo potvrditi
  if (d.privacy_notice_text && d.privacy_notice_text !== old.privacy_notice_text) d.privacy_notice_version = old.privacy_notice_version + 1;
  const keys = Object.keys(d);
  if (keys.length) await c.query(`UPDATE fleet.settings SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now()`, Object.values(d));
  if (d.rules_off) await c.query(`UPDATE fleet.alerts SET resolved_at = now(), resolved_by = 'isključeno' WHERE resolved_at IS NULL AND kind = ANY($1)`, [d.rules_off]);
  await audit(c, actor(req), 'settings.update', 'settings', null, old, d);
  await refreshDeadlines(c);
  return one('SELECT * FROM fleet.settings', [], c);
})));

export default router;
