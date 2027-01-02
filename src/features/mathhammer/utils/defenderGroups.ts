/**
 * The defending unit split into the groups damage is allocated to (core rules 05.03): one per
 * CHARACTER model and one per kind of other model, plus whoever carries wargear of their own.
 */
import type { Datasheet, ModelProfile } from '@/types'
import type { CombatModifiers, ModifierRule } from '../types'
import { parseUnitSlots } from '@/core/utils/weaponOptions'
import { getInnateFeelNoPain, mergeMods, resolveModifiers, DEFAULT_MODS } from './mathhammer'
import { reachesModels } from './unitKeywords'
import type { DefenderGroup } from './allocation'

export interface ModelLine {
  name: string
  model: ModelProfile
  count: number
  character: boolean
  boss?: boolean
}

const singularWord = (w: string) => w.replace(/men$/, 'man').replace(/ves$/, 'f').replace(/ies$/, 'y').replace(/[sz]$/, '')
/** A role or profile name, comparable: no keywords after a dash, no punctuation, singular. */
const singular = (s: string) => s.split(/\s+[–—]\s+/)[0].toLowerCase().replace(/[^a-zà-ÿ0-9]+/g, ' ').trim()
  .split(' ').filter(w => w !== 'model' && w !== 'models').map(singularWord).join(' ')

/** How many models of each profile line a unit of `total` models has, read from its composition. */
export function modelLines(sheet: Datasheet, total: number = sheet.modelCountMin || 1): ModelLine[] {
  const models = sheet.models
  if (!models.length) return []
  // Models with the Character keyword; some character sheets lack it, so a lone model of the
  // "Characters" role counts too. A squad listed under that role (Wardens of Ultramar) does not.
  const isCharacter = sheet.keywords.some(k => k.toLowerCase() === 'character')
    || (sheet.role === 'Characters' && sheet.modelCountMax === 1)
  const named = models.findIndex(m => singular(m.name) === singular(sheet.name))
  const characterLine = isCharacter ? Math.max(0, named) : -1
  if (models.length === 1) return [{ name: models[0].name || sheet.name, model: models[0], count: total as number, character: isCharacter }]

  const slots = parseUnitSlots(sheet.unitComposition)
  const counts: number[] = models.map(() => 0)
  const variable: number[] = []
  const used = new Set<number>()
  const take = (i: number, s: number) => {
    used.add(s)
    counts[i] += slots[s].min
    if (slots[s].max > slots[s].min) variable.push(i)
  }
  const roles = slots.map(slot => singular(slot.role))
  const names = models.map(m => m.name.split(/[/&]/).map(singular).filter(Boolean))
  // Exact names first, so "Howling Banshee" does not take the Exarch's place.
  for (const fits of [
    (role: string, part: string) => role === part,
    (role: string, part: string) => role.endsWith(` ${part}`) || part.endsWith(` ${role}`),
  ]) {
    names.forEach((parts, i) => parts.forEach(part => {
      const found = roles.findIndex((role, s) => !used.has(s) && fits(role, part))
      if (found >= 0) take(i, found)
    }))
  }
  // "Other models" (or the only line left without a name in the composition) takes what is left.
  const unnamed = models.map((_, i) => i).filter(i => counts[i] === 0)
  if (unnamed.length === 1) slots.forEach((_, s) => { if (!used.has(s)) take(unnamed[0], s) })
  // A line the composition does not name has at least one model; the rest go to the main line.
  const main = variable[0] ?? Math.max(0, counts.indexOf(Math.max(...counts)))
  if (!counts.some(c => c > 0)) counts.fill(1)
  const rest = total - counts.reduce((t, c) => t + c, 0)
  counts[main] = Math.max(0, counts[main] + rest)
    // The squad's leader: the one or two models the composition sets apart from a larger rank and file.
  const small = (slot: typeof slots[number]) => slot.min === 1 && (slot.firstMax ?? slot.max) <= 2
  const bosses = slots.some(s => s.max >= 3) ? slots.filter(small).map(s => singular(s.role)) : []
  // Set apart the same way, but not anybody's leader.
  const notLeader = /platform|wolves|wolfquad|assistant|gravis veteran/i
  const isBoss = (i: number) => i !== characterLine && !notLeader.test(models[i].name)
    && names[i].some(part => bosses.includes(part))
  return models.map((model, i) => ({ name: model.name, model, count: counts[i], character: i === characterLine, boss: isBoss(i) }))
}

export interface GroupWithMods extends DefenderGroup {
  /** The model lines (`lineKey`) standing in this group. */
  lines: string[]
  /** Everything that applies to the attacker's unit weapons, and to the attached character's. */
  unit: CombatModifiers
  leader: CombatModifiers
}

