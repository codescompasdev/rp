import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMargins } from './reports.js';

const t = (type, status, net, total, date) => ({ type, status, net, total, date, materialId: 'fe', material: { code: 'E3', name: 'Željezo E3' } });

test('zarada: prodaja minus prodata količina po prosječnoj otkupnoj cijeni, i po mjesecu', () => {
  const { materials, totals, months } = computeMargins([
    t('IN', 'Zatvoren', 1000, 300, '2026-03-10T10:00:00Z'), // 0,30 KM/kg
    t('POS', 'Completed', 1000, 500, '2026-03-12T10:00:00Z'), // 0,50 KM/kg -> prosjek 0,40
    t('IN', 'Zatvoren', 500, 0, '2026-03-13T10:00:00Z'), // bez cijene: ne kvari prosjek
    t('OUT', 'Zatvoren', 1500, 900, '2026-04-02T10:00:00Z'), // 0,60 KM/kg
    t('POS', 'Storniran', 9999, 9999, '2026-04-03T10:00:00Z'), // stornirano se ne računa
  ], [{ materialId: 'fe', stockKg: 1000, avgBuyPrice: 0.4, material: { code: 'E3', name: 'Željezo E3' } }]);

  assert.equal(materials.length, 1);
  const fe = materials[0];
  assert.equal(fe.inKg, 2500);
  assert.equal(fe.avgBuy, 0.4);
  assert.equal(fe.avgSell, 0.6);
  assert.equal(fe.marginPerKg, 0.2);
  assert.equal(fe.realized, 300); // 900 - 1500 * 0,40
  assert.equal(fe.stockValue, 400);
  assert.deepEqual(months.map((m) => [m.month, m.realized]), [['2026-03', 0], ['2026-04', 300]]);
  assert.equal(totals.realized, 300);
});

test('zarada bez otkupa u periodu uzima nabavnu cijenu sa stanja', () => {
  const { materials } = computeMargins(
    [t('POS_OUT', 'Completed', 100, 80, '2026-05-01T10:00:00Z')],
    [{ materialId: 'fe', stockKg: 200, avgBuyPrice: 0.5, material: {} }],
  );
  assert.equal(materials[0].avgBuy, 0.5);
  assert.equal(materials[0].realized, 30); // 80 - 100 * 0,50
});
