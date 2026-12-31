/**
 * Monte Carlo referee for the mathhammer engine. It rolls every die following the rules and
 * shares NO code with src/: keep it that way, or the tests stop meaning anything.
 * Player choices: failed rolls are re-rolled when a re-roll allows it, a single "re-roll one" goes
 * to the first eligible failure, a Damage re-roll is used when it raises the expected wounds lost.
 */

export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function parseDice(expr) {
  const s = String(expr).trim().toUpperCase()
  const m = s.match(/^(\d*)D(\d+)([+-]\d+)?$/)
  if (m) return { n: Number(m[1] || 1), f: Number(m[2]), b: Number(m[3] || 0) }
  const x = parseFloat(s)
  return { n: 0, f: 0, b: Number.isNaN(x) ? 1 : x }
}

function values(d) {
  let out = [[d.b, 1]]
  for (let i = 0; i < d.n; i++) {
    const next = new Map()
    for (const [v, p] of out) for (let f = 1; f <= d.f; f++) next.set(v + f, (next.get(v + f) || 0) + p / d.f)
    out = [...next]
  }
  return out
}

/** E[min(wounds lost, left)] when `dmg` points each get past Feel No Pain with probability q. */
function expectedLost(dmg, q, left) {
  if (q === 1) return Math.min(dmg, left)
  let p = (1 - q) ** dmg, sum = 0
  for (let k = 0; k <= dmg; k++) {
    sum += p * Math.min(k, left)
    p *= ((dmg - k) / (k + 1)) * (q / (1 - q))
  }
  return sum
}

const stat = s => {
  const m = String(s ?? '').trim().match(/^(\d+)\+?$/)
  return m ? Number(m[1]) : null
}

function woundNeed(s, t) {
  if (s >= 2 * t) return 2
  if (s > t) return 3
  if (s === t) return 4
  if (2 * s <= t) return 6
  return 5
}

const clampRoll = x => Math.min(6, Math.max(2, x))

/** Everything about a weapon against a target that is not a die. */
function profile(g, def, targetModels, keywords) {
  const w = g.weapon, m = g.mods
  const kw = keywords.map(k => k.toLowerCase())
  const met = c => !c || ((!c.anyOf?.length || c.anyOf.some(k => kw.includes(k))) && !(c.noneOf || []).some(k => kw.includes(k)))
  const melee = w.range.trim().toLowerCase() === 'melee'

  let bs = stat(w.bsWs)
  const auto = w.isTorrent || w.bsWs.trim() === '*'
  if (bs !== null) {
    let worsen = melee ? m.wsMod : m.bsMod
    // Cover and Stealth: the same -1 BS against ranged attacks, never twice; only cover can be
    // ignored. An "ignore BS modifiers" rule drops the penalty and keeps any bonus.
    const covered = !melee && (m.stealth || (m.benefitOfCover && !(w.isIgnoresCover || m.ignoresCover)))
    if (m.ignoreBsWsPenalties) worsen = Math.min(0, worsen)
    else if (covered) worsen += 1
    let die = m.ignoreHitPenalties ? Math.max(0, m.hitMod) : m.hitMod
    die = Math.max(-1, Math.min(1, die))
    bs = clampRoll(bs + worsen - die)
  }

  let wm = m.ignoreWoundPenalties ? Math.max(0, m.woundMod) : m.woundMod
  if (w.isPsychic && !m.ignoreWoundPenalties) wm += m.psychicWoundMod ?? 0
  wm = Math.max(-1, Math.min(1, wm))
  const need = clampRoll(woundNeed(w.S + m.strengthMod, def.T) - wm)
  const dev = (w.isDevastatingWounds && met(w.keywordConditions?.devastatingWounds)) || m.devastatingWoundsBonus
  let crit = m.woundCritThreshold
  if (dev) crit = Math.min(crit, 6)
  for (const a of w.antiEntries) if (kw.includes(a.keyword)) crit = Math.min(crit, a.threshold)
  if (crit <= 6) crit = Math.max(2, crit)

  const ap = Math.min(0, w.AP - m.apMod) + m.saveMod + (String(w.D).trim() === '1' ? m.saveModDamage1 ?? 0 : 0)
  let sv = stat(def.Sv)
  if (m.setSave != null && (sv === null || m.setSave < sv)) sv = m.setSave
  const invs = [def.invSv ? stat(def.invSv) : null, m.invulnerableSave ?? null].filter(x => x !== null)
  const inv = invs.length ? Math.min(...invs) : null
  const options = []
  if (sv !== null) options.push(sv - ap)
  if (inv !== null) options.push(inv)
  const save = options.length ? Math.max(2, Math.min(...options)) : 7

  const D = parseDice(w.D)
  const dealt = raw => {
    let d = (m.setDamage ?? (m.halveDamage ? Math.ceil(raw / 2) : raw)) + m.damageMod
    if (m.damageReduction > 0) d = Math.max(1, d - m.damageReduction)
    return Math.max(0, d)
  }
  const meanDealt = values(D).reduce((s, [v, p]) => s + p * dealt(v), 0)
  let fnp = m.feelNoPainThreshold ?? 7
  if (w.isPsychic) fnp = Math.min(fnp, m.feelNoPainPsychicThreshold ?? 7)
  if (String(w.D).trim() === '1') fnp = Math.min(fnp, m.feelNoPainDamage1Threshold ?? 7)
  const mortalFnp = Math.min(fnp, m.feelNoPainMortalThreshold ?? 7)
  const five = Math.floor(targetModels / 5)
  const cleave = Math.max(w.cleaveValue, m.cleaveBonus)
  return {
    A: parseDice(w.A), extra: g.extraAttacks ? parseDice(g.extraAttacks) : null,
    flat: (w.isBlast ? five * (w.blastValue || 1) : 0) + cleave * five,
    mod: m.attacksMod,
    least: m.attacksMod < 0 ? 1 : 0,
    auto, bs, overwatch: m.overwatchHit ? m.overwatchThreshold : 0,
    critHit: m.overwatchHit ? Math.max(m.critThreshold, m.overwatchThreshold) : m.critThreshold,
    lethal: (w.isLethalHits && met(w.keywordConditions?.lethalHits)) || m.lethalHitsBonus,
    sustained: Math.max(met(w.keywordConditions?.sustainedHits) ? w.sustainedHitsValue : 0, m.sustainedHitsBonus),
    need, crit, dev, twin: w.isTwinLinked || m.rerollAllWounds, save, D, dealt, meanDealt, fnp, mortalFnp, m,
  }
}

