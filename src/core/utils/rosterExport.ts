import type { RosterList, RosterEntry, Datasheet, Faction, Detachment, Enhancement, WargearCost, PointsCost } from '@/types'
import {
  weaponBaseName, resolveModelCount, resolveCostsForUnitIndex, resolveCostsForFactionContext, sortCostVariants,
  sumDetachmentPoints, ruleSelectionCap, unitIndexInRoster, resolveEntryTotalPoints, resolveRosterTotalPoints,
  attachmentKind, isAttachmentSlotTaken, resolveWeaponQuantities, resolveWarlord, wargearRuleCoverage,
} from '@/core/utils/roster'
import { resolveRoleCounts } from '@/core/utils/weaponOptions'
import { ENHANCEMENT_ATTACHMENTS } from '@/core/constants/enhancementAttachments'
import { isNewRecruitText, parseNewRecruitText } from '@/core/utils/parseNewRecruit'
import { dispositionList } from '@/core/constants/missionDeckColors'
import { forFaction, datasheetsForFaction } from '@/core/constants/factionFamily'

// ── Export ─────────────────────────────────────────────────────────────────────

function battleSizeLabel(pointsLimit: number | null): string {
  if (pointsLimit === null) return 'Strike Force'
  if (pointsLimit <= 500) return 'Combat Patrol'
  if (pointsLimit <= 1000) return 'Incursion'
  if (pointsLimit <= 2000) return 'Strike Force'
  return 'Onslaught'
}

