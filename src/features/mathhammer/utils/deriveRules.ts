import type { GameData, CombatEffect, CombatType, Datasheet, DetachmentAbility, Stratagem } from '@/types'
import type { ModifierRule } from '../types'
import type { PanelSelection } from '../types'
import { describeEffects } from './describeEffects'
import { belongsToFaction, forFactionFromMap, datasheetsForFaction } from '@/core/constants/factionFamily'

/** The slice of PanelState this derivation actually needs — kept narrow (rather than importing
 * the full PanelState type) so callers can pass a destructured object literal and list each
 * field individually in a useMemo's dependency array without an exhaustive-deps warning. */
export interface ModifierRuleScope {
  selection: PanelSelection
  detachmentAbilities: DetachmentAbility[]
  applicableStratagems: Stratagem[]
  selectedUnit: Datasheet | null
  selectedCharacter: Datasheet | null
  rosterIds: string[] | null
}

function effectToRule(
  id: string,
  label: string,
  description: string | undefined,
  effect: CombatEffect,
  extra?: Partial<ModifierRule>,
): ModifierRule {
  return {
    id,
    label,
    description,
    combatType: effect.combatType,
    target: effect.target,
    isStratagem: effect.isStratagem,
    cpCost: effect.cpCost,
    requiresAntiKeyword: effect.requiresAntiKeyword,
    requiresTargetKeyword: effect.requiresTargetKeyword,
    excludesTargetKeywords: effect.excludesTargetKeywords,
    requiresAttackerKeyword: effect.requiresAttackerKeyword,
    excludesAttackerKeywords: effect.excludesAttackerKeywords,
    characterAlone: effect.characterAlone,
    othersOnly: effect.othersOnly,
    onMarkedEnemy: effect.onMarkedEnemy,
    bearerOnly: effect.bearerOnly,
    perModel: effect.perModel,
    optIn: effect.optIn,
    effects: effect.effects,
    ...extra,
  }
}

interface EffectBearer {
  id: string
  name: string
  description: string
  effect?: CombatEffect
  options?: { name: string; effect?: CombatEffect; always?: boolean }[]
}

/** An ability's (or detachment ability's) own effect, plus one rule per mutually-exclusive
 * option it offers (e.g. the Ka'tah stances under Martial Ka'tah, or Doctrina Imperatives'
 * Protector/Conqueror Imperatives), each still toggleable independently like today. */
function abilityRules(ability: EffectBearer, extra: Partial<ModifierRule>): ModifierRule[] {
  const rules: ModifierRule[] = []
  if (ability.effect) rules.push(effectToRule(ability.id, ability.name, ability.description, ability.effect, extra))
  ability.options?.forEach((opt, i) => {
    if (opt.effect) {
      rules.push(effectToRule(`${ability.id}::${i}`, `${ability.name} — ${opt.name}`, ability.description, opt.effect, { ...extra, isOption: !opt.always }))
    }
  })
  return rules
}

/**
 * Rebuilds the flat, toggleable `ModifierRule[]` the mathhammer calculator used to get from the
 * static `MODIFIER_RULES` catalog, but derived on the fly from whichever abilities/stratagems/
 * enhancements are already loaded and in scope for the current panel selection. Every entity
 * involved (Ability, Stratagem, Enhancement, DetachmentAbility) now carries its own optional
 * `effect`/`options` directly — this just collects the ones that apply and reconstructs the
 * scope-linking fields (datasheetId/leaderDatasheetId/sourceDatasheetId/enhancementId) that used
 * to live on the separate ModifierRule row, since ModifierPanel/AbilityList still bucket rules
 * by those fields.
 */