export const lineKey = (sheet: Datasheet, line: ModelLine) => `${sheet.id}:${line.model.line}:${line.name}`

export interface DefenderGroupsInput {
  unit: Datasheet
  unitLines: ModelLine[]
  character: Datasheet | null
  characterLines: ModelLine[]
  /** Rules applicable to the defender, and which are on. */
  rules: ModifierRule[]
  activeIds: string[]
  /** How many models carry the wargear of each `bearerModel` rule that is on (1 unless said). */
  bearers: Record<string, number>
  attackerUnit: CombatModifiers
  attackerLeader: CombatModifiers
  debuffs: CombatModifiers
  stealth: boolean
  /** Keep the squad's leader model until the rest of the squad is gone. */
  protectBoss: boolean
}

export function defenderGroups(input: DefenderGroupsInput): GroupWithMods[] {
  const { unit, character, rules, activeIds, attackerUnit, attackerLeader, debuffs, stealth } = input
  const wargear = rules.filter(r => r.bearerModel && activeIds.includes(r.id))

  /** The rules that reach one kind of model. */
  const modsFor = (sheet: Datasheet, isCharacter: boolean, bearer: string | null) => {
    const own = sheet === character
    const reaching = rules.filter(r => {
      if (!reachesModels(r, sheet)) return false
      if (r.bearerModel) return r.id === bearer && sheet === unit
      if (r.characterAlone) return isCharacter
      if (!r.bearerOnly) return true
      // "This model": the attached character's own rules and enhancement are its alone.
      if (r.leaderDatasheetId) return own
      // An attached unit with no Character model (none is marked) keeps its enhancement.
      if (r.enhancementId) {
        return character ? isCharacter || (own && !input.characterLines.some(l => l.character)) : true
      }
      return !own
    })
    const mods = resolveModifiers(activeIds, reaching)
    const fnp = getInnateFeelNoPain(sheet)
    if (fnp !== null) mods.feelNoPainThreshold = Math.min(fnp, mods.feelNoPainThreshold ?? fnp)
    return mods
  }

  const out: GroupWithMods[] = []
  const push = (sheet: Datasheet, line: ModelLine, count: number, bearer: string | null, bodyguard: boolean) => {
    if (count <= 0) return
    const defence = modsFor(sheet, line.character, bearer)
    const merge = (attacker: CombatModifiers) => {
      const m = mergeMods(DEFAULT_MODS, attacker, defence, debuffs)
      if (stealth) m.stealth = true
      return m
    }
    const W = (defence.setWounds ?? (Number(line.model.W) || 1)) + defence.woundsMod
    const gear = wargear.find(r => r.id === bearer)?.label.split(' (')[0]
    const label = `${line.name || sheet.name}${gear ? ` (${gear})` : ''}`
    const group: GroupWithMods = {
      id: `${lineKey(sheet, line)}:${bearer ?? ''}`,
      lines: [lineKey(sheet, line)],
      label, count, W,
      T: line.model.T, Sv: line.model.Sv, invSv: line.model.invSv, invSvRangedOnly: line.model.invSvRangedOnly,
      character: line.character, bodyguard,
      boss: !!line.boss && !line.character, last: !!line.boss && !line.character && input.protectBoss,
      unit: merge(attackerUnit), leader: merge(attackerLeader),
    }
    // Models that defend alike are one group (05.03), whichever datasheet they come from.
    const same = !line.character && out.find(g => !g.character && g.W === group.W && g.Sv === group.Sv && g.invSv === group.invSv
      && g.invSvRangedOnly === group.invSvRangedOnly
      && JSON.stringify([g.unit, g.leader]) === JSON.stringify([group.unit, group.leader]))
    if (same) {
      same.count += count
      // Merged with rank and file that defends alike, there is no separate leader to keep.
      same.boss &&= group.boss
      same.last &&= group.last
      same.lines.push(...group.lines)
      // The bodyguards' Toughness is the one that counts while any of them stands.
      if (bodyguard && !same.bodyguard) { same.bodyguard = true; same.T = group.T }
      same.label = `${same.label} + ${label}`
    } else out.push(group)
  }

  // Each piece of wargear sits on its own models, taken from the most numerous kind first.
  const free = input.unitLines.map(l => l.count)
  const byNumber = free.map((_, i) => i).sort((a, b) => free[b] - free[a])
  for (const rule of wargear) {
    let wanted = Math.max(0, input.bearers[rule.id] ?? 1)
    for (const i of byNumber) {
      const n = Math.min(wanted, free[i])
      free[i] -= n
      wanted -= n
      push(unit, input.unitLines[i], n, rule.id, true)
    }
  }
  input.unitLines.forEach((line, i) => push(unit, line, free[i], null, true))
  if (character) for (const line of input.characterLines) push(character, line, line.count, null, false)
  return out
}

