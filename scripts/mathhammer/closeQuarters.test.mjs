import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { loadEngine, weapon } from './engine.mjs'

const E = await loadEngine()
const { legalShots } = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/closeQuarters.ts')
after(() => E.vite.close())

const sheet = (extra = {}) => ({ keywords: ['Infantry'], modelCountMin: 5, defaultWeaponNames: [], ...extra })
const rifle = { ...weapon({}), name: 'rifle', range: '24' }
const pistol = { ...weapon({}), name: 'pistol', range: '12', isCloseQuarters: true }
const shot = (w, count, fromCharacter = false) => ({ weapon: w, count, fromCharacter })
const names = list => list.map(s => `${s.count} ${s.weapon.name}`)

test('a whole squad cannot shoot rifles and pistols: the last choice wins', () => {
  const both = [shot(rifle, 5), shot(pistol, 5)]
  assert.deepEqual(names(legalShots(both, { unit: sheet() }, 1)), ['5 pistol'])
  assert.deepEqual(names(legalShots(both, { unit: sheet() }, 0)), ['5 rifle'])
  assert.deepEqual(names(legalShots(both, { unit: sheet() })), ['5 rifle'])
})

test('one model with a pistol takes one rifle out', () => {
  assert.deepEqual(names(legalShots([shot(rifle, 5), shot(pistol, 1)], { unit: sheet() }, 1)), ['4 rifle', '1 pistol'])
  const ten = sheet({ modelCountMin: 10 })
  assert.deepEqual(names(legalShots([shot(rifle, 9), shot(pistol, 1)], { unit: ten }, 1)), ['9 rifle', '1 pistol'])
})

test('a vehicle fires everything, and a character is its own model', () => {
  const both = [shot(rifle, 1), shot(pistol, 1)]
  assert.equal(legalShots(both, { unit: sheet({ keywords: ['Vehicle'], modelCountMin: 1 }) }).length, 2)
  const hero = sheet({ modelCountMin: 1 })
  const led = [shot(rifle, 5), shot(rifle, 1, true), shot(pistol, 1, true)]
  assert.deepEqual(names(legalShots(led, { unit: sheet(), character: hero })), ['5 rifle', '1 rifle'])
})
