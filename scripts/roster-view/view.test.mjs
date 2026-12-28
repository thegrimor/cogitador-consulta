// Tests for the roster screen's pure logic. Run with `npm run roster-test`.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
after(() => vite.close())
const { buildRosterBlocks, resolveCarriedLoadout } = await vite.ssrLoadModule('/src/core/utils/rosterView.ts')
const { rosterWarnings } = await vite.ssrLoadModule('/src/core/utils/rosterWarnings.ts')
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

test('warns about a missing Warlord and about unattached support units', () => {
  const items = [item('sup', { abilities: support }), item('squad')]
  const byId = new Map(items.map(i => [i.datasheet.id, i.datasheet]))
  const roster = entries => ({ factionId: 'x', entries })
  const [sup, squadEntry] = items.map(i => i.entry)
  assert.deepEqual(rosterWarnings(roster([]), byId), [])
  assert.deepEqual(rosterWarnings(roster([sup, squadEntry]), byId),
    ['La lista no tiene Warlord.', 'sup: apoyo sin unir a ninguna unidad.'])
  const attached = { ...sup, attachedToEntryId: 'squad', isWarlord: true }
  assert.deepEqual(rosterWarnings(roster([attached, squadEntry]), byId), [])
})
