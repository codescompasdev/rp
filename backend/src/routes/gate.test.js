import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTicketsWhere, switchDirection } from './gate.js';

test('ulaz -> izlaz zadržava redoslijed mjerenja (pun/prazan se zamijene)', () => {
  // kreirano kao ULAZ, ali kamion je došao prazan (1. = 8000) i otišao pun (2. = 20000)
  const data = switchDirection({ gross: 8000, tare: 20000, pricePerKg: 0.5, packagingDetails: [{ kg: 100 }] }, 'OUT');
  assert.deepEqual(data, { type: 'OUT', gross: 20000, tare: 8000, net: 11900, total: 5950, status: 'Čeka zatvaranje' });
});

test('samo 1. mjerenje: izlaz -> ulaz, prazna tara postaje bruto', () => {
  const data = switchDirection({ gross: 0, tare: 15000, pricePerKg: 0 }, 'IN');
  assert.equal(data.gross, 15000);
  assert.equal(data.tare, 0);
  assert.equal(data.net, 0);
  assert.equal(data.status, 'Bruto završeno');
});

test('narudžba drugog smjera se skida, Auto je ne dira', () => {
  assert.equal(switchDirection({ gross: 0, tare: 0, contract: { direction: 'BUY' } }, 'OUT').contractId, null);
  assert.equal('contractId' in switchDirection({ gross: 0, tare: 0, contract: { direction: 'SELL' } }, 'OUT'), false);
  assert.equal('contractId' in switchDirection({ gross: 0, tare: 0, contract: { direction: 'SELL' } }, 'AUTO'), false);
  assert.equal('status' in switchDirection({ gross: 0, tare: 0 }, 'AUTO'), false);
});

test('auto: teže mjerenje je puno vozilo', async () => {
  const { resolveAutoDirection } = await import('./gate.js');
  assert.deepEqual(resolveAutoDirection(20000, 8000), { type: 'IN', gross: 20000, tare: 8000 });
  assert.deepEqual(resolveAutoDirection(8000, 20000), { type: 'OUT', gross: 20000, tare: 8000 });
});

test('auto -> ulaz zadržava 1. mjerenje kao bruto, auto -> izlaz ga prebaci u taru', () => {
  assert.deepEqual(switchDirection({ type: 'AUTO', gross: 15000, tare: 0, pricePerKg: 0 }, 'IN'), { type: 'IN', gross: 15000, tare: 0, net: 0, total: 0, status: 'Bruto završeno' });
  assert.deepEqual(switchDirection({ type: 'AUTO', gross: 15000, tare: 0, pricePerKg: 0 }, 'OUT'), { type: 'OUT', gross: 0, tare: 15000, net: 0, total: 0, status: 'Tara završena' });
});

test('filter vaganja: materijal na lokaciji; fizičko lice po imenu bez firme i sa svih lokacija za admina', () => {
  assert.deepEqual(
    buildTicketsWhere({ activeCompanyId: 'pale', query: { materialId: 'm1' } }),
    { companyId: 'pale', materialId: 'm1' },
  );
  assert.deepEqual(
    buildTicketsWhere({ activeCompanyId: 'pale', userRole: 'admin', query: { driver: ' Nedžad Hodžić ' } }),
    { driver: { equals: 'Nedžad Hodžić', mode: 'insensitive' }, supplierId: null },
  );
});
