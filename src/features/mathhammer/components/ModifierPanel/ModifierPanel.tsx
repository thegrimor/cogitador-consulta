import { useState } from 'react'
import { RuleHtml } from '@/shared/components/RuleHtml'
import type { ModifierRule } from '../../types'
import { describeEffects } from '../../utils/describeEffects'

interface Props {
  rules: ModifierRule[]
  factionId: string
  activeIds: Set<string>
  onToggle: (id: string) => void
}

function RuleButton({
  rule, factionId, active, onToggle,
}: {
  rule: ModifierRule
  factionId: string
  active: boolean
  onToggle: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const cpLabel = rule.cpCost ? ` [${rule.cpCost}PC]` : ''
  const sourceLabel = rule.leaderDatasheetId && rule.sourceUnitName
    ? `Líder: ${rule.sourceUnitName}`
    : rule.sourceDatasheetId && rule.sourceUnitName
      ? `Aura: ${rule.sourceUnitName}`
      : null
  // What the rule does, up front: the name and the card's flavour don't say it, and the options of
  // one ability (e.g. the Ka'tah stances) share the same `description`.
  const effect = describeEffects(rule.effects, rule.combatType)

  return (
    <div
      className={`w-full border transition-colors ${
        active
          ? 'border-gold bg-gold/20 text-gold-bright'
          : 'border-rim-bright text-parchment hover:border-gold/50 hover:text-parchment'
      }`}
    >
      <button onClick={() => onToggle(rule.id)} className="w-full text-left px-2 py-1.5">
        <div className="text-xs font-mono leading-snug">
          <span className="mr-1.5">{active ? '▶' : '○'}</span>
          {rule.label}{cpLabel}
          {rule.characterAlone && rule.sourceDatasheetId && (
            <span className="ml-1.5 text-[9px] uppercase tracking-wide text-parchment-dim opacity-80">
              (simplificado: solo el personaje)
            </span>
          )}
          {sourceLabel && (
            <span className="ml-1.5 text-[9px] uppercase tracking-wide text-parchment-dim opacity-80">
              ({sourceLabel})
            </span>
          )}
        </div>
        {effect && (
          <div className="text-[11px] font-mono font-bold leading-snug mt-0.5 pl-4 text-gold-bright">
            {effect}
          </div>
        )}
      </button>
      {rule.description && (
        <>
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            aria-expanded={expanded}
            className="w-full text-left px-2 pb-1.5 pl-6 text-[9px] uppercase tracking-wide text-parchment-dim hover:text-gold-bright transition-colors"
          >
            {expanded ? '▲ Ocultar regla' : '▼ Ver regla'}
          </button>
          {/* Outside the toggle button: RuleHtml renders its own buttons and links. */}
          {expanded && (
            <RuleHtml as="div" html={rule.description} className="text-[10px] font-mono leading-snug px-2 pb-2 pl-6 text-parchment-dim" factionId={factionId} />
          )}
        </>
      )}
    </div>
  )
}

export function ModifierPanel({ rules, factionId, activeIds, onToggle }: Props) {
  const unitRules  = rules.filter(r => !r.isStratagem && !r.onMarkedEnemy && (r.datasheetId || r.leaderDatasheetId || r.sourceDatasheetId))
  const armyRules  = rules.filter(r => !r.isStratagem && !r.onMarkedEnemy && !r.datasheetId && !r.leaderDatasheetId && !r.sourceDatasheetId)
  const stratagems = rules.filter(r => r.isStratagem && !r.onMarkedEnemy)
  const debuffs    = rules.filter(r => r.onMarkedEnemy)

  if (rules.length === 0) return null

  return (
    <div>
      {unitRules.length > 0 && (
        <>
          <div className="px-3 py-2 text-xs font-display uppercase tracking-wide text-parchment border-b border-t border-rim-bright bg-surface-2">
            Reglas de Unidad
          </div>
          <div className="px-3 py-2 flex flex-col gap-1.5">
            {unitRules.map(rule => (
              <RuleButton key={rule.id} rule={rule} factionId={rule.factionId ?? factionId} active={activeIds.has(rule.id)} onToggle={onToggle} />
            ))}
          </div>
        </>
      )}
      {armyRules.length > 0 && (
        <>
          <div className="px-3 py-2 text-xs font-display uppercase tracking-wide text-gold border-b border-t border-rim-bright bg-surface-2">
            Reglas de Ejército
          </div>
          <div className="px-3 py-2 flex flex-col gap-1.5">
            {armyRules.map(rule => (
              <RuleButton key={rule.id} rule={rule} factionId={rule.factionId ?? factionId} active={activeIds.has(rule.id)} onToggle={onToggle} />
            ))}
          </div>
        </>
      )}
      {debuffs.length > 0 && (
        <>
          <div className="px-3 py-2 text-xs font-display uppercase tracking-wide text-crimson border-b border-t border-rim-bright bg-surface-2">
            Penalizadores que sufres
          </div>
          <div className="px-3 py-2 flex flex-col gap-1.5">
            {debuffs.map(rule => (
              <RuleButton key={rule.id} rule={rule} factionId={rule.factionId ?? factionId} active={activeIds.has(rule.id)} onToggle={onToggle} />
            ))}
          </div>
        </>
      )}
      {stratagems.length > 0 && (
        <>
          <div className="px-3 py-2 text-xs font-display uppercase tracking-wide text-crimson border-b border-t border-rim-bright bg-surface-2">
            Estratagemas
          </div>
          <div className="px-3 py-2 flex flex-col gap-1.5">
            {stratagems.map(rule => (
              <RuleButton key={rule.id} rule={rule} factionId={rule.factionId ?? factionId} active={activeIds.has(rule.id)} onToggle={onToggle} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
