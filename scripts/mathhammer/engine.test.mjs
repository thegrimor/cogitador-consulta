import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { loadEngine, weapon, model, maxZ } from './engine.mjs'
import { simulate, simulateBest } from './sim.mjs'

const E = await loadEngine()
after(async () => { await E.vite.close() })

const mods = o => ({ ...E.DEFAULT_MODS, ...o })
const group = (w, m = {}, qty = 1, extraAttacks = '') => ({ weapon: weapon(w), mods: mods(m), qty, extraAttacks })
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)
/** Auto-hit, auto-wound on 2+, no save: each attack connects with 5/6. */
const sure = o => ({ isTorrent: true, bsWs: 'N/A', S: 20, AP: -6, ...o })

test('excess damage of one attack is lost: 4 damage on 2-wound models kills one', () => {
  const r = E.damageDistribution([group(sure({ D: '4' }))], model({ W: 2 }), 5)
  close(r.kills[1], 5 / 6)
  close(r.kills[0], 1 / 6)
  close(r.expectedDamage, 2 * 5 / 6)
})

test('a wounded model keeps taking the damage', () => {
  const r = E.damageDistribution([group(sure({ D: '1', A: '2' }))], model({ W: 2 }), 5)
  close(r.kills[1], (5 / 6) ** 2)
})

test('Devastating Wounds: one model per critical, the rest of D is lost', () => {
  const w = sure({ D: '6', isDevastatingWounds: true })
  const r = E.damageDistribution([group(w)], model({ W: 2 }), 5)
  close(r.kills[1], 5 / 6)
  close(r.kills[2] ?? 0, 0)
})

test('the same ability from two sources does not add up', () => {
  const w = weapon({ sustainedHitsValue: 1, cleaveValue: 1 })
  const a = E.weaponAttack(w, model(), mods({ sustainedHitsBonus: 1, cleaveBonus: 1 }), { targetModels: 10 })
  assert.equal(a.sustained, 1)
  assert.equal(a.avgAttacks, 3)
})

test('Cover and Stealth: -1 BS once, ignores cover removes only cover, never in melee', () => {
  const hit = (w, m) => { const d = E.weaponAttack(weapon(w), model(), mods(m)).hitDie; return d.crit + d.hit }
  close(hit({}, {}), 4 / 6)
  close(hit({}, { benefitOfCover: true }), 3 / 6)
  close(hit({}, { stealth: true }), 3 / 6)
  close(hit({}, { stealth: true, benefitOfCover: true }), 3 / 6)
  close(hit({ isIgnoresCover: true }, { benefitOfCover: true }), 4 / 6)
  close(hit({}, { benefitOfCover: true, ignoresCover: true }), 4 / 6)
  close(hit({ isIgnoresCover: true }, { stealth: true }), 3 / 6)
  close(hit({ isIgnoresCover: true }, { stealth: true, benefitOfCover: true }), 3 / 6)
  close(hit({ range: 'Melee' }, { stealth: true, benefitOfCover: true }), 4 / 6)
  // -1 to the Hit roll is a different modifier and does stack with cover
  close(hit({}, { benefitOfCover: true, hitMod: -1 }), 2 / 6)
})

test('mergeMods carries cover and Stealth over from the defender', () => {
  const m = E.mergeMods(E.DEFAULT_MODS, mods({ ignoresCover: true }), mods({ stealth: true, benefitOfCover: true }))
  assert.ok(m.stealth && m.benefitOfCover && m.ignoresCover)
  assert.equal(m.bsMod, 0)
})

// Cover is a BS penalty, so it is dropped with the other penalties.
test('ignoring BS penalties keeps the bonus even when the target has cover', () => {
  const d = E.weaponAttack(weapon(), model(), mods({ ignoreBsWsPenalties: true, bsMod: -1, benefitOfCover: true })).hitDie
  close(d.crit + d.hit, 5 / 6)
})

test('a single Damage re-roll with several dice stays a number', () => {
  for (const D of ['D3', 'D6', '2D6']) for (const A of ['1', '2', '5', '2D6']) {
    const r = E.calculateDamage(weapon({ A, D, isTorrent: true }), model(), mods({ rerollOneDamage: true }))
    assert.ok(Number.isFinite(r.expectedTotalDamage), `${A} attacks, D ${D}`)
  }
})

