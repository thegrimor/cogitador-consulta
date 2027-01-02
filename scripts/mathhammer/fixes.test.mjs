import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { loadEngine, weapon } from './engine.mjs'

const E = await loadEngine()
after(async () => { await E.vite.close() })
const { defaultWeaponQuantity } = await E.vite.ssrLoadModule('/src/core/utils/roster.ts')
const dir = new URL('../../public/data/factions/', import.meta.url)
const sheets = readdirSync(dir).flatMap(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).datasheets)
const weapons = sheets.flatMap(ds => ds.weapons.map(w => ({ ds, w, rules: w.rules ?? {} })))

test('a compound ANTI keyword matches either word, "non-" matches neither', () => {
  assert.ok(E.antiApplies('monster/vehicle', ['vehicle']))
  assert.ok(!E.antiApplies('monster/vehicle', ['infantry']))
  assert.ok(E.antiApplies('non-monster/vehicle', ['infantry']))
  assert.ok(!E.antiApplies('non-monster/vehicle', ['monster']))
})

test('every ANTI written in a weapon description is in antiEntries', () => {
  for (const { ds, w, rules } of weapons) {
    for (const m of (w.description ?? '').matchAll(/anti-([a-z][a-z /-]*?)\s*\d\+/gi)) {
      assert.ok(rules.antiEntries?.some(e => e.keyword === m[1].trim().toLowerCase()), `${ds.name}: ${w.name}`)
    }
  }
})

test('every conditional weapon ability carries its condition', () => {
  const re = /(lethal hits|sustained hits \w+|devastating wounds)\s*(?::|\()/gi
  for (const { ds, w, rules } of weapons) {
    for (const m of (w.description ?? '').matchAll(re)) {
      const kind = m[1].toLowerCase()
      const key = kind.startsWith('lethal') ? 'lethalHits' : kind.startsWith('sust') ? 'sustainedHits' : 'devastatingWounds'
      assert.ok(rules.keywordConditions?.[key], `${ds.name}: ${w.name}`)
      if (key === 'sustainedHits') assert.ok(rules.sustainedHitsValue > 0, `${ds.name}: ${w.name}`)
    }
  }
})

test('ignoring penalties drops the defender\'s penalty and keeps the attacker\'s bonus', () => {
  const mods = over => ({ ...E.DEFAULT_MODS, ...over })
  const m = E.mergeMods(E.DEFAULT_MODS,
    mods({ hitMod: 1, ignoreHitPenalties: true, ignoreApPenalties: true, ignoreDamagePenalties: true, ignoreStrengthPenalties: true }),
    mods({ hitMod: -1, apMod: -1, damageReduction: 1, damageMod: -1, strengthMod: -1, woundMod: -1 }))
  assert.deepEqual([m.hitMod, m.apMod, m.damageReduction, m.damageMod, m.strengthMod, m.woundMod], [1, 0, 0, 0, 0, -1])
})

test('every profile of a default weapon gets the unit\'s default count', () => {
  const sheet = {
    weapons: [weapon({ name: 'Bolt rifle - Assault' }), weapon({ name: 'Bolt rifle - Heavy' })],
    defaultWeaponNames: [{ name: 'bolt rifle', count: 1 }], defaultWeaponGroups: [], weaponOptionRules: [],
  }
  assert.equal(defaultWeaponQuantity(sheet, 'Bolt rifle - Heavy', 5), 5)
  assert.equal(defaultWeaponQuantity(sheet, 'Melta bomb', 5), 0)
})

test('old saves drop inflated or ×1 counts, selected or not', async () => {
  const { cleanSavedQuantities } = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/weaponKey.ts')
  const rifle = weapon({ line: 3, name: 'Bolt rifle - Heavy' })
  const saved = { weaponQuantities: { 'unit:3:Bolt rifle - Heavy': 1, 'char:1:Bolt pistol': 5 } }
  assert.deepEqual(cleanSavedQuantities(saved, [rifle], () => 5), {})
  assert.deepEqual(cleanSavedQuantities({ ...saved, qtyVersion: 2 }, [rifle], () => 5), saved.weaponQuantities)
})

test('Swallow Whole: every successful wound of the gaping maw is critical, only against its targets', () => {
  const maws = weapons.filter(({ w }) => w.name === 'Gaping maw' && w.rules?.keywordConditions?.successfulWoundsCritical)
  assert.equal(maws.length, 2) // Tyranids and their Genestealer Cults copy
  const w = { ...weapon({ S: 5 }), ...maws[0].rules }
  const model = { T: 3, Sv: '5+', invSv: '-', W: 1 }
  const crit = kw => E.weaponAttack(w, model, { ...E.DEFAULT_MODS }, { defenderKeywords: kw }).woundDie
  assert.equal(crit(['Infantry']).hit, 0)
  assert.ok(Math.abs(crit(['Infantry']).crit - 2 / 3) < 1e-9)
  assert.ok(Math.abs(crit(['Vehicle']).crit - 1 / 6) < 1e-9)
})
