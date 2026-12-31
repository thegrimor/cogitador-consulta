import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { loadEngine } from './engine.mjs'

const E = await loadEngine()
const { likelyRange } = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/summary.ts')
after(() => E.vite.close())

test('the likely range grows from the likeliest outcome', () => {
  const r = likelyRange([0.04, 0.15, 0.26, 0.27, 0.18, 0.07, 0.03])
  assert.deepEqual([r.lo, r.hi], [2, 4])
})

test('a likely enough single outcome is a range of one', () => {
  const r = likelyRange([0.8, 0.2])
  assert.deepEqual([r.lo, r.hi], [0, 0])
})
