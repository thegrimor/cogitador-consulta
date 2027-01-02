// A list in the shape Yellowscribe's `POST /getArmyCode` expects (Tabletop Simulator importer).
// The format is undocumented: it mirrors what their own parser produces and what the TTS mod reads
// (github.com/ThePants999/Yellowscribe). Tested by `npm run ys-test`.
//
// Everything here ends up inside Lua code on the table, and a list can arrive in someone else's QR,
// so every string goes through one of the cleaners below. The server repeats it
// (server/src/lib/yellowscribeArmy.js): keep both in step.
import { INV_RANGED_ONLY_NOTE } from '@/core/constants/invulnerable'
import type { Datasheet, DetachmentAbility, Enhancement, ModelProfile, RosterEntry, RosterList, WargearCost, Weapon, WeaponGrant } from '@/types'
import {
  attachmentKind, getRuleSelection, resolveWarlord, resolveWeaponQuantities, squadBossRole, weaponKeyResolver,
} from '@/core/utils/roster'
import { resolveRoleCounts } from '@/core/utils/weaponOptions'
import { resolveCarriedLoadout } from '@/core/utils/rosterView'

export interface YsAbility { name: string; desc: string }
export interface YsProfile {
  name: string; m: string; t: string; sv: string; w: string; ld: string; oc: string; insv: string
}
export interface YsWeapon {
  name: string; type: string; range: string; a: string; bsws: string; s: string; ap: string; d: string
  abilities: string; shortAbilities: string; number: number
}
export interface YsModel { name: string; profileID?: string; number: number; abilities: string[]; weapons: { name: string; number: number }[] }
export interface YsUnit {
  uuid: string
  name: string
  factionKeywords: string[]
  keywords: string[]
  rules: string[]
  isSingleModel: boolean
  abilities: Record<string, YsAbility>
  modelProfiles: Record<string, YsProfile>
  weapons: Record<string, YsWeapon>
  models: { models: Record<string, YsModel>; totalNumberOfModels: number }
}
export interface YsArmy { edition: '11e'; order: string[]; units: Record<string, YsUnit> }

// ── Cleaners ────────────────────────────────────────────────────────────────
// Single characters are removed or replaced, never sequences: deleting "]=]" can leave a new one.

/** For any text: no control characters (newlines survive), no "$", no square brackets. */
function base(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029$]/g, '').replace(/\[/g, '(').replace(/\]/g, ')')
}