/**
 * groups: [{ weapon, mods, qty, extraAttacks }]. `lethal[i]` says whether group i takes the
 * auto-wound (default true). Returns the frequencies of wounds lost / models destroyed.
 * With `def.W` huge and one model this measures gross damage (nothing lost to overkill).
 */
export function simulate(groups, def, models, { keywords = [], targetModels = models, trials = 100000, seed = 1, lethal = [] } = {}) {
  const rnd = mulberry32(seed)
  const d = f => 1 + Math.floor(rnd() * f)
  const W = Math.max(1, Number(def.W) || 1)
  const roll = x => { let s = x.b; for (let i = 0; i < x.n; i++) s += d(x.f); return s }
  const profiles = groups.map(g => profile(g, def, targetModels, keywords))
  const finite = models * W <= 5000
  const damageHist = finite ? new Float64Array(models * W + 1) : null
  const killHist = new Float64Array(models + 1)
  let sum = 0, sum2 = 0, sumKills = 0
  const cache = profiles.map(() => new Map())

  for (let t = 0; t < trials; t++) {
    let dead = 0, current = 0, total = 0, zeroLeft = true
    for (let gi = 0; gi < groups.length; gi++) {
      const p = profiles[gi], qty = groups[gi].qty, m = p.m
      const takeLethal = lethal[gi] ?? true
      let normal = 0, mortal = 0
      // Without mortal wounds each copy keeps its own Damage re-roll (the pool is split per copy).
      const perCopy = m.rerollOneDamage && !p.dev
      const copyEnds = []
      let damageTokens = m.rerollOneDamage ? qty : 0

      for (let c = 0; c < qty; c++) {
        let oneHit = m.rerollOneHit, oneWound = m.rerollOneWound
        const n = Math.max(0, Math.max(p.least, roll(p.A) + (p.extra ? roll(p.extra) : 0) + p.mod) + p.flat)
        const save = () => { const r = d(6); if (r === 1 || r < p.save) normal++ }
        const ok = r => r !== 1 && (r >= p.crit || r >= p.need)
        const wound = () => {
          let r = d(6), again = false
          if (!ok(r)) {
            if (p.twin || (m.rerollWoundsOf1 && r === 1)) again = true
            else if (oneWound) { again = true; oneWound = false }
          }
          if (again) r = d(6)
          if (!ok(r)) return
          if (p.dev && r >= p.crit) mortal++
          else save()
        }
        const hits = r => r !== 1 && (p.overwatch ? r >= p.overwatch : r >= p.critHit || r >= p.bs)
        for (let a = 0; a < n; a++) {
          if (p.auto) { wound(); continue }
          if (p.bs === null) continue
          let r = d(6)
          if (!hits(r)) {
            let again = false
            if (!p.overwatch) {
              if (m.rerollAllHits || (m.rerollHitsOf1 && r === 1)) again = true
              else if (oneHit) { again = true; oneHit = false }
            }
            if (again) r = d(6)
          }
          if (!hits(r)) continue
          if (r >= p.critHit) {
            if (p.lethal && takeLethal) save()
            else wound()
            for (let s = 0; s < p.sustained; s++) wound()
          } else wound()
        }
        copyEnds.push(normal)
      }

      const worth = (dmg, q, left) => {
        const key = `${dmg} ${left} ${q}`
        let v = cache[gi].get(key)
        if (v === undefined) cache[gi].set(key, v = expectedLost(dmg, q, left))
        return v
      }
      // "Damage to 0" waits for a hit as hard as the hardest weapon still to come.
      const hardest = Math.max(...profiles.slice(gi).map(x => x.meanDealt))
      const resolve = (count, threshold, mortalWounds = false) => {
        const q = threshold <= 6 ? (threshold - 1) / 6 : 1
        for (let i = 0; i < count && dead < models; i++) {
          const left = W - current
          // Damage roll, with its own re-rolls; a die is never rolled a third time.
          let raw = p.D.b, fresh = true
          if (m.rerollAllDamage) {
            raw = roll(p.D)
            if (p.D.n && p.dealt(raw) < p.meanDealt) { raw = roll(p.D); fresh = false }
          } else {
            for (let k = 0; k < p.D.n; k++) {
              let x = d(p.D.f)
              if (m.rerollDamageOf1 && x === 1) { x = d(p.D.f); fresh = false }
              raw += x
            }
          }
          if (damageTokens > 0 && fresh && p.D.n) {
            const key = `avg ${left} ${q}`
            let avg = cache[gi].get(key)
            if (avg === undefined) cache[gi].set(key, avg = values(p.D).reduce((s, [v, pv]) => s + pv * expectedLost(p.dealt(v), q, left), 0))
            if (worth(p.dealt(raw), q, left) < avg - 1e-9) { damageTokens--; raw = roll(p.D) }
          }
          const dmg = p.dealt(raw)
          const zero = m.zeroOneDamage
          if (zero && zeroLeft && (!mortalWounds || zero === 'highestAny')
            && (zero === 'firstSave' || dmg >= hardest - 1e-9)) { zeroLeft = false; continue }
          let lost = 0
          if (threshold > 6) lost = Math.min(dmg, left)
          else for (let k = 0; k < dmg && lost < left; k++) if (d(6) < threshold) lost++
          current += lost
          total += lost
          if (current >= W) { dead++; current = 0 }
        }
      }
      if (perCopy) {
        let previous = 0
        for (const end of copyEnds) { damageTokens = 1; resolve(end - previous, p.fnp); previous = end }
      } else resolve(normal, p.fnp)
      resolve(mortal, p.mortalFnp, true)
    }
    if (damageHist) damageHist[total]++
    killHist[dead]++
    sum += total; sum2 += total * total; sumKills += dead
  }

  const freq = h => Array.from(h, x => x / trials)
  const expectedDamage = sum / trials
  return {
    trials,
    expectedDamage,
    standardError: Math.sqrt(Math.max(0, sum2 / trials - expectedDamage ** 2) / trials),
    expectedKills: sumKills / trials,
    damage: damageHist ? freq(damageHist) : null,
    kills: freq(killHist),
  }
}

/** simulate(), taking for each [LETHAL HITS] weapon whichever choice removes more wounds. */
export function simulateBest(groups, def, models, options = {}) {
  const lethal = groups.map(() => true)
  const kw = options.keywords || []
  groups.forEach((g, i) => {
    const p = profile(g, def, options.targetModels ?? models, kw)
    if (!p.lethal || !p.dev) return
    const pilot = { ...options, trials: 40000, seed: (options.seed ?? 1) + 7919 }
    const yes = simulate([g], def, models, pilot)
    const no = simulate([g], def, models, { ...pilot, lethal: [false] })
    lethal[i] = yes.expectedDamage >= no.expectedDamage
  })
  return { ...simulate(groups, def, models, { ...options, lethal }), lethal }
}
