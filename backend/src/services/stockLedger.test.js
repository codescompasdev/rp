// Run: node --test backend/src/services/stockLedger.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyInbound, applyOutbound } from './stockLedger.js';

function fakeTx(rows) {
  const movements = [];
  return {
    movements,
    $queryRaw: async () => [],
    inventoryStock: {
      findMany: async ({ where }) => rows.filter((r) => r.materialId === where.materialId),
      update: async ({ where, data }) => Object.assign(rows.find((r) => r.id === where.id), data),
      create: async ({ data }) => { const row = { id: `s${rows.length + 1}`, ...data }; rows.push(row); return row; },
    },
    inventoryTransaction: { create: async ({ data }) => { movements.push(data); return data; } },
  };
}

test('OUT draws from all old variant rows of the material', async () => {
  const rows = [
    { id: 's1', materialId: 'm1', materialVariantId: 'v1', zone: 'DEFAULT', companyId: null, stockKg: 5000 },
    { id: 's2', materialId: 'm1', materialVariantId: null, zone: 'DEFAULT', companyId: null, stockKg: 12940 },
  ];
  const result = await applyOutbound(fakeTx(rows), { materialId: 'm1', quantityKg: 13900 });
  assert.equal(rows[1].stockKg, 0);
  assert.equal(rows[0].stockKg, 4040);
  assert.equal(result.nextStock, 4040);
});

test('OUT still fails when total stock is too low', async () => {
  const rows = [{ id: 's1', materialId: 'm1', materialVariantId: null, zone: 'DEFAULT', companyId: null, stockKg: 100 }];
  await assert.rejects(applyOutbound(fakeTx(rows), { materialId: 'm1', quantityKg: 200 }), { message: /Insufficient stock/, availableKg: 100, requestedKg: 200 });
});

test('IN goes to the material row without variant and movement codes are unique', async () => {
  const rows = [];
  const tx = fakeTx(rows);
  await applyInbound(tx, { materialId: 'm1', quantityKg: 20000, unitPrice: 0.4 });
  await applyInbound(tx, { materialId: 'm1', quantityKg: 1000, unitPrice: 0.4 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].materialVariantId, null);
  assert.equal(rows[0].stockKg, 21000);
  assert.notEqual(tx.movements[0].code, tx.movements[1].code);
});
