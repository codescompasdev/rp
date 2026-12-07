import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanNavModules } from './system.js';

test('nav modules keep known fields, drop duplicate and bad paths', () => {
  const modules = cleanNavModules([
    { id: 'vaga', title: ' Vaga ', icon: 'Scale', color: 'blue', items: ['/gate', 'gate', '/gate/announcements'], extra: 1 },
    { title: 'Moj modul', items: ['/gate', '/inventory'] },
  ]);
  assert.deepEqual(modules, [
    { id: 'vaga', title: 'Vaga', icon: 'Scale', color: 'blue', items: ['/gate', '/gate/announcements'] },
    { id: 'm2', title: 'Moj modul', icon: '', color: '', items: ['/inventory'] },
  ]);
});

test('nav modules without a title or list are rejected', () => {
  assert.equal(cleanNavModules([{ title: '  ', items: [] }]), null);
  assert.equal(cleanNavModules('x'), null);
  assert.equal(cleanNavModules([]), null);
});