// Each case is compared with dice rolled one by one (sim.mjs), seeded so the run is repeatable.
const CASES = [
  ['bolters into Marines', [group({ A: '2', sustainedHitsValue: 1 }, {}, 10)], {}, 5],
  ['lascannons, D6+1 into W3', [group({ S: 12, AP: -3, D: 'D6+1' }, {}, 4)], { T: 9, W: 3 }, 3],
  ['lethal + devastating + anti', [group({ A: '4', isLethalHits: true, isDevastatingWounds: true, D: '2', antiEntries: [{ keyword: 'vehicle', threshold: 4 }] }, {}, 3)], { T: 10, W: 12 }, 1, ['vehicle']],
  ['lethal + sustained + twin-linked', [group({ A: '6', isLethalHits: true, sustainedHitsValue: 2, isTwinLinked: true }, {}, 2)], { T: 6, W: 2 }, 10],
  ['one re-roll of each', [group({ A: '2', D: 'D6', S: 9, AP: -2 }, { rerollOneHit: true, rerollOneWound: true, rerollOneDamage: true }, 3)], { T: 8, W: 6 }, 3],
  ['re-roll 1s, FNP, damage reduction', [group({ A: '3', D: 'D6', AP: -2 }, { rerollHitsOf1: true, rerollWoundsOf1: true, rerollDamageOf1: true, feelNoPainThreshold: 5, damageReduction: 1 }, 5)], { W: 3 }, 5],
  ['re-roll all, mortal-only FNP', [group({ A: '2', D: '3', isDevastatingWounds: true }, { rerollAllHits: true, rerollAllWounds: true, rerollAllDamage: true, feelNoPainMortalThreshold: 4 }, 6)], { W: 3 }, 5],
  ['blast + rapid fire + melta', [group({ A: 'D6', isBlast: true, blastValue: 2, D: 'D3' }, { damageMod: 2 }, 3, 'D3')], { W: 4 }, 11],
  ['torrent then melee', [group({ A: 'D6', isTorrent: true, bsWs: 'N/A' }, {}, 4), group({ A: '4', range: 'Melee', S: 8, AP: -2, D: '3', cleaveValue: 1 }, {}, 2)], { W: 3, invSv: '5' }, 10],
  ['overwatch with critical 5+', [group({ A: '10', sustainedHitsValue: 1 }, { overwatchHit: true, overwatchThreshold: 6, critThreshold: 5 }, 3)], {}, 10],
  ['devastating mortals after normal damage', [group({ A: '8', S: 6, AP: -1, D: '2', isDevastatingWounds: true }, {}, 2)], { W: 3 }, 6],
]

CASES.forEach(([name, groups, def, models, keywords = []], i) => {
  test(`matches the dice: ${name}`, () => {
    const exact = E.damageDistribution(groups, model(def), models, { defenderKeywords: keywords })
    const dice = simulateBest(groups, model(def), models, { keywords, trials: 60000, seed: 100 + i })
    assert.ok(maxZ(exact.kills, dice.kills, dice.trials) < 4.5, `kills ${exact.expectedKills} vs ${dice.expectedKills}`)
    assert.ok(maxZ(exact.damage, dice.damage, dice.trials) < 4.5, `wounds ${exact.expectedDamage} vs ${dice.expectedDamage}`)
  })

  test(`gross damage matches the dice: ${name}`, () => {
    for (const g of groups) {
      // W so high that nothing is lost to overkill; one copy, like calculateDamage.
      const dice = simulate([{ ...g, qty: 1 }], model({ ...def, W: 1e9 }), 1, { keywords, targetModels: models, trials: 60000, seed: 500 + i })
      const exact = E.calculateDamage(g.weapon, model(def), g.mods, keywords, models, g.extraAttacks).expectedTotalDamage
      // The auto-wound choice is made against the real Wounds, not 1e9: skip the case where it matters.
      if (g.weapon.isLethalHits && g.weapon.isDevastatingWounds) continue
      assert.ok(Math.abs(exact - dice.expectedDamage) < 4.5 * dice.standardError + 1e-9, `${exact} vs ${dice.expectedDamage}`)
    }
  })
})
