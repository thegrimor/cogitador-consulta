import type { Weapon } from '@/types'

interface SavedSelection {
  weaponKeys?: string[]
  /** Formato antiguo: solo el número de línea. */
  weaponLines?: number[]
  weaponQuantities?: Record<string, number>
}

/** `line` se repite dentro de muchas fichas, así que no identifica un arma por sí solo. */
export function weaponKey(w: Weapon): string {
  return `${w.line}:${w.name}:${w.range}`
}

/** Armas de la unidad que estaban elegidas según lo guardado en `localStorage`. */
export function restoreUnitWeapons(weapons: Weapon[], saved: SavedSelection): Weapon[] {
  if (saved.weaponKeys) {
    const keys = new Set(saved.weaponKeys)
    return weapons.filter(w => keys.has(weaponKey(w)))
  }

  // Formato antiguo: cuando varias armas comparten línea, las claves de cantidad
  // (`unit:línea:nombre`) indican cuáles se eligieron.
  const quantities = saved.weaponQuantities ?? {}
  const chosen = new Set<Weapon>()
  const lines = saved.weaponLines ?? []
  for (const line of new Set(lines)) {
    const wanted = lines.filter(l => l === line).length
    const candidates = weapons.filter(w => w.line === line)
    const known = candidates.filter(w => `unit:${w.line}:${w.name}` in quantities)
    // Sin pista de la unidad y con una de un personaje: el arma guardada era la suya.
    if (known.length === 0 && Object.keys(quantities).some(k => k.startsWith(`char:${line}:`))) continue
    const ordered = [...known, ...candidates.filter(w => !known.includes(w))]
    ordered.slice(0, wanted).forEach(w => chosen.add(w))
  }
  return weapons.filter(w => chosen.has(w))
}

/** Saves older than qtyVersion 2 stored ×1 for weapons with several profiles (selected or not), and
 * counted an attached character's weapons with the unit's size: drop both so they are recomputed. */
export function cleanSavedQuantities(
  saved: { qtyVersion?: number; weaponQuantities?: Record<string, number> },
  unitWeapons: Weapon[],
  defaultQty: (w: Weapon) => number,
): Record<string, number> {
  const quantities = { ...saved.weaponQuantities }
  if (saved.qtyVersion === 2) return quantities
  for (const key of Object.keys(quantities)) if (key.startsWith('char:')) delete quantities[key]
  for (const w of unitWeapons) {
    const key = `unit:${w.line}:${w.name}`
    if (quantities[key] === 1 && defaultQty(w) > 1) delete quantities[key]
  }
  return quantities
}

/** The selected weapons that still belong to the attacking unit or its attached character. */
export function ownedWeapons(selected: Weapon[], unit: { weapons: Weapon[] } | null, character: { weapons: Weapon[] } | null): Weapon[] {
  return selected.filter(w => unit?.weapons.includes(w) || character?.weapons.includes(w))
}

/** Drops the saved state of the attached character's weapons (`char:` keys). */
export function withoutCharacterKeys(keys: string[]): string[] {
  return keys.filter(k => !k.startsWith('char:'))
}
