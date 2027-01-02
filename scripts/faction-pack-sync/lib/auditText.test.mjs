import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, isStruck, squash } from './auditText.mjs';

test('coverage ignores markup, case and hyphens', () => {
  const data = squash('<span>While</span> a friendly unit is within 6" of this unit it has Stealth.');
  assert.equal(coverage('While a friendly unit is within 6" of this unit', data), 1);
  assert.equal(coverage('When this unit declares a charge it can re-roll', data), 0);
});

test('a rule through the middle of a text strikes it, an underline does not', () => {
  const item = { x: 10, y: 20, w: 40, h: 8 };
  assert.equal(isStruck(item, [{ x0: 10, x1: 50, y: 17 }]), true);
  assert.equal(isStruck(item, [{ x0: 10, x1: 50, y: 21 }]), false);
  assert.equal(isStruck(item, [{ x0: 10, x1: 20, y: 17 }]), false);
});
