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
