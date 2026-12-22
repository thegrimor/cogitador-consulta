import type { UnitOption, UnitSlot, WeaponOptionRule } from '@/types'

export function stripHtml(s: string): string {
  return s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function extractListItems(html: string): { items: string[]; head: string } | null {
  const m = html.match(/<ul[^>]*>([\s\S]*?)<\/ul>/i)
  if (!m) return null
  const items = [...m[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map(li => stripHtml(li[1]))
  const head = stripHtml(html.slice(0, m.index))
  return { items: items.filter(Boolean), head }
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
}

const NUM_PATTERN = `(\\d+|${Object.keys(NUMBER_WORDS).join('|')})`

/** Parses a count that may be a digit or a spelled-out number word ("two", "three", ...). */
function parseCount(s: string): number {
  const n = parseInt(s, 10)
  return Number.isNaN(n) ? NUMBER_WORDS[s.toLowerCase()] ?? 0 : n
}

/** Slips in GW's own option wording that would leave a weapon unmatched. Corrected while parsing,
 * not in the JSON: the option's text is what identifies it. */
const WORDING_SLIPS: [RegExp, string][] = [
  [/^\s*equipped with\s+/i, ''], // "can be replaced with equipped with 1 eviscerator"
  [/\s+can be\s*$/i, ''], // "have their Piranha burst cannon can be replaced with"
  [/\bpowerfist\b/gi, 'power fist'],
  [/\bpattem\b/gi, 'pattern'],
  [/\btri-bade\b/gi, 'tri-blade'],
]

function fixSlips(text: string): string {
  return WORDING_SLIPS.reduce((t, [slip, fix]) => t.replace(slip, fix), text)
}

/** A clarification in brackets ("(that model's boltgun cannot be replaced)") is not part of a
 * weapon's name. */
function dropAsides(text: string): string {
  return text.replace(/\s*(\([^)]*\)|\[[^\]]*\])/g, '')
}

/** Splits `text` on commas/" and ", except inside a name in `known` (a real weapon profile whose
 * own name contains " and " or a comma, e.g. "Transonic razor and chordclaw") — that stays whole,
 * otherwise a swap of it would name two weapons the datasheet doesn't have. */
function splitList(text: string, known: string[]): string[] {
  const protectedNames = known.filter(k => /,| and /i.test(k)).sort((a, b) => b.length - a.length)
  let work = fixSlips(dropAsides(text))
  const held: string[] = []
  for (const name of protectedNames) {
    const idx = work.toLowerCase().indexOf(name)
    if (idx < 0) continue
    held.push(work.slice(idx, idx + name.length))
    work = `${work.slice(0, idx)}\uE000${held.length - 1}\uE001${work.slice(idx + name.length)}`
  }
  return work
    .split(/,| and /i)
    .map(s => s.replace(/\uE000(\d+)\uE001/g, (_, i) => held[Number(i)]))
}

/** Splits "1 X and 1 Y" / "1 X, 1 Y and 1 Z" into ["X", "Y", "Z"], dropping leading quantities. */
function splitBundleWith(text: string, known: string[]): string[] {
  return splitList(text, known)
    // "1 additional cognis heavy stubber": "additional" is wording, not part of the weapon's name.
    .map(s => s.trim().replace(/^(?:(?:up to )?\d+|one)\s+/i, '').replace(/^additional\s+/i, '').replace(/[.*]+$/, '').trim())
    .filter(Boolean)
}

/** Leading quantity of each bundle entry ("4 death rays" → 4); 1 when none is written. */
function bundleQuantitiesWith(text: string, known: string[]): number[] {
  return splitList(text, known)
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => {
      const m = s.match(/^(?:up to )?(\d+)\s+/i)
      return m ? parseInt(m[1], 10) : 1
    })
}

/** The alternatives a sentence offers inline, each still a bundle to split: "one of the
 * following: 1 A; 1 B" and "1 A, 1 B or 1 C" are choices, while "1 A and 1 B" (or "1 A, 1 B" with
 * no "or") is one bundle taken together. */
