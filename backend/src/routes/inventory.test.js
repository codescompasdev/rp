import test from 'node:test';
import assert from 'node:assert/strict';
import { stockByCompany } from './inventory.js';

test('stock is summed per location, rows without location kept apart', () => {
  const rows = stockByCompany([
    { companyId: 'pale', stockKg: '100' },
    { companyId: 'pale', stockKg: 20 },
    { companyId: 'bl', stockKg: 5 },
    { companyId: null, stockKg: -3 },
  ]);
  assert.deepEqual(rows, [
    { companyId: 'pale', stockKg: 120 },
    { companyId: 'bl', stockKg: 5 },
    { companyId: null, stockKg: -3 },
  ]);
});
