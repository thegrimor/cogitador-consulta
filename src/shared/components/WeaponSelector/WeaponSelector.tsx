import type { Weapon } from '@/types'
import { weaponBaseName, type SquadWeaponSplit } from '@/core/utils/roster'
import { weaponBadges } from '@/core/utils/weaponBadges'
import { Badge, WeaponStatBox } from './WeaponProfile'

interface Props {
  weapons: Weapon[]
  quantities: Map<string, number>
  /** Unit with a boss model: show "Jefe" and "Normales" as separate tables, each listing every
   * profile, dimmed when that group doesn't carry it (`quantities` is ignored). */
  split?: SquadWeaponSplit | null
  /** Battle view: list only the profiles the unit carries. */
  carriedOnly?: boolean
}

function WeaponRow({ weapon, qty, alt }: { weapon: Weapon; qty: number; alt: boolean }) {
  const active = qty > 0
  const isMelee = weapon.range.toLowerCase() === 'melee'
  const badges = weaponBadges(weapon)

  return (
    <div className={`px-2.5 py-1.5 ${alt ? 'bg-surface-3/50' : 'bg-surface-2'}`}>
      <p className={`text-[11px] font-display uppercase tracking-wide mb-1 flex items-center gap-1.5 ${active ? 'text-parchment' : 'text-parchment-dim'}`}>
        {active && <span className="text-crimson-bright font-bold text-[10px]">x{qty}</span>}
        {weapon.name}
      </p>
      <div className="flex flex-wrap gap-px mb-1">
        <WeaponStatBox label="Rango" value={weapon.range} dim={!active} />
        <WeaponStatBox label="A"     value={weapon.A}     dim={!active} />
        <WeaponStatBox label={isMelee ? 'HA' : 'HP'} value={weapon.bsWs} dim={!active} />
        <WeaponStatBox label="F"     value={weapon.S}     dim={!active} />
        <WeaponStatBox label="AP"    value={weapon.AP}    dim={!active} />
        <WeaponStatBox label="D"     value={weapon.D}     dim={!active} />
      </div>
      {badges.length > 0 && (
        <div className={`flex flex-wrap gap-1 ${active ? '' : 'opacity-70'}`}>
          {badges.map(b => <Badge key={b} label={b} />)}
        </div>
      )}
    </div>
  )
}

function WeaponGroup({ title, weapons, quantities }: { title: string; weapons: Weapon[]; quantities: Map<string, number> }) {
  if (weapons.length === 0) return null

  return (
    <div className="border border-rim-bright">
      <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim px-2.5 py-1 bg-surface-3 border-b border-rim-bright">
        {title}
      </p>
      <div className="divide-y divide-rim-bright/50">
        {weapons.map((w, i) => (
          <WeaponRow key={`${w.line}:${w.name}:${w.range}`} weapon={w} qty={quantities.get(weaponBaseName(w.name)) ?? 0} alt={i % 2 === 1} />
        ))}
      </div>
    </div>
  )
}

function RoleBlock({ title, weapons, quantities, carriedOnly }: { title: string; weapons: Weapon[]; quantities: Map<string, number>; carriedOnly?: boolean }) {
  // Unless `carriedOnly`, every profile is listed; the ones this group doesn't carry render dimmed.
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-mono uppercase tracking-widest text-crimson-bright">{title}</p>
      <WeaponTables weapons={weapons} quantities={quantities} carriedOnly={carriedOnly} />
    </div>
  )
}

function WeaponTables({ weapons: all, quantities, carriedOnly }: { weapons: Weapon[]; quantities: Map<string, number>; carriedOnly?: boolean }) {
  const carried = all.filter(w => (quantities.get(weaponBaseName(w.name)) ?? 0) > 0)
  // A loadout that matches no profile is a data gap: show everything rather than an empty block.
  const weapons = carriedOnly && carried.length > 0 ? carried : all
  const ranged = weapons.filter(w => w.range.toLowerCase() !== 'melee')
  const melee = weapons.filter(w => w.range.toLowerCase() === 'melee')
  return (
    <div className="space-y-2">
      <WeaponGroup title="A Distancia" weapons={ranged} quantities={quantities} />
      <WeaponGroup title="Cuerpo a Cuerpo" weapons={melee} quantities={quantities} />
    </div>
  )
}

export function WeaponSelector({ weapons, quantities, split, carriedOnly }: Props) {
  if (weapons.length === 0) return null

  if (split) {
    return (
      <div className="space-y-4">
        <RoleBlock title={`Jefe · ${split.bossRole}`} weapons={weapons} quantities={split.boss} carriedOnly={carriedOnly} />
        <RoleBlock
          title={`Normales · ${split.normalRoles.join(' / ')}${split.normalCount > 0 ? ` ×${split.normalCount}` : ''}`}
          weapons={weapons}
          quantities={split.normal}
          carriedOnly={carriedOnly}
        />
      </div>
    )
  }

  return <WeaponTables weapons={weapons} quantities={quantities} carriedOnly={carriedOnly} />
}
