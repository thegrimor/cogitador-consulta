import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { loadEngine, weapon, model, maxZ } from './engine.mjs'
import { simulate } from './sim.mjs'

const E = await loadEngine()
after(async () => { await E.vite.close() })
const { ownedWeapons, withoutCharacterKeys } = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/weaponKey.ts')
const { describeEffects } = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/describeEffects.ts')

const mods = over => ({ ...E.DEFAULT_MODS, ...over })
const mean = (w, def, m) => E.calculateDamage(w, def, m).expectedTotalDamage
const attack = over => weapon({ A: '10', ...over })

test('a rule\'s invulnerable save only matters when the armour is worse', () => {
  const boyz = model({ Sv: '5+', W: 1 })
  const inv5 = mods({ invulnerableSave: 5 })
  assert.equal(mean(attack({ AP: 0 }), boyz, inv5), mean(attack({ AP: 0 }), boyz, mods()))
  assert.ok(mean(attack({ AP: -2 }), boyz, inv5) < mean(attack({ AP: -2 }), boyz, mods()))
})

test('invulnerable saves do not stack, and neither AP nor a Sv bonus touches them', () => {
  const def = model({ Sv: '3+', invSv: '4+' })
  const w = attack({ AP: -4 })
  assert.equal(mean(w, def, mods({ invulnerableSave: 5 })), mean(w, def, mods()))
  assert.equal(mean(w, def, mods({ invulnerableSave: 4, saveMod: 1 })), mean(w, def, mods()))
  assert.equal(E.effectiveInvSv('4+', 5), '4+')
  assert.equal(E.effectiveInvSv('4+', 3), '3+')
  assert.equal(E.effectiveInvSv('', null), '')
})

test('Devastating Wounds ignore the invulnerable save', () => {
  const w = attack({ AP: -4, isDevastatingWounds: true })
  const def = model({ Sv: '3+' })
  const plain = attack({ AP: -4 })
  assert.ok(mean(w, def, mods({ invulnerableSave: 2 })) > mean(plain, def, mods({ invulnerableSave: 2 })))
})

test('mergeMods and the description carry the invulnerable save', () => {
  assert.equal(E.mergeMods(E.DEFAULT_MODS, mods(), mods({ invulnerableSave: 4 })).invulnerableSave, 4)
  assert.ok(String(describeEffects({ invulnerableSave: 4 })).includes('InSv 4+'))
})

test('matches the dice: rule invulnerable save with a Feel No Pain', () => {
  const groups = [{ weapon: attack({ AP: -3, D: '2' }), mods: mods({ invulnerableSave: 4, feelNoPainThreshold: 5 }), qty: 2 }]
  const def = model({ Sv: '3+', W: 3 })
  const exact = E.damageDistribution(groups, def, 4)
  const sim = simulate(groups, def, 4, { trials: 100000 })
  assert.ok(maxZ(exact.kills, sim.kills, 100000) < 4.5)
})

test('only weapons of the current unit or character stay selected', () => {
  const unit = { weapons: [weapon({ name: 'rifle' })] }
  const character = { weapons: [weapon({ name: 'sword' })] }
  const all = [...unit.weapons, ...character.weapons]
  assert.deepEqual(ownedWeapons(all, unit, character), all)
  assert.deepEqual(ownedWeapons(all, unit, null), unit.weapons)
  assert.deepEqual(ownedWeapons(all, null, null), [])
  assert.deepEqual(withoutCharacterKeys(['unit:1:a', 'char:1:b']), ['unit:1:a'])
})

test('data: invulnerable saves are stored as such', () => {
  const dir = new URL('../../public/data/factions/', import.meta.url)
  const text = s => String(s ?? '').replace(/<[^>]+>/g, ' ')
  const bad = []
  const walk = (o, file, inherited) => {
    if (Array.isArray(o)) return o.forEach(x => walk(x, file, inherited))
    if (!o || typeof o !== 'object') return
    const desc = text(o.description) || inherited
    const e = o.effect
    if (e?.effects) {
      const f = e.effects
      const where = `${file}: ${o.name}`
      if (f.invulnerableSave != null) {
        if (e.target !== 'defender') bad.push(`${where} without target defender`)
        if (!(f.invulnerableSave >= 2 && f.invulnerableSave <= 6)) bad.push(`${where} value`)
      }
      const saysInv = /invulnerable|insv/i.test(desc)
      const saysFnp = /feel no pain/i.test(desc)
      if (saysInv && !saysFnp && (f.feelNoPainThreshold != null || f.saveMod != null)) bad.push(where)
    }
    for (const v of Object.values(o)) walk(v, file, desc)
  }
  for (const f of readdirSync(dir)) walk(JSON.parse(readFileSync(new URL(f, dir), 'utf8')), f, '')
  assert.deepEqual(bad, [])
})

