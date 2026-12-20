import type { Weapon } from '@/types'
import { weaponBadges } from '@/core/utils/weaponBadges'

/** Pieces shared by the weapon tables (`WeaponSelector`) and the grouped loadout editor
 * (`WeaponOptionsEditor`), so a weapon's stat line looks the same in both. */

export function Badge({ label }: { label: string }) {
  return (
    <span className="text-[7px] uppercase font-mono px-1 py-0.5 bg-crimson/20 border border-crimson/40 text-crimson-bright leading-none whitespace-nowrap">
      {label}
    </span>
  )
}

export function WeaponStatBox({ label, value, dim }: { label: string; value: string | number; dim?: boolean }) {
  return (
    <div className={`flex flex-col items-center border px-1.5 py-0.5 min-w-[32px] ${dim ? 'border-rim-bright/50 bg-surface-3/40' : 'border-rim-bright bg-surface-3'}`}>
      <span className={`text-[8px] font-mono uppercase leading-none ${dim ? 'text-parchment-dim/70' : 'text-parchment-dim'}`}>{label}</span>
      <span className={`text-[11px] font-display leading-tight mt-0.5 whitespace-nowrap ${dim ? 'text-parchment-dim' : 'text-parchment'}`}>{value}</span>
    </div>
  )
}

/** The six stat boxes (Rango / A / HA|HP / F / AP / D) of one weapon profile. */
export function WeaponStatBoxes({ weapon, dim }: { weapon: Weapon; dim?: boolean }) {
  const isMelee = weapon.range.toLowerCase() === 'melee'
  return (
    <div className="flex flex-wrap gap-px">
      <WeaponStatBox label="Rango" value={weapon.range} dim={dim} />
      <WeaponStatBox label="A"     value={weapon.A}     dim={dim} />
      <WeaponStatBox label={isMelee ? 'HA' : 'HP'} value={weapon.bsWs} dim={dim} />
      <WeaponStatBox label="F"     value={weapon.S}     dim={dim} />
      <WeaponStatBox label="AP"    value={weapon.AP}    dim={dim} />
      <WeaponStatBox label="D"     value={weapon.D}     dim={dim} />
    </div>
  )
}

/** A profile's stat boxes plus its ability badges. */
export function WeaponProfileStats({ weapon, dim }: { weapon: Weapon; dim?: boolean }) {
  const badges = weaponBadges(weapon)
  return (
    <div className="space-y-1">
      <WeaponStatBoxes weapon={weapon} dim={dim} />
      {badges.length > 0 && (
        <div className={`flex flex-wrap gap-1 ${dim ? 'opacity-70' : ''}`}>
          {badges.map(b => <Badge key={b} label={b} />)}
        </div>
      )}
    </div>
  )
}
