import { many, one, insert, update, fail } from './db.js';
import { raise, resolve } from './alerts.js';
import { computeTripStats, haversineM } from './tripStats.js';

const km = (n) => `${Number(n).toLocaleString('de-DE')} km`;
export const vname = (v) => `${v.name} ${v.plate}`;

export function toNumber(v, label, { min = 0, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw fail(`Upiši: ${label}.`);
    return null;
  }
  const x = Number(v);
  if (!Number.isFinite(x) || x < min) throw fail(`${label}: neispravan broj.`);
  return x;
}

export async function audit(c, actor, action, entity, id, before = null, after = null) {
  await c.query('INSERT INTO fleet.audit_log (actor, action, entity, entity_id, before, after) VALUES ($1,$2,$3,$4,$5,$6)', [actor, action, entity, id, before, after]);
}

/** Broj po godini: 27/2026. Zaključavanje da dva istovremena unosa ne dobiju isti broj. */
export async function nextCode(c, table) {
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`fleet.${table}`]);
  const r = await one(`SELECT to_char(fleet.today(),'YYYY') AS y, coalesce(max(split_part(code,'/',1)::int) FILTER (WHERE split_part(code,'/',2) = to_char(fleet.today(),'YYYY')), 0) + 1 AS n FROM fleet.${table}`, [], c);
  return `${r.n}/${r.y}`;
}

export const lastOdometer = async (c, vehicleId) => (await one('SELECT km FROM fleet.v_vehicle_odometer WHERE vehicle_id = $1', [vehicleId], c))?.km ?? null;
export const addOdometer = (c, vehicle_id, value, source, ref_id, created_by, read_at = new Date()) =>
  insert(c, 'odometer_readings', { vehicle_id, read_at, km: value, source, ref_id, created_by });

/* ------------------------------------------------------------------ smjene */

export async function startShift(c, { driver, vehicleId, odometer, actor, override }) {
  const v = await one('SELECT * FROM fleet.vehicles WHERE id = $1 AND archived_at IS NULL FOR UPDATE', [vehicleId], c);
  if (!v) throw fail('Vozilo ne postoji.', 404);
  const holder = await one(`SELECT s.started_at, d.full_name FROM fleet.shifts s JOIN fleet.drivers d ON d.id = s.driver_id WHERE s.vehicle_id = $1 AND s.ended_at IS NULL`, [v.id], c);
  if (holder) throw fail(`${vname(v)} već vozi ${holder.full_name}.`, 409, { holder });
  if (await one('SELECT 1 FROM fleet.shifts WHERE driver_id = $1 AND ended_at IS NULL', [driver.id], c)) throw fail('Već imaš otvorenu smjenu. Prvo je završi.', 409);
  if (!override) {
    if (v.status !== 'aktivno') throw fail(`${vname(v)} je označen da nije za vožnju. Javi se voditelju.`, 409);
    const bad = await one(`SELECT description FROM fleet.defects WHERE vehicle_id = $1 AND severity = 'ne_voziti' AND status <> 'rijesen'`, [v.id], c);
    if (bad) throw fail(`Ovaj kamion ne smije u vožnju: ${bad.description}. Javi se voditelju.`, 409);
  }
  const last = await lastOdometer(c, v.id);
  if (last !== null && odometer < last) throw fail(`Kilometraža ne može biti manja od zadnje upisane (${km(last)}).`);
  const shift = await insert(c, 'shifts', { vehicle_id: v.id, driver_id: driver.id, start_odometer_km: odometer, note: override ? `Odobreno uprkos zabrani: ${override}` : null });
  await addOdometer(c, v.id, odometer, 'smjena_pocetak', shift.id, actor);
  if (override) await audit(c, actor, 'shift.override', 'shift', shift.id, null, { reason: override });
  if (last !== null && odometer > last + 5) {
    await raise(c, { kind: 'bez_smjene', key: `bez_smjene:${shift.id}`, vehicle_id: v.id, driver_id: driver.id, shift_id: shift.id,
      title: 'Kilometri bez smjene', message: `${vname(v)}: ${km(Math.round(odometer - last))} više nego na kraju zadnje smjene` });
  }
  return shift;
}

