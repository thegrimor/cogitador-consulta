import type { Datasheet, Weapon } from '@/types'

// Firing Deck (core-rules UA005): al disparar, el TRANSPORT tiene además un arma de disparo (no
// [ONE SHOT]) de hasta X miniaturas embarcadas. Quién cabe dentro solo está en el texto de su
// habilidad "Transport".

const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/[’‘]/g, "'").replace(/[‑–]/g, '-')
  .replace(/\s+/g, ' ').trim().toUpperCase()

export function firingDeckSlots(ds: Datasheet): number {
  for (const a of ds.abilities) {
    const m = /^firing deck (\d+)/i.exec(a.name.trim())
    if (m) return Number(m[1])
  }
  return 0
}

const tagsOf = (ds: Datasheet) => [...ds.keywords, ...ds.factionKeywords, ds.name].map(plain)
const word = (term: string) => new RegExp(`(^|\\s)${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}S?(?=\\s|$)`, 'g')

/** "ADEPTUS ASTARTES INFANTRY": cada palabra tiene que ser una keyword (o el nombre) de la unidad. */
function covers(ds: Datasheet, phrase: string): boolean {
  let rest = phrase
  for (const tag of tagsOf(ds).sort((a, b) => b.length - a.length)) rest = rest.replace(word(tag.replace(/S$/, '')), ' ')
  return rest.trim() === ''
}

/** Si la unidad puede embarcar en el transporte, según el texto de este (sin contar la capacidad). */
export function canEmbark(transport: Datasheet, passenger: Datasheet): boolean {
  const ability = transport.abilities.find(a => /^transport/i.test(a.name))
  if (!ability) return false
  const text = plain(ability.description)
  const allowed = /CAPACITY OF \d+ (.*?)(?:\.|$)/.exec(text)?.[1]
  if (!allowed) return false

  const listed = /^MODELS FROM THE FOLLOWING UNITS: (.*)$/.exec(allowed)?.[1]
  const fits = listed
    ? listed.split(',').map(n => n.trim()).includes(plain(passenger.name))
    : allowed.split(/\s*\bMODELS\b/)[0].split(' AND ').some(phrase => covers(passenger, phrase))
  if (!fits) return false

  const tags = tagsOf(passenger)
  return ![...text.matchAll(/(?:CANNOT TRANSPORT|EXCLUDING) (.*?)[.)]/g)].some(m =>
    m[1].replace(/\s*\b(MODELS|UNITS)\b/g, '').split(/,|\/| OR | AND /)
      .map(t => t.trim().replace(/^THE /, ''))
      .some(term => term && tags.some(tag => word(term).test(tag))))
}

/** Cuántos de los X huecos ocupa cada arma de esta unidad (las escuadras de armas pesadas, dos). */
export const deckCost = (passenger: Datasheet) =>
  passenger.abilities.some(a => a.name.trim().toUpperCase() === 'EMBARKING') ? 2 : 1

const ranged = (w: Weapon) => w.range.trim().toLowerCase() !== 'melee' && !w.isOneShot

export function passengersFor(transport: Datasheet, datasheets: Datasheet[]): Datasheet[] {
  if (!firingDeckSlots(transport)) return []
  return datasheets.filter(ds => ds.weapons.some(ranged) && canEmbark(transport, ds))
}

// Una copia estable por arma: la selección se compara por referencia.
const copies = new WeakMap<Weapon, Weapon>()

function deckWeapon(w: Weapon, passenger: Datasheet): Weapon {
  let copy = copies.get(w)
  if (!copy) {
    copy = { ...w, name: `${w.name} (${passenger.name})`, deck: { unitId: passenger.id, name: w.name, cost: deckCost(passenger) } }
    copies.set(w, copy)
  }
  return copy
}

/** El transporte con las armas que le prestan las unidades embarcadas. */
export function withFiringDeck(transport: Datasheet, passengers: Datasheet[]): Datasheet {
  const borrowed = passengers.filter(p => canEmbark(transport, p))
    .flatMap(p => p.weapons.filter(ranged).map(w => deckWeapon(w, p)))
  return borrowed.length && firingDeckSlots(transport) ? { ...transport, weapons: [...transport.weapons, ...borrowed] } : transport
}

/** Recorta las copias prestadas a los X huecos; manda lo último que ha pedido el jugador (`priority`). */
export function fitDeck<T extends { weapon: Weapon; count: number }>(shots: T[], slots: number, priority?: number): T[] {
  let free = slots
  const counts = shots.map(s => s.count)
  const order = shots.map((_, i) => i).sort((a, b) => Number(b === priority) - Number(a === priority))
  for (const i of order) {
    const deck = shots[i].weapon.deck
    if (!deck) continue
    counts[i] = Math.min(counts[i], Math.floor(free / deck.cost))
    free -= counts[i] * deck.cost
  }
  return shots.flatMap((s, i) => (counts[i] > 0 ? [{ ...s, count: counts[i] }] : []))
}