export function deriveModifierRules(gameData: GameData, panel: ModifierRuleScope): ModifierRule[] {
  const rules: ModifierRule[] = []

  // Universal effects (Cover, Heavy, Command Re-Roll...) apply regardless of faction.
  for (const cr of gameData.coreCombatEffects) {
    rules.push(effectToRule(cr.id, cr.name, cr.description, cr.effect))
  }

  const factionId = panel.selection.factionId
  if (!factionId) return rules

  for (const ar of forFactionFromMap(gameData.armyRulesByFaction, factionId)) {
    rules.push(...abilityRules(ar, {}))
  }

  for (const da of panel.detachmentAbilities) {
    rules.push(...abilityRules(da, {}))
  }

  for (const s of panel.applicableStratagems) {
    // Prefixed so that an ability with the same id keeps it whatever detachment is selected.
    rules.push(...abilityRules(s, {}).map(r => ({ ...r, id: `strat:${r.id}` })))
  }

  // Every enhancement for this faction (not just the selected one) — the enhancement
  // auto-toggle effect in MathhammerPage needs to find both the previous and next
  // enhancement's rules regardless of which is currently selected.
  for (const e of gameData.enhancements) {
    if (belongsToFaction(e.factionId, factionId)) rules.push(...abilityRules(e, { enhancementId: e.id }).filter(r => !r.othersOnly))
  }

  if (panel.selectedUnit) {
    const datasheetId = panel.selectedUnit.id
    for (const ab of panel.selectedUnit.abilities) rules.push(...abilityRules(ab, { datasheetId }))
  }

  if (panel.selectedCharacter) {
    const leaderDatasheetId = panel.selectedCharacter.id
    const sourceUnitName = panel.selectedCharacter.name
    for (const ab of panel.selectedCharacter.abilities) rules.push(...abilityRules(ab, { leaderDatasheetId, sourceUnitName }))
  }

  // Auras from nearby support units that aren't attached as a leader (e.g. a Dreadnought's
  // "Wisdom of the Ancients"): scoped to the imported roster if one is loaded, else to every
  // datasheet in the faction (matching the old behaviour of showing these unconditionally
  // when no roster narrows things down).
  const auraSourceDatasheets = panel.rosterIds !== null
    ? gameData.datasheets.filter(d => panel.rosterIds!.includes(d.id))
    : datasheetsForFaction(gameData.datasheets, factionId)
  for (const ds of auraSourceDatasheets) {
    // The bearer already has these as its own rules; a second copy would count them twice.
    if (ds.id === panel.selectedUnit?.id || ds.id === panel.selectedCharacter?.id) continue
    const source = { sourceDatasheetId: ds.id, sourceUnitName: ds.name }
    for (const ab of ds.abilities) {
      if (ab.effect?.appliesToNearby) {
        rules.push(effectToRule(`${ds.id}::${ab.id}`, ab.name, ab.description, ab.effect, source))
      }
      ab.options?.forEach((opt, i) => {
        if (!opt.effect?.appliesToNearby) return
        rules.push(effectToRule(`${ds.id}::${ab.id}::${i}`, `${ab.name} — ${opt.name}`, ab.description, opt.effect, { ...source, isOption: !opt.always }))
      })
    }
  }

  // Enhancement auras that reach OTHER units. Whoever carries it has the enhancement rule itself.
  for (const e of gameData.enhancements) {
    if (!belongsToFaction(e.factionId, factionId) || !panel.selection.detachmentIds.includes(e.detachmentId)) continue
    for (const r of abilityRules(e, {})) {
      const effect = r.id === e.id ? e.effect : e.options?.[Number(r.id.split('::')[1])]?.effect
      if (!effect?.appliesToNearby) continue
      rules.push({ ...r, id: `aura-enh:${r.id}`, auraEnhancementId: e.id, optIn: true, sourceDatasheetId: e.id, sourceUnitName: 'mejora' })
    }
  }

  // Penalties this side puts on its enemy are not rules for itself (see deriveDebuffRules).
  return withoutCopies(withDistinctIds(rules.filter(r => !r.onMarkedEnemy)))
}

/**
 * What the unit on the other side can do to the attacker ("suppressed": -1 to Hit): every
 * `onMarkedEnemy` effect of its army, detachments and units. Never on by itself.
 */
