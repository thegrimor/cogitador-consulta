import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { loadEngine, weapon } from './engine.mjs'

const E = await loadEngine()
const { weaponModifiers, attackerModifiers } = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/matchup.ts')
after(() => E.vite.close())

const side = { unit: { keywords: [], factionKeywords: [] }, character: null, enhancementId: null }
const rule = { id: 'r', label: 'r', weapons: ['Doomsday cannon'], effects: { devastatingWoundsBonus: true } }
const named = name => ({ ...weapon({}), name })

test('a weapon rule reaches only its weapon, whatever the profile', () => {
  assert.equal(weaponModifiers(['r'], [rule], side, named('Doomsday cannon – low power'), false).devastatingWoundsBonus, true)
  assert.equal(weaponModifiers(['r'], [rule], side, named('Gauss flayer array'), false), undefined)
  assert.equal(weaponModifiers([], [rule], side, named('Doomsday cannon'), false), undefined)
  assert.equal(attackerModifiers(['r'], [rule], side).unit.devastatingWoundsBonus, false)
})