function sectionHeader(role: string): string {
  if (role === 'Characters') return 'CHARACTERS'
  if (role === 'Battleline') return 'BATTLELINE'
  if (role === 'Dedicated Transports') return 'DEDICATED TRANSPORTS'
  return 'OTHER DATASHEETS'
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Weapon profiles can be named "Bolter – supercharge"; the GW list shows the plain name once. */
function displayWeaponName(datasheet: Datasheet, key: string): string {
  const w = datasheet.weapons.find(x => weaponBaseName(x.name) === key)
  return w ? w.name.replace(/\s+[-–—]\s+\S.*$/, '').trim() : capitalize(key)
}

function weaponLines(
  datasheet: Datasheet, counts: Map<string, number>, indent: string,
): string[] {
  const out: string[] = []
  let first = true
  const named = [...counts].filter(([, n]) => n > 0)
    .map(([key, n]) => ({ name: displayWeaponName(datasheet, key), n }))
    .sort((a, b) => a.name.localeCompare(b.name))
  for (const { name, n } of named) {
    out.push(`${indent}${first ? '• ' : '  '}${n}x ${name}`)
    first = false
  }
  return out
}

/** GW-app style body of one unit: composition (squads) with the weapons nested under it. */
function entryLines(
  entry: RosterEntry,
  datasheet: Datasheet,
  costsForTier: PointsCost[],
  wargearCosts: WargearCost[],
  enhancements: Enhancement[],
): string[] {
  const out: string[] = []
  const displayName = entry.customName ?? datasheet.name
  // Resolved fresh from current data (base + paid wargear + enhancement), same as the editor.
  const displayPoints = resolveEntryTotalPoints(entry, datasheet, costsForTier, wargearCosts, enhancements)
  out.push(`${displayName} (${displayPoints} points)`)
  return out
}

function entryBody(
  entry: RosterEntry, datasheet: Datasheet, enhancements: Enhancement[], isWarlord: boolean,
): string[] {
  const out: string[] = []
  if (isWarlord) out.push('  • Warlord')

  if (entry.enhancementId) {
    const enh = enhancements.find(e => e.id === entry.enhancementId)
    if (enh) out.push(`  • Enhancement: ${enh.name}`)
  }

  const counts = resolveWeaponQuantities(datasheet, entry)
  // Costed wargear that isn't a weapon profile (relics, banners...) would otherwise vanish.
  for (const [name, count] of Object.entries(entry.wargearSelections ?? {})) {
    if (count <= 0) continue
    const plain = name.replace(/^per\s+/i, '')
    if (!counts.has(weaponBaseName(plain))) counts.set(weaponBaseName(plain), count)
  }

  const isSquad = datasheet.modelCountMax > 1
  if (!isSquad) {
    out.push(...weaponLines(datasheet, counts, '  '))
    return out
  }

  const roleCounts = resolveRoleCounts(datasheet.unitSlots, entry.modelCount)
  const slots = datasheet.unitSlots.filter(s => (roleCounts[s.role] ?? 0) > 0)
  // Per-role weapons are only derivable while no option rule changed the loadout.
  const perRole = !Object.values(entry.weaponOptionSelections ?? {}).some(sel => sel.some(q => q > 0))
    && slots.length > 1

  if (slots.length === 0) {
    out.push(`  • ${entry.modelCount}x ${datasheet.name}`)
    out.push(...weaponLines(datasheet, counts, '    '))
    return out
  }

  for (const slot of slots) {
    const n = roleCounts[slot.role]
    // "9x Khorne Berzerkers" reads as "9x Khorne Berzerker" in the GW list (role named like the unit).
    const roleName = n > 1 && slot.role.toLowerCase() === datasheet.name.toLowerCase()
      ? slot.role.replace(/s$/i, '') : slot.role
    out.push(`  • ${n}x ${roleName}`)
    if (perRole) {
      const roleWeapons = new Map<string, number>()
      const grouped = datasheet.defaultWeaponGroups.length > 0
      for (const g of grouped ? datasheet.defaultWeaponGroups : [{ role: slot.role, weapons: datasheet.defaultWeaponNames }]) {
        if (g.role !== slot.role) continue
        for (const { name, count } of g.weapons) {
          roleWeapons.set(weaponBaseName(name), (roleWeapons.get(weaponBaseName(name)) ?? 0) + count * n)
        }
      }
      out.push(...weaponLines(datasheet, roleWeapons, '    '))
    }
  }
  if (!perRole) out.push(...weaponLines(datasheet, counts, '    '))
  return out
}

export function exportRosterToText(
  roster: RosterList,
  datasheets: Datasheet[],
  factions: Faction[],
  detachments: Detachment[],
  enhancements: Enhancement[],
  pointsCostMap: Record<string, PointsCost[]>,
  wargearCostMap: Record<string, WargearCost[]>,
): string {
  const lines: string[] = []

  // Points cost for each entry (and the roster total) is resolved fresh from current data
  // rather than trusted off the entry/roster — see resolveEntryTotalPoints/resolveRosterTotalPoints.
  function linesFor(entry: RosterEntry, datasheet: Datasheet): string[] {
    const unitIndex = unitIndexInRoster(roster.entries, entry.datasheetId, entry.id)
    const contextCosts = resolveCostsForFactionContext(
      pointsCostMap[entry.datasheetId] ?? [], datasheet.factionId, roster.factionId,
    )
    const costsForTier = resolveCostsForUnitIndex(contextCosts, unitIndex)
    const wargearCosts = wargearCostMap[entry.datasheetId] ?? []
    const [head] = entryLines(entry, datasheet, costsForTier, wargearCosts, enhancements)
    return [head, ...entryBody(entry, datasheet, enhancements, entry.id === warlordId)]
  }

  const { warlordId } = resolveWarlord(roster.entries, new Map(datasheets.map(d => [d.id, d])))
  const totalPoints = resolveRosterTotalPoints(roster, datasheets, pointsCostMap, wargearCostMap, enhancements)
  lines.push(`${roster.name} (${totalPoints} points)`)
  lines.push('')

  const factionName = factions.find(f => f.id === roster.factionId)?.name ?? roster.factionId
  lines.push(factionName)

  const selected = roster.detachmentIds
    .map(id => detachments.find(d => d.id === id))
    .filter((d): d is Detachment => !!d)
  const detachmentNames = selected.length > 0
    ? selected.map(d => d.name).join(' + ')
    : roster.detachmentIds.join(' + ')
  const detachmentPoints = sumDetachmentPoints(detachments, roster.detachmentIds)
  lines.push(`${detachmentNames || 'No Detachment'} (${detachmentPoints} Detachment Points)`)

  const dispositions = [...new Set(selected.flatMap(d => dispositionList(d.disposition)))]
  if (dispositions.length > 0) {
    lines.push(dispositions.map(d => d.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()).replace(/ (The|And|Of) /g, m => m.toLowerCase())).join(' / '))
  }

  const battleSize = battleSizeLabel(roster.pointsLimit)
  const limitLabel = roster.pointsLimit !== null ? `${roster.pointsLimit} points` : 'Open Play'
  lines.push(`${battleSize} (${limitLabel})`)

  // Attached leader/bodyguard groups — reproduced as "Attached Unit N" blocks (rather than
  // a "target unit name" tag) since two copies of the same datasheet can't be told apart
  // by name alone, which the group-id form sidesteps entirely.
  const bodyguardIds = new Set(roster.entries.filter(e => e.attachedToEntryId).map(e => e.attachedToEntryId!))
  const consumed = new Set<string>()
  const attachmentGroups: RosterEntry[][] = []

  for (const entry of roster.entries) {
    if (!bodyguardIds.has(entry.id)) continue
    const leaders = roster.entries.filter(e => e.attachedToEntryId === entry.id)
    attachmentGroups.push([...leaders, entry])
    consumed.add(entry.id)
    leaders.forEach(l => consumed.add(l.id))
  }

  if (attachmentGroups.length > 0) {
    lines.push('')
    lines.push('Attached Units')

    attachmentGroups.forEach((group, idx) => {
      if (idx > 0) lines.push('')
      lines.push(`Attached Unit ${idx + 1}`)

      for (const entry of group) {
        const datasheet = datasheets.find(d => d.id === entry.datasheetId)
        if (!datasheet) continue
        lines.push('')
        const [nameLine, ...rest] = linesFor(entry, datasheet)
        lines.push(nameLine)
        const role = bodyguardIds.has(entry.id)
          ? (datasheet.role === 'Battleline' ? 'Bodyguard (Battleline)' : 'Bodyguard')
          : attachmentKind(datasheet) === 'support' ? 'Support (Character)' : 'Leader (Character)'
        lines.push(`• Attached as: ${role}`)
        lines.push(...rest)
      }
    })
  }

  // Group remaining (unattached) entries by role priority
  const ROLE_ORDER = ['Characters', 'Battleline', 'Dedicated Transports', 'Fortifications', 'Other']
  const grouped = new Map<string, Array<{ entry: RosterEntry; datasheet: Datasheet }>>()

  for (const entry of roster.entries) {
    if (consumed.has(entry.id)) continue
    const datasheet = datasheets.find(d => d.id === entry.datasheetId)
    if (!datasheet) continue
    const role = ROLE_ORDER.includes(datasheet.role) ? datasheet.role : 'Other'
    if (!grouped.has(role)) grouped.set(role, [])
    grouped.get(role)!.push({ entry, datasheet })
  }

  for (const role of ROLE_ORDER) {
    const entries = grouped.get(role)
    if (!entries || entries.length === 0) continue

    lines.push('')
    lines.push(sectionHeader(role))

    for (const { entry, datasheet } of entries) {
      lines.push('')
      lines.push(...linesFor(entry, datasheet))
    }
  }

  return lines.join('\n')
}

