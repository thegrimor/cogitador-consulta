import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEdits, renderReport } from './report.mjs';

test('applyEdits sets exactly the planned paths', () => {
  const f = { enhancements: [{ id: 'a', description: 'old', cost: 5 }], other: { x: 1 } };
  const before = structuredClone(f);
  applyEdits(f, [{ status: 'apply', edits: [{ path: ['enhancements', 0, 'description'], value: 'new' }], label: 'l' }, { status: 'manual', label: 'm', reason: 'r' }]);
  assert.equal(f.enhancements[0].description, 'new');
  assert.deepEqual({ ...f, enhancements: [{ ...f.enhancements[0], description: 'old' }] }, before);
});

test('renderReport lists the sections in order with counts', () => {
  const md = renderReport([
    { factionId: 'death-guard', version: '1.4', plans: [
      { status: 'apply', label: 'A / x', edits: [{ path: ['a'], value: 'v' }], effectRecheck: true },
      { status: 'already', label: 'B / y' },
      { status: 'manual', label: 'C / z', reason: 'ambiguous: 2 matches' },
      { status: 'new-content', label: 'D / w', reason: 'detachment "X" is not in the JSON' },
    ] },
  ]);
  const order = ['## Applied', '## Already applied', '## Needs manual review', '## Effect needs re-check', '## New content candidates'].map(h => md.indexOf(h));
  assert.ok(order.every(i => i >= 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(md, /death-guard.*A \/ x/s);
  assert.match(md, /ambiguous: 2 matches/);
  assert.match(md, /Applied: 1.*Already applied: 1.*Manual: 1.*New content: 1/s);
});
