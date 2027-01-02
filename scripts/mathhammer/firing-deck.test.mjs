import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadEngine, weapon } from './engine.mjs'

const E = await loadEngine()
const F = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/firingDeck.ts')
const { buildGameData } = await E.vite.ssrLoadModule('/src/infrastructure/data/buildGameData.ts')
const family = await E.vite.ssrLoadModule('/src/core/constants/factionFamily.ts')
after(async () => { await E.vite.close() })

const read = p => JSON.parse(readFileSync(new URL(`../../public/data/${p}`, import.meta.url)))
const files = read('catalog/factions.json').map(f => read(`factions/${f.id}.json`))
const data = buildGameData(read('catalog/factions.json'), read('catalog/core-rules.json'), read('catalog/phases.json'), files)
const sheet = id => data.datasheets.find(d => d.id === id)
const passengers = id => F.passengersFor(sheet(id), family.datasheetsForFaction(data.datasheets, sheet(id).factionId))

test('every transport with Firing Deck has units that can shoot from inside', () => {
  const transports = data.datasheets.filter(d => F.firingDeckSlots(d))
  assert.equal(transports.length, 40)
  for (const t of transports) assert.ok(passengers(t.id).length, `${t.factionId}/${t.name}`)
})

test('who fits follows the Transport text', () => {
  const names = id => passengers(id).map(p => p.name)
  assert.ok(names('rhino').includes('Intercessor Squad'))
  for (const n of ['Terminator Squad', 'Inceptor Squad', 'Aggressor Squad']) assert.ok(!names('rhino').includes(n), n)
})

test('borrowed weapons: ranged only, never [ONE SHOT], and X slots', () => {
  const rhino = sheet('rhino')
  const carried = F.withFiringDeck(rhino, [sheet('intercessor-squad')]).weapons.filter(w => w.deck)
  assert.ok(carried.length)
  assert.ok(carried.every(w => w.range !== 'Melee' && !w.isOneShot))
  // The same objects every time: the selection is compared by reference.
  assert.equal(F.withFiringDeck(rhino, [sheet('intercessor-squad')]).weapons.at(-1), carried.at(-1))

  const shot = (count, cost) => ({ weapon: weapon({ deck: { unitId: 'x', name: 'g', cost } }), count })
  assert.deepEqual(F.fitDeck([shot(5, 1), shot(5, 1)], 6).map(s => s.count), [5, 1])
  assert.deepEqual(F.fitDeck([shot(5, 1), shot(5, 1)], 6, 1).map(s => s.count), [1, 5])
  assert.deepEqual(F.fitDeck([shot(5, 2)], 7).map(s => s.count), [3])
})

test('lists of units and plural names', () => {
  assert.ok(passengers('ynnari-raider').some(p => p.name === 'Ynnari Kabalite Warriors'))
  assert.deepEqual(passengers('kapricus-carrier').map(p => p.name), ['Hernkyn Yaegirs'])
})

test('rules for Firing Deck weapons reach only those', () => {
  const rules = [
    data.stratagems.find(s => s.id === 'drive-by-bustin').effect,
    data.enhancements.find(e => e.id === 'cartographic-data-leech').effect,
  ]
  for (const rule of rules) {
    const own = weapon()
    const lent = weapon({ deck: { unitId: 'x', name: 'g', cost: 1 } })
    assert.equal(E.weaponMatches(own, rule.weapons), false)
    assert.equal(E.weaponMatches(lent, rule.weapons), true)
  }
})
