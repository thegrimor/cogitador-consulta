import type { Datasheet, Weapon } from '@/types'
import { weaponBaseName } from '@/core/utils/roster'

// [CLOSE-QUARTERS] / [PISTOL]: salvo MONSTER y VEHICLE, cada miniatura dispara sus pistolas o sus
// otras armas de disparo, no ambas. Lo usan la página de Mathhammer y el chat.

export interface Shot {
  weapon: Weapon
  count: number
  fromCharacter: boolean
}

const isSidearm = (w: Weapon) => w.isCloseQuarters || w.isPistol
const isRanged = (w: Weapon) => w.range.trim().toLowerCase() !== 'melee'

/** Cuántas miniaturas hacen falta para disparar `count` copias del arma. */
function perModel(sheet: Datasheet, weapon: Weapon): number {
  const name = weaponBaseName(weapon.name)
  return Math.max(1, sheet.defaultWeaponNames.find(d => weaponBaseName(d.name) === name)?.count ?? 1)
}

/**
 * Las copias que puede disparar de verdad la unidad. Manda lo último que ha pedido el jugador
 * (`priority`, un índice de `shots`): las del otro tipo se quedan con las miniaturas que sobren.
 * Sin `priority` mandan las armas que no son pistolas.
 */
export function legalShots<T extends Shot>(
  shots: T[],
  sheets: { unit: Datasheet; character?: Datasheet | null; models?: number },
  priority?: number,
): T[] {
  const counts = shots.map(s => s.count)
  for (const fromCharacter of [false, true]) {
    const sheet = fromCharacter ? sheets.character : sheets.unit
    if (!sheet || sheet.keywords.some(k => /^(monster|vehicle)$/i.test(k))) continue
    const mine = shots.map((_, i) => i).filter(i => shots[i].fromCharacter === fromCharacter && isRanged(shots[i].weapon))
    const sidearms = mine.filter(i => isSidearm(shots[i].weapon))
    const others = mine.filter(i => !isSidearm(shots[i].weapon))
    if (!sidearms.length || !others.length) continue

    const need = (i: number) => Math.ceil(shots[i].count / perModel(sheet, shots[i].weapon))
    const wanted = priority !== undefined && sidearms.includes(priority) ? sidearms : others
    const rest = wanted === sidearms ? others : sidearms
    // La unidad es al menos la mínima y tan grande como pida el tipo que más miniaturas usa.
    const models = fromCharacter ? Math.max(1, sheet.modelCountMin)
      : sheets.models ?? Math.max(sheet.modelCountMin || 1, ...mine.map(need))
    const free = Math.max(0, models - Math.max(...wanted.map(need)))
    for (const i of rest) counts[i] = Math.min(counts[i], free * perModel(sheet, shots[i].weapon))
  }
  return shots.flatMap((s, i) => (counts[i] > 0 ? [{ ...s, count: counts[i] }] : []))
}