test('wound modifiers that compare S with T apply weapon by weapon', () => {
  const def = model({ T: 4, Sv: '6+', W: 1 })
  const stronger = mods({ woundModIfStronger: -1 })
  assert.ok(mean(attack({ S: 5 }), def, stronger) < mean(attack({ S: 5 }), def, mods()))
  assert.equal(mean(attack({ S: 4 }), def, stronger), mean(attack({ S: 4 }), def, mods()))
  assert.ok(mean(attack({ S: 4 }), def, mods({ woundModIfNotStronger: 1 })) > mean(attack({ S: 4 }), def, mods()))
  assert.equal(mean(attack({ S: 4 }), def, mods({ woundModIfWeaker: 1 })), mean(attack({ S: 4 }), def, mods()))
  assert.equal(mean(attack({ S: 4 }), def, mods({ toughnessMod: -1 })), mean(attack({ S: 4 }), model({ T: 3, Sv: '6+', W: 1 }), mods()))
})

test('a rule id does not change with the selected stratagems, and is never shared by different rules', async () => {
  const { deriveModifierRules } = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/deriveRules.ts')
  const ability = (id, effects) => ({ id, name: id, description: '', effect: { effects } })
  const game = { coreCombatEffects: [], armyRulesByFaction: {}, enhancements: [], datasheets: [] }
  const panel = stratagems => ({
    selection: { factionId: 'x' }, detachmentAbilities: [], applicableStratagems: stratagems, rosterIds: [],
    selectedUnit: { id: 'unit', abilities: [ability('same', { ignoresCover: true })] },
    selectedCharacter: { id: 'boss', name: 'Boss', abilities: [ability('same', { woundMod: 1 })] },
  })
  const ids = list => deriveModifierRules(game, panel(list)).map(r => r.id)
  assert.deepEqual(ids([]), ['same', 'same@boss'])
  assert.deepEqual(ids([ability('same', { hitMod: 1 })]), ['strat:same', 'same', 'same@boss'])
})

test('[SUSTAINED HITS D3] rolls the dice per critical, not a flat 2', () => {
  const def = model({ Sv: '4+', W: 1 })
  const d3 = attack({ sustainedHitsValue: 2, sustainedHitsDice: 'D3' })
  const flat = attack({ sustainedHitsValue: 2 })
  assert.ok(Math.abs(mean(d3, def, mods()) - mean(flat, def, mods())) < 1e-9)
  const outcome = w => E.copyOutcome(E.weaponAttack(w, def, mods(), {})).packets
  const spread = w => outcome(w).reduce((s, [n, , p]) => s + n * n * p, 0)
  assert.ok(spread(d3) > spread(flat))
})

test('effects only carry keys the engine reads', () => {
  const EFFECT = new Set(['combatType', 'target', 'requiresAntiKeyword', 'requiresTargetKeyword',
    'excludesTargetKeywords', 'requiresAttackerKeyword', 'bearerOnly', 'perModel', 'isStratagem', 'cpCost',
    'excludesAttackerKeywords', 'characterAlone', 'othersOnly', 'bearerModel', 'onMarkedEnemy', 'appliesToNearby', 'optIn', 'effects', 'weapons', 'mortals'])
  const MODS = new Set(Object.keys(E.DEFAULT_MODS))
  const bad = []
  const check = (effect, where) => {
    for (const k of Object.keys(effect ?? {})) if (!EFFECT.has(k)) bad.push(`${where}: ${k}`)
    for (const k of Object.keys(effect?.effects ?? {})) if (!MODS.has(k)) bad.push(`${where}: effects.${k}`)
  }
  const walk = (o, file) => {
    if (Array.isArray(o)) return o.forEach(v => walk(v, file))
    if (!o || typeof o !== 'object') return
    check(o.effect, `${file} ${o.id ?? o.name}`)
    Object.values(o).forEach(v => walk(v, file))
  }
  const dir = new URL('../../public/data/factions/', import.meta.url)
  for (const file of readdirSync(dir)) walk(JSON.parse(readFileSync(new URL(file, dir), 'utf8')), file)
  assert.deepEqual(bad, [])
})

test('a ranged-only invulnerable save (ion shields) does nothing against melee', () => {
  const knight = model({ Sv: '3+', invSv: '5', invSvRangedOnly: true, W: 26 })
  const melee = attack({ AP: -4, range: 'Melee', type: 'Melee' })
  assert.equal(mean(melee, knight, mods()), mean(melee, model({ Sv: '3+', W: 26 }), mods()))
  const ranged = attack({ AP: -4 })
  assert.ok(mean(ranged, knight, mods()) < mean(ranged, model({ Sv: '3+', W: 26 }), mods()))
})
