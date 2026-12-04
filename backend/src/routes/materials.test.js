import test from 'node:test';
import assert from 'node:assert/strict';
import { stockLines, wipeAndRemoveMaterial } from './materials.js';

function fakeTx(stocks) {
  const moves = [];
  return {
    moves,
    inventoryStock: {
      findMany: async ({ where }) => stocks.filter((r) => r.materialId === where.materialId && r.companyId === where.companyId && r.zone === where.zone),
      create: async ({ data }) => { const row = { id: `s${stocks.length}`, ...data }; stocks.push(row); return row; },
      update: async ({ where, data }) => Object.assign(stocks.find((r) => r.id === where.id), data),
      deleteMany: async () => {},
    },
    inventoryTransaction: { create: async ({ data }) => moves.push(data) },
    material: {
      findUnique: async () => ({ _count: { inventoryTransactions: moves.length, weighTickets: 0 } }),
      update: async () => ({}),
      delete: async () => ({}),
    },
  };
}

test('brisanje materijala skida plus i minus stanje sa svih lokacija i arhivira ga', async () => {
  const stocks = [
    { id: 'a', materialId: 'm1', companyId: 'pale', zone: 'DEFAULT', stockKg: 100 },
    { id: 'b', materialId: 'm1', companyId: null, zone: 'DEFAULT', stockKg: -20 },
  ];
  const stock = [
    { materialId: 'm1', companyId: 'pale', zone: 'DEFAULT', kg: 100, location: 'Pale' },
    { materialId: 'm1', companyId: null, zone: 'DEFAULT', kg: -20, location: 'bez lokacije' },
  ];
  const tx = fakeTx(stocks);
  const archived = await wipeAndRemoveMaterial(tx, { id: 'm1', name: 'Bakar' }, stock, { userId: 'u1' });
  assert.equal(archived, true);
  assert.deepEqual(stocks.map((r) => Number(r.stockKg)), [0, 0]);
  assert.deepEqual(tx.moves.map((m) => [m.type, m.quantityKg, m.companyId, m.code.startsWith('INV-BRIS')]), [
    ['adjustment', 100, 'pale', true],
    ['adjustment', 20, null, true],
  ]);
});

test('stockLines sabere zone po lokaciji', () => {
  const lines = stockLines([
    { materialId: 'm1', location: 'Pale', kg: 60 },
    { materialId: 'm1', location: 'Pale', kg: 40 },
    { materialId: 'm1', location: 'bez lokacije', kg: 5 },
  ]);
  assert.deepEqual(lines, ['Pale: 100 kg', 'bez lokacije: 5 kg']);
});
