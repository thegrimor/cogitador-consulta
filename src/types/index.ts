// ── Domain types ───────────────────────────────────────────────────────────────

export interface Faction {
  id: string
  name: string
  /** Other factions whose unit pictures this one may use when a datasheet has none of its own
   * (allied copies: Genestealer Cults -> Astra Militarum, Tyranids). Read by
   * scripts/import-unit-images.mjs only; the app itself never looks at it. */
  imageSources?: string[]
}

export interface Detachment {
  id: string
  factionId: string
  name: string
  type: string
  /** A single Force Disposition, or two when the detachment offers a choice
   * (e.g. "PRIORITY ASSETS" and "TAKE AND HOLD") — rendered as one badge per entry. */
  disposition: string | string[]
  dp: number
  /** Space Marines chapter(s) (Black Templars, Blood Angels, etc.) this detachment is
   * available to. Empty for every faction except SM, where it's always non-empty. */
  chapters: string[]
  /** A detachment-exclusivity keyword printed on the card (e.g. Adeptus Custodes' "UNIQUE SHIELD
   * HOST" header) — an army cannot field two detachments sharing the same tag. Undefined for a
   * detachment with no such restriction. The roster builder enforces this by deselecting any
   * other currently-picked detachment with the same tag the moment one is selected. */
  exclusivityTag?: string
}

export interface WeaponGrant {
  weapons: 'ranged' | 'melee' | 'all'
  abilities: string[]
  /** Lowercase. The unit needs one of these, every one of `allKeywords` and none of `excludeKeywords`. */
  anyKeywords: string[]
  allKeywords?: string[]
  excludeKeywords?: string[]
}

export interface DetachmentAbility {
  id: string
  detachmentId: string
  name: string
  description: string
  effect?: CombatEffect
  options?: { name: string; effect?: CombatEffect; always?: boolean }[]
  /** Weapon abilities the detachment gives at all times. Grants that depend on a moment or a choice
   * don't go here: the Tabletop Simulator export prints these on the weapons. */
  weaponGrants?: WeaponGrant[]
  /** Id of a faction-level `armyRules` entry this ability references but doesn't repeat in full
   * (e.g. a "Favoured Ka'tah" granting access to a specific Ka'tah stance already fully written
   * out elsewhere) — lets the UI offer the referenced rule's own text on demand instead of making
   * the reader go find and remember it by name. */
  relatedArmyRuleId?: string
}

export interface ModelProfile {
  line: number
  name: string
  M: string
  T: number
  Sv: string
  invSv: string
  /** The invulnerable save only works against ranged attacks (Knights' ion shields). */
  invSvRangedOnly?: boolean
  W: number
  Ld: string
  OC: number
  baseSize: string
}

export interface AntiEntry {
  keyword: string
  threshold: number
}

export interface Weapon {
  line: number
  /** Arma prestada por una unidad embarcada (Firing Deck): de quién es, su nombre allí y los huecos que ocupa. */
  deck?: { unitId: string; name: string; cost: number }
  name: string
  description: string
  range: string
  type: string
  A: string
  bsWs: string
  S: number
  AP: number
  D: string
  isTorrent: boolean
  isBlast: boolean
  /** N of "Blast N" (0 when the weapon has no number), derived from the description on load. */
  blastValue: number
  isDevastatingWounds: boolean
  isLethalHits: boolean
  isHeavy: boolean
  isTwinLinked: boolean
  isMelta: boolean
  meltaValue: number
  cleaveValue: number
  sustainedHitsValue: number
  /** [SUSTAINED HITS D3]: the dice rolled per critical hit, read from the weapon description. */
  sustainedHitsDice?: string
  antiEntries: AntiEntry[]
  isIgnoresCover: boolean
  isHazardous: boolean
  isAssault: boolean
  isPistol: boolean
  isPsychic: boolean
  isPrecision: boolean
  isOneShot: boolean
  isIndirectFire: boolean
  isExtraAttacks: boolean
  isLance: boolean
  isConversion: boolean
  isCloseQuarters: boolean
  rapidFireValue: string
  /** Target-keyword conditions on a conditional weapon ability, e.g. [SUSTAINED HITS 1: non-MONSTER/
   * VEHICLE] or [LETHAL HITS: MONSTER/VEHICLE]. The flag/value above is still set (so badges show it);
   * the damage calculator only applies it when the defender satisfies the condition. */
  keywordConditions?: {
    lethalHits?: KeywordCondition
    sustainedHits?: KeywordCondition
    devastatingWounds?: KeywordCondition
    /** Every successful unmodified Wound roll is a Critical Wound (the Red Terror's Swallow Whole).
     * Unlike the others it grants the rule by itself: there is no flag that goes with it. */
    successfulWoundsCritical?: KeywordCondition
  }
}

