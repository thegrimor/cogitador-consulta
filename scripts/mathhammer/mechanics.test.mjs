import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { loadEngine, weapon, model, maxZ } from './engine.mjs'
import { simulate } from './sim.mjs'

const E = await loadEngine()
after(async () => { await E.vite.close() })

const mods = over => ({ ...E.DEFAULT_MODS, ...over })
// Every attack hits (Torrent) and wounds on 2+, against no save: the numbers are easy to do by hand.
const gun = over => weapon({ A: '1', S: 20, AP: -6, D: '1', isTorrent: true, ...over })
const target = over => model({ T: 4, Sv: '6+', invSv: '', W: 10, ...over })
const P = 5 / 6
const mean = (w, m, def = target()) => E.calculateDamage(w, def, m).expectedTotalDamage
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`)
const dist = (groups, def = target(), models = 1) => E.damageDistribution(groups, def, models)
const group = (w, m, qty = 1) => ({ weapon: w, mods: m, qty })

test('psychic Feel No Pain only works against Psychic weapons', () => {
  const m = mods({ feelNoPainPsychicThreshold: 4 })
  near(mean(gun(), m), P)
  near(mean(gun({ isPsychic: true }), m), P / 2)
  near(mean(gun({ isPsychic: true }), mods({ feelNoPainPsychicThreshold: 4, feelNoPainThreshold: 6 })), P / 2)
})

test('damage-1 Feel No Pain goes by the printed Damage', () => {
  const m = mods({ feelNoPainDamage1Threshold: 4 })
  near(mean(gun(), m), P / 2)
  near(mean(gun({ D: '2' }), m), 2 * P)
  near(mean(gun({ D: '2' }), mods({ feelNoPainDamage1Threshold: 4, halveDamage: true })), P)
  near(dist([group(gun(), m)]).expectedDamage, P / 2)
})

test('halving rounds up and comes before additions', () => {
  const half = mods({ halveDamage: true })
  for (const [d, out] of [['6', 3], ['2', 1], ['3', 2], ['1', 1]]) near(mean(gun({ D: d }), half), out * P)
  near(mean(gun({ D: '6' }), mods({ halveDamage: true, damageMod: 2 })), 5 * P)
  near(mean(gun({ D: 'D6' }), half), 2 * P)
})

test('Damage changed to 1, and a set Save only when better', () => {
  near(mean(gun({ D: '6' }), mods({ setDamage: 1 })), P)
  const w = gun({ AP: 0 })
  near(mean(w, mods({ setSave: 3 })), P / 3)
  near(mean(w, mods({ setSave: 3 }), target({ Sv: '2+' })), mean(w, mods(), target({ Sv: '2+' })))
})

test('ignoring Damage penalties drops halving, set Damage and the zeroed attack', () => {
  const merged = E.mergeMods(E.DEFAULT_MODS, mods({ ignoreDamagePenalties: true }),
    mods({ halveDamage: true, setDamage: 1, zeroOneDamage: 'highestAny' }))
  assert.deepEqual([merged.halveDamage, merged.setDamage, merged.zeroOneDamage], [false, null, null])
})

test('one attack is zeroed once, on the hardest-hitting weapon', () => {
  const m = mods({ zeroOneDamage: 'highestSave' })
  // The big shot comes second: the small ones are not worth it.
  const groups = [group(gun(), m, 3), group(gun({ D: '4' }), m)]
  near(dist(groups).expectedDamage, 3 * P)
  // Without it, the same volley.
  near(dist(groups.map(g => ({ ...g, mods: mods() }))).expectedDamage, 7 * P)
  // Two big shots: exactly one is lost when any fails its save.
  near(dist([group(gun({ D: '4' }), m, 2)]).expectedDamage, 4 * (2 * P - (1 - (1 - P) ** 2)))
})

test('a forced first failed save is spent on whatever comes first', () => {
  const m = mods({ zeroOneDamage: 'firstSave' })
  near(dist([group(gun(), m), group(gun({ D: '4' }), m)]).expectedDamage, P + 4 * P - (P * 1 + (1 - P) * P * 4))
})

test('mortal wounds have no save: only an allocation rule zeroes them', () => {
  const w = gun({ D: '3', isDevastatingWounds: true })
  const only = mode => dist([group(w, mods({ zeroOneDamage: mode, woundCritThreshold: 2, devastatingWoundsBonus: true }))]).expectedDamage
  near(only('highestSave'), 3 * P)
  near(only('firstSave'), 3 * P)
  near(only('highestAny'), 0)
})

test('a -1 Attacks penalty never leaves a weapon without attacks', () => {
  near(mean(gun(), mods({ attacksMod: -1 })), P)
  const blast = gun({ isBlast: true, blastValue: 1 })
  near(E.calculateDamage(blast, target(), mods({ attacksMod: -1 }), [], 10).avgAttacks, 3)
})

test('a penalty on the attacker is its own source', () => {
  const merged = E.mergeMods(E.DEFAULT_MODS, mods({ hitMod: 1, ignoreHitPenalties: true }), mods(), mods({ hitMod: -1 }))
  assert.equal(merged.hitMod, 1)
  assert.equal(E.mergeMods(E.DEFAULT_MODS, mods(), mods(), mods({ hitMod: -1, attacksMod: -1 })).attacksMod, -1)
})

test('data: the new flags are consistent', () => {
  const dir = new URL('../../public/data/factions/', import.meta.url)
  const bad = []
  const walk = (o, where) => {
    if (Array.isArray(o)) return o.forEach(v => walk(v, where))
    if (!o || typeof o !== 'object') return
    const e = o.effect
    if (e?.onMarkedEnemy && (e.target || e.appliesToNearby)) bad.push(`${where} ${o.name}: onMarkedEnemy with target`)
    if (e?.characterAlone && e.target !== 'defender') bad.push(`${where} ${o.name}: characterAlone not defensive`)
    const f = e?.effects ?? {}
    for (const k of ['saveModDamage1', 'halveDamage', 'setDamage', 'setSave', 'zeroOneDamage', 'feelNoPainPsychicThreshold', 'feelNoPainDamage1Threshold']) {
      if (f[k] != null && e.target !== 'defender') bad.push(`${where} ${o.name}: ${k} without target defender`)
    }
    if (f.zeroOneDamage && !['firstSave', 'highestSave', 'highestAny'].includes(f.zeroOneDamage)) bad.push(`${where} ${o.name}: mode`)
    Object.values(o).forEach(v => walk(v, where))
  }
  for (const f of readdirSync(dir)) walk(JSON.parse(readFileSync(new URL(f, dir))), f)
  assert.deepEqual(bad, [])
})

test('a save bonus against Damage 1, and a Wound penalty on Psychic attacks only', () => {
  const w = gun({ AP: -1 }), def = target({ Sv: '3+' })
  near(mean(w, mods({ saveModDamage1: 1 }), def), mean(w, mods(), def) * (2 / 3))
  near(mean(gun({ D: '2', AP: -1 }), mods({ saveModDamage1: 1 }), def), mean(gun({ D: '2', AP: -1 }), mods(), def))
  const syphon = mods({ psychicWoundMod: -1 })
  near(mean(gun(), syphon), mean(gun(), mods()))
  near(mean(gun({ isPsychic: true }), syphon), mean(gun(), mods()) * (4 / 5))
  assert.equal(E.mergeMods(E.DEFAULT_MODS, mods({ ignoreWoundPenalties: true }), mods(), syphon).psychicWoundMod, 0)
})

// The same mechanics with real dice everywhere, against the simulator.
const DICE = [
  ['psychic and damage-1 FNP', { feelNoPainPsychicThreshold: 4, feelNoPainDamage1Threshold: 5, feelNoPainThreshold: 6 }, { isPsychic: true, D: '1' }],
  ['halved D6+1', { halveDamage: true, damageMod: 1 }, { D: 'D6+1' }],
  ['Damage set to 1', { setDamage: 1 }, { D: 'D6' }],
  ['Save set to 3+', { setSave: 3 }, { D: '2', AP: -1 }],
  ['first save zeroed', { zeroOneDamage: 'firstSave' }, { D: 'D3' }],
  ['hardest save zeroed', { zeroOneDamage: 'highestSave' }, { D: 'D6' }],
  ['hardest wound zeroed, mortals too', { zeroOneDamage: 'highestAny', rerollOneDamage: true }, { D: 'D6', isDevastatingWounds: true }],
  ['save bonus against Damage 1', { saveModDamage1: 1 }, { D: '2' }],
  ['Psychic Wound penalty', { psychicWoundMod: -1 }, { isPsychic: true, D: 'D3' }],
  ['fewer Attacks', { attacksMod: -1 }, { A: 'D3' }],
]
for (const [name, m, w] of DICE) {
  test(`against dice: ${name}`, () => {
    const groups = [
      group(weapon({ A: '3', S: 5, AP: -1, D: '1' }), mods(m), 4),
      group(weapon({ A: '2', S: 8, AP: -2, ...w }), mods(m), 3),
    ]
    const def = model({ T: 4, Sv: '4+', invSv: '', W: 3 })
    const exact = E.damageDistribution(groups, def, 5)
    const sim = simulate(groups, def, 5, { trials: 100000 })
    assert.ok(maxZ(exact.kills, sim.kills, 100000) < 4.5, `${exact.expectedKills} vs ${sim.expectedKills}`)
    assert.ok(maxZ(exact.damage, sim.damage, 100000) < 4.5, `${exact.expectedDamage} vs ${sim.expectedDamage}`)
  })
}

test('a Feel No Pain with its own effect is left to its toggle', () => {
  const sheet = abilities => ({ abilities })
  assert.equal(E.getInnateFeelNoPain(sheet([{ name: 'Feel No Pain 5+' }])), 5)
  assert.equal(E.getInnateFeelNoPain(sheet([{ name: 'Feel No Pain 5+', effect: { effects: {} } }])), null)
})