/** For text the mod puts between quotes without escaping it, or into XML. */
export function cleanName(s: string): string {
  return base(s).replace(/\n/g, ' ').replace(/\\/g, '').replace(/"/g, '″').replace(/&/g, 'and').replace(/[<>]/g, '').trim()
}

/** Keeps the inch mark: `m` is escaped by the mod and `range` goes inside a Lua long string. */
function cleanStat(s: string): string {
  return base(s).replace(/[\n\\<>&]/g, '').trim()
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—' }

export function cleanDescription(html: string): string {
  const text = html
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/table|\/ul)\b[^>]*>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
  return base(text).replace(/&/g, 'and').replace(/[ \u00a0]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim()
}

// ── Profiles ────────────────────────────────────────────────────────────────

const normalize = (s: string) => s.toLowerCase().replace(/[‑–—-]/g, ' ').split(/[^a-z0-9]+/).filter(Boolean)
  .map(w => w.replace(/wolves$/, 'wolf').replace(/men$/, 'man').replace(/ies$/, 'y').replace(/[sz]$/, ''))
  .join(' ')

/** The stat line of one composition role. The mod matches a model to its profile by exact name. */
export function profileForRole(datasheet: Datasheet, role: string): { profile: ModelProfile; guessed: boolean } {
  const profiles = datasheet.models
  if (profiles.length === 1) return { profile: profiles[0], guessed: false }
  // Role names can carry markup and a " – EPIC HERO" tail; one stat line can serve several roles.
  const wanted = normalize(role.replace(/<[^>]*>/g, '').split(' – ')[0])
  const named = profiles.map(p => ({ p, parts: p.name.split(/[/,&]|\band\b/i).map(normalize).filter(Boolean) }))
  const exact = named.find(x => x.parts.includes(wanted))
  if (exact) return { profile: exact.p, guessed: false }
  const partial = named
    .flatMap(x => x.parts.filter(part => ` ${wanted} `.includes(` ${part} `)).map(part => ({ p: x.p, part })))
    .sort((a, b) => b.part.length - a.part.length)[0]
  if (partial) return { profile: partial.p, guessed: false }
  const other = named.find(x => x.parts.includes('other model'))
  if (other) return { profile: other.p, guessed: false }
  return { profile: profiles[0], guessed: true }
}

const plus = (v: string) => (/^\d+$/.test(v) ? `${v}+` : v)
function invulnerable(v: string): string {
  const n = /^\s*(\d)/.exec(v)
  return n ? `${n[1]}+` : '-'
}

// ── Loadout per model ───────────────────────────────────────────────────────

interface Model { role: string; weapons: Map<string, number>; changes: number }

const sumOf = (models: Model[], key: string) => models.reduce((s, m) => s + (m.weapons.get(key) ?? 0), 0)
const bump = (m: Model, key: string, n: number) => {
  const next = (m.weapons.get(key) ?? 0) + n
  if (next > 0) m.weapons.set(key, next)
  else m.weapons.delete(key)
}

/** Who carries what. The app only stores totals, so this starts from each role's base wargear and
 * applies every picked option to one model at a time; whatever still differs from the app's totals
 * (paid wargear, rules it can't follow) is spread afterwards. */
export function distributeLoadout(
  datasheet: Datasheet, entry: RosterEntry, wargearCosts: WargearCost[],
): { models: Model[]; extras: { name: string; qty: number }[]; exact: boolean } {
  const key = weaponKeyResolver(datasheet)
  const slots = datasheet.unitSlots
  const roleCounts = resolveRoleCounts(slots, entry.modelCount)
  const roles = slots.length > 0
    ? slots.flatMap(s => Array<string>(roleCounts[s.role] ?? 0).fill(s.role))
    : Array<string>(entry.modelCount).fill(datasheet.name)
  const models: Model[] = (roles.length > 0 ? roles : [datasheet.name]).map(role => ({ role, weapons: new Map(), changes: 0 }))

  if (datasheet.defaultWeaponGroups.length > 0) {
    // A group with no role is for the named individuals, i.e. the models no other group covers.
    const covered = new Set(datasheet.defaultWeaponGroups.map(g => g.role))
    const unnamed = models.filter(m => !covered.has(m.role))
    let next = 0
    for (const group of datasheet.defaultWeaponGroups) {
      const targets = group.role !== undefined
        ? models.filter(m => m.role === group.role)
        : unnamed.slice(next, (next += group.fixedCount ?? 0))
      for (const m of targets) for (const w of group.weapons) bump(m, key(w.name), w.count)
    }
  } else {
    for (const m of models) for (const w of datasheet.defaultWeaponNames) bump(m, key(w.name), w.count)
  }

  const boss = squadBossRole(slots)
  // Fewest changes first; the squad's boss only when nobody else will do.
  const best = (list: Model[], weight: (m: Model) => number = () => 0) =>
    [...list].sort((a, b) => weight(a) - weight(b) || a.changes - b.changes
      || Number(a.role === boss) - Number(b.role === boss))[0]

  for (const rule of datasheet.weaponOptionRules) {
    if (rule.scope === 'unparsed' || rule.choices.length === 0) continue
    getRuleSelection(entry, rule).forEach((qty, i) => {
      for (let pick = 0; pick < qty; pick++) {
        const byRole = rule.roleName ? models.filter(m => m.role === rule.roleName) : models
        const candidates = byRole.length > 0 ? byRole : models
        const from = rule.kind === 'replace' ? rule.fromWeapons.map(w => key(w)) : []
        const holders = candidates.filter(m => from.every((k, wi) => (m.weapons.get(k) ?? 0) >= (rule.fromQty?.[wi] ?? 1)))
        const target = best(holders.length > 0 ? holders : candidates)
        from.forEach((k, wi) => bump(target, k, -(rule.fromQty?.[wi] ?? 1)))
        rule.choices[i].forEach((w, wi) => bump(target, key(w), rule.choiceQty?.[i]?.[wi] ?? 1))
        target.changes++
      }
    })
  }

  const expected = resolveWeaponQuantities(datasheet, entry)
  const keys = () => new Set([...models.flatMap(m => [...m.weapons.keys()]), ...expected.keys()])
  const exact = [...keys()].every(k => sumOf(models, k) === (expected.get(k) ?? 0))

  const carried = resolveCarriedLoadout(datasheet, entry, wargearCosts)
  for (const k of new Set([...keys(), ...carried.quantities.keys()])) {
    let diff = (carried.quantities.get(k) ?? 0) - sumOf(models, k)
    for (; diff > 0; diff--) bump(best(models, m => m.weapons.get(k) ?? 0), k, 1)
    for (; diff < 0; diff++) bump(best(models.filter(m => m.weapons.has(k)), m => -(m.weapons.get(k) ?? 0)), k, -1)
  }

  return { models, extras: carried.extras, exact }
}

// ── Units ───────────────────────────────────────────────────────────────────

function hexId(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
}

function unique<T>(record: Record<string, T>, name: string): string {
  if (!Object.hasOwn(record, name)) return name
  let n = 2
  while (Object.hasOwn(record, `${name} ${n}`)) n++
  return `${name} ${n}`
}

/** The weapon abilities the list's detachments give this datasheet at all times. */
function grantsFor(datasheet: Datasheet, grants: WeaponGrant[]): WeaponGrant[] {
  const own = new Set([...datasheet.keywords, ...datasheet.factionKeywords].map(k => k.toLowerCase()))
  return grants.filter(g => g.anyKeywords.some(k => own.has(k))
    && (g.allKeywords ?? []).every(k => own.has(k))
    && !(g.excludeKeywords ?? []).some(k => own.has(k)))
}

/** "Sustained Hits 2" and "Sustained Hits 1" are the same ability. */
const abilityBase = (s: string) => s.toLowerCase().replace(/\s+(\d+|d\d+(\+\d+)?)$/, '')

function weaponKeywords(w: Weapon, grants: WeaponGrant[]): string {
  const list = w.description.split(',').map(s => cleanName(s).replace(/(^|\s)\p{L}/gu, c => c.toUpperCase())).filter(Boolean)
  const type = w.type.toLowerCase() === 'melee' ? 'melee' : 'ranged'
  for (const ability of grants.filter(g => g.weapons === 'all' || g.weapons === type).flatMap(g => g.abilities)) {
    if (!list.some(own => abilityBase(own) === abilityBase(ability))) list.push(ability)
  }
  return list.join(', ') || '-'
}

function buildUnit(
  entry: RosterEntry, datasheet: Datasheet, wargearCosts: WargearCost[], extraAbilities: YsAbility[],
  grants: WeaponGrant[],
): { unit: YsUnit; warnings: string[] } {
  const warnings: string[] = []
  const name = cleanName(entry.customName || datasheet.name) || 'Unidad'
  const { models, extras, exact } = distributeLoadout(datasheet, entry, wargearCosts)
  if (models.length !== entry.modelCount) warnings.push(`${name}: se envían ${models.length} miniaturas, revisa el tamaño.`)
  if (!exact) warnings.push(`${name}: revisa qué miniatura lleva cada arma.`)

  // Abilities. Core and Faction ones are listed by name, like Yellowscribe's own parser does.
  const abilities: Record<string, YsAbility> = {}
  const add = (abilityName: string, desc: string) => {
    const k = unique(abilities, cleanName(abilityName) || 'Regla')
    abilities[k] = { name: k, desc: cleanDescription(desc) }
  }
  // A few datasheets carry "Damaged" as a Core ability instead of `damagedDescription`.
  const damagedAbility = datasheet.abilities.find(a => a.type === 'Core' && a.name === 'Damaged')
  for (const type of ['Core', 'Faction'] as const) {
    const names = datasheet.abilities.filter(a => a.type === type && a !== damagedAbility).map(a => a.name)
    if (names.length > 0) add(type, names.join(', '))
  }
  // Some abilities have no type at all: they are the datasheet's own.
  for (const a of datasheet.abilities) if (a.type !== 'Core' && a.type !== 'Faction') add(a.name, a.description)
  const damaged = cleanDescription(datasheet.damagedDescription || damagedAbility?.description || '')
  const range = /(\d+)\s*[-‐-―]\s*(\d+)/.exec(damaged)
  const upTo = range?.[2] ?? /(\d+) or fewer wounds/i.exec(damaged)?.[1]
  if (upTo) {
    const tag = `Damaged: ${range?.[1] ?? 1}-${upTo}`
    add(tag, damaged)
    // The mod only looks for the range inside "Core" once it has one, and stops there.
    if (abilities.Core) abilities.Core.desc += `, ${tag}`
  } else if (damaged) add('Damaged', damaged)
  for (const a of extraAbilities) add(a.name, a.desc)
  // The data card prints the save as "5+*"; this is what the asterisk means.
  if (datasheet.models.some(m => m.invSv && m.invSvRangedOnly)) add('Invulnerable*', INV_RANGED_ONLY_NOTE)
  if (extras.length > 0) add('Equipo', extras.map(e => `${e.qty}x ${e.name}`).join(', '))

  // Weapons: every profile of every weapon someone carries, under one unambiguous name each.
  const key = weaponKeyResolver(datasheet)
  const used = new Set(models.flatMap(m => [...m.weapons.keys()]))
  const profiles = datasheet.weapons.filter(w => used.has(key(w.name)))
  const weapons: Record<string, YsWeapon> = {}
  const namesByKey = new Map<string, string[]>()
  for (const w of profiles) {
    const clean = cleanName(w.name)
    const clash = profiles.some(o => o !== w && cleanName(o.name) === clean && o.type !== w.type)
    const n = unique(weapons, clash ? `${clean} (${w.type.toLowerCase() === 'melee' ? 'melee' : 'ranged'})` : clean)
    const keywords = weaponKeywords(w, grants)
    const melee = w.type.toLowerCase() === 'melee'
    const a = cleanName(w.A)
    const bsws = cleanName(plus(w.bsWs))
    weapons[n] = {
      name: n,
      // Older copies of the mod don't know "11e": on the figure they write only range and type
      // (just "Melee" if the range is exactly that), then S, AP and D. Like New Recruit, A and
      // WS/BS travel in `type` and melee is lowercase. Those copies also crash without a type.
      type: `A:${a} ${melee ? 'WS' : 'BS'}:${bsws}`,
      range: melee ? 'melee' : cleanStat(/^\d+$/.test(w.range) ? `${w.range}"` : w.range),
      a, bsws, s: String(w.S), ap: String(w.AP), d: cleanName(w.D),
      abilities: keywords, shortAbilities: keywords, number: 1,
    }
    const k = key(w.name)
    namesByKey.set(k, [...(namesByKey.get(k) ?? []), n])
  }

  // Models: one card per distinct loadout.
  const modelProfiles: Record<string, YsProfile> = {}
  const cards = new Map<string, YsModel>()
  for (const m of models) {
    const { profile, guessed } = profileForRole(datasheet, m.role)
    if (guessed) warnings.push(`${name}: perfil de ${cleanName(m.role.replace(/<[^>]*>/g, ''))} sin confirmar.`)
    const profileName = cleanName(profile.name || datasheet.name)
    modelProfiles[profileName] = {
      name: profileName,
      m: cleanStat(profile.M), t: cleanName(String(profile.T)), sv: cleanName(profile.Sv), w: cleanName(String(profile.W)),
      ld: cleanName(profile.Ld), oc: cleanName(String(profile.OC)), insv: invulnerable(profile.invSv ?? '') + (profile.invSv && profile.invSvRangedOnly ? '*' : ''),
    }
    const carried = [...m.weapons]
      .flatMap(([k, n]) => (namesByKey.get(k) ?? []).map(weapon => ({ name: weapon, number: n })))
      .sort((a, b) => a.name.localeCompare(b.name))
    const signature = JSON.stringify([profileName, carried])
    const card = cards.get(signature)
    if (card) {
      card.number++
      continue
    }
    const next: YsModel = { name: profileName, number: 1, abilities: Object.keys(abilities), weapons: carried }
    if (datasheet.tabletopNameWithWeapon) {
      // Like New Recruit: "… w/ claws", with the stat line named apart in `profileID`.
      const melee = carried.find(c => weapons[c.name].range === 'melee')?.name.split(' ').at(-1)?.toLowerCase()
      if (melee) next.name = cleanName(`${profileName} w/ ${melee}`)
      next.profileID = profileName
    }
    cards.set(signature, next)
  }

  return {
    warnings: [...new Set(warnings)],
    unit: {
      uuid: hexId(4),
      name,
      factionKeywords: datasheet.factionKeywords.map(cleanName),
      keywords: datasheet.keywords.map(cleanName),
      rules: [],
      isSingleModel: models.length === 1,
      abilities,
      modelProfiles,
      weapons,
      models: {
        models: Object.fromEntries([...cards.values()].map(c => [hexId(8), c])),
        totalNumberOfModels: models.length,
      },
    },
  }
}

export interface YsBuildData {
  datasheets: Datasheet[]
  enhancements: Enhancement[]
  detachmentAbilities: DetachmentAbility[]
  wargearCostMap: Record<string, WargearCost[]>
}

export function buildYellowscribeArmy(
  roster: RosterList, { datasheets, enhancements, detachmentAbilities, wargearCostMap }: YsBuildData,
): { army: YsArmy; warnings: string[] } {
  const byId = new Map(datasheets.map(d => [d.id, d]))
  const { warlordId } = resolveWarlord(roster.entries, byId, roster.factionId)
  const nameOf = (e: RosterEntry) => e.customName || byId.get(e.datasheetId)?.name || e.datasheetId
  const army: YsArmy = { edition: '11e', order: [], units: {} }
  const warnings: string[] = []
  const grants = detachmentAbilities
    .filter(a => roster.detachmentIds.includes(a.detachmentId))
    .flatMap(a => a.weaponGrants ?? [])

  for (const entry of roster.entries) {
    const datasheet = byId.get(entry.datasheetId)
    if (!datasheet || datasheet.models.length === 0) {
      warnings.push(`${cleanName(nameOf(entry))}: no hay ficha, no se envía.`)
      continue
    }
    const extra: YsAbility[] = []
    if (entry.id === warlordId) extra.push({ name: 'Warlord', desc: 'Señor de la guerra del ejército.' })
    const enhancement = enhancements.find(e => e.id === entry.enhancementId)
    if (enhancement) extra.push({ name: enhancement.name, desc: enhancement.description })
    const target = roster.entries.find(e => e.id === entry.attachedToEntryId)
    if (target) {
      const role = attachmentKind(datasheet) === 'support' ? 'Apoyo' : 'Líder'
      extra.push({ name: 'Unidad adjunta', desc: `${role} de ${nameOf(target)}.` })
    }
    const built = buildUnit(entry, datasheet, wargearCostMap[datasheet.id] ?? [], extra, grantsFor(datasheet, grants))
    army.units[built.unit.uuid] = built.unit
    army.order.push(built.unit.uuid)
    warnings.push(...built.warnings)
  }

  return { army, warnings }
}