/** Satisfied when the target has ANY of `anyOf` (if given) and NONE of `noneOf` (if given). Lowercase. */
export interface KeywordCondition {
  anyOf?: string[]
  noneOf?: string[]
}

export type CombatType = 'ranged' | 'melee' | 'any'

/** Combat-math modifiers a rule can contribute to the mathhammer damage calculator. Every
 * field is additive/absolute per its own semantics; see mathhammer/utils/mathhammer.ts for how
 * they're combined and applied. */
export interface CombatModifiers {
  /** Effects that reach only some weapons: applied weapon by weapon. Left out when there are none. */
  weaponRules?: { weapons: WeaponFilter; effects: Partial<CombatModifiers> }[]
  hitMod: number
  bsMod: number
  wsMod: number
  /** "Can ignore modifiers to BS/WS" — discards the attacker's *penalties* (positive bsMod/wsMod),
   * keeps its own bonuses. Not a stat bonus: with no penalty in play it changes nothing. */
  ignoreBsWsPenalties: boolean
  /** Same, for penalties to the Hit roll (negative hitMod, e.g. Cover/Stealth). */
  ignoreHitPenalties: boolean
  rerollHitsOf1: boolean
  rerollAllHits: boolean
  /** "You can re-roll one Hit roll" (no "of 1") — a single bounded re-roll of any one die in
   * the attack sequence, regardless of what it shows. Distinct from rerollHitsOf1/rerollAllHits,
   * which both apply per-die across the whole sequence — see mathhammer.ts's rerollOneBonus(). */
  rerollOneHit: boolean
  critThreshold: number
  overwatchHit: boolean
  overwatchThreshold: number
  strengthMod: number
  woundMod: number
  /** Wound roll modifiers that depend on the attack's S against the target's T: S > T, S <= T, S < T. */
  woundModIfStronger: number
  woundModIfNotStronger: number
  woundModIfWeaker: number
  /** Modifier to the target's Toughness. */
  toughnessMod: number
  /** Same, for penalties to the Wound roll (negative woundMod). */
  ignoreWoundPenalties: boolean
  /** Same, for penalties to Strength, AP and Damage (incl. damage reduction); never `saveMod`. */
  ignoreStrengthPenalties: boolean
  ignoreApPenalties: boolean
  ignoreDamagePenalties: boolean
  rerollWoundsOf1: boolean
  rerollAllWounds: boolean
  /** Same idea as rerollOneHit, for the Wound roll. */
  rerollOneWound: boolean
  lethalHitsBonus: boolean
  sustainedHitsBonus: number
  cleaveBonus: number
  apMod: number
  saveMod: number
  attacksMod: number
  damageMod: number
  damageReduction: number
  /** "Re-roll one Damage roll" — one bounded re-roll of the lowest Damage roll among the
   * attack's failed saves; see mathhammer.ts's rerollOneDamageBonus(). */
  rerollOneDamage: boolean
  rerollDamageOf1: boolean
  rerollAllDamage: boolean
  /** Invulnerable save granted by a rule: AP and save modifiers never touch it. */
  invulnerableSave: number | null
  feelNoPainThreshold: number | null
  /** Feel No Pain that only applies to mortal wounds — in the calculator, the wounds Devastating
   * Wounds turns into mortal wounds. Combined with `feelNoPainThreshold` (best one wins) there. */
  feelNoPainMortalThreshold: number | null
  /** Feel No Pain only against Psychic attacks. */
  feelNoPainPsychicThreshold: number | null
  /** Feel No Pain only against weapons whose printed Damage is 1. */
  feelNoPainDamage1Threshold: number | null
  /** "Halve the Damage characteristic" (rounding up), before other modifiers. */
  halveDamage: boolean
  /** "Change the Damage characteristic of that attack to 1", before other modifiers. */
  setDamage: number | null
  /** "Has a Save characteristic of X+": used when better than the model's; AP and save modifiers apply. */
  setSave: number | null
  /** Added to the armour save against weapons whose printed Damage is 1. */
  saveModDamage1: number
  /** Wound roll modifier that only reaches [PSYCHIC] weapons. */
  psychicWoundMod: number
  /** "Change the Damage of one attack to 0", once. `firstSave`: the first failed save, no choice.
   * `highestSave`: the player picks, on a failed save. `highestAny`: picked on allocation, so it may
   * also be a mortal wound from Devastating Wounds. */
  /** The bearer's Wounds characteristic ("a Wounds characteristic of 4"). */
  setWounds: number | null
  /** Added to the Wounds characteristic. */
  woundsMod: number
  zeroOneDamage: 'firstSave' | 'highestSave' | 'highestAny' | null
  woundCritThreshold: number
  devastatingWoundsBonus: boolean
  /** Every successful Wound roll is a Critical Wound. */
  successfulWoundsCritical: boolean
  /** Each successful Wound roll also inflicts 1 mortal wound. */
  mortalPerWound: boolean
  /** "Change the result of one roll to an unmodified 6": once per volley, on one weapon copy. */
  sixOneHit: boolean
  sixOneWound: boolean
  sixOneDamage: boolean
  /** Extra Attacks for a single weapon copy ("one ranged weapon has [RAPID FIRE 1]"). */
  oneWeaponAttacks: number
  /** AP improvement, or the AP itself (negative), of Critical Wounds. */
  critWoundApMod: number
  critWoundAp: number | null
  /** Wound rolls of 1 and 2 can be re-rolled. */
  rerollWoundsOf1And2: boolean
  /** Unmodified Hit rolls up to this one fail. */
  hitFailUpTo: number
  /** That unmodified Hit roll fails (0 = none). */
  hitFailFace: number
  /** Every successful Hit roll is a Critical Hit. */
  successfulHitsCritical: boolean
  /** The characteristic becomes this one, before other modifiers. `bsWsSet` is the "3" of "3+". */
  attacksSet: number | null
  damageSet: number | null
  bsWsSet: number | null
  /** The roll for the number of Attacks can be re-rolled. */
  rerollAttacks: boolean
  /** The weapon loses [BLAST]. */
  noBlast: boolean
  /** [IGNORES COVER] granted by a rule: cancels the defender's cover (never a BS bonus). */
  ignoresCover: boolean
  /** Defender has the Benefit of Cover against ranged attacks: +1 to the attacker's BS
   * characteristic, never cumulative, cancelled by [IGNORES COVER]. */
  benefitOfCover: boolean
  /** Defender has Stealth: same as cover (not cumulative with it), but [IGNORES COVER] cannot remove it. */
  stealth: boolean
}

