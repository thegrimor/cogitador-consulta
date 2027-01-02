import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { loadEngine, weapon, model } from './engine.mjs'

const E = await loadEngine()
const A = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/allocation.ts')
const V = await E.vite.ssrLoadModule('/src/features/mathhammer/utils/matchup.ts')
after(async () => { await E.vite.close() })
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)
const mods = o => ({ ...E.DEFAULT_MODS, ...o })

// BS 4+, S4 against T4 Sv 3+: hit 1/2, wound 1/2, save failed 1/3.
const gun = (o = {}) => weapon({ bsWs: '4', ...o })
const foe = model({ W: 1 })
const damage = (m, w = gun()) => E.damageDistribution([{ weapon: w, mods: mods(m), qty: 1 }], foe, 10).expectedDamage
const allocated = (m, w = gun()) => A.allocationDistribution({
  weapons: [{ weapon: w, mods: mods(m), qty: 1 }], modsFor: () => mods(m),
  groups: [{ id: 'x', label: 'x', count: 10, W: 1, Sv: '3+', invSv: '', T: 4, character: false, bodyguard: true }],
}).expectedDamage

const cases = [
  ['a failed hit turned into a 6', { sixOneHit: true }, 1 / 6],
  ['a failed wound turned into a 6', { sixOneWound: true }, 1 / 6],
  ['better AP on Critical Wounds', { critWoundApMod: 1 }, (1 / 6 * 1 / 2 + 1 / 3 * 1 / 3) / 2],
  ['an AP value on Critical Wounds', { critWoundAp: -3 }, (1 / 6 * 5 / 6 + 1 / 3 * 1 / 3) / 2],
  ['one mortal wound per successful wound', { mortalPerWound: true }, 1 / 12 + 1 / 4],
  ['wound rolls of 1 and 2 re-rolled', { rerollWoundsOf1And2: true }, 1 / 2 * (1 / 2 + 1 / 3 * 1 / 2) / 3],
  ['a Hit roll face that fails', { hitFailFace: 6 }, 1 / 3 * 1 / 2 / 3],
  ['Attacks set to a value', { attacksSet: 3 }, 3 / 12],
  ['Ballistic Skill set to a value', { bsWsSet: 2 }, 5 / 6 / 2 / 3],
]
for (const [name, m, expected] of cases) {
  test(name, () => {
    near(damage(m), expected)
    near(allocated(m), expected)
  })
}

test('hit rolls of 1-3 fail even with a better Ballistic Skill', () => {
  near(damage({ hitFailUpTo: 3 }, gun({ bsWs: '2' })), 1 / 12)
})

test('the Attacks roll is re-rolled when below average, Damage set or turned into a 6', () => {
  near(E.weaponAttack(gun({ A: 'D6' }), foe, mods({ rerollAttacks: true })).avgAttacks, 4.25)
  near(E.damageDistribution([{ weapon: gun(), mods: mods({ damageSet: 4 }), qty: 1 }], model({ W: 10 }), 1).expectedDamage, 4 / 12)
  const six = E.damageDistribution([{ weapon: gun({ D: 'D6' }), mods: mods({ sixOneDamage: true }), qty: 1 }], model({ W: 10 }), 1)
  // Below average (1-3) becomes 6.
  near(six.expectedDamage, (3 * 6 + 4 + 5 + 6) / 6 / 12)
})

test('a once-only ability goes to one copy, on both damage paths', () => {
  const shots = [{ weapon: gun(), count: 5, fromCharacter: false }]
  const volley = V.volleyGroups(shots, mods({ sixOneHit: true }), mods(), false)
  assert.deepEqual(volley.map(g => [g.qty, g.mods.sixOneHit]), [[1, true], [4, false]])
  near(E.damageDistribution(volley, foe, 10).expectedDamage, 1 / 6 + 4 / 12)
  const groups = [{ id: 'x', label: 'x', count: 10, W: 1, Sv: '3+', invSv: '', T: 4, character: false, bodyguard: true,
    unit: mods({ sixOneHit: true }), leader: mods() }]
  const { mods: table, ...rest } = V.allocationRequest(shots, volley, { groups, defenderKeywords: [], overwatch: false, precision: false, order: null })
  near(A.allocationDistribution({ ...rest, modsFor: (w, g) => table[w][g] }).expectedDamage, 1 / 6 + 4 / 12)
})
