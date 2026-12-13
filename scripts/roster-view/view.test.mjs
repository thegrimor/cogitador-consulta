// Tests for the roster screen's pure logic. Run with `npm run roster-test`.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createServer } from 'vite'

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
after(() => vite.close())
const { buildRosterBlocks, resolveCarriedLoadout } = await vite.ssrLoadModule('/src/core/utils/rosterView.ts')
const { resolveEntryWargearSurcharge, isDefaultPaidWargear } = await vite.ssrLoadModule('/src/core/utils/roster.ts')
const { parseUnitSlots, parseWeaponOptionRules } = await vite.ssrLoadModule('/src/core/utils/weaponOptions.ts')
const { rosterReducer, duplicateEntry, setBattleReady } = await vite.ssrLoadModule('/src/store/rosterSlice.ts')

const item = (id, { to, role = 'Other', abilities = [], name = id } = {}) => ({
  entry: { id, datasheetId: id, modelCount: 1, ...(to ? { attachedToEntryId: to } : {}) },
  datasheet: { id, name, role, abilities, keywords: [] },
})
const support = [{ name: 'Support', type: 'Core' }]
const shape = blocks => blocks.map(b => [b.attached.map(a => a.entry.id), b.unit.entry.id, b.role])

test('attached characters travel with their unit, leader before support', () => {
  const items = [item('sup', { to: 'squad', abilities: support }), item('lead', { to: 'squad' }), item('squad')]
  assert.deepEqual(shape(buildRosterBlocks(items, true)), [[['lead', 'sup'], 'squad', 'Characters']])
})

test('without nesting every unit is its own block under its own role', () => {
  const items = [item('lead', { to: 'squad', role: 'Characters' }), item('squad')]
  assert.deepEqual(shape(buildRosterBlocks(items, false)), [[[], 'lead', 'Characters'], [[], 'squad', 'Other']])
})

test('a missing target, a chain and a cycle never lose a unit', () => {
  assert.deepEqual(shape(buildRosterBlocks([item('a', { to: 'gone' })], true)), [[[], 'a', 'Other']])
  const chain = buildRosterBlocks([item('a', { to: 'b' }), item('b', { to: 'c' }), item('c')], true)
  assert.equal(chain.length, 1)
  assert.equal(chain[0].unit.entry.id, 'c')
  assert.deepEqual(chain[0].attached.map(x => x.entry.id).sort(), ['a', 'b'])
  const cycle = buildRosterBlocks([item('a', { to: 'b' }), item('b', { to: 'a' })], true)
  assert.deepEqual(cycle.map(b => b.unit.entry.id).sort(), ['a', 'b'])
})

const weapon = name => ({ name })
const squad = {
  unitComposition: [], unitSlots: [], defaultWeaponGroups: [],
  defaultWeaponNames: [{ name: 'lasgun', count: 1 }],
  weapons: [weapon('Lasgun'), weapon('Dark lance'), weapon('Meltagun')],
  weaponOptionRules: [
    { id: 'r1', kind: 'add', scope: 'unit', fromWeapons: [], choices: [['vox-caster']] },
    { id: 'r2', kind: 'replace', scope: 'unit', fromWeapons: ['lasgun'], choices: [['meltagun']] },
  ],
}

test('carried loadout keeps gear with no weapon profile and paid weapons no rule grants', () => {
  const entry = { id: 'e', datasheetId: 'd', modelCount: 5, weaponOptionSelections: { r1: [1], r2: [2] }, wargearSelections: { 'per dark lance': 1, 'per banner': 1 } }
  const costs = [{ name: 'per dark lance', points: 5 }, { name: 'per banner', points: 10 }]
  const { quantities, extras } = resolveCarriedLoadout(squad, entry, costs)
  assert.equal(quantities.get('lasgun'), 3)
  assert.equal(quantities.get('meltagun'), 2)
  assert.equal(quantities.get('dark lance'), 1)
  assert.deepEqual(extras, [{ name: 'vox-caster', qty: 1 }, { name: 'banner', qty: 1 }])
})

const roster = entries => ({ rosters: [{ id: 'r', name: 'n', factionId: 'f', detachmentIds: [], entries, pointsLimit: null, createdAt: 'x', updatedAt: 'x' }] })

test('duplicating copies the loadout right below, without enhancement, Warlord or attachment', () => {
  const original = { id: 'a', datasheetId: 'd', modelCount: 10, customName: 'Alfa', enhancementId: 'enh', isWarlord: true, attachedToEntryId: 'z', weaponOptionSelections: { r: [2] }, wargearSelections: { b: 1 } }
  const state = rosterReducer(roster([original, { id: 'z', datasheetId: 'y', modelCount: 1 }]), duplicateEntry({ rosterId: 'r', entryId: 'a' }))
  const entries = state.rosters[0].entries
  assert.equal(entries.length, 3)
  const { id, ...copy } = entries[1]
  assert.notEqual(id, 'a')
  assert.deepEqual(copy, { datasheetId: 'd', modelCount: 10, customName: 'Alfa', weaponOptionSelections: { r: [2] }, wargearSelections: { b: 1 } })
})