// ── Parse ──────────────────────────────────────────────────────────────────────

export interface ParsedWeapon {
  name: string
  count: number
}

export interface ParsedUnit {
  name: string
  points: number
  weapons: ParsedWeapon[]       // ◦ and bare Nx lines (actual weapons)
  bulletItems: ParsedWeapon[]   // • Nx lines (model sub-types or char weapons)
  enhancementName?: string
  attachedToUnitName?: string
  attachmentGroupId?: number    // from "Attached unit N" block
  isWarlord?: boolean           // from the "• Warlord" line
  attachmentRole?: 'Leader' | 'Support' | 'Bodyguard'  // from "• Attached as: Leader/Support/Bodyguard"
}

export interface ParsedRosterText {
  name: string
  factionName: string
  detachmentNames: string[]
  pointsLimit: number | null
  units: ParsedUnit[]
  /** Plain-text lines found before the first detachment/section/unit. Formats differ on where
   * (and whether) the army name and faction appear, so the resolver scans these for a faction
   * instead of relying on a fixed position. */
  headerLines?: string[]
}

/** Splits a joined detachment line ("A and B", "A, B", "A + B", "A y B") into its parts. Callers
 * must try the whole string first: some real detachment names contain "and". */
const DETACHMENT_JOIN_RE = /\s*,\s*|\s+\+\s+|\s+(?:and|y)\s+/i

