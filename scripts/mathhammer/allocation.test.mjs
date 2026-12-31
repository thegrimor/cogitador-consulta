import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { loadEngine, weapon, model } from './engine.mjs'

const E = await loadEngine()
const A = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/allocation.ts')
after(async () => { await E.vite.close() })

const mods = over => ({ ...E.DEFAULT_MODS, ...over })
const group = (id, count, W, Sv, over = {}) => ({ id, label: id, count, W, Sv, invSv: '', T: 4, character: false, bodyguard: true, ...over })
const run = (weapons, groups, over = {}) => A.allocationDistribution({ weapons, groups, modsFor: () => E.DEFAULT_MODS, ...over })
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)
// Always hits, wounds on 2+.
const gun = over => weapon({ A: '1', S: 20, AP: 0, D: '1', isTorrent: true, ...over })

test('one group gives the same result as the single-profile path', () => {
  const def = model({ T: 4, Sv: '3+', invSv: '5', W: 3 })
  const cases = [
    [gun({ A: 'D6', AP: -2, D: 'D3' }), E.DEFAULT_MODS],
    [gun({ A: '4', isDevastatingWounds: true, D: '2', AP: -1 }), E.DEFAULT_MODS],
    [gun({ A: '3', AP: -1, D: 'D6' }), mods({ rerollOneDamage: true })],
    [gun({ A: '5', AP: -3, D: '2' }), mods({ zeroOneDamage: 'highestSave', feelNoPainThreshold: 5 })],
    [gun({ A: '6', isTorrent: false, isLethalHits: true, sustainedHitsValue: 1, AP: -2 }), mods({ halveDamage: true })],
  ]
  for (const [w, m] of cases) {
    const weapons = [{ weapon: w, mods: m, qty: 3 }]
    const a = E.damageDistribution(weapons, def, 4)
    const b = run(weapons, [group('x', 4, 3, '3+', { invSv: '5' })], { modsFor: () => m })
    a.damage.forEach((p, i) => near(p, b.damage[i], 1e-8))
  }
})

test('the lowest dice go to the first group', () => {
  // Two dice against a 2+ model (W1) and a 5+ model (W1), no AP. Order 2+ first: a 1 kills it and
  // the next die faces the 5+.
  const r = run([{ weapon: gun({ A: '2' }), mods: E.DEFAULT_MODS, qty: 1 }], [group('good', 1, 1, '2+'), group('bad', 1, 1, '5+')], { order: ['good', 'bad'] })
  let kills = 0
  for (let a = 0; a <= 6; a++) for (let b = 0; b <= 6; b++) {
    // 0 = the attack did not wound (1/6).
    const dice = [a, b].filter(x => x > 0).sort((x, y) => x - y)
    let alive = [2, 5], dead = 0
    for (const d of dice) if (alive.length && d < alive[0]) { alive = alive.slice(1); dead++ }
    kills += dead * (a ? 5 / 36 : 1 / 6) * (b ? 5 / 36 : 1 / 6)
  }
  near(r.expectedKills, kills)
})

test('soaking models go first and the character dies last', () => {
  const weapons = [{ weapon: gun({ A: '8' }), mods: E.DEFAULT_MODS, qty: 1 }]
  const r = run(weapons, [group('grunt', 5, 1, '6+'), group('soak', 2, 3, '3+'), group('hero', 1, 4, '3+', { character: true, bodyguard: false })])
  assert.deepEqual(r.order, ['soak', 'grunt', 'hero'])
  const forced = run(weapons, [group('grunt', 5, 1, '6+'), group('soak', 2, 3, '3+'), group('hero', 1, 4, '3+', { character: true, bodyguard: false })], { order: ['grunt', 'soak', 'hero'] })
  assert.ok(r.expectedKills < forced.expectedKills)
  assert.ok(r.groups[2].expectedKills < 1e-9)
})

test('Precision sends the attacks to the character, and the toughness is the bodyguard\'s', () => {
  const groups = [group('grunt', 5, 1, '7+', { T: 4 }), group('hero', 1, 3, '7+', { character: true, bodyguard: false, T: 9 })]
  const w = gun({ A: '3', S: 5, isPrecision: true })
  // S5 against the bodyguard's T4 wounds on 3+, not on the hero's T9.
  near(run([{ weapon: w, mods: E.DEFAULT_MODS, qty: 1 }], groups).expectedDamage, 2)
  const p = run([{ weapon: w, mods: E.DEFAULT_MODS, qty: 1, precision: true }], groups)
  near(p.groups[1].pWiped, (2 / 3) ** 3)
  near(p.groups[0].expectedKills, 0)
})

test('Precision moves on to the next Character once one is dead', () => {
  const hero = id => group(id, 1, 1, '7+', { character: true, bodyguard: false })
  const shot = { weapon: gun({ S: 20, isPrecision: true }), mods: E.DEFAULT_MODS, qty: 1, precision: true }
  const r = run([shot, { ...shot }], [group('grunt', 1, 1, '7+'), hero('a'), hero('b')])
  near(r.groups[0].expectedKills, 0)
  near(r.groups[1].expectedKills + r.groups[2].expectedKills, 2 * 5 / 6)
})

test('a protected squad leader goes after the rank and file', () => {
  const groups = [group('boy', 3, 1, '7+'), group('nob', 1, 3, '7+', { boss: true, last: true })]
  const r = run([{ weapon: gun({ A: '6' }), mods: E.DEFAULT_MODS, qty: 1 }], groups)
  assert.deepEqual(r.order, ['boy', 'nob'])
  const free = run([{ weapon: gun({ A: '6' }), mods: E.DEFAULT_MODS, qty: 1 }], [groups[0], { ...groups[1], last: false }])
  assert.ok(free.expectedKills < r.expectedKills && free.groups[1].pWiped > r.groups[1].pWiped)
})

test('mortal wounds go to non-characters first, one model per critical', () => {
  const groups = [group('grunt', 2, 1, '2+'), group('hero', 1, 6, '2+', { character: true, bodyguard: false })]
  const r = run([{ weapon: gun({ A: '2', D: '3', isDevastatingWounds: true }), mods: E.DEFAULT_MODS, qty: 1 }], groups, { modsFor: () => mods({ woundCritThreshold: 2 }) })
  near(r.groups[1].expectedKills, 0)
  near(r.groups[0].expectedKills, 2 * 5 / 6)
})