/** Preračuna kilometre, brzine, stajanja i rutu iz tačaka. Ista funkcija na kraju smjene i za zakašnjele tačke. */
export async function computeShift(c, shiftId) {
  const s = await one('SELECT s.*, v.name, v.plate FROM fleet.shifts s JOIN fleet.vehicles v ON v.id = s.vehicle_id WHERE s.id = $1 FOR UPDATE OF s', [shiftId], c);
  const set = await one('SELECT * FROM fleet.settings', [], c);
  const pts = await many('SELECT recorded_at, lat, lon, speed_mps, accuracy_m, is_mock FROM fleet.gps_points WHERE shift_id = $1 ORDER BY recorded_at', [shiftId], c);
  const r = computeTripStats(pts.map((p) => ({ t: p.recorded_at.getTime(), lat: p.lat, lon: p.lon, speed: p.speed_mps, acc: p.accuracy_m })),
    { speedLimitKmh: set.speed_limit_kmh, stopMinSeconds: set.stop_min_seconds });
  await update(c, 'shifts', shiftId, {
    gps_distance_m: r.distanceM, gap_distance_m: r.gapDistanceM, moving_s: r.movingS, stopped_s: r.stoppedS, gap_s: r.gapS,
    avg_moving_kmh: r.avgMovingKmh, max_kmh: r.maxKmh, overspeed_s: r.overspeedS, point_count: pts.length,
    track: JSON.stringify({ t0: r.startT ?? null, segments: r.segments }), stats_version: r.version, stats_at: new Date(),
  });
  await c.query('DELETE FROM fleet.shift_stops WHERE shift_id = $1', [shiftId]);
  const places = r.stops.length ? await many('SELECT * FROM fleet.places WHERE archived_at IS NULL', [], c) : [];
  for (const [i, st] of r.stops.entries()) {
    const near = places.map((p) => ({ id: p.id, d: haversineM(p.lat, p.lon, st.lat, st.lon), r: p.radius_m })).filter((p) => p.d <= p.r).sort((a, b) => a.d - b.d)[0];
    await insert(c, 'shift_stops', { shift_id: shiftId, seq: i + 1, started_at: new Date(st.startT), ended_at: new Date(st.endT), lat: st.lat, lon: st.lon, place_id: near?.id ?? null });
  }
  if (s.ended_at) {
    const base = { vehicle_id: s.vehicle_id, driver_id: s.driver_id, shift_id: s.id, once: true };
    const gps = (r.distanceM + r.gapDistanceM) / 1000;
    const odo = s.end_odometer_km === null ? null : s.end_odometer_km - s.start_odometer_km;
    if (odo !== null && pts.length && Math.abs(gps - odo) > 5 && Math.abs(gps - odo) > (Math.max(odo, 1) * set.odometer_diff_pct) / 100) {
      await raise(c, { ...base, kind: 'brojcanik', key: `brojcanik:${s.id}`, title: 'Brojčanik i GPS se ne slažu', message: `${vname(s)}: brojčanik ${km(Math.round(odo))}, GPS ${km(Math.round(gps))}` });
    } else await resolve(c, `brojcanik:${s.id}`); // zakašnjele tačke su popunile razliku
    if (r.overspeedS >= 60) await raise(c, { ...base, kind: 'brzina', severity: 'info', key: `brzina:${s.id}`, title: 'Prebrza vožnja', message: `${vname(s)}: ${Math.round(r.overspeedS / 60)} min iznad ${set.speed_limit_kmh} km/h` });
    if (pts.some((p) => p.is_mock)) await raise(c, { ...base, kind: 'lazna_lokacija', severity: 'hitno', key: `lazna:${s.id}`, title: 'Lažna lokacija', message: `${vname(s)}: telefon je slao izmišljenu lokaciju` });
  }
  return r;
}

