// The army sent to Yellowscribe (Tabletop Simulator). Run with `npm run ys-test`.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { loadData } from './load.mjs'

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
after(() => vite.close())
const { buildYellowscribeArmy, distributeLoadout } = await vite.ssrLoadModule('/src/core/utils/yellowscribe.ts')
const { resolveCarriedLoadout } = await vite.ssrLoadModule('/src/core/utils/rosterView.ts')
const { sanitizeArmy } = await vite.ssrLoadModule('/server/src/lib/yellowscribeArmy.js')
const data = await loadData(vite)

const sheet = (faction, id) => data.datasheets.find(d => d.factionId === faction && d.id === id)
const entry = (datasheet, modelCount, extra = {}) => ({ id: 'e1', datasheetId: datasheet.id, modelCount, ...extra })
const build = (datasheet, entries, detachmentIds = []) =>
  buildYellowscribeArmy({ factionId: datasheet.factionId, detachmentIds, entries }, { ...data, datasheets: [datasheet] })
const only = army => army.units[army.order[0]]
const cards = unit => Object.values(unit.models.models)

function check(unit) {
  const total = cards(unit).reduce((s, c) => s + c.number, 0)
  assert.equal(unit.models.totalNumberOfModels, total)
  for (const card of cards(unit)) {
    assert.equal(typeof card.number, 'number')
    assert.ok(unit.modelProfiles[card.profileID ?? card.name], `no profile for ${card.name}`)
    for (const w of card.weapons) assert.ok(unit.weapons[w.name], `no weapon ${w.name}`)
  }
  for (const p of Object.values(unit.modelProfiles)) for (const v of Object.values(p)) assert.equal(typeof v, 'string')
  for (const w of Object.values(unit.weapons)) assert.ok(w.shortAbilities && w.abilities && /^A:\S+ (WS|BS):\S+$/.test(w.type))
}

test('every datasheet, at both sizes, gives a unit the mod can read and the server accepts', () => {
  for (const d of data.datasheets) {
    for (const size of new Set([d.modelCountMin, d.modelCountMax])) {
      const { army, warnings } = build(d, [entry(d, size)])
      check(only(army))
      assert.ok(sanitizeArmy(army), `rejected ${d.factionId}/${d.id}`)
      assert.deepEqual(warnings, [], `${d.factionId}/${d.id}`)
    }
  }
})

test('every option of every datasheet keeps the carried totals', () => {
  for (const d of data.datasheets) {
    for (const rule of d.weaponOptionRules.filter(r => r.scope !== 'unparsed')) {
      for (let i = 0; i < rule.choices.length; i++) {
        const selection = rule.choices.map((_, j) => Number(i === j))
        const e = entry(d, d.modelCountMax, { weaponOptionSelections: { [rule.id]: selection } })
        const costs = data.wargearCostMap[d.id] ?? []
        const { models } = distributeLoadout(d, e, costs)
        for (const [k, n] of resolveCarriedLoadout(d, e, costs).quantities) {
          assert.equal(models.reduce((s, m) => s + (m.weapons.get(k) ?? 0), 0), n, `${d.id} ${rule.raw}: ${k}`)
        }
      }
    }
  }
})

test('one model takes the special weapon instead of its rifle, the others keep everything', () => {
  const d = sheet('astra-militarum', 'cadian-shock-troops')
  const rule = d.weaponOptionRules.find(r => r.kind === 'replace' && r.choices.some(c => c.includes('meltagun')))
  const selection = rule.choices.map(c => Number(c.includes('meltagun')))
  const e = entry(d, 10, { weaponOptionSelections: { [rule.id]: selection } })
  const { models, exact } = distributeLoadout(d, e, [])
  const special = models.filter(m => m.weapons.has('meltagun'))
  assert.ok(exact)
  assert.equal(special.length, 1)
  assert.ok(!special[0].weapons.has('lasgun'))
  const troopers = models.filter(m => !/sergeant/i.test(m.role)).length
  assert.equal(models.filter(m => m.weapons.has('lasgun')).length, troopers - 1)
})

test('a ranged and a melee weapon with the same name both survive', () => {
  const d = sheet('adeptus-custodes', 'custodian-guard')
  const unit = only(build(d, [entry(d, 3)]).army)
  assert.deepEqual(Object.keys(unit.weapons).sort(), ['Guardian Spear (melee)', 'Guardian Spear (ranged)'])
  assert.equal(cards(unit)[0].weapons.length, 2)
})

