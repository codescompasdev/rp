import test from 'node:test';
import assert from 'node:assert/strict';
import { completeFuel, fuelReasons } from './core.js';
import { docStage } from './alerts.js';
import { parsePoint } from './ingest.js';

test('gorivo: treća vrijednost iz dvije, i razlozi za provjeru', () => {
  assert.deepEqual(completeFuel({ liters: 180, unit_price: null, total: 486 }), { liters: 180, unit_price: 2.7, total: 486 });
  assert.deepEqual(completeFuel({ liters: null, unit_price: 2.5, total: 100 }), { liters: 40, unit_price: 2.5, total: 100 });
  const base = { entry: { kind: 'gorivo', liters: 92, odometer_km: 1000, fueled_at: '2026-12-22T15:00:00Z' }, tank: 75, prevKm: 1200, prevAt: '2026-12-22T14:00:00Z', l100: 50, history: [30, 31, 32, 33, 34], norm: null, deviationPct: 25, inShift: false };
  assert.equal(fuelReasons(base).length, 5);
  assert.deepEqual(fuelReasons({ ...base, tank: 400, prevKm: 900, prevAt: null, l100: 33, inShift: true }), []);
});
test('dokumenti: pragovi 30, 14, 7, 1 dan i isteklo', () => {
  assert.deepEqual([31, 30, 15, 14, 7, 1, 0, -1].map((d) => docStage(d)), [null, 30, 30, 14, 7, 1, 1, 'isteklo']);
});
test('GPS: čvorovi u m/s, JSON oblik, znak života i loše koordinate', () => {
  const p = parsePoint({ id: 't', lat: '43.8', lon: '18.5', timestamp: '1798380000', speed: '10', batt: '81.4' });
  assert.ok(Math.abs(p.point.speed - 5.14444) < 1e-6); assert.equal(p.battery, 81); assert.equal(p.point.at.getTime(), 1798380000000);
  assert.equal(parsePoint({ id: 't', lat: '43.8', lon: '18.5', timestamp: '1798380000000' }).point.at.getTime(), 1798380000000);
  const j = parsePoint({ device_id: 't', location: { timestamp: '2026-12-27T14:00:00Z', coords: { latitude: 43.8, longitude: 18.5, speed: 12, heading: -1 }, battery: { level: 0.5 } } });
  assert.equal(j.point.speed, 12); assert.equal(j.point.bearing, null); assert.equal(j.battery, 50);
  assert.equal(parsePoint({ id: 't', timestamp: '1798380000' }).point, null);
  assert.equal(parsePoint({ id: 't', lat: '143.8', lon: '18.5', timestamp: '1798380000' }).point, null);
});