export async function endShift(c, { shift, odometer, note, actor }) {
  if (shift.ended_at) return shift; // dupli dodir ili ponovljen zahtjev
  if (odometer < shift.start_odometer_km) throw fail(`Kilometraža ne može biti manja nego na početku (${km(shift.start_odometer_km)}).`);
  const row = await one(`UPDATE fleet.shifts SET status = 'zatvorena', ended_at = now(), end_odometer_km = $2, note = concat_ws(E'\\n', note, $3::text) WHERE id = $1 AND ended_at IS NULL RETURNING *`, [shift.id, odometer, note], c);
  if (!row) return one('SELECT * FROM fleet.shifts WHERE id = $1', [shift.id], c);
  await addOdometer(c, row.vehicle_id, odometer, 'smjena_kraj', row.id, actor);
  await computeShift(c, row.id);
  await resolve(c, `signal:${row.id}`);
  await resolve(c, `zaboravljena:${row.id}`);
  return row;
}

/* ------------------------------------------------------------------ gorivo */

/** Dvije od tri vrijednosti (litri, cijena, ukupno) daju treću. */
export function completeFuel({ liters, unit_price, total }) {
  const r = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
  if (liters && total !== null && unit_price === null) return { liters, unit_price: r(total / liters, 3), total };
  if (liters && unit_price !== null && total === null) return { liters, unit_price, total: r(liters * unit_price, 2) };
  if (!liters && unit_price && total) return { liters: r(total / unit_price, 2), unit_price, total };
  return { liters, unit_price, total };
}

export function fuelReasons({ entry, tank, prevKm, prevAt, l100, history, norm, deviationPct, inShift }) {
  const out = [];
  if (entry.kind === 'gorivo' && tank && entry.liters > tank * 1.02) out.push(`sipano ${entry.liters} l, a rezervoar ima ${tank} l`);
  if (prevKm !== null && entry.odometer_km < prevKm) out.push(`kilometraža je manja od prethodne (${km(prevKm)})`);
  const sorted = [...history].sort((a, b) => a - b);
  const base = sorted.length >= 5 ? sorted[2] : norm;
  if (l100 && base && Math.abs(l100 - base) / base > deviationPct / 100) out.push(`potrošnja ${l100} l/100 km, obično je oko ${base}`);
  if (prevAt && Math.abs(new Date(entry.fueled_at) - new Date(prevAt)) < 2 * 3600e3) out.push('drugo sipanje u manje od 2 sata');
  if (!inShift) out.push('sipano van smjene');
  return out;
}

export async function saveFuel(c, data, { actor, existing = null, manual = false }) {
  const v = await one('SELECT * FROM fleet.vehicles WHERE id = $1', [data.vehicle_id], c);
  if (!v) throw fail('Vozilo ne postoji.', 404);
  const shift = await one('SELECT id FROM fleet.shifts WHERE driver_id = $1 AND vehicle_id = $2 AND started_at <= $3 AND coalesce(ended_at, now()) >= $3 LIMIT 1', [data.driver_id, v.id, data.fueled_at], c);
  let row;
  if (existing) {
    row = await update(c, 'fuel_entries', existing.id, { ...data, shift_id: shift?.id ?? null });
    await c.query(`UPDATE fleet.odometer_readings SET voided_at = now() WHERE source = 'gorivo' AND ref_id = $1 AND voided_at IS NULL`, [row.id]);
  } else {
    row = await one(`INSERT INTO fleet.fuel_entries (${Object.keys(data).join(',')}, shift_id, created_by) VALUES (${Object.keys(data).map((_, i) => `$${i + 1}`).join(',')}, $${Object.keys(data).length + 1}, $${Object.keys(data).length + 2})
      ON CONFLICT (client_uuid) DO NOTHING RETURNING *`, [...Object.values(data), shift?.id ?? null, actor], c);
    if (!row) return one('SELECT * FROM fleet.fuel_entries WHERE client_uuid = $1 AND driver_id = $2', [data.client_uuid, data.driver_id], c);
  }
  const prev = await one('SELECT max(km) AS km FROM fleet.odometer_readings WHERE vehicle_id = $1 AND voided_at IS NULL AND read_at <= $2', [v.id, row.fueled_at], c);
  const near = await one(`SELECT fueled_at FROM fleet.fuel_entries WHERE vehicle_id = $1 AND id <> $2 AND kind = $3 AND deleted_at IS NULL ORDER BY abs(extract(epoch FROM fueled_at - $4::timestamptz)) LIMIT 1`, [v.id, row.id, row.kind, row.fueled_at], c);
  const cons = await one('SELECT l_100km FROM fleet.v_fuel_consumption WHERE entry_id = $1', [row.id], c);
  const history = (await many('SELECT l_100km FROM fleet.v_fuel_consumption WHERE vehicle_id = $1 AND entry_id <> $2 AND l_100km IS NOT NULL ORDER BY end_at DESC LIMIT 5', [v.id, row.id], c)).map((x) => x.l_100km);
  const set = await one('SELECT fuel_deviation_pct FROM fleet.settings', [], c);
  const reasons = fuelReasons({ entry: row, tank: v.tank_l, prevKm: prev?.km ?? null, prevAt: near?.fueled_at, l100: cons?.l_100km, history, norm: v.norm_l_100km, deviationPct: set.fuel_deviation_pct, inShift: Boolean(shift) || manual });
  if (prev?.km == null || row.odometer_km >= prev.km) await addOdometer(c, v.id, row.odometer_km, 'gorivo', row.id, actor, row.fueled_at);
  row = await update(c, 'fuel_entries', row.id, { review_status: reasons.length ? 'provjeriti' : 'u_redu', review_reason: reasons.join('; ') || null });
  if (reasons.length) await raise(c, { kind: 'gorivo', key: `gorivo:${row.id}`, vehicle_id: v.id, driver_id: row.driver_id, shift_id: row.shift_id, title: 'Provjeri sipanje', message: `${vname(v)}: ${reasons[0]}` });
  else await resolve(c, `gorivo:${row.id}`);
  return row;
}

