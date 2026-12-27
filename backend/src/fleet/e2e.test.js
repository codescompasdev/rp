// Cijeli put na pravoj bazi. Pokreće se samo sa FLEET_TEST_DATABASE_URL (PRAZNA probna baza: prisma db push + fleet:migrate).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const DB = process.env.FLEET_TEST_DATABASE_URL;
// Probna baza se briše, a .env pokazuje na pravu: bez lokalne adrese test se ne pokreće, i ništa ispod ne može pročitati .env.
if (DB && !['127.0.0.1', 'localhost'].includes(new URL(DB).hostname)) throw new Error('FLEET_TEST_DATABASE_URL mora biti lokalna baza.');
process.env.DATABASE_URL = DB || 'postgresql://niko@127.0.0.1:1/nema';
process.env.FLEET_DATABASE_URL = process.env.DATABASE_URL;
const PORT = Number(process.env.FLEET_TEST_PORT || 5599);
const A = `http://127.0.0.1:${PORT}/api/v1`;
let proc; let db; const tok = {}; const asked = [];
const call = async (who, method, path, body, type = 'json') => {
  const r = await fetch(`${A}${path}`, { method, headers: { ...(who ? { Authorization: `Bearer ${tok[who]}` } : {}), ...(body && type === 'json' ? { 'Content-Type': 'application/json' } : {}) }, body: body && type === 'json' ? JSON.stringify(body) : body });
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, data: json?.data, error: json?.error, raw: json };
};
const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[1]} ${a[2]} -> ${r.status} ${r.error}`); return r.data; };
const point = async (token, at, lat, lon, speed = 60) => {
  for (;;) { // kao pravi telefon: na 429 sačeka pa ponovi istu tačku
    const r = await fetch(`${A}/flota/ingest/traccar`, { method: 'POST', body: new URLSearchParams({ id: token, lat, lon, timestamp: Math.round(at / 1000), speed: speed / 1.852, accuracy: 6, batt: 80 }) });
    if (r.status !== 429) return r.status;
    await new Promise((ok2) => setTimeout(ok2, 300));
  }
};
const q = async (s, p) => (await db.query(s, p)).rows;

test('vozni park od početka do kraja', { skip: !DB && 'nema FLEET_TEST_DATABASE_URL' }, async (t) => {
  after(() => { proc?.kill(); return db?.end(); });
  db = new pg.Client({ connectionString: DB }); await db.connect();
  await q('TRUNCATE fleet.gps_points, fleet.vehicle_live, fleet.alerts, fleet.vehicles, fleet.drivers, fleet.partners, fleet.parts, fleet.places, fleet.audit_log RESTART IDENTITY CASCADE; DELETE FROM "User"');
  await q('INSERT INTO "User"(id,email,"passwordHash",name,role,"updatedAt") VALUES (\'u1\',\'a@a\',$1,\'Vlasnik\',\'admin\',now()),(\'u2\',\'f@a\',$1,\'Voditelj\',\'fleet\',now()),(\'u3\',\'o@a\',$1,\'Vagar\',\'operator\',now())', [await bcrypt.hash('tajna', 4)]);
  // lažna ruta i pretraga: test ne ide na internet
  const map = http.createServer((req, res) => { asked.push(req.url); res.end(JSON.stringify(req.url.startsWith('/s') ? { features: [{ properties: { name: 'Željezara', city: 'Zenica', countrycode: 'BA' }, geometry: { coordinates: [17.9, 44.2] } }] } : req.url.includes(';0.00000') ? { code: 'NoRoute' } : { routes: [{ distance: 12345, duration: 600, geometry: { coordinates: [[18.5, 43.8], [17.9, 44.2]] } }] })); });
  await new Promise((r) => { map.listen(PORT + 1000, '127.0.0.1', r); }); map.unref();
  proc = spawn('node', ['src/index.js'], { env: { NAV_SEARCH_URL: `http://127.0.0.1:${PORT + 1000}/s`, NAV_ROUTE_URL: `http://127.0.0.1:${PORT + 1000}/r`, ...process.env, DATABASE_URL: DB, PORT, JWT_SECRET: 'test', FLEET_UPLOAD_DIR: mkdtempSync(`${tmpdir()}/fleet-`) }, stdio: ['ignore', 'pipe', 'inherit'] });
  proc.stdout.resume();
  for (let i = 0; i < 60; i += 1) { if (await fetch(`${A}/health`).then((r) => r.ok).catch(() => false)) break; await new Promise((r) => setTimeout(r, 200)); }
  const login = async (who, path, body) => { const r = await call(null, 'POST', path, body); assert.equal(r.status, 200, r.error); tok[who] = r.raw.accessToken; return r.raw.user; };
  await login('admin', '/auth/login', { email: 'a@a', password: 'tajna' });
  await login('fleet', '/auth/login', { email: 'f@a', password: 'tajna' });
  await login('vagar', '/auth/login', { email: 'o@a', password: 'tajna' });

  const v = await ok('fleet', 'POST', '/flota/vehicles', { name: 'MAN TGX', plate: 't66-t-665', tank_l: 400, odometer_km: 1000 });
  const v2 = await ok('fleet', 'POST', '/flota/vehicles', { name: 'Iveco', plate: 'A12-K-907', odometer_km: 500 });
  const d1 = await ok('fleet', 'POST', '/flota/drivers', { full_name: 'David Obradović', pin: '4411' });
  await ok('fleet', 'POST', '/flota/drivers', { full_name: 'Drugi Vozač', pin: '4422' });
  assert.equal((await login('d1', '/auth/pin-login', { pin: '4411' })).role, 'driver');
  await login('d2', '/auth/pin-login', { pin: '4422' });

  await t.test('uloge: svako samo svoje', async () => {
    assert.equal((await call('d1', 'GET', '/flota/overview')).status, 403);
    assert.equal((await call('d1', 'GET', '/gate/tickets')).status, 403);
    assert.equal((await call('fleet', 'GET', '/gate/tickets')).status, 403);
    assert.equal((await call('fleet', 'GET', '/reports/overview')).status, 403);
    assert.equal((await call('vagar', 'GET', '/flota/overview')).status, 403);
    assert.equal((await call('d1', 'GET', '/notifications')).status, 403);
    assert.equal((await call('fleet', 'GET', '/notifications')).status, 200);
    assert.equal((await call('fleet', 'GET', '/settings/nav-modules')).status, 200);
    assert.equal((await call(null, 'GET', '/flota/me')).status, 401);
    assert.equal((await call(null, 'POST', '/auth/register', { name: 'X', email: 'x@x', password: 'x', role: 'admin' })).status, 401);
    assert.equal((await call('fleet', 'POST', '/flota/drivers', { full_name: 'X', pin: '4411' })).status, 400);
    assert.equal((await call('fleet', 'POST', '/flota/vehicles', { name: 'Dupli', plate: 'T66-T-665' })).status, 409);
  });

  let shift; let token;
  await t.test('smjena: obavještenje, zauzet kamion, kilometraža', async () => {
    assert.equal((await call('d1', 'POST', '/flota/shifts/start', { vehicle_id: v.id, odometer_km: 1000 })).status, 409);
    await ok('d1', 'POST', '/flota/me/ack'); await ok('d2', 'POST', '/flota/me/ack');
    assert.equal((await call('d1', 'POST', '/flota/shifts/start', { vehicle_id: v.id, odometer_km: 900 })).status, 400);
    const both = await Promise.all(['d1', 'd2'].map((w) => call(w, 'POST', '/flota/shifts/start', { vehicle_id: v.id, odometer_km: 1020 })));
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    assert.match(both.find((r) => r.status === 409).error, /već vozi|upravo uzeo/);
    if (both[1].status === 200) { [tok.d1, tok.d2] = [tok.d2, tok.d1]; }
    shift = both.find((r) => r.status === 200).data;
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind = 'bez_smjene'`))[0].n, 1);
    token = (await ok('d1', 'POST', '/flota/devices', { kind: 'traccar' })).token;
    assert.equal((await q('SELECT 1 FROM fleet.devices WHERE token_sha256 = $1', [Buffer.from(token)])).length, 0);
  });

  await t.test('rute: samo vozač, provjerene koordinate', async () => {
    const from = { lat: 43.8, lon: 18.5 };
    await ok('fleet', 'POST', '/flota/places', { name: 'Plac', lat: 43.8, lon: 18.5 });
    assert.equal((await ok('d1', 'GET', '/flota/nav/places'))[0].name, 'Plac');
    assert.equal((await call('vagar', 'GET', '/flota/nav/places')).status, 403);
    assert.deepEqual(await ok('d1', 'GET', '/flota/nav/search?q=zeljezara'), [{ name: 'Željezara', detail: 'Zenica', lat: 44.2, lon: 17.9 }]);
    assert.equal((await call('d1', 'GET', '/flota/nav/search?q=a')).status, 400);
    assert.deepEqual(await ok('d1', 'POST', '/flota/nav/route', { from, to: { lat: 44.2, lon: 17.9 } }), { km: 12.3, minutes: 10, line: [[18.5, 43.8], [17.9, 44.2]] });
    assert.equal(asked.at(-1).split('?')[0], '/r/18.50000,43.80000;17.90000,44.20000');
    assert.equal((await call('d1', 'POST', '/flota/nav/route', { from, to: { lat: '1/../x', lon: 1 } })).status, 400);
    assert.equal((await call('d1', 'POST', '/flota/nav/route', { from })).status, 400);
    assert.equal((await call('d1', 'POST', '/flota/nav/route', { from, to: { lat: 0, lon: 0 } })).status, 404);
  });

  const start = Math.floor(Date.now() / 1000) * 1000 - 3 * 3600e3; // telefon šalje cijele sekunde
  await t.test('GPS: upis, duplikat, van smjene, loša tačka, nepoznat token', async () => {
    await q(`UPDATE fleet.shifts SET started_at = $2 WHERE id = $1`, [shift.id, new Date(start)]);
    // 60 km/h pravo na sjever, tačka svakih 30 s
    const jobs = []; for (let i = 0; i < 40; i += 1) jobs.push([start + i * 30e3, 43.8 + (i * 500) / 111195]);
    for (const [at, lat] of jobs) assert.equal(await point(token, at, lat, 18.5), 200);
    assert.equal(await point(token, jobs[0][0], 43.8, 18.5), 200);
    assert.equal((await q('SELECT count(*)::int n FROM fleet.gps_points'))[0].n, 40);
    assert.equal(await point(token, start - 3600e3, 43.8, 18.5), 200);
    assert.equal(await point(token, start + 1000, 943.8, 18.5), 200);
    assert.equal((await q('SELECT count(*)::int n FROM fleet.gps_points'))[0].n, 40, 'van smjene i loša tačka ne ostavljaju trag');
    assert.equal(await point('nepoznat', start, 43.8, 18.5), 401);
    const me = await ok('d1', 'GET', '/flota/me');
    assert.ok(me.live.km >= 19 && me.live.km <= 20, `km ${me.live.km}`);
    const o = await ok('fleet', 'GET', '/flota/overview');
    assert.equal(o.live.length, 1); assert.equal(o.shifts.length, 1);
  });

  await t.test('gorivo: isti unos dvaput se upiše jednom, čudan se označi', async () => {
    const body = { client_uuid: crypto.randomUUID(), vehicle_id: v.id, liters: 180, total: 486, odometer_km: 1030, full_tank: true };
    const [a, b] = [await ok('d1', 'POST', '/flota/fuel', body), await ok('d1', 'POST', '/flota/fuel', body)];
    assert.equal(a.id, b.id); assert.equal(a.unit_price, 2.7); assert.equal(a.review_status, 'u_redu');
    const f = await ok('d1', 'POST', '/flota/fuel', { ...body, client_uuid: crypto.randomUUID(), liters: 900 });
    assert.equal(f.review_status, 'provjeriti'); assert.match(f.review_reason, /rezervoar/);
    assert.equal((await call('d2', 'PATCH', `/flota/fuel/${a.id}`, body)).status, 404);
    await ok('fleet', 'DELETE', `/flota/fuel/${f.id}`);
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='gorivo' AND resolved_at IS NULL`))[0].n, 0);
  });

  await t.test('kraj smjene, zakašnjele tačke, tuđa vožnja, tačke poslije kraja', async () => {
    assert.equal((await call('d2', 'POST', `/flota/shifts/${shift.id}/end`, { odometer_km: 1050 })).status, 404);
    assert.equal((await call('d1', 'POST', `/flota/shifts/${shift.id}/end`, { odometer_km: 10 })).status, 400);
    await ok('d1', 'POST', `/flota/shifts/${shift.id}/end`, { odometer_km: 1060 });
    await ok('d1', 'POST', `/flota/shifts/${shift.id}/end`, { odometer_km: 1060 });
    const s = await ok('d1', 'GET', `/flota/shifts/${shift.id}`);
    assert.ok(s.gps_distance_m > 19000 && s.gps_distance_m < 20000); assert.ok(s.avg_moving_kmh > 55 && s.avg_moving_kmh < 65);
    assert.equal(s.track.t0, start);
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='brojcanik'`))[0].n, 1);
    assert.equal((await call('d2', 'GET', `/flota/shifts/${shift.id}`)).status, 404);
    assert.equal((await ok('d2', 'GET', '/flota/shifts')).length, 0);
    assert.equal(await point(token, Date.now() + 1500, 43.99, 18.5), 200);
    for (let i = 40; i < 80; i += 1) await point(token, start + i * 30e3, 43.8 + (i * 500) / 111195, 18.5);
    assert.equal((await q('SELECT count(*)::int n FROM fleet.gps_points'))[0].n, 80);
    const { recomputeLate } = await import('./jobs.js');
    assert.equal(await recomputeLate(), 1); assert.equal(await recomputeLate(), 0);
    assert.ok((await ok('d1', 'GET', `/flota/shifts/${shift.id}`)).gps_distance_m > 39000);
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='brojcanik' AND resolved_at IS NULL`))[0].n, 0, 'zakašnjele tačke su zatvorile razliku');
  });

  await t.test('kvar, magacin, nabavka, nalog, servis', async () => {
    const def = await ok('d1', 'POST', '/flota/defects', { vehicle_id: v.id, description: 'Struganje pri kočenju', severity: 'ne_voziti', client_uuid: crypto.randomUUID() });
    assert.match((await call('d1', 'POST', '/flota/shifts/start', { vehicle_id: v.id, odometer_km: 1060 })).error, /ne smije/);
    const plan = await ok('fleet', 'POST', '/flota/plans', { vehicle_id: v.id, name: 'Kočnice', interval_km: 50, baseline_km: 1000 });
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='servis' AND resolved_at IS NULL`))[0].n, 1);
    const order = (await ok('fleet', 'GET', '/flota/orders')).orders.find((o) => o.defect_id === def.id);
    assert.match(order.code, /^1\/\d{4}$/);
    await q('INSERT INTO fleet.work_order_plans VALUES ($1,$2)', [order.id, plan.id]);
    const oil = await ok('fleet', 'POST', '/flota/parts', { name: 'DOT 4', unit: 'l', min_qty: 4, stock: 6, last_price: 12 });
    assert.equal((await call('fleet', 'POST', `/flota/orders/${order.id}/parts`, { part_id: oil.id, qty: 9 })).status, 409);
    await ok('fleet', 'POST', `/flota/orders/${order.id}/parts`, { part_id: oil.id, qty: 3 });
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='dio_min' AND resolved_at IS NULL`))[0].n, 1, 'rezervisano ne vrijedi kao slobodno');
    const shop = await ok('fleet', 'POST', '/flota/partners', { name: 'Auto dijelovi', kind: 'dijelovi' });
    const buy = await ok('fleet', 'POST', '/flota/purchases', { name: 'Pločice', qty: 1, unit: 'set', purpose: 'kvar', order_id: order.id, partner_id: shop.id, price_total: 320, expected_on: '2020-01-01', warranty_months: 12 });
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='nabavka'`))[0].n, 0);
    await ok('fleet', 'PATCH', `/flota/purchases/${buy.id}`, { expected_on: '2020-01-02' });
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='nabavka' AND resolved_at IS NULL`))[0].n, 1);
    assert.match((await call('fleet', 'POST', `/flota/orders/${order.id}/close`, {})).error, /Nisu stigli/);
    await ok('fleet', 'POST', `/flota/purchases/${buy.id}/arrive`, {});
    assert.equal((await call('fleet', 'POST', `/flota/purchases/${buy.id}/arrive`, {})).status, 409);
    assert.equal((await ok('fleet', 'GET', `/flota/orders/${order.id}`)).status, 'u_radu');
    await ok('fleet', 'POST', `/flota/orders/${order.id}/close`, { labor_cost: 150 });
    const card = await ok('fleet', 'GET', `/flota/vehicles/${v.id}`);
    assert.equal(card.parts.length, 2); assert.equal(card.records[0].total_cost, 506); assert.equal(card.blocked_by, null);
    assert.equal(card.plans[0].status, 'uskoro'); assert.equal(card.plans[0].km_left, 50);
    assert.equal((await ok('fleet', 'GET', '/flota/parts')).find((p) => p.id === oil.id).stock, 3);
    const stock = await ok('fleet', 'POST', '/flota/purchases', { name: 'Filter', qty: 4, purpose: 'magacin', partner_id: shop.id });
    await ok('fleet', 'POST', `/flota/purchases/${stock.id}/arrive`, { price_total: 200 });
    const filter = (await ok('fleet', 'GET', '/flota/parts')).find((p) => p.name === 'Filter');
    assert.equal(filter.stock, 4); assert.equal(filter.last_price, 50);
    await ok('d1', 'POST', '/flota/shifts/start', { vehicle_id: v.id, odometer_km: 1060 });
  });

  await t.test('gume, dokumenti, troškovi, zaboravljena smjena, brisanje vozača', async () => {
    const [g] = await ok('fleet', 'POST', '/flota/tyres', { brand: 'Michelin', count: 2 });
    await ok('fleet', 'POST', `/flota/tyres/${g.id}/mount`, { vehicle_id: v.id, position: '1L', tread_mm: 3.1 });
    assert.equal((await call('fleet', 'POST', `/flota/tyres/${g.id + 1}/mount`, { vehicle_id: v.id, position: '1L' })).status, 409);
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='gume' AND resolved_at IS NULL`))[0].n, 1);
    await ok('fleet', 'POST', `/flota/tyres/${g.id}/scrap`, {});
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='gume' AND resolved_at IS NULL`))[0].n, 0);
    const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    await ok('fleet', 'POST', '/flota/documents', { vehicle_id: v2.id, kind: 'Registracija', valid_until: day(6), cost: 480 });
    assert.equal((await q(`SELECT severity FROM fleet.alerts WHERE kind='dokument' AND resolved_at IS NULL`))[0].severity, 'hitno');
    await ok('fleet', 'POST', '/flota/documents', { vehicle_id: v2.id, kind: 'Registracija', valid_until: day(370) });
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE kind='dokument' AND resolved_at IS NULL`))[0].n, 0);
    const c = await ok('fleet', 'GET', `/flota/costs?from=${day(-30)}&to=${day(1)}`);
    const man = c.vehicles.find((x) => x.id === v.id);
    assert.equal(man.gorivo, 486); assert.equal(man.dijelovi, 356); assert.equal(man.servis, 150); assert.equal(man.km, 40);
    const { checkOpenShifts } = await import('./jobs.js');
    await q(`UPDATE fleet.shifts SET ended_at = ended_at - interval '20 hours', started_at = started_at - interval '20 hours' WHERE id = $1`, [shift.id]);
    await q(`UPDATE fleet.shifts SET started_at = now() - interval '17 hours' WHERE ended_at IS NULL`);
    await checkOpenShifts();
    const auto = (await q(`SELECT * FROM fleet.shifts WHERE status = 'auto_zatvorena'`))[0]; assert.ok(auto);
    await ok('fleet', 'PATCH', `/flota/shifts/${auto.id}/odometer`, { end_odometer_km: 1100 });
    assert.equal((await q(`SELECT count(*)::int n FROM fleet.alerts WHERE dedupe_key = $1 AND resolved_at IS NULL`, [`kilometraza:${auto.id}`]))[0].n, 0);
    const me = await ok('d1', 'GET', '/flota/me');
    await ok('fleet', 'DELETE', `/flota/drivers/${me.driver.id}`);
    assert.equal((await call('d1', 'GET', '/flota/me')).status, 401);
    assert.equal(await point(token, Date.now(), 43.8, 18.5), 401);
    assert.ok(d1.id);
  });

  await t.test('slika: samo prava slika i samo svoja', async () => {
    const { default: sharp } = await import('sharp');
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#f00' } }).png().toBuffer();
    const form = (buf) => { const f = new FormData(); f.append('file', new Blob([buf]), 'x.png'); return f; };
    assert.equal((await call('d2', 'POST', '/flota/uploads', form(Buffer.from('<script>')), 'form')).status, 400);
    const { key } = await ok('d2', 'POST', '/flota/uploads', form(png), 'form');
    assert.equal((await call('fleet', 'GET', `/flota/uploads/${key}`)).status, 200);
    assert.equal((await call('d2', 'GET', `/flota/uploads/${key}`)).status, 404);
    assert.equal((await call('d2', 'GET', '/flota/uploads/..%2f..%2f.env')).status, 404);
  });
});
