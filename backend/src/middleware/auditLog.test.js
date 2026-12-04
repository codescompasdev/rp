import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionLabel, redact } from './auditLog.js';

test('actionLabel maps known routes and falls back for unknown ones', () => {
  assert.equal(actionLabel('POST', '/gate/tickets'), 'Novo vaganje');
  assert.equal(actionLabel('PUT', '/gate/tickets/ckabc123'), 'Izmjena vaganja');
  assert.equal(actionLabel('POST', '/gate/tickets/ckabc123/close'), 'Zatvaranje vaganja');
  assert.equal(actionLabel('POST', '/gate/walk-in/batch'), 'Direktni otkup');
  assert.equal(actionLabel('DELETE', '/nesto/novo'), 'Brisanje /nesto/novo');
});

test('redact hides passwords, PINs and tokens at any depth', () => {
  const out = redact({ email: 'a@b.c', password: 'x', user: { pin: '1234', name: 'Ana' }, lines: [{ refreshToken: 't', kg: 5 }], shippingAddress: 'Pale' });
  assert.deepEqual(out, { email: 'a@b.c', password: '***', user: { pin: '***', name: 'Ana' }, lines: [{ refreshToken: '***', kg: 5 }], shippingAddress: 'Pale' });
});

test('payloadOf: brojevi i datumi iz baze postaju obične vrijednosti, lozinka maskirana', async () => {
  const { payloadOf } = await import('./auditLog.js');
  const out = payloadOf({ gross: { toJSON: () => '12.50' }, password: 'x', at: new Date('2026-01-01T00:00:00Z'), _prije: { gross: { toJSON: () => '10.00' } } });
  assert.deepEqual(out, { gross: '12.50', password: '***', at: '2026-01-01T00:00:00.000Z', _prije: { gross: '10.00' } });
});