/** A combat-math effect embedded directly on the ability/stratagem/enhancement it belongs to. */
/** Which of the attacker's weapons a rule reaches, when not all of them ("melta weapons only"). */
export interface WeaponFilter {
  /** Any of these appears in the weapon's name (lower case). */
  names?: string[]
  /** The weapon has any of these abilities. */
  has?: WeaponTrait[]
  /** The weapon has none of these abilities. */
  lacks?: WeaponTrait[]
  /** None of these appears in the weapon's name. */
  notNames?: string[]
}
export type WeaponTrait = 'torrent' | 'blast' | 'melta' | 'heavy' | 'rapidFire' | 'pistol' | 'psychic' | 'extraAttacks' | 'devastating' | 'assault' | 'firingDeck'

/** Mortal wounds a rule inflicts on the target apart from the attacks ("roll six D6: for each 4+..."). */
export interface MortalWounds {
  /** D6 rolled: a number, one per model of the attacking unit or one per model of the target. */
  rolls: number | 'models' | 'targetModels'
  /** `[lowest roll, mortal wounds]` pairs, ascending ("1", "D3", "D3+3"); a lower roll does nothing. */
  table: [number, string][]
  /** "to a maximum of X mortal wounds". */
  max?: number
}

export interface CombatEffect {
  /** Mortal wounds inflicted besides the attacks; attacker side only, with `effects: {}` if that is all. */
  mortals?: MortalWounds
  /** Only these weapons get the effects; attacker side only. */
  weapons?: WeaponFilter
  combatType?: CombatType
  target?: 'attacker' | 'defender'
  requiresAntiKeyword?: string
  requiresTargetKeyword?: string
  /** Rule does not apply when the target has ANY of these keywords ("excluding MONSTER/VEHICLE units"). */
  excludesTargetKeywords?: string[]
  requiresAttackerKeyword?: string
  /** Rule does not apply when the unit on its own side has ANY of these keywords. */
  excludesAttackerKeywords?: string[]
  /** An enhancement aura for "one other model": never offered to the bearer. */
  othersOnly?: boolean
  /** Protects only a Character: offered when the defender is a Character unit on its own. */
  characterAlone?: boolean
  /** Wargear carried by only some models of the unit ("the bearer has..."): the defender says how
   * many, and they are allocated as models of their own. */
  bearerModel?: boolean
  /** A penalty this unit puts on an enemy: offered to the attacker when this side is the defender.
   * `effects` are attacker-side modifiers; never set `target`. */
  onMarkedEnemy?: boolean
  bearerOnly?: boolean
  /** The card speaks of models with `requiresAttackerKeyword`, not units: an attached character's
   * keyword does not give the rule to the unit it joins, nor the unit's to the character. */
  perModel?: boolean
  isStratagem?: boolean
  cpCost?: number
  /** This ability's effect is an aura for OTHER nearby units, not for its own bearer's unit
   * (e.g. a support Dreadnought's "Wisdom of the Ancients") — surface it as available for any
   * unit's calculator when the bearer datasheet is present in the roster (or always, if no
   * roster is loaded), not just when the bearer itself is the selected unit. */
  appliesToNearby?: boolean
  /** Conditional or optional-wargear rule: offered as a toggle but never turned on by itself. */
  optIn?: boolean
  effects: Partial<CombatModifiers>
}

