// End-to-end check of what a weapon-option pick does to a unit's loadout. Run with `npm run wo-test`.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'vite'

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
after(() => vite.close())
const { parseUnitSlots, parseWeaponOptionRules } = await vite.ssrLoadModule('/src/core/utils/weaponOptions.ts')
const { resolveWeaponQuantities } = await vite.ssrLoadModule('/src/core/utils/roster.ts')

const DIR = new URL('../../public/data/factions/', import.meta.url)
function load(file, id) {
  const json = JSON.parse(fs.readFileSync(new URL(`${file}.json`, DIR), 'utf8')).datasheets.find(d => d.id === id)
  const weaponOptionRules = parseWeaponOptionRules(
    json.options, parseUnitSlots(json.unitComposition), json.weapons.map(w => w.name), json.defaultWeaponNames,
  )
  return { ...json, weaponOptionRules, defaultWeaponGroups: json.defaultWeaponGroups ?? [] }
}
const loadout = (datasheet, picks) =>
  Object.fromEntries(resolveWeaponQuantities(datasheet, { id: 'e', datasheetId: datasheet.id, modelCount: 1, weaponOptionSelections: picks }))

const DEFILERS = [
  ['chaos-space-marines', 'defiler', 'magma cutters'],
  ['death-guard', 'defiler-death-guard', 'magma cutters'],
  ['emperors-children', 'defiler-emperors-children', 'magma cutters'],
  ['thousand-sons', 'defiler-thousand-sons', 'pyraflux magma cutters'],
  ['world-eaters', 'defiler-world-eaters', 'magma cutters'],
]

for (const [file, id, cutters] of DEFILERS) {
  test(`${id}: swapping the excruciator cannons leaves two magma cutters and no cannon`, () => {
    const ds = load(file, id)
    assert.equal(loadout(ds, {})['excruciator cannon'], 2)
    const rule = ds.weaponOptionRules.find(r => /excruciator cannons/i.test(r.raw))
    const after = loadout(ds, { [rule.id]: [1] })
    assert.equal(after['excruciator cannon'], undefined)
    assert.equal(after[cutters], 2)
    assert.equal(after['hades battle cannon'], 1)
  })

  test(`${id}: a one-weapon swap still swaps exactly one weapon`, () => {
    const ds = load(file, id)
    const rule = ds.weaponOptionRules.find(r => /heavy baleflamer can be replaced/i.test(r.raw))
    const after = loadout(ds, { [rule.id]: [1, 0, 0] })
    assert.equal(after['heavy baleflamer'], undefined)
    assert.equal(after['hades lascannon'], 1)
    assert.equal(after['excruciator cannon'], 2)
  })
}
