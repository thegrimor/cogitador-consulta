import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseToc } from './toc.mjs';

const lines = fs.readFileSync(new URL('../__fixtures__/death-guard-p1.txt', import.meta.url), 'utf8').split('\n').filter(Boolean);

test('parseToc reads version, date and sections of the Death Guard pack', () => {
  const toc = parseToc(lines);
  assert.equal(toc.version, '1.4');
  assert.equal(toc.legalFrom, '2026-12-09');
  assert.deepEqual(toc.detachments, [
    { name: 'Contagion Engines', page: 2 },
    { name: 'Flyblown Host', page: 3 },
    { name: 'Paragons of Putrescence', page: 4 },
  ]);
  assert.deepEqual(toc.datasheets, [{ name: 'Defiler', page: 5 }]);
  assert.equal(toc.rulesUpdates, 7);
  assert.equal(toc.legends, 9);
});

test('parseToc tolerates a pack with no datasheets or legends', () => {
  const toc = parseToc(['X', 'FACTION PACK: VERSION 1.2', 'Legal for matched play from 1st July 2026', 'CONTENTS', 'Rules Updates .... 3']);
  assert.equal(toc.version, '1.2');
  assert.equal(toc.legalFrom, '2026-07-01');
  assert.deepEqual(toc.detachments, []);
  assert.deepEqual(toc.datasheets, []);
  assert.equal(toc.rulesUpdates, 3);
  assert.equal(toc.legends, null);
});