export interface Ability {
  id: string
  name: string
  description: string
  type: 'Core' | 'Faction' | 'Datasheet'
  model?: string
  effect?: CombatEffect
  options?: { name: string; effect?: CombatEffect; always?: boolean }[]
  /** Groups related army rules under one section heading on FactionArmyRulesPage (e.g. every
   * Ka'tah stance under "Ka'tah") instead of each rendering as its own standalone card mixed in
   * alphabetically with unrelated rules. Rules without a `group` render exactly as before. */
  group?: string
}

export interface Stratagem {
  id: string
  name: string
  factionId: string
  detachmentId: string
  cpCost: number
  type: string
  turn: string
  phase: string
  description: string
  effect?: CombatEffect
  /** Mutually-exclusive variants (e.g. "select Lethal Hits or Sustained Hits 1") — same shape
   * as Ability's `options`, for stratagems whose single `effect` can't represent every branch
   * of the text at once. */
  options?: { name: string; effect?: CombatEffect; always?: boolean }[]
}

export interface DefaultWeaponQuantity {
  name: string
  count: number
}

/** One hand-authored group of models within a mixed-role unit sharing the same base loadout
 * (e.g. Deathwing Knights: 1 Knight Master group + 1 Deathwing Knights group; Cadian Command
 * Squad: the Commander plus three separately-geared individual Veteran Guardsmen). Exactly one
 * of `role`/`fixedCount` is set: `role` names a `unitComposition` role, whose resolved size scales
 * with the roster entry's `modelCount` for a variable-size unit (via `resolveRoleCounts`);
 * `fixedCount` is an absolute number of models, for named individuals that don't correspond to a
 * role's full count (a squad member with unique gear, always fixed-size regardless of the
 * datasheet's own min/max). */
export interface DefaultWeaponGroup {
  role?: string
  fixedCount?: number
  weapons: DefaultWeaponQuantity[]
}

export interface Datasheet {
  /** The Tabletop Simulator export names the figures "<stat line> w/ <melee weapon>": set it only
   * where an army-spawning mod picks the model by that name. */
  tabletopNameWithWeapon?: boolean
  id: string
  name: string
  factionId: string
  sourceId: string
  role: string
  loadout: string
  isVirtual: boolean
  leaderHead: string[]
  leaderFooter: string[]
  damagedW: number
  damagedDescription: string
  models: ModelProfile[]
  weapons: Weapon[]
  abilities: Ability[]
  keywords: string[]
  factionKeywords: string[]
  unitComposition: string[]
  modelCountMin: number
  modelCountMax: number
  /** Weapons named in the datasheet's "This model is equipped with:" text, with however many
   * of each a single model carries by default (e.g. a Knight Castellan's "2 shieldbreaker
   * missile launchers") — not just 1-per-model, which only holds for squads. */
  defaultWeaponNames: DefaultWeaponQuantity[]
  /** Present only for a mixed-role unit whose models don't all carry the same base wargear
   * (see `DefaultWeaponGroup`) - hand-authored directly from the datasheet's own `loadout` text,
   * not derived at runtime. `resolveWeaponQuantities` (roster.ts) uses this instead of
   * `defaultWeaponNames × modelCount` whenever it's non-empty. */
  defaultWeaponGroups: DefaultWeaponGroup[]
  unitSlots: UnitSlot[]
  weaponOptionRules: WeaponOptionRule[]
}

