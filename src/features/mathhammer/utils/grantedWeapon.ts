import type { Datasheet, Enhancement } from '@/types'

/** The datasheet with the weapon its Enhancement grants, one copy, ready to be picked. */
export function withGrantedWeapon(datasheet: Datasheet, enhancement: Enhancement | null | undefined): Datasheet {
  const weapon = enhancement?.grantsWeapon
  if (!weapon) return datasheet
  const one = { name: weapon.name, count: 1 }
  return {
    ...datasheet,
    weapons: [...datasheet.weapons, weapon],
    defaultWeaponNames: [...datasheet.defaultWeaponNames, one],
    defaultWeaponGroups: datasheet.defaultWeaponGroups.length
      ? [...datasheet.defaultWeaponGroups, { fixedCount: 1, weapons: [one] }]
      : [],
  }
}
