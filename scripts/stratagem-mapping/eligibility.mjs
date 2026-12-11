// Reads who a stratagem can target from its own card text ("TARGET: That KABALITE WARRIORS
// unit."), as a requirement over a datasheet's keywords and name. It never guesses: a word
// that is no keyword or unit name makes the whole stratagem `unresolved`.

// A slash between two of these only alternates that word ("INFANTRY/MOUNTED THOUSAND SONS
// PSYKER"); any other slash separates whole phrases ("HAVOCS/OBLITERATORS").
const CATEGORY_WORDS = new Set(['infantry', 'mounted', 'monster', 'vehicle', 'character', 'walker'])

const FILLER = new Set(['a', 'an', 'friendly', 'engaged', 'unengaged', 'two', 'other'])

const stem = word => word.toLowerCase().replace(/[’']/g, "'").replace(/‑/g, '-').replace(/s$/, '')
const normalise = phrase => phrase.trim().split(/\s+/).map(stem).join(' ')

function plainText(html) {
  return html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ')
}

function section(text, label) {
  const match = text.match(new RegExp(`\\b${label}:\\s*(.*?)(?=\\b(?:WHEN|TARGET|EFFECT|RESTRICTIONS):|$)`))
  return match ? match[1].trim() : ''
}

/** The words between "friendly"/"that"/"one" and "unit"/"model", one entry per mention. */
function nounPhrases(text, starters = 'friendly|that|one|two') {
  const pattern = new RegExp(`\\b(?:${starters})\\b((?:(?!\\b(?:units?|models?|friendly)\\b)[^.;:()])*?)\\b(?:units?|models?)\\b`, 'gi')
  const phrases = []
  for (const [, inner] of text.matchAll(pattern)) {
    const words = inner.trim().split(/\s+/).filter(Boolean)
    if (words.some(w => w.toLowerCase() === 'enemy')) continue
    while (words.length && FILLER.has(words[0].toLowerCase())) words.shift()
    // Cards capitalise unit descriptions; "that was selected as the target …" is just prose.
    if (/^[A-ZÀ-Ý]/.test(words[0] ?? '')) phrases.push(words.join(' '))
  }
  return phrases
}

export function unitTerms(unit) {
  const terms = new Set([unit.name, ...unit.keywords, ...unit.factionKeywords].map(normalise))
  if (unit.role === 'Characters') terms.add('character')
  return terms
}

/** Splits a run of words into known keywords/unit names; every element is a set of ORed terms. */
function segment(words, vocabulary) {
  if (!words.length) return []
  const [first] = words
  if (Array.isArray(first)) {
    const rest = segment(words.slice(1), vocabulary)
    return rest && [first, ...rest]
  }
  for (let length = words.length; length > 0; length--) {
    const head = words.slice(0, length)
    if (head.some(Array.isArray)) continue
    const term = head.join(' ')
    if (!vocabulary.has(term)) continue
    const rest = segment(words.slice(length), vocabulary)
    if (rest) return [[term], ...rest]
  }
  return null
}

/** "A B/C D" → alternative requirements, or null when some word is unknown. */
function parsePhrase(phrase, vocabulary) {
  const words = []
  const parts = phrase.replace(/\s*\/\s*/g, ' / ').split(/\s+/).filter(Boolean).map(w => (w === '/' ? w : stem(w)))
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== '/') { words.push(parts[i]); continue }
    const previous = words.at(-1)
    const next = parts[i + 1]
    const previousOptions = Array.isArray(previous) ? previous : [previous]
    if (previousOptions.every(w => CATEGORY_WORDS.has(w)) && CATEGORY_WORDS.has(next)) {
      words[words.length - 1] = [...previousOptions, next]
      i++
    } else {
      words.push('/')
    }
  }
  const alternatives = [[]]
  for (const word of words) {
    if (word === '/') alternatives.push([])
    else alternatives.at(-1).push(word)
  }
  const parsed = alternatives.map(a => segment(a, vocabulary))
  return parsed.every(Boolean) ? parsed : null
}

export function readEligibility(stratagem, units, { aliases = {} } = {}) {
  const vocabulary = new Set(['character'])
  for (const unit of units) for (const term of unitTerms(unit)) vocabulary.add(term)

  let text = plainText(stratagem.description)
  for (const [from, to] of Object.entries(aliases)) text = text.replaceAll(from, to)

  const excluded = []
  const takeExclusions = source => source
    .replace(/\(excluding ([^)]*?) (?:units?|models?)\)/gi, (_, list) => { excluded.push(...list.split(/,| or | and /)); return '' })
    .replace(/\bnon-([A-Z]+),?/g, (_, word) => { excluded.push(word); return '' })

  const target = takeExclusions(section(text, 'TARGET'))
  // "That unit" points back at whoever WHEN names; so does a stratagem that targets the enemy.
  const refersToWhen = !target || /^(that\b|one enemy\b)/i.test(target)
  let phrases = nounPhrases(target)
  if (!phrases.length && refersToWhen) {
    const when = takeExclusions(section(text, 'WHEN'))
    phrases = nounPhrases(when)
    // "when a KILL TEAM unit is selected": no "friendly" to anchor on.
    if (!phrases.length) phrases = nounPhrases(when, 'a|an')
  }

  const unknown = []
  const parse = list => list.flatMap(phrase => {
    const parsed = parsePhrase(phrase, vocabulary)
    if (!parsed) unknown.push(phrase)
    return parsed ?? []
  })
  const alternatives = parse(phrases.flatMap(p => p.split(/,| or | and /i)).filter(p => p.trim()))
  const exclude = parse(excluded.filter(p => p.trim()))

  if (unknown.length) return { unresolved: `unknown unit description: ${unknown.join(' | ')}` }
  return { alternatives, exclude }
}

export function isEligible(unit, { alternatives, exclude }, { allyKeywords = [] } = {}) {
  const terms = unitTerms(unit)
  const satisfies = requirement => requirement.every(options => options.some(term => terms.has(term)))
  if (exclude.some(satisfies)) return false
  // An allied copy only gets what names its own army ("That ADEPTUS MECHANICUS unit").
  const own = allyKeywords.map(normalise).filter(keyword => terms.has(keyword))
  if (own.length) return alternatives.some(a => satisfies(a) && a.some(options => options.some(term => own.includes(term))))
  return alternatives.length === 0 || alternatives.some(satisfies)
}

// Same rules as src/core/constants/factionFamily.ts and chapters.ts.
const CHAPTERS = ['black-templars', 'blood-angels', 'dark-angels', 'deathwatch', 'space-wolves']
const SUCCESSOR_CHAPTERS = ['Ultramarines', 'Imperial Fists', 'Iron Hands', 'Raven Guard', 'Salamanders', 'White Scars']

/** Every datasheet that can be on the table with this faction's detachments. */
export function fieldableDatasheets(factionId, factions) {
  const own = factions[factionId].datasheets
  if (factionId === 'space-marines') return [...own, ...CHAPTERS.flatMap(id => factions[id]?.datasheets ?? [])]
  if (!CHAPTERS.includes(factionId)) return own
  const inherited = factions['space-marines'].datasheets
    .filter(ds => !ds.factionKeywords.some(k => SUCCESSOR_CHAPTERS.includes(k)))
  return [...own, ...inherited]
}