/* ----------------------------------------------------- kvarovi i nalozi */

export async function reportDefect(c, data, actor) {
  const row = await one(`INSERT INTO fleet.defects (${Object.keys(data).join(',')}) VALUES (${Object.keys(data).map((_, i) => `$${i + 1}`).join(',')}) ON CONFLICT (client_uuid) DO NOTHING RETURNING *`, Object.values(data), c);
  if (!row) return one('SELECT * FROM fleet.defects WHERE client_uuid = $1', [data.client_uuid], c);
  const v = await one('SELECT * FROM fleet.vehicles WHERE id = $1', [row.vehicle_id], c);
  await insert(c, 'work_orders', { code: await nextCode(c, 'work_orders'), vehicle_id: v.id, title: row.description.slice(0, 120), kind: 'kvar', defect_id: row.id, created_by: actor });
  await raise(c, { kind: 'kvar', key: `kvar:${row.id}`, severity: row.severity === 'ne_voziti' ? 'hitno' : 'upozorenje', vehicle_id: v.id, driver_id: row.driver_id, shift_id: row.shift_id,
    title: row.severity === 'ne_voziti' ? 'Kvar, ne voziti' : 'Prijavljen kvar', message: `${vname(v)}: ${row.description}` });
  return row;
}

export async function openOrder(c, id) {
  const o = await one('SELECT * FROM fleet.work_orders WHERE id = $1 FOR UPDATE', [id], c);
  if (!o) throw fail('Nalog ne postoji.', 404);
  if (o.closed_at) throw fail('Nalog je već završen.', 409);
  return o;
}
export const waitingParts = async (c, orderId) =>
  (await one(`SELECT count(*) AS n FROM fleet.purchases WHERE order_id = $1 AND status IN ('trazeno','naruceno')`, [orderId], c)).n;

