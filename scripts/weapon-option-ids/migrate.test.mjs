import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyLegacyWeaponIds, hasLegacyWeaponIds } from '../../src/core/utils/weaponIdMigration.ts'
import { LEGACY_WEAPON_OPTION_IDS } from '../../src/core/constants/legacyWeaponOptionIds.ts'

// canoness had wor-1 … wor-4 when the table was frozen.
const [first, joined] = LEGACY_WEAPON_OPTION_IDS.canoness
const ids = joined.split(' ')
const roster = (selections, datasheetId = 'canoness') => ({
  name: 'x',
  updatedAt: '2026-11-01T00:00:00.000Z',
  entries: [{ id: 'e1', datasheetId, modelCount: 1, weaponOptionSelections: selections }],
})
const migrate = r => applyLegacyWeaponIds(r, LEGACY_WEAPON_OPTION_IDS)

test('old ids are renamed to the new id of the same option, picks untouched', () => {
  const out = migrate(roster({ [`wor-${first}`]: [0, 1], [`wor-${first + 2}`]: [1] }))
  assert.deepEqual(out.entries[0].weaponOptionSelections, { [ids[0]]: [0, 1], [ids[2]]: [1] })
  assert.equal(out.updatedAt, '2026-11-01T00:00:00.000Z')
})

test("a number outside the datasheet's range is kept as it was", () => {
  const out = migrate(roster({ [`wor-${first + ids.length}`]: [1], [`wor-${first}`]: [1] }))
  assert.deepEqual(out.entries[0].weaponOptionSelections, { [`wor-${first + ids.length}`]: [1], [ids[0]]: [1] })
})

test('an old id wins over the new one: only an out-of-date client can have written it later', () => {
  const out = migrate(roster({ [ids[0]]: [1, 0], [`wor-${first}`]: [0, 1] }))
  assert.deepEqual(out.entries[0].weaponOptionSelections, { [ids[0]]: [0, 1] })
})

test('a roster with nothing to rename comes back as the same object', () => {
  for (const r of [
    roster({ [ids[0]]: [1] }),
    roster(undefined),
    roster({ 'wor-999999': [1] }),
    roster({ 'wor-1': [1] }, 'no-such-datasheet'),
  ]) {
    assert.equal(migrate(r), r)
  }
})

test('only rosters with old ids ask for the table', () => {
  assert.equal(hasLegacyWeaponIds(roster({ 'wor-1': [1] })), true)
  assert.equal(hasLegacyWeaponIds(roster({ [ids[0]]: [1] })), false)
  assert.equal(hasLegacyWeaponIds(roster(undefined)), false)
})
