/** Many throws of the dice simulation must add up to the exact distribution. */
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { loadEngine, weapon, maxZ } from './engine.mjs'

const E = await loadEngine()
const A = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/allocation.ts')
const R = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/rollSimulation.ts')
after(async () => { await E.vite.close() })

/** Seeded, so a failure repeats. */
function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const mods = over => ({ ...E.DEFAULT_MODS, ...over })
const group = (id, count, W, Sv, over = {}) => ({ id, label: id, count, W, Sv, invSv: '', T: 4, character: false, bodyguard: true, ...over })
const squad = [group('a', 5, 2, '3+', { invSv: '5' })]
const mixedUnit = [
  group('grunt', 4, 1, '5+'), group('tough', 2, 3, '3+', { invSv: '4' }),
  group('hero', 1, 4, '4+', { character: true, bodyguard: false, T: 9 }),
]
const gun = over => weapon({ A: '6', S: 5, AP: -1, D: '2', ...over })
const shot = (w, m = {}, qty = 2, extra = {}) => ({ weapon: w, mods: mods(m), qty, ...extra })

const TRIALS = 40000
function check(name, shots, groups, extra = {}, seed = 1) {
  test(name, () => {
    const input = { weapons: shots, groups, modsFor: w => shots[w].mods, ...extra }
    const exact = A.allocationDistribution(input)
    const request = {
      weapons: shots, groups, mods: shots.map(s => groups.map(() => s.mods)), ...extra,
      orders: exact.orders, mortalOrder: exact.mortalOrder,
    }
    const rng = random(seed)
    const damage = new Array(exact.damage.length).fill(0)
    const kills = new Array(exact.kills.length).fill(0)
    for (let i = 0; i < TRIALS; i++) {
      const r = R.rollVolley(request, rng)
      damage[r.totalLost] += 1 / TRIALS
      kills[r.kills] += 1 / TRIALS
    }
    assert.ok(maxZ(exact.damage, damage, TRIALS) < 4.5, `damage z ${maxZ(exact.damage, damage, TRIALS)}\n${exact.damage}\n${damage}`)
    assert.ok(maxZ(exact.kills, kills, TRIALS) < 4.5, `kills z ${maxZ(exact.kills, kills, TRIALS)}`)
  })
}

check('plain attack', [shot(gun())], squad)
check('torrent with D6+6 attacks and Feel No Pain', [shot(gun({ A: 'D6+6', S: 10, AP: -2, isTorrent: true }), { feelNoPainThreshold: 5 }, 1)], [group('w', 6, 4, '3+', { invSv: '4', T: 6 })])
check('lethal, sustained D3 and devastating', [shot(gun({ isLethalHits: true, sustainedHitsValue: 2, sustainedHitsDice: 'D3', isDevastatingWounds: true }))], squad)
check('re-roll all hits and wounds', [shot(gun(), { rerollAllHits: true, rerollAllWounds: true })], squad)
check('re-roll ones', [shot(gun(), { rerollHitsOf1: true, rerollWoundsOf1: true, rerollDamageOf1: true })], squad)
check('one re-roll of each, copy by copy', [shot(gun({ D: 'D6' }), { rerollOneHit: true, rerollOneWound: true, rerollOneDamage: true })], [group('a', 3, 5, '4+')])
check('one damage re-roll pooled over a mixed unit', [shot(gun({ D: 'D3' }), { rerollOneDamage: true })], mixedUnit)
check('one six of each', [shot(gun({ D: 'D6', isDevastatingWounds: true }), { sixOneHit: true, sixOneWound: true, sixOneDamage: true }, 1)], [group('a', 3, 5, '4+')])
check('AP on critical wounds, anti', [shot(gun({ antiEntries: [{ keyword: 'infantry', threshold: 4 }] }), { critWoundApMod: 2 })], mixedUnit, { defenderKeywords: ['infantry'] })
check('one attack to damage 0: first save', [shot(gun(), { zeroOneDamage: 'firstSave' })], squad)
check('one attack to damage 0: highest save', [shot(gun({ D: '1' }), { zeroOneDamage: 'highestSave' }, 1), shot(gun({ D: '3' }), { zeroOneDamage: 'highestSave' }, 1)], mixedUnit)
check('one attack to damage 0: any, with mortals', [shot(gun({ isDevastatingWounds: true, D: 'D3' }), { zeroOneDamage: 'highestAny' })], squad)
check('two weapons and the Toughness changes', [shot(gun({ A: '8', S: 5 })), shot(gun({ A: '4', S: 5, D: 'D3' }))], [group('guard', 2, 2, '5+', { T: 3 }), group('hero', 1, 6, '3+', { character: true, bodyguard: false, T: 7 })])
check('precision', [shot(gun({ isPrecision: true }), {}, 2, { precision: true })], mixedUnit)
check('overwatch, hits failing on 1-3, and on one face', [shot(gun(), { overwatchHit: true }, 1), shot(gun({ bsWs: '2' }), { hitFailUpTo: 3 }, 1), shot(gun({ bsWs: '2' }), { hitFailFace: 4 }, 1), shot(gun({ isLethalHits: true }), { hitFailFace: 6 }, 1)], [group('a', 8, 2, '4+')])
check('attack modifiers, blast, rapid fire', [shot(gun({ A: 'D6', isBlast: true, blastValue: 1 }), { attacksMod: -2, rerollAttacks: true }, 2, { extraAttacks: 'D3' })], [group('a', 10, 1, '4+')])
check('damage modifiers', [shot(gun({ D: 'D6' }), { halveDamage: true, damageMod: 1, damageReduction: 1, rerollAllDamage: true })], squad)
check('mortal wounds from rules', [shot(gun())], mixedUnit, { mortals: [[0, 0.5], [2, 0.3], [4, 0.2]] })

