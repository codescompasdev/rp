import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ALERT_RULES, cleanAlertRules, evaluateAlerts } from './alerts.js';

test('velika isplata i cijena van cjenovnika daju upozorenja, uobičajena ne', () => {
  const alerts = evaluateAlerts({
    kind: 'payout', code: 'W-1', seller: 'Nedžad', totalKm: 2500,
    lines: [
      { material: 'Bakar kabl', price: 13.5, listPrice: 11.2 }, // +21%
      { material: 'Željezo E3', price: 0.42, listPrice: 0.4 }, // +5%, u redu
    ],
  });
  assert.deepEqual(alerts.map((a) => a.type), ['payout', 'price']);
  assert.match(alerts[1].message, /Bakar kabl: 13,50 KM\/kg umjesto 11,20 \(\+21%\)/);
  assert.deepEqual(evaluateAlerts({ kind: 'payout', code: 'W-2', totalKm: 300, lines: [] }), []);
});

test('tara van uobičajene, storno i izlaz bez stanja; 0 i false isključuju pravilo', () => {
  assert.equal(evaluateAlerts({ kind: 'close', code: 'W-3', plate: 'K45', tare: 9800, usualTare: 9000 })[0].type, 'tare');
  assert.deepEqual(evaluateAlerts({ kind: 'close', code: 'W-3', plate: 'K45', tare: 9100, usualTare: 9000 }), []);
  assert.equal(evaluateAlerts({ kind: 'storno', code: 'W-4' })[0].type, 'storno');
  assert.equal(evaluateAlerts({ kind: 'no_stock', what: 'Bakar', requestedKg: 500, availableKg: 120 })[0].type, 'no_stock');
  const off = cleanAlertRules({ payoutKm: 0, storno: false, junk: 1 });
  assert.deepEqual(off, { ...DEFAULT_ALERT_RULES, payoutKm: 0, storno: false });
  assert.deepEqual(evaluateAlerts({ kind: 'payout', code: 'W-5', totalKm: 99999, lines: [] }, off), []);
  assert.deepEqual(evaluateAlerts({ kind: 'storno', code: 'W-6' }, off), []);
});
