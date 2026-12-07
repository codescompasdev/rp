import test from 'node:test';
import assert from 'node:assert/strict';
import { nextContractCode } from './sourcing.js';

test('order numbers continue old NAR codes as number/year', () => {
  assert.equal(nextContractCode(['NAR-2026-014', 'NAR-2026-003'], 2026), '15/2026');
  assert.equal(nextContractCode(['NAR-2026-014', '15/2026', '9/2026'], 2026), '16/2026');
  assert.equal(nextContractCode(['NAR-2025-040', '7/2025'], 2026), '1/2026');
  assert.equal(nextContractCode([], 2026), '1/2026');
});