function normalizeName(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

// "Name (X Points)" or "Name (1.985 Points)" — European thousands separator. Also
// accepts the Spanish "puntos" some export tools use instead of "Points".
const UNIT_PTS_RE = /^(.+?)\s+\(([\d.]+)\s*(?:[Pp]oints?|[Pp]untos?)\)$/
// "Name (N Detachment Points)" / Spanish "Name (N puntos de destacamento)"
const DETACHMENT_RE = /^(.+?)\s+\(\d+\s+(?:Detachment\s+[Pp]oints?|[Pp]untos\s+de\s+destacamento)\)/i
// Battle size header, English and Spanish labels
const BATTLE_SIZE_RE = /^(Combat Patrol|Incursion|Strike Force|Onslaught|Patrulla de Combate|Incursi[oó]n|Fuerza de Choque|Ofensiva Total|Asalto Total)\s+\(/i
// Weapon line: ◦ bullet or bare "Nx Name" — e.g. "◦ 2x Bolter", "1x Lance". The "x" itself
// is optional since some export tools write plain "N Name" (e.g. "2 Bolter") instead.
const WEAPON_RE = /^(?:◦\s*)?(\d+)x?\s+(.+)$/
// Model-type line: filled bullet + "Nx Name" — e.g. "• 1x Hesyr", "• 9x Einhyr Hearthguard"
// (or "• 9 Einhyr Hearthguard" without the "x", same tools as above).
const MODEL_LINE_RE = /^•\s*(\d+)x?\s+(.+)$/
// Non-weapon bullet: starts with bullet but no "Nx" — e.g. "• Warlord", "• Enhancement: ..."
const NON_WEAPON_BULLET_RE = /^[•◦]/
// Lines to always skip (English and Spanish)
const SKIP_RE = /^(Force Dispositions|Disposiciones de la fuerza|Total\s+Points|Puntos\s+Totales|Points\s+Limit|L[ií]mite\s+de\s+Puntos|Warlord|Se[ñn]or de la guerra)/i
// "Attached Unit 1: Hearthkyn Warriors" or "• Attached Units: Hearthkyn Warriors"
const ATTACHMENT_LINE_RE = /^(?:[•◦]\s*)?Attached\s+Units?(?:\s+\d+)?:\s*(.+)$/i
// "• Attached as: Leader (Character)" / "• Attached as: Bodyguard (Battleline)", or the
// Spanish "• Adjunta como: Líder (Personaje)" / "• Adjunta como: Escolta (Línea de batalla)"
const ATTACHED_AS_RE = /^[•◦]\s*(?:Attached as|Adjunta como):\s*(Leader|Support|Bodyguard|L[ií]der|Apoyo|Escolta)/i
// "Attached unit 1" / "Attached unit 2" — listhammer group headers, or Spanish "Unidad adjunta 1"
const ATTACH_GROUP_RE = /^(?:Attached\s+unit|Unidad\s+adjunta)\s+(\d+)$/i

const KNOWN_SECTIONS = new Set([
  'CHARACTERS', 'BATTLELINE', 'OTHER DATASHEETS', 'DEDICATED TRANSPORTS',
  'FORTIFICATIONS', 'INFANTRY', 'MOUNTED', 'VEHICLES', 'MONSTERS',
  'ALLIED UNITS', 'TRANSPORT', 'ATTACHED UNITS',
  // Spanish section headers used by some export tools
  'PERSONAJE', 'PERSONAJES', 'LÍNEA DE BATALLA', 'OTRAS HOJAS DE DATOS',
  'TRANSPORTES DEDICADOS', 'FORTIFICACIONES', 'UNIDADES ALIADAS',
  'UNIDADES ADJUNTAS',
])

function parsePoints(raw: string): number {
  // "1.985" → 1985, "185" → 185
  return parseInt(raw.replace(/\./g, ''), 10)
}

// Dispatches to the format-specific parser. Currently recognizes the GW-app-style "Munitorum"
// text (also covers Listhammer/BattleScribe-derived exports and their Spanish translations,
// see parseMunitorumRosterText below) and newrecruit.eu's plain-text export (parseNewRecruit.ts)
// — a genuinely different line grammar, so it's detected up front rather than folded into the
// same state machine. Both funnel into the same ParsedRosterText shape, so everything
// downstream (resolveImportedRoster) is format-agnostic.
export function parseRosterText(text: string): ParsedRosterText {
  if (isNewRecruitText(text)) return parseNewRecruitText(text)
  return parseMunitorumRosterText(text)
}

function parseMunitorumRosterText(text: string): ParsedRosterText {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  if (lines.length === 0) throw new Error('El texto está vacío')

  let armyName = ''
  let factionName = ''
  const detachmentNames: string[] = []
  let pointsLimit: number | null = null
  const units: ParsedUnit[] = []
  const headerLines: string[] = []

  let seenDetachment = false
  let seenSection = false
  let currentAttachmentGroup = -1
  // The unit currently being accumulated (for collecting its weapon lines)
  let currentUnit: ParsedUnit | null = null

  function flushUnit() {
    if (currentUnit) units.push(currentUnit)
    currentUnit = null
  }

  for (const line of lines) {
    if (SKIP_RE.test(line)) continue

    // Section headers
    if (KNOWN_SECTIONS.has(line.toUpperCase())) {
      seenSection = true
      // Leaving the ATTACHED UNITS block resets the group tracker
      if (line.toUpperCase() !== 'ATTACHED UNITS') currentAttachmentGroup = -1
      continue
    }

    // Battle size: "Strike Force (2000 Points)" / "Fuerza de Choque (2000 puntos)"
    if (BATTLE_SIZE_RE.test(line)) {
      const m = line.match(/\(([\d.]+)\s*(?:[Pp]oints?|[Pp]untos?)\)/)
      if (m) pointsLimit = parsePoints(m[1])
      continue
    }

    // Detachment line: "Hallowed Martyrs (3 Detachment Points)" or the Spanish
    // "Martillazo de los Tharanatoi y Shield Host (3 puntos de destacamento)"
    const detMatch = line.match(DETACHMENT_RE)
    if (detMatch) {
      const parts = detMatch[1].split(/\s*,\s*|\s+\+\s+|\s+y\s+/i).map(s => s.trim()).filter(Boolean)
      detachmentNames.push(...parts)
      seenDetachment = true
      continue
    }

    // Model-type bullet: "• 1x Hesyr", "• 9x Einhyr Hearthguard"
    const mMatch = line.match(MODEL_LINE_RE)
    if (mMatch) {
      if (currentUnit) {
        currentUnit.bulletItems.push({ count: parseInt(mMatch[1], 10), name: mMatch[2].trim() })
      }
      continue
    }

    // Weapon line: "◦ 2x Bolter", "1x Lance of Illumination"
    // A line ending in "(N points)" is a unit/army header, never a weapon — an army called
    // "1 destrus (1830 points)" would otherwise match as "1x destrus ..." and be swallowed.
    const wMatch = UNIT_PTS_RE.test(line) ? null : line.match(WEAPON_RE)
    if (wMatch) {
      if (currentUnit) {
        currentUnit.weapons.push({ count: parseInt(wMatch[1], 10), name: wMatch[2].trim() })
      }
      continue
    }

    // Enhancement bullet: "• Enhancement: Nombre" or "• Enhancements: Nombre" (listhammer uses
    // plural), or the Spanish "• Mejora: Nombre" / "• Mejoras: Nombre"
    const enhMatch = line.match(/^[•◦]\s*(?:Enhancements?|Mejoras?):\s*(.+)$/i)
    if (enhMatch) {
      if (currentUnit) currentUnit.enhancementName = enhMatch[1].trim()
      continue
    }

    // Attachment line: "Attached Unit 1: Hearthkyn Warriors" or "• Attached Units: ..."
    const attachMatch = line.match(ATTACHMENT_LINE_RE)
    if (attachMatch) {
      if (currentUnit && !currentUnit.attachedToUnitName) {
        currentUnit.attachedToUnitName = attachMatch[1].trim()
      }
      continue
    }

    // "• Attached as: Leader (Character)" / "• Attached as: Support (Character)" /
    // "• Attached as: Bodyguard (Battleline)", or the Spanish "• Adjunta como: Líder/Apoyo/Escolta"
    const asMatch = line.match(ATTACHED_AS_RE)
    if (asMatch) {
      const raw = asMatch[1].toLowerCase()
      const role = /^l[ií]der$|^leader$/.test(raw) ? 'Leader'
        : raw === 'support' || raw === 'apoyo' ? 'Support'
        : 'Bodyguard'
      if (currentUnit) currentUnit.attachmentRole = role
      continue
    }

    if (/^[•◦]\s*(?:Warlord|Se[ñn]or de la guerra)$/i.test(line)) {
      if (currentUnit) currentUnit.isWarlord = true
      continue
    }

    // Non-weapon bullet (no count): "• Warlord", etc.
    if (NON_WEAPON_BULLET_RE.test(line)) continue

    // "Attached unit 1" / "Attached unit 2" — listhammer group header
    const agMatch = line.match(ATTACH_GROUP_RE)
    if (agMatch) {
      currentAttachmentGroup = parseInt(agMatch[1], 10)
      continue
    }

    // Unit/army-name line: "Name (X Points)"
    const uMatch = line.match(UNIT_PTS_RE)
    if (uMatch) {
      const unitName = uMatch[1].trim()
      const pts = parsePoints(uMatch[2])
      if (!isNaN(pts)) {
        if (armyName === '' && !seenDetachment && !seenSection) {
          armyName = unitName
        } else {
          flushUnit()
          currentUnit = { name: unitName, points: pts, weapons: [], bulletItems: [] }
          if (currentAttachmentGroup >= 0) currentUnit.attachmentGroupId = currentAttachmentGroup
        }
      }
      continue
    }

    // Plain text → faction name (only once, after army name, before detachment)
    if (!factionName && armyName && !seenDetachment) {
      factionName = line
    }
    if (!seenDetachment && !seenSection && !currentUnit) headerLines.push(line)
  }
  flushUnit()

  // Some exporters list a unit under its "Attached Unit N" group even when that group
  // has no Leader (just a lone Bodyguard-role unit, i.e. no actual leader/bodyguard pair
  // was formed) — and then list the identical unit again in its normal role section
  // (CHARACTERS/BATTLELINE/etc). Genuine Leader+Bodyguard pairs are never repeated this
  // way, so this only fires for the leaderless case, and only once we've confirmed a
  // matching duplicate exists elsewhere — dropping it unconditionally could silently
  // lose a unit that's only ever listed inside its attachment group.
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i]
    if (u.attachmentGroupId === undefined || u.attachmentRole !== 'Bodyguard') continue
    const hasLeaderSibling = units.some(o =>
      o !== u && o.attachmentGroupId === u.attachmentGroupId &&
      (o.attachmentRole === 'Leader' || o.attachmentRole === 'Support'))
    if (hasLeaderSibling) continue
    const isDuplicateElsewhere = units.some((o, idx) =>
      idx !== i && o.attachmentGroupId === undefined &&
      o.name.toLowerCase() === u.name.toLowerCase() && o.points === u.points)
    if (isDuplicateElsewhere) units.splice(i, 1)
  }

  if (!armyName) {
    armyName = detachmentNames.length > 0 ? detachmentNames[0] : 'Lista Importada'
  }

  if (units.length === 0 && detachmentNames.length === 0) {
    throw new Error('No se encontraron unidades ni destacamentos. Comprueba que el formato sea correcto.')
  }

  return { name: armyName, factionName, detachmentNames, pointsLimit, units, headerLines }
}