test('a hostile custom name cannot close a Lua string, attached units included', () => {
  const d = sheet('adeptus-custodes', 'custodian-guard')
  const hostile = 'a]]=]=] $${{abilities} "quoted" \\\n<b>&'
  const first = entry(d, 3, { customName: hostile })
  const { army } = build(d, [first, { ...first, id: 'e2', attachedToEntryId: 'e1' }])
  for (const sent of [army, sanitizeArmy(army)]) {
    for (const unit of Object.values(sent.units)) {
      const strings = [unit.name, ...Object.values(unit.abilities).flatMap(a => [a.name, a.desc])]
      for (const s of strings) assert.doesNotMatch(s, /[$[\]]/)
      assert.doesNotMatch(unit.name, /["\\\n<>&]/)
    }
  }
})

test('the server rejects what would break their service', () => {
  const d = sheet('adeptus-custodes', 'custodian-guard')
  const { army } = build(d, [entry(d, 3)])
  const uuid = army.order[0]
  assert.equal(sanitizeArmy({}), null)
  assert.equal(sanitizeArmy({ order: [], units: {} }), null)
  assert.equal(sanitizeArmy({ order: ['../../x'], units: {} }), null)
  assert.equal(sanitizeArmy({ ...army, order: [uuid, uuid] }), null)
  const broken = structuredClone(army)
  broken.units[uuid].weapons = {}
  assert.equal(sanitizeArmy(broken), null)
})

test('named individuals each carry their own gear: nobody is left empty-handed', () => {
  for (const d of data.datasheets) {
    for (const size of new Set([d.modelCountMin, d.modelCountMax])) {
      if (d.defaultWeaponGroups.length === 0) continue
      const { models } = distributeLoadout(d, entry(d, size), data.wargearCostMap[d.id] ?? [])
      const armed = d.defaultWeaponGroups.every(g => g.weapons.length > 0)
      if (armed) assert.deepEqual(models.filter(m => m.weapons.size === 0).map(m => m.role), [], `${d.factionId}/${d.id}`)
    }
  }
})

test('"Damaged" reaches the Core ability, which is where the mod looks for it', () => {
  for (const d of data.datasheets) {
    const hasRange = /\d/.test(d.damagedDescription ?? '') || d.abilities.some(a => a.name === 'Damaged')
    if (!hasRange) continue
    const unit = only(build(d, [entry(d, d.modelCountMin)]).army)
    const names = Object.keys(unit.abilities)
    assert.ok(names.some(n => n.startsWith('Damaged: ')), `${d.factionId}/${d.id}`)
    if (unit.abilities.Core) assert.match(unit.abilities.Core.desc, /Damaged: \d+-\d+/, d.id)
  }
})

test('no ability is dropped', () => {
  for (const d of data.datasheets) {
    const unit = only(build(d, [entry(d, d.modelCountMin)]).army)
    for (const a of d.abilities.filter(a => a.type !== 'Core' && a.type !== 'Faction')) {
      assert.ok(Object.keys(unit.abilities).some(n => n.startsWith(a.name.slice(0, 4).replace(/[["]/g, ''))), `${d.id}: ${a.name}`)
    }
  }
})

test('permanent detachment weapon abilities reach the weapons they name, and no others', () => {
  const weapons = (id) => {
    const d = sheet('necrons', id)
    return Object.values(only(build(d, [entry(d, d.modelCountMin)], ['starshatter-arsenal']).army).weapons)
  }
  for (const w of weapons('doomsday-ark')) assert.equal(w.abilities.includes('Assault'), w.range !== 'melee', w.name)
  const monster = data.datasheets.find(d => d.factionId === 'necrons' && d.name.includes('Nightbringer'))
  assert.ok(weapons(monster.id).every(w => !w.abilities.includes('Assault')))
  const ark = sheet('necrons', 'doomsday-ark')
  const without = only(build(ark, [entry(ark, 1)]).army).weapons
  assert.ok(Object.values(without).every(w => !w.abilities.includes('Assault')))
})

test('every keyword a weapon grant names exists on a datasheet', () => {
  const known = new Set(data.datasheets.flatMap(d => [...d.keywords, ...d.factionKeywords]).map(k => k.toLowerCase()))
  for (const a of data.detachmentAbilities) for (const g of a.weaponGrants ?? []) {
    for (const k of [...g.anyKeywords, ...(g.allKeywords ?? []), ...(g.excludeKeywords ?? [])]) assert.ok(known.has(k), `${a.id}: ${k}`)
  }
})

test('Canoptek Wraiths are named after their melee weapon, keeping their stat line', () => {
  const d = sheet('necrons', 'canoptek-wraiths')
  const [, whipCoils] = d.weaponOptionRules
  const { army } = build(d, [entry(d, 6, { weaponOptionSelections: { [whipCoils.id]: [2] } })])
  const sent = only(sanitizeArmy(army))
  assert.deepEqual(cards(sent).map(c => [c.name, c.number, c.profileID]).sort(), [
    ['Canoptek Wraiths w/ claws', 4, 'Canoptek Wraiths'],
    ['Canoptek Wraiths w/ coils', 2, 'Canoptek Wraiths'],
  ])
})