test('a wiped unit reports what was not thrown', () => {
  const w = gun({ A: '10', S: 20, AP: -6, D: '1', isTorrent: true })
  const shots = [shot(w, {}, 1), shot(w, {}, 1)]
  const groups = [group('a', 2, 1, '3+')]
  const r = R.rollVolley({ weapons: shots, groups, mods: shots.map(s => [s.mods]), orders: [['a'], ['a']], mortalOrder: ['a'] }, random(3))
  assert.equal(r.kills, 2)
  assert.equal(r.weapons.length, 1)
  assert.equal(r.skipped.weapons, 1)
  assert.equal(r.skipped.entries, 1)
  assert.equal(r.skipped.wounds, r.weapons[0].wounds.filter(d => d.result !== 'miss').length - 2)
})

test('rule mortals and copies with nobody left are counted as left over', () => {
  const w = gun({ A: '10', S: 20, AP: -6, D: '1', isTorrent: true })
  const shots = [shot(w, {}, 1), shot(w, {}, 3)]
  const groups = [group('a', 2, 1, '3+')]
  const r = R.rollVolley({ weapons: shots, groups, mods: shots.map(s => [s.mods]), orders: [['a'], ['a']], mortalOrder: ['a'], mortals: [[6, 1]] }, random(3))
  assert.equal(r.skipped.weapons, 3)
  assert.equal(r.skipped.entries, 1)
  assert.equal(r.skipped.wounds, r.weapons[0].unassigned + 6)
})

test('the faces of the hit and wound dice match the probabilities', () => {
  const variants = [{}, { overwatchHit: true }, { hitFailUpTo: 3 }, { hitFailFace: 4 }, { hitFailFace: 6 }, { critThreshold: 5 }, { successfulHitsCritical: true }, { hitMod: -1 }, { critThreshold: 5, hitFailFace: 5 }]
  for (const bsWs of ['2', '3', '6']) for (const v of variants) {
    const a = E.weaponAttack(gun({ bsWs }), { T: 4, Sv: '3+', invSv: '', W: 1 }, mods(v))
    const of = kind => a.hitFaces.filter(f => f === kind).length / 6
    const label = `${bsWs}+ ${JSON.stringify(v)}`
    assert.ok(Math.abs(of('crit') - a.hitDie.baseCrit) < 1e-9, `crit ${label}: ${a.hitFaces}`)
    assert.ok(Math.abs(of('hit') - a.hitDie.baseHit) < 1e-9, `hit ${label}: ${a.hitFaces}`)
  }
})