/** Završetak naloga: skini dijelove iz magacina, upiši servis (vraća rokove), zatvori kvar. */
export async function closeOrder(c, id, { odometer, labor, actor, description }) {
  const o = await openOrder(c, id);
  if (await waitingParts(c, id)) throw fail('Nisu stigli svi naručeni dijelovi. Primi ih ili otkaži nabavku.', 409);
  const lines = await many('SELECT * FROM fleet.work_order_parts WHERE order_id = $1 ORDER BY id', [id], c);
  let parts = 0;
  for (const l of lines) {
    if (l.purchase_id) {
      const p = await update(c, 'purchases', l.purchase_id, { status: 'ugradjeno' });
      parts += p.price_total || 0;
      await c.query(`UPDATE fleet.work_order_parts SET installed_at = now(), price_total = $2::numeric, warranty_until = CASE WHEN $3::int > 0 THEN (fleet.today() + make_interval(months => $3::int))::date END WHERE id = $1`, [l.id, p.price_total, p.warranty_months]);
    } else {
      await c.query('SELECT id FROM fleet.parts WHERE id = $1 FOR UPDATE', [l.part_id]);
      const st = await one('SELECT stock, last_price, name, unit FROM fleet.v_part_stock WHERE id = $1', [l.part_id], c);
      if (!st || st.stock < l.qty) throw fail(`Nema dovoljno na stanju: ${l.name} (ima ${st?.stock ?? 0}, treba ${l.qty}).`, 409);
      await insert(c, 'part_moves', { part_id: l.part_id, qty: -l.qty, reason: 'ugradnja', order_id: id, created_by: actor });
      const price = Math.round((st.last_price || 0) * l.qty * 100) / 100;
      parts += price;
      await update(c, 'work_order_parts', l.id, { installed_at: new Date(), price_total: price });
    }
  }
  const last = await lastOdometer(c, o.vehicle_id);
  const at = odometer ?? last ?? 0;
  const today = (await one('SELECT fleet.today() AS d', [], c)).d;
  const rec = await insert(c, 'service_records', { vehicle_id: o.vehicle_id, performed_on: today, odometer_km: at, kind: o.kind,
    workshop: (await one('SELECT name FROM fleet.partners WHERE id = $1', [o.partner_id], c))?.name ?? null, description: description || o.title, parts_cost: parts, labor_cost: labor, created_by: actor });
  await c.query('INSERT INTO fleet.service_record_plans SELECT $1, plan_id FROM fleet.work_order_plans WHERE order_id = $2', [rec.id, id]);
  if (last === null || at > last) await addOdometer(c, o.vehicle_id, at, 'servis', rec.id, actor);
  if (o.defect_id) {
    await insert(c, 'service_record_defects', { record_id: rec.id, defect_id: o.defect_id });
    await c.query(`UPDATE fleet.defects SET status = 'rijesen', resolved_at = now() WHERE id = $1 AND status <> 'rijesen'`, [o.defect_id]);
    await resolve(c, `kvar:${o.defect_id}`, actor);
  }
  await resolve(c, `dijelovi:${id}`, actor);
  return update(c, 'work_orders', id, { status: 'gotovo', closed_at: new Date(), labor_cost: labor, record_id: rec.id });
}

export async function arrive(c, p, { price, actor }) {
  if (!['trazeno', 'naruceno'].includes(p.status)) throw fail('Ova nabavka je već primljena ili otkazana.', 409);
  const total = price ?? p.price_total;
  let { part_id: partId } = p;
  const row = await update(c, 'purchases', p.id, { status: 'stiglo', arrived_at: new Date(), price_total: total });
  if (p.order_id) {
    if (!(await waitingParts(c, p.order_id))) {
      const o = await one(`UPDATE fleet.work_orders SET status = 'u_radu' WHERE id = $1 AND status = 'ceka_dijelove' RETURNING *`, [p.order_id], c);
      if (o) await raise(c, { kind: 'dio_stigao', key: `dijelovi:${o.id}`, vehicle_id: o.vehicle_id, title: 'Stigli su svi dijelovi', message: `Nalog ${o.code}: ${o.title}` });
    }
  } else if (p.purpose === 'gume') {
    for (let i = 0; i < Math.round(p.qty); i += 1) await insert(c, 'tyres', { brand: p.name, purchase_id: p.id });
  } else {
    if (!partId) {
      partId = (await insert(c, 'parts', { name: p.name, catalog_no: p.catalog_no, unit: p.unit })).id;
      await update(c, 'purchases', p.id, { part_id: partId });
    }
    await insert(c, 'part_moves', { part_id: partId, qty: p.qty, reason: 'prijem', purchase_id: p.id, created_by: actor });
  }
  if (partId && total) await update(c, 'parts', partId, { last_price: Math.round((total / p.qty) * 100) / 100 });
  return row;
}