export interface GameData {
  factions: Faction[]
  datasheets: Datasheet[]
  detachments: Detachment[]
  detachmentAbilities: DetachmentAbility[]
  stratagems: Stratagem[]
  datasheetStratagems: Record<string, string[]>
  armyRulesByFaction: Record<string, Ability[]>
  /** ability id -> chapter name(s) that use it (SM only; e.g. Templar Vows -> ['Black Templars']). */
  pointsCosts: PointsCost[]
  pointsCostMap: Record<string, PointsCost[]>
  wargearCostMap: Record<string, WargearCost[]>
  leaderMap: Record<string, string[]>
  attachedMap: Record<string, string[]>
  enhancements: Enhancement[]
  datasheetEnhancements: Record<string, string[]>
  datasheetOptions: Record<string, UnitOption[]>
  datasheetDetachmentAbilities: Record<string, string[]>
  sources: Source[]
  sourceMap: Record<string, Source>
  lastUpdate: string
  coreRules: CoreRule[]
  coreRulesMap: Record<string, CoreRule>
  /** Universal combat effects with no faction (Cover, Heavy, Command Re-Roll...) — always
   * available in the mathhammer calculator regardless of which faction is selected. */
  coreCombatEffects: CoreCombatEffect[]
  phases: PhaseData[]
  loading: boolean
  error: string | null
}

export interface CoreCombatEffect {
  id: string
  name: string
  description?: string
  effect: CombatEffect
}

// ── Roster types ───────────────────────────────────────────────────────────────

export interface RosterEntry {
  id: string
  datasheetId: string
  modelCount: number
  customName?: string
  enhancementId?: string
  attachedToEntryId?: string
  /** Player-chosen Warlord (characters only); see `resolveWarlord` for the mandatory-Warlord override. */
  isWarlord?: boolean
  /** Maps weapon-option rule id to per-choice quantities picked (index-aligned with the rule's `choices`). */
  weaponOptionSelections?: Record<string, number[]>
  /** Per-weapon surcharge selections: weapon name → number of models equipped with it. */
  wargearSelections?: Record<string, number>
}

export interface RosterList {
  id: string
  name: string
  factionId: string
  detachmentIds: string[]
  entries: RosterEntry[]
  pointsLimit: number | null
  /** The screen shows the list for playing (true) instead of for building it. */
  battleReady?: boolean
  createdAt: string
  updatedAt: string
}

/** Per-account preferences, stored with the user on the server. */
export interface UserSettings {
  confirmRemoveUnit: boolean
  nestAttachedUnits: boolean
}

export interface PointsCost {
  datasheetId: string
  description: string
  points: number
}

export interface WargearCost {
  datasheetId: string
  name: string
  points: number
  /** Caps how many copies of this item can be selected, regardless of model count (e.g. a
   * named single-model upgrade like a Chapter Ancient). Omitted means uncapped (up to
   * `entry.modelCount`), the historical default for per-model surcharges. */
  max?: number
}

export interface Enhancement {
  id: string
  factionId: string
  name: string
  cost: number
  detachmentId: string
  detachmentName: string
  description: string
  /** GW's "Upgrade" enhancements go on non-character units; every other enhancement is for characters. */
  upgrade?: boolean
  effect?: CombatEffect
  /** The weapon the bearer gets with it ("this model has the following weapon"). Only Mathhammer reads it. */
  grantsWeapon?: Weapon
  /** Mutually-exclusive variants (e.g. a different invulnerable save against ranged vs. melee
   * attacks) — same shape as Ability's `options`, for enhancements whose single `effect` can't
   * represent every condition in the text at once. */
  options?: { name: string; effect?: CombatEffect; always?: boolean }[]
}

export interface UnitOption {
  /** Original CSV row order only — nothing sorts or reads this; array order already reflects it. */
  line?: number
  button: string
  description: string
}

export interface UnitSlot {
  role: string
  min: number
  max: number
  /** Only for a unit listed at two sizes: this role's max in the first of them. */
  firstMax?: number
}

export type WeaponOptionScope = 'role' | 'fixed_count' | 'scaling' | 'all_models' | 'unparsed'