test('battle mode is stored on the list', () => {
  const state = rosterReducer(roster([]), setBattleReady({ id: 'r', battleReady: true }))
  assert.equal(state.rosters[0].battleReady, true)
})

test('a paid weapon in a squad with a boss shows on the normal models', () => {
  const squadWithBoss = {
    ...squad,
    unitSlots: [{ role: 'Sergeant', min: 1, max: 1 }, { role: 'Troopers', min: 4, max: 9 }],
    weaponOptionRules: [],
  }
  const entry = { id: 'e', datasheetId: 'd', modelCount: 5, wargearSelections: { 'per dark lance': 1 } }
  const { split } = resolveCarriedLoadout(squadWithBoss, entry, [{ name: 'per dark lance', points: 5 }])
  assert.equal(split.normal.get('dark lance'), 1)
  assert.equal(split.boss.get('dark lance') ?? 0, 0)
})

test('gear names drop the rules note glued to them', () => {
  const noted = { ...squad, weaponOptionRules: [{ id: 'r1', kind: 'add', scope: 'unit', fromWeapons: [], choices: [['vox-caster (that model’s lasgun cannot be replaced)']] }] }
  const entry = { id: 'e', datasheetId: 'd', modelCount: 5, weaponOptionSelections: { r1: [1] } }
  assert.deepEqual(resolveCarriedLoadout(noted, entry, []).extras, [{ name: 'vox-caster', qty: 1 }])
})

// Real datasheets, built the way useGameData.ts builds them.
const realSheet = (faction, id) => {
  const dsj = JSON.parse(fs.readFileSync(new URL(`../../public/data/factions/${faction}.json`, import.meta.url), 'utf8'))
    .datasheets.find(d => d.id === id)
  const unitSlots = parseUnitSlots(dsj.unitComposition)
  return { ...dsj, defaultWeaponGroups: dsj.defaultWeaponGroups ?? [], unitSlots,
    weaponOptionRules: parseWeaponOptionRules(dsj.options, unitSlots, dsj.weapons.map(w => w.name)) }
}
const surcharge = (ds, extra = {}) =>
  resolveEntryWargearSurcharge({ id: 'e', datasheetId: ds.id, modelCount: ds.modelCountMin, ...extra }, ds, ds.wargearCosts)

test('a paid default weapon is charged without ticking anything (Leman Russ lascannon)', () => {
  const tank = realSheet('astra-militarum', 'leman-russ-battle-tank')
  assert.equal(surcharge(tank), 5)
  // a tick saved before this was automatic must not be charged twice
  assert.equal(surcharge(tank, { wargearSelections: { 'per Lascannon': 1 } }), 5)
})

test('swapping the paid default weapon drops its charge; adding sponsons keeps the other charge', () => {
  const tank = realSheet('astra-militarum', 'leman-russ-battle-tank')
  const swap = tank.weaponOptionRules.find(r => r.kind === 'replace' && r.fromWeapons.includes('lascannon'))
  const sponsons = tank.weaponOptionRules.find(r => r.choices.some(c => c.join(' ').includes('multi-melta')))
  const heavyBolter = swap.choices.findIndex(c => c.includes('heavy bolter'))
  const multiMelta = sponsons.choices.findIndex(c => c.join(' ').includes('multi-melta'))
  const pick = (rule, i) => rule.choices.map((_, k) => (k === i ? 1 : 0))
  assert.equal(surcharge(tank, { weaponOptionSelections: { [swap.id]: pick(swap, heavyBolter) } }), 0)
  // The lascannon is still carried, so its 5 stays; the sponson pick adds its own cost on top.
  assert.ok(surcharge(tank, { weaponOptionSelections: { [sponsons.id]: pick(sponsons, multiMelta) } }) > 5)
})

test('the carried loadout does not list a paid default weapon twice', () => {
  const tank = realSheet('astra-militarum', 'leman-russ-battle-tank')
  const entry = { id: 'e', datasheetId: tank.id, modelCount: 1, wargearSelections: { 'per Lascannon': 1 } }
  assert.equal(resolveCarriedLoadout(tank, entry, tank.wargearCosts).quantities.get('lascannon'), 1)
})

test('a default weapon is charged for every copy it carries (Ravager dark lances)', () => {
  assert.equal(surcharge(realSheet('drukhari', 'ravager')), 15)
})

test('a weapon only a role group lists stays opt-in (Victrix banner)', () => {
  const victrix = realSheet('space-marines', 'victrix-honour-guard')
  const banner = victrix.wargearCosts.find(w => /banner/i.test(w.name))
  assert.equal(isDefaultPaidWargear(banner, victrix), false)
  assert.equal(surcharge(victrix), 0)
  assert.equal(surcharge(victrix, { wargearSelections: { [banner.name]: 1 } }), 15)
})