// ── Resolve ────────────────────────────────────────────────────────────────────

/** Case-insensitive name match that also tolerates a trailing plural "s" mismatch
 * (some export tools pluralize a datasheet name that's stored singular, e.g.
 * "Myphitic Blight-haulers" for a datasheet named "Myphitic Blight-hauler") and a
 * trailing parenthetical annotation some exporters add to enhancement names — which cuts
 * both ways: "Snarling Rivalry (Upgrade)" is stored as plain "Snarling Rivalry" (the
 * annotation is pure noise, so it should be dropped), while "Deepening Madness (Upgrade)"
 * is stored as "Deepening Madness Upgrade" (the annotation is actually part of the real
 * name, so it should be un-parenthesized instead). Trying both normalizations covers
 * either case without needing to know which one applies. */
function namesMatch(a: string, b: string): boolean {
  const an = a.trim().toLowerCase()
  const bn = b.trim().toLowerCase()
  if (an === bn) return true
  const stripTrailingS = (s: string) => s.endsWith('s') ? s.slice(0, -1) : s
  const stripParenthetical = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, '')
  const unparenthesize = (s: string) => s.replace(/\s*\(([^)]*)\)\s*$/, ' $1').trim()
  const variants = (s: string) => new Set([s, stripParenthetical(s), unparenthesize(s)].map(stripTrailingS))
  const av = variants(an)
  return [...variants(bn)].some(v => av.has(v))
}

const NAME_STOPWORDS = new Set([
  'de', 'los', 'las', 'la', 'el', 'y', 'del', 'en', 'con', 'para', 'al',
  'of', 'the', 'and', 'in', 'with', 'for', 'to', 'a',
])

/** Distinctive (4+ letter, non-stopword) words in a name, lowercased. Detachment names are
 * often invented Warhammer terms (e.g. "Tharanatoi", "Moritoi") that survive translation
 * unchanged even when the surrounding words don't — spotting a shared one is a reliable
 * signal even across full translations. */