export interface WeaponOptionRule {
  id: string
  raw: string
  scope: WeaponOptionScope
  roleName?: string
  fixedCount?: number
  scaleEvery?: number
  scaleGrant?: number
  kind: 'replace' | 'add'
  fromWeapons: string[]
  /** Each entry is a bundle of weapon names granted together by picking that choice. */
  choices: string[][]
  /** Only set when a clause names quantities > 1 ("its 4 gauss flux arcs replaced with 4 death rays"):
   * instances removed per pick for each `fromWeapons` entry / granted per pick for each `choices` entry
   * (same shape as `choices`). Absent = 1 each. */
  fromQty?: number[]
  choiceQty?: number[][]
  /** For a role/character upgrade phrased as "...equipped as <Name>, replacing <X> with <Y>"
   * (e.g. a squad model becoming a named character like a Chapter Champion): the captured
   * <Name>, shown in the UI instead of the auto-generated "<fromWeapons> → (N disponible)"
   * label so the option reads as "become this character" rather than a plain weapon swap. */
  label?: string
  /** true: at most one choice total per eligible model (mutually exclusive). false: up to maxStack picks per eligible model. */
  exclusive: boolean
  maxStack: number
  /** Only meaningful when !exclusive and choices.length === 1: allows picking the same choice repeatedly up to maxStack. */
  allowRepeatChoice: boolean
  /** "You cannot select the same weapon more than twice per unit": how many times ONE choice of the
   * list can be picked across the unit (the choices together are still bound by the rule's own cap).
   * Absent = no per-choice limit. */
  maxPerChoice?: number
  /** Raises `maxPerChoice` to `max` once the unit has at least `models` models ("...unless it contains
   * 20 models, in which case ... more than twice"). */
  maxPerChoiceFrom?: { models: number; max: number }
}

export interface Source {
  id: string
  name: string
  type: string
  edition: number
  version: string
  errataDate: string
  errataLink: string
}

export type CoreRuleCategory = 'weapon_ability' | 'unit_ability' | 'concept' | 'phase'

export interface CoreRule {
  id: string
  name: string
  category: CoreRuleCategory
  summary: string
  description: string
}

// ── Phases (public/data/catalog/phases.json) ────────────────────────────────

export interface PhaseSubsection {
  ref: string
  name: string
  description: string
}

export interface PhaseData {
  id: string
  ref: string
  name: string
  group: string
  summary: string
  subsections: PhaseSubsection[]
}

// ── Missions (primaryMissions / secondaryMissions from missions.json) ──────

export interface PrimaryMissionTier {
  text: string
  vp: number
  perUnit?: boolean
  cumulative?: boolean
  or?: boolean
  kind?: 'eob'
}

export interface PrimaryMissionSection {
  when: string
  trigger?: string
  headerKind?: 'eob'
  tiers: PrimaryMissionTier[]
}

export interface PrimaryMissionCard {
  name: string
  url: string
  deck: string
  vs: string
  action?: MissionAction
  sections: PrimaryMissionSection[]
}

export interface PrimaryMissionDeck {
  name: string
  url: string
  description: string
  cards: PrimaryMissionCard[]
}

export interface SecondaryMissionRow {
  text: string
  vp: string
  kind?: 'fixed'
  plus?: boolean
  cumulative?: boolean
  or?: boolean
  wm?: boolean
}

export interface SecondaryMissionSection {
  when: string
  headerKind?: 'fixed'
  chip?: 'FIXED' | 'TACTICAL'
  trigger: string
  perEvent?: boolean
  cap?: string
  rows: SecondaryMissionRow[]
}

export interface MissionAction {
  title: string
  rows: { k: string; v: string }[]
}

export interface SecondaryMissionCard {
  name: string
  url: string
  nameSize?: number
  kindLabel?: string
  whenDrawn?: string
  designerNote?: string
  action?: MissionAction
  sections: SecondaryMissionSection[]
}

export interface PrimaryMissionMatrix {
  description: string
  rows: string[]
  columns: string[]
  grid: Record<string, Record<string, string>>
}

// Solo los campos que esta app consume. forceDisposition, terrainLayouts
// y rulesSectionIndex existen en missions.json pero quedan fuera de
// alcance por ahora.
export interface MissionsData {
  source: string
  scrapedAt: string
  note: string
  primaryMissions: PrimaryMissionDeck[]
  secondaryMissions: SecondaryMissionCard[]
  matrix: PrimaryMissionMatrix
}
