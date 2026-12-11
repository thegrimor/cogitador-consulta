// Saved rosters key their weapon picks by option rule id, so an id must depend only on the
// option itself: never on what was parsed before it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseUnitSlots, parseWeaponOptionRules } from '../../src/core/utils/weaponOptions.ts'

const read = path => JSON.parse(readFileSync(new URL(`../../public/data/${path}`, import.meta.url), 'utf8'))
const catalog = read('catalog/factions.json')
const factions = catalog.map(f => read(`factions/${f.id}.json`))

const rulesOf = ds =>
  parseWeaponOptionRules(ds.options, parseUnitSlots(ds.unitComposition), ds.weapons.map(w => w.name))

/** Parses every faction in catalog order, as useGameData does: `<datasheetId>` → rule ids. */
const idsBySheet = list =>
  new Map(list.flatMap(f => f.datasheets.map(ds => [ds.id, rulesOf(ds).map(r => r.id)])))

const option = description => ({ button: '•', description })

test('adding an option to an earlier faction leaves every other datasheet id alone', () => {
  const before = idsBySheet(factions)
  const changed = structuredClone(factions)
  const first = changed[0].datasheets.find(ds => ds.options.length > 0)
  first.options.unshift(option('This model can be equipped with 1 test cannon.'))
  const after = idsBySheet(changed)

  const moved = [...before].filter(([id, ids]) => id !== first.id && ids.join() !== after.get(id).join())
  assert.equal(moved.length, 0, `${moved.length} datasheets changed ids, e.g. ${moved[0]?.[0]}`)
})

test('adding an option to a datasheet keeps the ids of its other options', () => {
  const ds = factions.flatMap(f => f.datasheets).find(d => d.options.length >= 2)
  const before = rulesOf(ds).map(r => r.id)
  const after = rulesOf({ ...ds, options: [option('This model can be equipped with 1 test cannon.'), ...ds.options] })
  assert.deepEqual(after.slice(1).map(r => r.id), before)
})

test('ids are unique within every datasheet', () => {
  for (const [datasheetId, ids] of idsBySheet(factions)) {
    assert.equal(new Set(ids).size, ids.length, datasheetId)
  }
})

test('two identical option lines get different ids', () => {
  const line = option('This model can be equipped with 1 test cannon.')
  const [a, b] = parseWeaponOptionRules([line, line], [])
  assert.notEqual(a.id, b.id)
})