export function deriveDebuffRules(gameData: GameData, enemy: ModifierRuleScope): ModifierRule[] {
  const { factionId, detachmentIds } = enemy.selection
  if (!factionId) return []
  const rules: ModifierRule[] = []
  const add = (entity: EffectBearer, source: string, from: string) => {
    const sources = [{ effect: entity.effect, key: entity.id },
      ...(entity.options ?? []).map((o, i) => ({ effect: o.effect, key: `${entity.id}::${i}` }))]
    for (const { effect, key } of sources) {
      if (!effect?.onMarkedEnemy) continue
      const what = describeEffects(effect.effects, effect.combatType)
      rules.push({
        ...effectToRule(`debuff:${source}:${key}`, `${what} — ${entity.name} (${from})`, entity.description, effect),
        target: undefined, optIn: true,
      })
    }
  }

  for (const ar of forFactionFromMap(gameData.armyRulesByFaction, factionId)) add(ar, 'army', 'ejército')
  for (const da of enemy.detachmentAbilities) add(da, 'detachment', 'destacamento')
  const chosen = (x: { factionId: string; detachmentId: string }) =>
    belongsToFaction(x.factionId, factionId) && detachmentIds.includes(x.detachmentId)
  for (const s of gameData.stratagems.filter(chosen)) add(s, 'strat', 'estratagema')
  for (const e of gameData.enhancements.filter(chosen)) add(e, 'enh', 'mejora')

  const roster = enemy.rosterIds
  const sheets = roster !== null
    ? gameData.datasheets.filter(d => roster.includes(d.id))
    : datasheetsForFaction(gameData.datasheets, factionId)
  for (const ds of [...sheets, ...[enemy.selectedUnit, enemy.selectedCharacter].filter(d => d !== null)]) {
    for (const ab of ds.abilities) add(ab, ds.id, ds.name)
  }

  // The same printed rule on several datasheets is one button.
  const seen = new Set<string>()
  return rules.filter(r => {
    const key = JSON.stringify([r.label.replace(/ \([^()]*\)$/, ''), r.effects, r.combatType,
      r.excludesAttackerKeywords, r.requiresAttackerKeyword])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Different rules can share an id (a unit's and its character's version of an ability, a stratagem
 * named like an ability). Identical ones keep it; the others are suffixed with where they come from,
 * so turning one on never applies the other.
 */
function withDistinctIds(rules: ModifierRule[]): ModifierRule[] {
  const seen = new Map<string, string>()
  return rules.map(rule => {
    const what = JSON.stringify([rule.effects, rule.target, rule.combatType, rule.isStratagem, rule.optIn,
      rule.requiresAttackerKeyword, rule.requiresTargetKeyword, rule.excludesTargetKeywords,
      rule.requiresAntiKeyword, rule.bearerOnly, rule.perModel, rule.excludesAttackerKeywords,
      rule.characterAlone])
    const first = seen.get(rule.id)
    if (first === undefined) seen.set(rule.id, what)
    if (first === undefined || first === what) return rule
    const source = rule.leaderDatasheetId ?? rule.datasheetId ?? rule.enhancementId ?? 'alt'
    return { ...rule, id: `${rule.id}@${source}` }
  })
}

/**
 * The same rule can come from the army rules, the unit and its character: show it once. The unit's
 * copy wins, then the character's, because those are the ones that turn on by themselves.
 */
function withoutCopies(rules: ModifierRule[]): ModifierRule[] {
  const rank = (r: ModifierRule) => r.datasheetId ? 0 : r.leaderDatasheetId ? 1 : 2
  // The same stratagem printed in two detachments can still only be used once.
  const seen = new Set<string>()
  rules = rules.filter(r => {
    if (!r.isStratagem) return true
    const key = JSON.stringify([r.label, r.effects, r.target, r.combatType,
      r.requiresAttackerKeyword, r.requiresTargetKeyword, r.excludesTargetKeywords])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  // Two datasheets printing the same aura are one button: it does not add up.
  const auras = new Set<string>()
  rules = rules.filter(r => {
    if (!r.sourceDatasheetId) return true
    const key = JSON.stringify([r.label, r.effects, r.target, r.combatType, r.requiresAttackerKeyword,
      r.excludesAttackerKeywords, r.requiresTargetKeyword, r.excludesTargetKeywords, r.characterAlone, r.perModel])
    if (auras.has(key)) return false
    auras.add(key)
    return true
  })
  const best = new Map<string, ModifierRule>()
  for (const rule of rules) {
    const kept = best.get(rule.id)
    if (!kept || rank(rule) < rank(kept)) best.set(rule.id, rule)
  }
  return rules.filter(rule => best.get(rule.id) === rule)
}

/** Everything ModifierPanel needs to know to decide whether a given rule is currently "in
 * scope" — same conditions UnitPanel already used to build its own `visibleRules` list, pulled
 * out here so MathhammerPage can apply the identical check before resolving effects (see
 * `isRuleApplicable`). */
export interface RuleVisibilityContext {
  /** A character is attached to the unit on this side. */
  hasCharacter?: boolean
  /** The unit on this side is itself a Character. */
  isCharacterUnit?: boolean
  isAttacker: boolean
  enhancementId: string | null
  combatType?: CombatType
  anySelectedHeavy: boolean
  anySelectedLance: boolean
  anySelectedTorrent: boolean
  anySelectedIndirect: boolean
  anySelectedPsychic: boolean
  weaponAntiKeywords: string[]
  defenderKeywords: string[]
  attackerKeywords: string[]
}

/**
 * Whether `rule` currently applies given the panel/weapon-selection context — the same set of
 * conditions that decide whether ModifierPanel shows it as toggleable at all (combat type,
 * equipped enhancement, which weapon-conditional keywords are in play, ANTI-/target-/attacker-
 * keyword requirements). A rule the player toggled on earlier can fall out of scope later (e.g.
 * switching the selected weapon from melee to ranged after activating a melee-only Ka'tah
 * stance) without the player un-toggling it — `resolveModifiers` must run its active ids through
 * this same check, or a rule that's no longer shown in the panel keeps silently contributing its
 * effect to combat types/targets it was never meant for.
 */
export function isRuleApplicable(rule: ModifierRule, ctx: RuleVisibilityContext): boolean {
  const ruleTarget = rule.target ?? 'attacker'
  if (ctx.isAttacker && ruleTarget === 'defender') return false
  if (!ctx.isAttacker && ruleTarget === 'attacker') return false
  // A defender has one profile for the whole unit, so what protects only the attached character
  // or the bearer of its enhancement cannot be applied while someone is attached.
  if (!ctx.isAttacker && ctx.hasCharacter && rule.bearerOnly && (rule.leaderDatasheetId || rule.enhancementId)) return false
  if (rule.enhancementId && rule.enhancementId !== ctx.enhancementId) return false
  if (rule.auraEnhancementId && rule.auraEnhancementId === ctx.enhancementId) return false
  if (rule.characterAlone && (ctx.isAttacker || ctx.hasCharacter || !ctx.isCharacterUnit)) return false
  if (rule.excludesAttackerKeywords?.length) {
    const own = ctx.attackerKeywords.map(k => k.toLowerCase())
    if (rule.excludesAttackerKeywords.some(k => own.includes(k.toLowerCase()))) return false
  }
  if (rule.combatType && rule.combatType !== ctx.combatType) return false
  if (rule.id === 'weapon-heavy'       && !ctx.anySelectedHeavy)      return false
  if (rule.id === 'weapon-lance'       && !ctx.anySelectedLance)      return false
  if (rule.id === 'weapon-torrent'     && !ctx.anySelectedTorrent)    return false
  if (rule.id === 'weapon-indirect'    && !ctx.anySelectedIndirect)   return false
  if (rule.id === 'weapon-psychic'     && !ctx.anySelectedPsychic)    return false
  if (rule.requiresAntiKeyword && !ctx.weaponAntiKeywords.includes(rule.requiresAntiKeyword)) return false
  if (rule.requiresTargetKeyword) {
    const defKwLower = ctx.defenderKeywords.map(k => k.toLowerCase())
    if (!defKwLower.includes(rule.requiresTargetKeyword.toLowerCase())) return false
  }
  if (rule.excludesTargetKeywords?.length) {
    const defKwLower = ctx.defenderKeywords.map(k => k.toLowerCase())
    if (rule.excludesTargetKeywords.some(k => defKwLower.includes(k.toLowerCase()))) return false
  }
  if (rule.requiresAttackerKeyword) {
    // MathhammerPage passes the keywords in their original case, UnitPanel already lowercased.
    const attKwLower = ctx.attackerKeywords.map(k => k.toLowerCase())
    if (!attKwLower.includes(rule.requiresAttackerKeyword.toLowerCase())) return false
  }
  return true
}