function inlineAlternatives(text: string): string[] {
  const clean = dropAsides(text)
  const listed = clean.match(/^\s*one of the following:?\s*(.+)$/i)
  if (listed) return listed[1].split(';').filter(s => s.trim())
  const parts = clean.split(/,?\s+or\s+(?=(?:\d+|one)\s)/i)
  if (parts.length === 1) return parts
  // "1 A, 1 B or 1 C": there the commas separate alternatives too, unless the part is a bundle.
  return parts.flatMap(p => (/ and /i.test(p) ? [p] : p.split(','))).filter(s => s.trim())
}

// ── Unit composition → slots ────────────────────────────────────────────────

export function parseUnitSlots(compositionLines: string[]): UnitSlot[] {
  // "1 Sergeant and 9 Troopers" OR "2 Sergeants and 18 Troopers": one unit at two sizes.
  const alternatives: string[][] = [[]]
  for (const line of compositionLines) {
    if (/^or:?$/i.test(stripHtml(line).trim())) alternatives.push([])
    else alternatives[alternatives.length - 1].push(line)
  }
  const [first, ...others] = alternatives.map(parseSlotLines)
  // Every alternative in the data lists the same roles in the same order (the names only differ
  // in number: "Hunting Wolf" / "Hunting Wolves"), so they are merged by position.
  const sameShape = others.filter(o => o.length === first.length)
  if (sameShape.length === 0) return first
  return first.map((slot, i) => ({
    role: slot.role,
    min: Math.min(slot.min, ...sameShape.map(o => o[i].min)),
    max: Math.max(slot.max, ...sameShape.map(o => o[i].max)),
    firstMax: slot.max,
  }))
}

function parseSlotLines(lines: string[]): UnitSlot[] {
  const slots: UnitSlot[] = []
  for (const line of lines) {
    const clean = stripHtml(line)
    // Lines like "1 Grenadier Sergeant and 9 Grenadiers" or "1 X, 7 Y and 1 Z" declare several roles at once.
    for (const part of clean.split(/,\s*|\s+and\s+/i)) {
      const segment = part.trim().replace(/\.+$/, '')
      // A range's dash is sometimes a non-ASCII hyphen/dash (U+2011 non-breaking hyphen, en/em
      // dash) rather than a plain "-" (e.g. Deathwatch's "0‑4 Kill Team Intercessors with..."),
      // which would otherwise silently fail to match and drop the role's slot entirely.
      const rangeMatch = segment.match(/^(\d+)\s*[-‑–—]\s*(\d+)\s+(.+)$/)
      const singleMatch = segment.match(/^(\d+)\s+(.+)$/)
      if (rangeMatch) {
        const role = rangeMatch[3].trim()
        if (/^models?(\s+maximum)?$/i.test(role)) continue
        slots.push({ role, min: parseInt(rangeMatch[1]), max: parseInt(rangeMatch[2]) })
      } else if (singleMatch) {
        const role = singleMatch[2].trim()
        if (/^models?(\s+maximum)?$/i.test(role)) continue
        const n = parseInt(singleMatch[1])
        slots.push({ role, min: n, max: n })
      }
    }
  }
  return slots
}

export function resolveRoleCounts(slots: UnitSlot[], totalModelCount: number): Record<string, number> {
  if (slots.length === 0) return {}
  if (slots.length === 1) return { [slots[0].role]: totalModelCount }
  const counts = slots.map(s => s.min)
  let remaining = totalModelCount - counts.reduce((a, b) => a + b, 0)
  let progress = true
  while (remaining > 0 && progress) {
    progress = false
    for (let i = 0; i < slots.length && remaining > 0; i++) {
      if (counts[i] < slots[i].max) {
        counts[i]++
        remaining--
        progress = true
      }
    }
  }
  return Object.fromEntries(slots.map((s, i) => [s.role, counts[i]]))
}