function significantWords(name: string): string[] {
  return name
    .toLowerCase()
    .split(/\s+/)
    .map(w => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(w => w.length >= 4 && !NAME_STOPWORDS.has(w))
}

/** Finds the single candidate sharing the most distinctive words with `name` (e.g. matching
 * "Martillazo de los Tharanatoi" to "Tharanatoi Hammerblow" via the shared invented term).
 * Returns null if nothing shares a word, or if multiple candidates tie for the best score —
 * an ambiguous guess is worse than surfacing the "not found" warning. */
function findByDistinctiveWord<T extends { name: string }>(name: string, candidates: T[]): T | null {
  const words = new Set(significantWords(name))
  if (words.size === 0) return null
  let best: T | null = null
  let bestScore = 0
  let tied = false
  for (const c of candidates) {
    const score = significantWords(c.name).filter(w => words.has(w)).length
    if (score > bestScore) { best = c; bestScore = score; tied = false }
    else if (score === bestScore && score > 0) tied = true
  }
  return tied ? null : best
}

export function resolveImportedRoster(
  parsed: ParsedRosterText,
  datasheets: Datasheet[],
  factions: Faction[],
  detachments: Detachment[],
  wargearCostMap: Record<string, WargearCost[]>,
  enhancements: Enhancement[],
  leaderMap: Record<string, string[]>,
  pointsCostMap: Record<string, PointsCost[]>,
): { roster: Omit<RosterList, 'id' | 'createdAt' | 'updatedAt'>; warnings: string[] } {
  const warnings: string[] = []

  // Faction. Formats disagree on where (or whether) it is printed, so try, in order:
  // 1. the parsed faction line, 2. any header line before the first detachment/unit,
  // 3. the detachments named (each part of "A and B"), 4. whichever faction the units' own
  // datasheet names point at. Only the first match matters; later steps are fallbacks.
  const factionByName = (n: string) => {
    const key = normalizeName(n)
    return key ? factions.find(f => normalizeName(f.name) === key) : undefined
  }
  let faction = factionByName(parsed.factionName)
    ?? (parsed.headerLines ?? []).map(factionByName).find(Boolean)
  if (!faction && parsed.detachmentNames.length > 0) {
    const detNameParts = new Set(parsed.detachmentNames
      .flatMap(n => [n, ...n.split(DETACHMENT_JOIN_RE)])
      .map(normalizeName))
    const firstDet = detachments.find(d => detNameParts.has(normalizeName(d.name)))
    if (firstDet) faction = factions.find(f => f.id === firstDet.factionId)
  }
  if (!faction && parsed.units.length > 0) {
    // Vote only with names that exist in exactly one faction — a Rhino or Land Raider says
    // nothing about which army it belongs to.
    const votes = new Map<string, number>()
    for (const u of parsed.units) {
      const owners = new Set(datasheets.filter(d => namesMatch(d.name, u.name)).map(d => d.factionId))
      if (owners.size === 1) {
        const [only] = owners
        votes.set(only, (votes.get(only) ?? 0) + 1)
      }
    }
    const ranked = [...votes.entries()].sort((x, y) => y[1] - x[1])
    if (ranked.length > 0 && (ranked.length === 1 || ranked[0][1] > ranked[1][1])) {
      faction = factions.find(f => f.id === ranked[0][0])
    }
  }
  if (!faction && parsed.factionName) warnings.push(`Facción no encontrada: "${parsed.factionName}"`)
  const factionId = faction?.id ?? parsed.factionName

  const detachmentIds: string[] = []
  // Some translated exports (e.g. Spanish) translate the detachment name itself, not just
  // the "and"/"+" joining it ("Martillazo de los Tharanatoi" for "Tharanatoi Hammerblow") —
  // scope the distinctive-word fallback to this faction's own detachments to keep it safe.
  const factionDetachmentsForMatch = faction ? forFaction(detachments, factionId) : detachments
  // A name shared by several factions' detachments resolves to this faction's own first.
  const findDetachmentByName = (name: string) => {
    const key = normalizeName(name)
    return factionDetachmentsForMatch.find(d => normalizeName(d.name) === key)
      ?? detachments.find(d => normalizeName(d.name) === key)
  }
  for (const detName of parsed.detachmentNames) {
    const det = findDetachmentByName(detName)
    if (det) {
      detachmentIds.push(det.id)
    } else {
      // Exporters join several detachments with " and "/" y "/","/"+" in one line
      const parts = detName.split(DETACHMENT_JOIN_RE).map(s => s.trim()).filter(Boolean)
      for (const part of parts.length > 1 ? parts : [detName]) {
        const d = findDetachmentByName(part) ?? findByDistinctiveWord(part, factionDetachmentsForMatch)
        if (d) detachmentIds.push(d.id)
        else warnings.push(`Destacamento no encontrado: "${part}"`)
      }
    }
  }

  const factionDatasheets = faction ? datasheetsForFaction(datasheets, factionId) : datasheets

  // Build entryId → parsedUnit map during the map() so indices stay correct after filter
  const entryToParsedUnit = new Map<string, ParsedUnit>()
  // Track how many copies of each datasheet we've seen (for tier-range cost lookup)
  const unitIndexCounter = new Map<string, number>()

  const entries = parsed.units
    .map(unit => {
      let datasheet = factionDatasheets.find(d => namesMatch(d.name, unit.name))
      if (!datasheet) datasheet = datasheets.find(d => namesMatch(d.name, unit.name))

      if (!datasheet) {
        warnings.push(`Unidad no encontrada: "${unit.name}"`)
        return null
      }

      // For genuinely single-model datasheets (characters, vehicles), every "• Nx Weapon"
      // bullet is a weapon, never a composition breakdown (there's only one model to break
      // down). Some exporters bullet only the *first* weapon line and leave the rest bare
      // (e.g. "• 2x Bright lance" followed by bare "2x Flamer", "1x Ghostglaive"), so both
      // groups must be combined — picking whichever group is non-empty silently drops the
      // bulleted line whenever the unit also has bare ones.
      // For actual squads, • lines are the model-type breakdown (e.g. "• 10x Intercessor"),
      // regardless of whether the unit also has ◦ weapon lines — a squad with a fully default
      // loadout exports with no ◦ lines at all, so gating on their presence would wrongly treat
      // the composition bullet as a lone weapon and lose the real unit size.
      // Some exporters (e.g. Listhammer-style "Attached unit" text) also mark the *first*
      // weapon line under each model sub-type with "•" instead of "◦"/no bullet, since only
      // the flattening loses which nesting depth it came from. Those look identical to a
      // composition bullet ("• 1x Concussion gauntlet"), so anything whose name matches a
      // weapon this datasheet actually has is excluded from the model-count sum — it's
      // wargear, not a model type — while still being fed into weapon/wargear matching.
      // Per-unit wargear tokens (e.g. "Incubi Shrine Token") sit at the same bullet depth as
      // real composition lines but aren't weapons either — they're named datasheet abilities
      // ("For every 5 models in this unit, it can be equipped with 1 Incubi Shrine token."),
      // so datasheet ability names are excluded from the count the same way.
      const isSingleModelDatasheet = datasheet.modelCountMax <= 1
      const rawBulletItems = unit.bulletItems ?? []
      // A priced wargear item (Banner of Macragge) sits at the same bullet depth as a model
      // line but is never a model — treat it like a weapon so it is priced, not counted.
      const datasheetWeaponBases = new Set([
        ...datasheet.weapons.map(w => weaponBaseName(w.name)),
        ...(wargearCostMap[datasheet.id] ?? []).map(w => weaponBaseName(w.name.replace(/^per\s+/i, ''))),
      ])
      const nonModelBulletBases = new Set([
        ...datasheetWeaponBases,
        ...datasheet.abilities.map(a => weaponBaseName(a.name)),
      ])
      const bulletWeaponLines = rawBulletItems.filter(b => datasheetWeaponBases.has(weaponBaseName(b.name)))
      const bulletModelTypeLines = rawBulletItems.filter(b => !nonModelBulletBases.has(weaponBaseName(b.name)))

      const effectiveWeapons = isSingleModelDatasheet
        ? [...unit.weapons, ...rawBulletItems]
        : [...unit.weapons, ...bulletWeaponLines]

      const parsedModelCount = isSingleModelDatasheet
        ? 0
        : bulletModelTypeLines.reduce((s, m) => s + m.count, 0)

      // Homogeneous squads (every model carries the same default weapon) can still export
      // without a "• Nx ModelType" breakdown, so fall back to the quantity on whichever
      // weapon line matches one of the datasheet's default (one-per-model) weapons —
      // that's a reliable proxy for the actual unit size. Doesn't apply to single-model
      // datasheets: a lone vehicle/character mounting two copies of the same default
      // weapon (e.g. a Venom's twin splinter cannons) would otherwise read as 2 models.
      const defaultWeaponBases = new Set(datasheet.defaultWeaponNames.map(d => weaponBaseName(d.name)))
      const modelCountFromWeapons = isSingleModelDatasheet ? 0 : effectiveWeapons
        .filter(w => defaultWeaponBases.has(weaponBaseName(w.name)))
        .reduce((max, w) => Math.max(max, w.count), 0)

      const modelCount = parsedModelCount > 0
        ? parsedModelCount
        : modelCountFromWeapons > 0
          ? modelCountFromWeapons
          : (datasheet.modelCountMin > 0 ? datasheet.modelCountMin : 1)

      // 1. Wargear with surcharge cost — match by base name (strips "– profile" suffix).
      // Per-instance costs are named "per <Weapon>" in the data (surfaced without that
      // prefix in the UI). Strip it from both sides: the data name always has it, but the
      // imported text might too (exports written before this was stripped on export, or any
      // other source using that phrasing) or might not (the now-fixed export, or a manually
      // typed list) — stripping only one side would silently miss whichever case doesn't.
      // This pass is independent from the weapon-option matching below — a weapon can
      // legitimately be *both* a priced upgrade and part of a free structural replacement
      // bundle at once (e.g. a Knight Crusader's "replace thermal cannon with 1 rapid-fire
      // battle cannon and 1 Questoris heavy stubber" bundle, where the battle cannon itself
      // also carries a per-model points surcharge) — claiming it here must not lock the
      // weapon-option pass out of also attributing that same physical weapon structurally.
      const availableWargear = wargearCostMap[datasheet.id] ?? []
      const wargearSelections: Record<string, number> = {}

      for (const pw of effectiveWeapons) {
        const pwBase = weaponBaseName(pw.name.replace(/^per\s+/i, ''))
        const wc = availableWargear.find(w => weaponBaseName(w.name.replace(/^per\s+/i, '')) === pwBase)
        // A weapon a rule can grant is priced from that rule's pick (step 2), not stored here.
        if (wc && !wargearRuleCoverage(wc, datasheet, { weaponOptionSelections: {} } as RosterEntry).covered) {
          wargearSelections[wc.name] = pw.count
        }
      }

      // 2. Weapon option rules (free choices) — match each choice bundle against imported
      // weapons. A choice can bundle several weapons together (e.g. "1 twin bolt cannon and
      // 1 twin ion beamer" as a single pick), and that bundle can still include one of the
      // rule's own "from" weapons when only part of a multi-weapon default is swapped out —
      // so a bundle only counts as picked when every weapon it lists is actually present;
      // otherwise a squad that just kept its unmodified default (e.g. plain "2x Twin bolt
      // cannon", no ion beamer at all) would look like it chose the bundle that merely
      // happens to still include a twin bolt cannon.
      // Tracks how many of each imported weapon are still unclaimed by an *already-matched*
      // rule — a plain count rather than a claimed/unclaimed flag, since two independent
      // rules can each need their own copy of the same-named weapon (e.g. a Knight Crusader
      // replacing both its meltagun and its thermal cannon each pull in a Questoris heavy
      // stubber, so "2x Questoris heavy stubber" must be splittable across both rules).
      const remainingByBase = new Map<string, number>()
      for (const w of effectiveWeapons) {
        // Same "per " stripping as the wargear pass above — a weapon-option choice never
        // carries that prefix (it's a data-side artifact of the cost row, not the weapon's
        // real name), so an unstripped parsed name would never match its own choice text.
        const base = weaponBaseName(w.name.replace(/^per\s+/i, ''))
        remainingByBase.set(base, (remainingByBase.get(base) ?? 0) + w.count)
      }

      const weaponOptionSelections: Record<string, number[]> = {}
      // Scratch entry fed to ruleSelectionCap as rules are resolved, so a rule sharing a
      // "from" weapon with an earlier one (e.g. two independent "replace this gun with a
      // melee weapon" options on the same model) sees the earlier pick and doesn't also
      // claim more of the shared base-weapon pool than is actually left.
      const scratchEntry = { weaponOptionSelections } as RosterEntry
      const roleCounts = resolveRoleCounts(datasheet.unitSlots, modelCount)

      for (const rule of datasheet.weaponOptionRules) {
        if (rule.scope === 'unparsed' || rule.choices.length === 0) continue

        // Caps the total this rule can claim across all its choices combined — without it,
        // an exclusive "replace X with A or B" rule would happily match BOTH A and B if the
        // imported text lists both (each destined for a *different* rule instead), pushing
        // the base weapon's remaining count negative and starving the sibling rule.
        let remaining = ruleSelectionCap(rule, datasheet.weaponOptionRules, scratchEntry, roleCounts, modelCount)
        const selection = new Array<number>(rule.choices.length).fill(0)
        let anyMatch = false

        for (let ci = 0; ci < rule.choices.length && remaining > 0; ci++) {
          const bundleBases = rule.choices[ci].map(weaponBaseName)
          const availableForBundle = Math.min(...bundleBases.map(b => remainingByBase.get(b) ?? 0))
          const claim = Math.min(availableForBundle, remaining)
          if (claim > 0) {
            selection[ci] = claim
            remaining -= claim
            bundleBases.forEach(b => remainingByBase.set(b, (remainingByBase.get(b) ?? 0) - claim))
            anyMatch = true
          }
        }

        if (anyMatch) weaponOptionSelections[rule.id] = selection
      }

      // Points are never stored on the entry (see resolveEntryTotalPoints) — but the
      // imported model count still needs to land on whichever cost bracket it actually
      // matches, so it's resolved here purely to correct `modelCount`, not to cache a price.
      // Costs are only priced at specific breakpoints (e.g. 5 or 10 models) even though a
      // unit's composition may allow in-between sizes (e.g. "4-9 Hellblasters"): fielding
      // anywhere above the smaller breakpoint costs the same as the next one up, so an
      // unmatched size rounds up to the cheapest variant that covers it rather than down
      // to the cheapest variant overall.
      const unitIndex = (unitIndexCounter.get(datasheet.id) ?? 0) + 1
      unitIndexCounter.set(datasheet.id, unitIndex)
      const contextCosts = resolveCostsForFactionContext(pointsCostMap[datasheet.id] ?? [], datasheet.factionId, factionId)
      const allCosts = sortCostVariants(resolveCostsForUnitIndex(contextCosts, unitIndex))
      const matchingCost = allCosts.find(c => resolveModelCount(c, datasheet) === modelCount)
        ?? allCosts.find(c => resolveModelCount(c, datasheet) >= modelCount)
        ?? allCosts[allCosts.length - 1]
      // The entry's modelCount must match whichever bracket it actually gets charged for — if
      // the parsed size (e.g. 6) rounds up to the next bracket (e.g. 8), keep modelCount in
      // step with that bracket too. Otherwise the roster shows "6x Paladin Squad (375 Points)":
      // display says 6 while the price paid is for 8, since 375 is the 8-model rate and no
      // 6-model rate exists.
      const resolvedModelCount = matchingCost ? resolveModelCount(matchingCost, datasheet) : modelCount

      const entry: RosterEntry = {
        id: crypto.randomUUID(),
        datasheetId: datasheet.id,
        modelCount: resolvedModelCount,
      }
      entryToParsedUnit.set(entry.id, unit)
      if (Object.keys(wargearSelections).length > 0) {
        entry.wargearSelections = wargearSelections
      }
      if (Object.keys(weaponOptionSelections).length > 0) {
        entry.weaponOptionSelections = weaponOptionSelections
      }
      if (unit.isWarlord) entry.isWarlord = true
      if (unit.enhancementName) {
        const enh = enhancements.find(e => namesMatch(e.name, unit.enhancementName!))
        if (enh) {
          entry.enhancementId = enh.id
        } else {
          warnings.push(`Mejora no encontrada: "${unit.enhancementName}"`)
        }
      }
      return entry
    })
    .filter((e): e is RosterEntry => e !== null)

  // Resolve leader attachments
  const datasheetById = new Map(datasheets.map(d => [d.id, d]))

  for (const entry of entries) {
    const eligibleTargetIds = new Set(leaderMap[entry.datasheetId] ?? [])
    if (entry.enhancementId) {
      for (const id of ENHANCEMENT_ATTACHMENTS[entry.enhancementId] ?? []) eligibleTargetIds.add(id)
    }
    if (eligibleTargetIds.size === 0) continue

    const parsedUnit = entryToParsedUnit.get(entry.id)
    const ownDatasheet = datasheetById.get(entry.datasheetId)
    // A bodyguard unit takes at most one leader and one support — skip targets whose slot
    // for this kind is already filled by an earlier entry.
    const candidates = entries.filter(other =>
      other.id !== entry.id && eligibleTargetIds.has(other.datasheetId) &&
      !(ownDatasheet && isAttachmentSlotTaken(entries, other, ownDatasheet, entry.id, datasheetById)))

    if (parsedUnit?.attachedToUnitName) {
      // Explicit attachment from import text — match by unit name
      const targetName = parsedUnit.attachedToUnitName.toLowerCase()
      const target = candidates.find(other => {
        const ds = datasheetById.get(other.datasheetId)
        return ds?.name.toLowerCase() === targetName
      })
      if (target) entry.attachedToEntryId = target.id
    } else if (parsedUnit?.attachmentGroupId !== undefined) {
      // Listhammer "Attached unit N" block — find the bodyguard in the same group
      const groupId = parsedUnit.attachmentGroupId
      const target = candidates.find(other => {
        const pu = entryToParsedUnit.get(other.id)
        return pu?.attachmentGroupId === groupId
      })
      if (target) entry.attachedToEntryId = target.id
    } else if (candidates.length === 1) {
      // Only one possible target — auto-attach
      entry.attachedToEntryId = candidates[0].id
    }
  }

  return {
    roster: {
      name: parsed.name,
      factionId,
      detachmentIds,
      entries,
      pointsLimit: parsed.pointsLimit,
    },
    warnings,
  }
}
