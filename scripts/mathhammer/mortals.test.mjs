import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { loadEngine, weapon, model } from './engine.mjs'

const E = await loadEngine()
const M = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/mortals.ts')
const A = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/allocation.ts')
after(async () => { await E.vite.close() })
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)
const rule = (id, mortals) => ({ id, label: id, effects: {}, mortals })
const mean = pmf => pmf.reduce((s, [n, p]) => s + n * p, 0)
// Never wounds anything that saves: the volley is only there to carry the mortal wounds.
const blank = weapon({ A: '0' })

test('dice tables add up, and "to a maximum of" caps them', () => {
  const six = [rule('a', { rolls: 6, table: [[4, '1']] })]
  near(mean(M.mortalWounds(['a'], six, 1, 1)), 3)
  const stampede = [rule('b', { rolls: 1, table: [[2, '1'], [4, 'D3'], [6, 'D3+3']] })]
  near(mean(M.mortalWounds(['b'], stampede, 1, 1)), (2 * 1 + 2 * 2 + 1 * 5) / 6)
  const capped = [rule('c', { rolls: 'models', table: [[1, '3']], max: 6 })]
  near(mean(M.mortalWounds(['c'], capped, 10, 1)), 6)
  assert.equal(M.mortalWounds([], six, 1, 1), null)
})

test('mortal wounds spill from one model to the next and are stopped by Feel No Pain', () => {
  const groups = [{ weapon: blank, mods: E.DEFAULT_MODS, qty: 1 }]
  const dealt = E.damageDistribution(groups, model({ W: 2 }), 5, { mortals: [[5, 1]] })
  near(dealt.expectedDamage, 5)
  near(dealt.kills[2], 1)
  const saved = E.damageDistribution([{ weapon: blank, mods: { ...E.DEFAULT_MODS, feelNoPainMortalThreshold: 4 }, qty: 1 }],
    model({ W: 2 }), 5, { mortals: [[4, 1]] })
  near(saved.expectedDamage, 2)
})

test('mortal wounds give the same result on the allocation path', () => {
  const groups = [{ id: 'x', label: 'x', count: 3, W: 2, Sv: '3+', invSv: '', T: 4, character: false, bodyguard: true }]
  const weapons = [{ weapon: weapon({ A: '4' }), mods: E.DEFAULT_MODS, qty: 2 }]
  const mortals = M.mortalWounds(['a'], [rule('a', { rolls: 3, table: [[2, 'D3']] })], 1, 3)
  const single = E.damageDistribution(weapons, model({ W: 2 }), 3, { mortals })
  const mixed = A.allocationDistribution({ weapons, groups, modsFor: () => E.DEFAULT_MODS, mortals })
  single.damage.forEach((p, i) => near(p, mixed.damage[i], 1e-8))
})

test('a rule restricted to some weapons only changes those', () => {
  const mods = { ...E.DEFAULT_MODS, weaponRules: [{ weapons: { has: ['melta'] }, effects: { strengthMod: 2 } }, { weapons: { names: ['axe'], notNames: ['great'] }, effects: { attacksMod: 2 } }] }
  assert.equal(E.modsForWeapon(mods, weapon({ isMelta: true })).strengthMod, 2)
  assert.equal(E.modsForWeapon(mods, weapon()).strengthMod, 0)
  assert.equal(E.modsForWeapon(mods, weapon({ name: 'Power axe' })).attacksMod, 2)
  assert.equal(E.modsForWeapon(mods, weapon({ name: 'Great axe' })).attacksMod, 0)
})