function matchRole(text: string, slots: UnitSlot[]): string | undefined {
  let norm = text.trim().replace(/^(the|this|any number(?:s)? of|each|up to \d+|one)\s+/i, '').trim()
  norm = norm.replace(/[’']s$/i, '').trim().toLowerCase()
  const exact = slots.find(s => s.role.toLowerCase() === norm)
  if (exact) return exact.role
  const singularize = (s: string) => (/ies$/i.test(s) ? s.slice(0, -3) + 'y' : s.replace(/s$/i, ''))
  const noS = singularize(norm)
  const byStem = slots.find(s => singularize(s.role.toLowerCase()) === noS)
  if (byStem) return byStem.role
  const candidates = slots.filter(
    s => norm.includes(s.role.toLowerCase()) || s.role.toLowerCase().includes(norm),
  )
  if (candidates.length === 1) return candidates[0].role
  return undefined
}

interface SubjectScope {
  scope: WeaponOptionRule['scope']
  roleName?: string
  fixedCount?: number
  scaleEvery?: number
  scaleGrant?: number
}

function parseSubjectScope(subjectRaw: string, slots: UnitSlot[]): SubjectScope {
  const subject = subjectRaw.trim()

  if (/^(every model|each model|all( of the)? models?( in (?:this|the) unit)?)$/i.test(subject)) {
    return { scope: 'all_models' }
  }

  if (/^this model$/i.test(subject)) {
    if (slots.length === 1) return { scope: 'role', roleName: slots[0].role }
    return { scope: 'unparsed' }
  }

  if (/^(this|the) unit$/i.test(subject)) {
    return { scope: 'fixed_count', fixedCount: 1 }
  }

  let m = subject.match(/^up to (\d+)\s+(.+)$/i)
  if (m) {
    const n = parseInt(m[1])
    const roleText = m[2].trim()
    if (/^models?$/i.test(roleText)) return { scope: 'fixed_count', fixedCount: n }
    const role = matchRole(roleText.replace(/\s+models?$/i, ''), slots)
    return role ? { scope: 'fixed_count', fixedCount: n, roleName: role } : { scope: 'unparsed' }
  }

  m = subject.match(/^any numbers? of (.+)$/i)
  if (m) {
    const roleText = m[1].trim()
    if (/^models?$/i.test(roleText)) return { scope: 'all_models' }
    const role = matchRole(roleText.replace(/\s+models?$/i, ''), slots)
    return role ? { scope: 'role', roleName: role } : { scope: 'unparsed' }
  }

  if (/^one model in (?:this|the) unit$/i.test(subject)) {
    return { scope: 'fixed_count', fixedCount: 1 }
  }

  m = subject.match(/^(\d+)\s+(.+)$/)
  if (m) {
    const n = parseInt(m[1])
    if (/^models?$/i.test(m[2].trim())) return { scope: 'fixed_count', fixedCount: n }
    const role = matchRole(m[2], slots)
    return { scope: 'fixed_count', fixedCount: n, roleName: role }
  }

  const role = matchRole(subject, slots)
  if (role) return { scope: 'role', roleName: role }

  return { scope: 'unparsed' }
}

/** FNV-1a, 32 bits: only has to tell apart the handful of option lines of one datasheet. */
function hashText(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

/** Saved rosters (and QR codes) key their picks by this id, so it must depend on nothing but the
 * option's own text: not on its position, nor on any other datasheet. Markup, case and punctuation
 * are ignored; rewording an option gives it a new id, which drops the saved pick rather than
 * applying it to a different option. Changing how this is computed orphans every saved pick. */
function ruleIdFor(raw: string): string {
  const words = stripHtml(raw).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return `wo-${hashText(words)}`
}

function makeRule(partial: Omit<WeaponOptionRule, 'id'>): WeaponOptionRule {
  return { id: ruleIdFor(partial.raw), ...partial }
}

/** Cuts a trailing clarifying sentence ("...with 1 power fist. That model's boltgun cannot be replaced.") down to the first sentence. */
function firstSentence(s: string): string {
  return s.split(/\.\s+(?=[A-Z])/)[0]
}

interface ReplaceClause {
  subjectRaw: string
  fromText: string
  tail: string
}

/** Matches the handful of phrasing templates GW uses for "swap weapon X for weapon Y". */
function matchReplaceClause(text: string): ReplaceClause | null {
  // ── "<subject> can (each) have its/their <weapon[s]> replaced with <...>" (tolerates "replace"/missing "be") ──
  let m = text.match(/^(.+?) can (?:each )?have (?:its|their) (.+?) (?:replaced|replace)(?:\s+with)?\s+(.+)$/i)
  // ── "<subject> can have each <weapon> it is equipped with replaced with <...>" ──
  if (!m) m = text.match(/^(.+?) can have each (.+?) it is equipped with replaced with (.+)$/i)
  // ── "each of <subject>'s <weapon[s]> can be replaced with <...>" ──
  if (!m) {
    const eachOf = text.match(/^each of (.+?)[’'](?:s)?\s+(.+?) can be replaced with (.+)$/i)
    if (eachOf) m = eachOf
  }
  // ── "<subject>'s <weapon[s]> can (each) be replaced with <...>" (tolerates "replace"/missing "be") ──
  if (!m) m = text.match(/^(.+?)[’'](?:s)?\s+(.+?) can(?: each)?(?: be)? (?:replaced|replace)(?:\s+with)?\s+(.+)$/i)
  // ── "<subject> can (each) replace one of its/their <weapon[s]> with <...>" ──
  if (!m) m = text.match(/^(.+?) can(?: each)? replace one of (?:its|their) (.+?) with:?\s*(.*)$/i)
  // ── "<subject> can (each) replace its/their <weapon[s]> with <...>" ──
  if (!m) m = text.match(/^(.+?) can(?: each)? replace (?:its|their) (.+?) with:?\s*(.*)$/i)
  if (!m) return null
  const [, subjectRaw, fromText, tail] = m
  return { subjectRaw, fromText, tail }
}

/**
 * Best-effort parser for GW's free-text wargear option lines. Covers the
 * dominant phrasing templates (replace/equip, single weapon, "one of the
 * following" lists, "any of the following" lists, fixed/scaling counts).
 * Anything it can't confidently parse comes back with scope 'unparsed' so
 * the UI can surface it as plain text instead of guessing at legality.
 */
export function parseWeaponOptionRules(
  options: UnitOption[],
  slots: UnitSlot[],
  weaponNames: string[] = [],
  /** The datasheet's own default loadout (`defaultWeaponNames`): lets "This model's excruciator cannons can
   * be replaced with 2 magma cutters" take away both cannons the model carries, not just one. */
  defaultWeapons: { name: string; count: number }[] = [],
): WeaponOptionRule[] {
  // Weapon profiles whose own name holds " and "/"," must not be split into two weapons.
  const known = weaponNames.map(n => n.toLowerCase().replace(/\s+[-–—]\s+\S.*$/, ''))
  const splitBundle = (text: string): string[] => splitBundleWith(text, known)
  const bundleQuantities = (text: string): number[] => bundleQuantitiesWith(text, known)
  const inlineChoices = (text: string): string[][] => inlineAlternatives(text).map(splitBundle)
  // "its A or B replaced with…": the model carries one of them, the pick takes one away. Only the plain case
  // (every side of the "or" is a single weapon) is read; "A, B or C" / "A or B and C" stay as they were.
  const parseFrom = (fromClean: string) => {
    const orSides = dropAsides(fromClean).split(/\s+or\s+/i)
    const anyOf = orSides.length > 1 && orSides.every(side => splitList(side, known).length === 1)
    return {
      anyOf,
      fromWeapons: anyOf ? orSides.flatMap(splitBundle) : splitBundle(fromClean),
      fromQty: anyOf ? orSides.flatMap(bundleQuantities) : bundleQuantities(fromClean),
    }
  }
  // How many of `name` (a weapon profile name, plural tolerated) the datasheet's default loadout carries.
  const weaponKey = (n: string): string => n.trim().toLowerCase().replace(/\s+[-–—]\s+\S.*$/, '').replace(/s$/, '')
  const defaultCarried = (name: string | undefined): number =>
    name === undefined ? 0 : defaultWeapons.filter(d => weaponKey(d.name) === weaponKey(name)).reduce((sum, d) => sum + d.count, 0)
  const footnoteLimit = options.map(o => parseChoiceLimit(stripHtml(o.description ?? ''))).find(l => l !== null) ?? null
  const rules = options.map(opt => {
    const raw = opt.description ?? ''
    const list = extractListItems(raw)
    const head = list ? list.head : stripHtml(raw)

    // ── "for every N models in this unit, M model(s) ... can be equipped with ..." ──
    const scaling = head.match(
      new RegExp(`for every ${NUM_PATTERN} models? in (?:this|the) unit,\\s*${NUM_PATTERN} .+?\\bcan (?:each )?be equipped with\\b`, 'i'),
    )
    if (scaling) {
      const choices = list
        ? list.items.map(splitBundle)
        : inlineChoices(firstSentence(head.split(/can (?:each )?be equipped with/i).pop() ?? ''))
      return makeRule({
        raw,
        scope: 'scaling',
        scaleEvery: parseCount(scaling[1]),
        scaleGrant: parseCount(scaling[2]),
        kind: 'add',
        fromWeapons: [],
        choices,
        exclusive: true,
        maxStack: 1,
        allowRepeatChoice: false,
      })
    }

    // ── "for every N models in this unit, (up to) M <subject> ... replaced with ..." ──
    const scalingPrefix = head.match(
      new RegExp(`^for every ${NUM_PATTERN} models? in (?:this|the) unit,\\s*(?:up to )?${NUM_PATTERN} (.+)$`, 'i'),
    )
    if (scalingPrefix) {
      const [, every, grant, rest] = scalingPrefix
      const clause = matchReplaceClause(rest)
      if (clause) {
        const { anyOf, fromWeapons } = parseFrom(clause.fromText.replace(/\beach\b/i, '').trim())
        const choices = list ? list.items.map(splitBundle) : inlineChoices(firstSentence(clause.tail))
        return makeRule({
          raw,
          scope: 'scaling',
          scaleEvery: parseCount(every),
          scaleGrant: parseCount(grant),
          kind: 'replace',
          fromWeapons,
          ...(anyOf ? { fromAnyOf: true } : {}),
          choices,
          exclusive: true,
          maxStack: 1,
          allowRepeatChoice: false,
        })
      }
    }

    // ── "<subject> can be equipped as <Name>, replacing its/their <weapon[s]> with <...>" — a
    // squad model becoming a named character (e.g. a Chapter Champion), not just a weapon swap.
    // The captured <Name> becomes the rule's display label, used in place of the generic
    // "<fromWeapons> → (N disponible)" text this component builds for a plain weapon-for-weapon
    // option (see WeaponOptionsEditor's RuleEditor). ──
    const namedRoleMatch = head.match(
      /^(.+?) can be equipped as (?:the |an? )?(.+?), replacing (?:its|their) (.+?) with (.+)$/i,
    )
    if (namedRoleMatch) {
      const [, subjectRaw, label, fromText, tail] = namedRoleMatch
      const { scope, roleName, fixedCount } = parseSubjectScope(subjectRaw, slots)
      const fromWeapons = splitBundle(fromText.replace(/\beach\b/i, '').trim())
      const choices = list ? list.items.map(splitBundle) : inlineChoices(firstSentence(tail))
      return makeRule({
        raw,
        scope,
        roleName,
        fixedCount,
        kind: 'replace',
        fromWeapons,
        choices,
        exclusive: true,
        maxStack: 1,
        allowRepeatChoice: false,
        label,
      })
    }

    // ── "<subject> can (each) have/replace its/their <weapon[s]> (replaced) with <...>" ──
    const replaceClause = matchReplaceClause(head)
    if (replaceClause) {
      const { subjectRaw, fromText, tail } = replaceClause
      const { scope, roleName, fixedCount } = parseSubjectScope(subjectRaw, slots)
      const fromClean = fromText.replace(/\beach\b/i, '').trim()
      const { anyOf, fromWeapons, fromQty } = parseFrom(fromClean)
      const choices = list ? list.items.map(splitBundle) : inlineChoices(firstSentence(tail))
      // A lone model's weapon written in the plural with no number ("This model's excruciator cannons can be
      // replaced…") means every one of them: take as many away as the loadout says it carries. "Each of this
      // model's X" is per weapon, so it stays 1 each.
      if (!anyOf && scope === 'role' && slots.length === 1 && /^\s*this model\b/i.test(head) && !/\beach\b/i.test(head)) {
        splitList(fromClean, known).forEach((part, i) => {
          if (/^\s*(?:up to )?\d+\s/i.test(part)) return
          const carried = defaultCarried(fromWeapons[i])
          if (carried > 1) fromQty[i] = carried
        })
      }
      const choiceQty = list ? list.items.map(bundleQuantities) : inlineAlternatives(firstSentence(tail)).map(bundleQuantities)
      const hasQty = [...fromQty, ...choiceQty.flat()].some(q => q > 1)
      return makeRule({
        raw,
        scope,
        roleName,
        fixedCount,
        kind: 'replace',
        fromWeapons,
        ...(anyOf ? { fromAnyOf: true } : {}),
        choices,
        ...(hasQty ? { fromQty, choiceQty } : {}),
        exclusive: true,
        maxStack: 1,
        allowRepeatChoice: false,
      })
    }

    // ── "<subject> can (each) be equipped with up to N of the following[, ...duplicates...]: <ul>" ──
    let m = head.match(new RegExp(`^(.+?) can(?: each)? be equipped with:?\\s*up to ${NUM_PATTERN} of the following\\b`, 'i'))
    if (m && list) {
      const [, subjectRaw, nStr] = m
      const { scope, roleName, fixedCount } = parseSubjectScope(subjectRaw, slots)
      const cannotDuplicate = /cannot take duplicate|cannot be equipped with duplicate/i.test(head)
      const allowRepeatChoice = !cannotDuplicate && /\bcan take duplicate/i.test(head)
      return makeRule({
        raw,
        scope,
        roleName,
        fixedCount,
        kind: 'add',
        fromWeapons: [],
        choices: list.items.map(splitBundle),
        exclusive: false,
        maxStack: parseCount(nStr),
        allowRepeatChoice,
      })
    }

    // ── "<subject> can be equipped with up to N <weapon>." (repeatable single weapon) ──
    m = head.match(new RegExp(`^(.+?) can(?: each)? be equipped with:?\\s*up to ${NUM_PATTERN} (.+)$`, 'i'))
    if (m) {
      const [, subjectRaw, nStr, weaponText] = m
      const { scope, roleName, fixedCount } = parseSubjectScope(subjectRaw, slots)
      return makeRule({
        raw,
        scope,
        roleName,
        fixedCount,
        kind: 'add',
        fromWeapons: [],
        choices: inlineChoices(weaponText),
        exclusive: false,
        maxStack: parseCount(nStr),
        allowRepeatChoice: true,
      })
    }

    // ── "<subject> can be equipped with any of the following: <ul>" (independent adds) ──
    m = head.match(/^(.+?) can(?: each)? be equipped with:?\s*any of the following:?$/i)
    if (m && list) {
      const { scope, roleName, fixedCount } = parseSubjectScope(m[1], slots)
      return makeRule({
        raw,
        scope,
        roleName,
        fixedCount,
        kind: 'add',
        fromWeapons: [],
        choices: list.items.map(splitBundle),
        exclusive: false,
        maxStack: list.items.length,
        allowRepeatChoice: false,
      })
    }

    // ── "<subject> can be equipped with <W> or can replace <Y> with <W>" — a vehicle with a
    // single mount point that's either kept as-is plus an extra <W>, or swapped for <W>.
    // Both branches end with exactly one more <W> than the base loadout, so it behaves like
    // a plain add of <W> regardless of which wording the player followed. ──
    const addOrReplace = head.match(/^(.+?) can be equipped with (.+?) or can replace (.+?) with \2\.?$/i)
    if (addOrReplace) {
      const [, subjectRaw, weaponText] = addOrReplace
      const { scope, roleName, fixedCount } = parseSubjectScope(subjectRaw, slots)
      return makeRule({
        raw,
        scope,
        roleName,
        fixedCount,
        kind: 'add',
        fromWeapons: [],
        choices: inlineChoices(weaponText),
        exclusive: true,
        maxStack: 1,
        allowRepeatChoice: false,
      })
    }

    // ── "<subject> can/must be equipped with one of the following: <ul>" / "<subject> can be equipped with <weapon>." ──
    m = head.match(/^(.+?) (?:can(?: each)?|must) be equipped with:?\s*(?:one of the following:?|(.+))$/i)
    if (m) {
      const [, subjectRaw, inlineWeapon] = m
      const { scope, roleName, fixedCount } = parseSubjectScope(subjectRaw, slots)
      const choices = list ? list.items.map(splitBundle) : inlineChoices(firstSentence(inlineWeapon ?? ''))
      return makeRule({
        raw,
        scope,
        roleName,
        fixedCount,
        kind: 'add',
        fromWeapons: [],
        choices,
        exclusive: true,
        maxStack: 1,
        allowRepeatChoice: false,
      })
    }

    return makeRule({
      raw,
      scope: 'unparsed',
      kind: 'add',
      fromWeapons: [],
      choices: [],
      exclusive: true,
      maxStack: 1,
      allowRepeatChoice: false,
    })
  })

  // "You cannot select the same weapon more than twice per unit": a limit on how many times one
  // choice of the list may be taken, stated once in a footnote and flagged on the rule by a lone "*".
  // A limit written in the rule's own text (Raptors' "(you cannot select the same option more than
  // once)") counts too.
  options.forEach((opt, i) => {
    const rule = rules[i]
    if (rule.scope === 'unparsed' || rule.choices.length < 2) return
    const head = stripHtml((extractListItems(opt.description ?? '')?.head ?? opt.description) ?? '')
    const limit = (/(?<!\*)\*(?!\*)/.test(head) ? footnoteLimit : null) ?? parseChoiceLimit(head)
    if (!limit) return
    rule.maxPerChoice = limit.max
    if (limit.from) rule.maxPerChoiceFrom = limit.from
  })

  // The same line twice in one datasheet: the repeats are numbered.
  const seen = new Map<string, number>()
  for (const rule of rules) {
    const n = (seen.get(rule.id) ?? 0) + 1
    seen.set(rule.id, n)
    if (n > 1) rule.id = `${rule.id}-${n}`
  }
  return rules
}

const TIMES: Record<string, number> = { once: 1, twice: 2 }

/** The footnote that bounds repeated picks of one choice ("* You cannot select the same weapon
 * from this list more than twice per unit") — consumed by `parseWeaponOptionRules`, so it needs no
 * "revisar manualmente" line of its own. */
export function isChoiceLimitFootnote(raw: string): boolean {
  return /^\*+\s*you cannot select the same (?:weapon|option)\b/i.test(stripHtml(raw))
}

/** "...the same weapon more than once per unit unless it contains 20 models, in which case ...
 * more than twice per unit" → `{ max: 1, from: { models: 20, max: 2 } }`; no such wording → null. */
function parseChoiceLimit(text: string): { max: number; from?: { models: number; max: number } } | null {
  const base = text.match(/you cannot select the same (?:weapon|option)\b.*?more than (once|twice)/i)
  if (!base) return null
  const up = text.match(/contains (\d+) models?,?\s+in which case\b.*?more than (once|twice)/i)
  return {
    max: TIMES[base[1].toLowerCase()],
    ...(up ? { from: { models: parseInt(up[1], 10), max: TIMES[up[2].toLowerCase()] } } : {}),
  }
}

export function ruleEligibleCount(
  rule: WeaponOptionRule,
  roleCounts: Record<string, number>,
  totalModelCount: number,
): number {
  switch (rule.scope) {
    case 'role':
      return rule.roleName ? roleCounts[rule.roleName] ?? 0 : 0
    case 'fixed_count':
      return Math.min(rule.fixedCount ?? 0, rule.roleName ? roleCounts[rule.roleName] ?? 0 : totalModelCount)
    case 'scaling':
      return Math.floor(totalModelCount / (rule.scaleEvery || 1)) * (rule.scaleGrant ?? 0)
    case 'all_models':
      return totalModelCount
    case 'unparsed':
    default:
      return 0
  }
}
