import type { Weapon } from '@/types'

/** Ability badges a weapon profile shows (Torrent, Blast 2, Melta 2, ...). */
export function weaponBadges(weapon: Weapon): string[] {
  const badges: string[] = []
  if (weapon.isTorrent)           badges.push('Torrent')
  if (weapon.isBlast)             badges.push(weapon.blastValue ? `Blast ${weapon.blastValue}` : 'Blast')
  if (weapon.isDevastatingWounds) badges.push('Dev. Wounds')
  if (weapon.isLethalHits)        badges.push('Lethal Hits')
  if (weapon.isHeavy)             badges.push('Heavy')
  if (weapon.isTwinLinked)        badges.push('Twin-Linked')
  if (weapon.isMelta)             badges.push(`Melta ${weapon.meltaValue}`)
  if (weapon.sustainedHitsValue > 0) badges.push(`Sustained ${weapon.sustainedHitsValue}`)
  weapon.antiEntries.forEach(e => badges.push(`Anti-${e.keyword} ${e.threshold}+`))
  if (weapon.isAssault)           badges.push('Assault')
  if (weapon.rapidFireValue)      badges.push(`Rapid Fire ${weapon.rapidFireValue}`)
  if (weapon.isHazardous)         badges.push('Hazardous')
  if (weapon.isPistol)            badges.push('Pistol')
  if (weapon.isPsychic)           badges.push('Psychic')
  if (weapon.isPrecision)         badges.push('Precision')
  if (weapon.isOneShot)           badges.push('One Shot')
  if (weapon.isIndirectFire)      badges.push('Indirect Fire')
  if (weapon.isExtraAttacks)      badges.push('Extra Attacks')
  if (weapon.isLance)             badges.push('Lance')
  if (weapon.isConversion)        badges.push('Conversion')
  if (weapon.isCloseQuarters)     badges.push('Close-Quarters')
  if (weapon.cleaveValue > 0)     badges.push(`Cleave ${weapon.cleaveValue}`)
  return badges
}
