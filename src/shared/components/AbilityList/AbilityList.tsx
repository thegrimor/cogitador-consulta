import { useState } from 'react'
import type { ReactNode } from 'react'
import type { Ability } from '@/types'
import { RuleHtml } from '@/shared/components/RuleHtml'

interface Props {
  abilities: Ability[]
  factionId: string
}

function AbilityGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-mono uppercase tracking-widest text-parchment-dim/60">{label}</p>
      {children}
    </div>
  )
}

function AbilityItem({ ability, factionId }: { ability: Ability; factionId: string }) {
  return (
    <div className="border-l-2 border-l-rim-bright pl-2">
      <p className="text-[12px] font-display uppercase tracking-widest text-parchment mb-0.5">
        {ability.name}
        {ability.model && (
          <span className="text-parchment-dim normal-case tracking-normal font-mono ml-1">
            ({ability.model})
          </span>
        )}
      </p>
      <RuleHtml as="div" html={ability.description} className="prose-copy" factionId={factionId} />
    </div>
  )
}

export function AbilityList({ abilities, factionId }: Props) {
  const [genericOpen, setGenericOpen] = useState(false)

  const datasheetAbilities = abilities.filter(a => a.type === 'Datasheet')
  // Core abilities (Feel No Pain, Sigilo, Despliegue Profundo, etc.) surface as their own badge
  // row above the stats block (see RosterEntryRow's CoreAbilityBadges) instead of here, so they're
  // excluded to avoid listing them twice. This still catches the data's other rule-ish types
  // (Wargear, Primarch, Fortification, etc.) so every non-Core ability still renders somewhere.
  const commonAbilities = abilities.filter(a => a.type !== 'Datasheet' && a.type !== 'Faction' && a.type !== 'Core')
  const genericCount = commonAbilities.length

  if (datasheetAbilities.length + genericCount === 0) return null

  return (
    <div className="border-b border-rim-bright">
      {/* Habilidades propias de la unidad: siempre visibles, sin necesidad de desplegar nada */}
      {datasheetAbilities.length > 0 && (
        <div className="px-3 py-2">
          <AbilityGroup label="Habilidades de Unidad">
            <div className="space-y-2">
              {datasheetAbilities.map((ab, i) => (
                <AbilityItem key={i} ability={ab} factionId={factionId} />
              ))}
            </div>
          </AbilityGroup>
        </div>
      )}

      {genericCount > 0 && (
        <>
          <button
            onClick={() => setGenericOpen(v => !v)}
            className={`w-full flex items-center justify-between px-3 py-2 text-[12px] font-display uppercase tracking-widest text-gold hover:text-gold-bright transition-colors ${
              datasheetAbilities.length > 0 ? 'border-t border-rim-bright' : ''
            }`}
          >
            <span>Habilidades Comunes ({genericCount})</span>
            <span>{genericOpen ? '▴' : '▾'}</span>
          </button>

          {genericOpen && (
            <div className="px-3 pb-3 space-y-3">
              {commonAbilities.length > 0 && (
                <AbilityGroup label="Habilidades Comunes">
                  <div className="space-y-2">
                    {commonAbilities.map((ab, i) => (
                      <AbilityItem key={i} ability={ab} factionId={factionId} />
                    ))}
                  </div>
                </AbilityGroup>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
