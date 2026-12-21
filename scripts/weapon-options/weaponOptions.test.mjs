// A weapon-option choice whose name matches no weapon profile does nothing when picked: the
// loadout table never shows it. Run with `npm run wo-test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseUnitSlots, parseWeaponOptionRules } from '../../src/core/utils/weaponOptions.ts'

const DIR = new URL('../../public/data/factions/', import.meta.url)
const datasheets = fs.readdirSync(DIR).filter(f => f.endsWith('.json')).flatMap(f =>
  JSON.parse(fs.readFileSync(new URL(f, DIR), 'utf8')).datasheets
    .map(d => ({ ...d, key: `${f.replace('.json', '')}/${d.id}` })))

const rulesOf = d =>
  parseWeaponOptionRules(d.options, parseUnitSlots(d.unitComposition), d.weapons.map(w => w.name), d.defaultWeaponNames)

const lower = choices => choices.map(bundle => bundle.map(n => n.toLowerCase()))

// [datasheet, option index, expected choices]
const CASES = [
  ['orks/boyz', 2, [['kombi-rokkit'], ['kustom shoota']]],
  ['orks/boyz', 3, [['big shoota'], ['rokkit launcha'], ['burna']]],
  ['orks/kommandos', 0, [['big choppa'], ['power klaw']]],
  ['orks/mek-gunz', 0, [['bubblechukka'], ['kustom mega-kannon'], ['traktor kannon']]],
  ['orks/tankbustas', 1, [['busta rokkit launcha'], ['pulsa rokkit']]],
  ['orks/trukk', 1, [['buzzsaw'], ['grabbin\' klaw']]],
  ['orks/gunwagon', 4, [['killkannon'], ['zzap gun']]],
  ['orks/deff-dread', 0, [['extra klaw'], ['kustom mega-blasta'], ['rokkit launcha']]],
  ['orks/deff-dread', 1, [['extra klaw'], ['big shoota'], ['kustom mega-blasta'], ['rokkit launcha']]],
  ['orks/warboss', 1, [['kombi-rokkit'], ['kombi-skorcha']]],
  ['orks/big-mek-in-mega-armour', 0, [['tellyport blasta'], ['kustom force field']]],
  ['orks/big-mek-in-mega-armour', 1, [['killsaw'], ['kombi-weapon'], ['kustom mega-blasta']]],
  ['space-marines/outrider-squad', 0, [['power weapon'], ['thunder hammer']]],
  ['grey-knights/grand-master-in-nemesis-dreadknight', 0,
    [['nemesis daemon greathammer'], ['nemesis flail'], ['nemesis greatsword'], ['nemesis mace']]],
  // A clarification in brackets is not part of the weapon's name.
  ['deathwatch/deathwatch-terminator-squad', 0,
    [['assault cannon'], ['heavy flamer'], ['plasma cannon'], ['cyclone missile launcher', 'storm bolter']]],
  ['adepta-sororitas/sanctifiers', 1, [['holy fire']]],
  ['chaos-space-marines/defiler', 2, [['hades lascannon'], ['heavy reaper autocannon'], ['electroscourge']]],
  // "one X" is a quantity, "equipped with" is a wording slip.
  ['black-templars/marshal', 0, [['combi-weapon']]],
  ['blood-angels/death-company-marines', 1, [['eviscerator']]],
  ['space-wolves/wolf-guard-terminators', 1, [['assault cannon', 'power fist']]],
]

for (const [key, index, expected] of CASES) {
  test(`${key} option ${index} offers each weapon on its own`, () => {
    const datasheet = datasheets.find(d => d.key === key)
    assert.deepEqual(lower(rulesOf(datasheet)[index].choices), expected)
  })
}

// The weapon a swap takes away has to be named exactly, or it stays in the loadout.
const FROM_CASES = [
  ['astra-militarum/tempestus-aquilons', 3, ['hot-shot lascarbine']],
  ['tau-empire/piranhas', 0, ['piranha burst cannon']],
  ['leagues-of-votann/kahl', 0, ['autoch-pattern combi-bolter']],
  ['tau-empire/kroot-war-shaper', 0, ['dart-bow and tri-blade']],
]

for (const [key, index, expected] of FROM_CASES) {
  test(`${key} option ${index} swaps out a weapon the unit has`, () => {
    const datasheet = datasheets.find(d => d.key === key)
    assert.deepEqual(rulesOf(datasheet)[index].fromWeapons.map(n => n.toLowerCase()), expected)
  })
}

test('no choice in any faction is several weapons, or wording, read as one name', () => {
  const merged = /\bor\b|following|equipped with|[()[\];:<>]|^\d|^one |‑/i
  const bad = datasheets.flatMap(d => rulesOf(d).flatMap((rule, i) =>
    rule.scope === 'unparsed' ? [] : rule.choices.flat().filter(n => merged.test(n))
      .map(n => `${d.key} #${i}: ${n}`)))
  assert.deepEqual(bad, [])
})

// "This model's excruciator cannons can be replaced with 2 magma cutters": the Defiler carries two cannons,
// so the swap takes both away (it used to take one, leaving a stray cannon next to the two cutters).
const DEFILERS = [
  'chaos-space-marines/defiler',
  'death-guard/defiler-death-guard',
  'emperors-children/defiler-emperors-children',
  'thousand-sons/defiler-thousand-sons',
  'world-eaters/defiler-world-eaters',
]

for (const key of DEFILERS) {
  test(`${key}: the excruciator cannons swap removes both cannons`, () => {
    const rule = rulesOf(datasheets.find(d => d.key === key)).find(r => /excruciator cannons/i.test(r.raw))
    assert.deepEqual(rule.fromWeapons.map(n => n.toLowerCase()), ['excruciator cannons'])
    assert.deepEqual(rule.fromQty, [2])
    assert.deepEqual(rule.choiceQty, [[2]])
  })

  test(`${key}: a single-weapon swap still removes one weapon`, () => {
    const rule = rulesOf(datasheets.find(d => d.key === key)).find(r => /Hades battle cannon can be replaced/i.test(r.raw))
    assert.equal(rule.fromQty, undefined)
  })
}

test('"Each of this model\'s shuriken catapults" stays one catapult per swap', () => {
  const rule = rulesOf(datasheets.find(d => d.key === 'aeldari/wraithlord')).find(r => /shuriken catapults/i.test(r.raw))
  assert.equal(rule.fromQty, undefined)
})
