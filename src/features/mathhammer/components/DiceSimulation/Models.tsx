import type { DefenderGroup } from '../../utils/allocation'
import type { DamageEvent } from '../../utils/rollSimulation'

/** Units bigger than this are drawn as small squares. */
const MAX_CARDS = 12

/** The defending unit after `events`, model by model. */
export function Models({ groups, events, current }: { groups: DefenderGroup[]; events: DamageEvent[]; current?: DamageEvent }) {
  const left = new Map<string, number>()
  for (const e of events) left.set(`${e.group}:${e.model}`, e.left)
  const models = groups.flatMap((g, i) => Array.from({ length: Math.max(1, g.count) }, (_, m) => ({
    key: `${i}:${m}`, label: g.count > 1 ? `${g.label} ${m + 1}` : g.label, character: g.character,
    wounds: Math.max(1, g.W), left: left.get(`${i}:${m}`) ?? Math.max(1, g.W),
  })))
  const hit = current ? `${current.group}:${current.model}` : ''

  if (models.length > MAX_CARDS) {
    return (
      <div className="flex flex-wrap justify-center gap-1.5" aria-label={`${models.filter(m => !m.left).length} caídos de ${models.length}`}>
        {models.map(m => (
          <span
            key={m.key}
            title={m.label}
            className={`w-5 h-5 border text-[9px] font-mono flex items-center justify-center ${
              !m.left ? 'bg-crimson/30 border-crimson-bright text-crimson-bright'
                : m.left < m.wounds ? 'border-gold-bright text-gold-bright' : 'border-rim-bright text-parchment-dim'
            } ${m.key === hit ? 'ring-2 ring-gold-bright' : ''} ${m.character ? 'rounded-full' : ''}`}
          >
            {!m.left ? '✕' : m.left < m.wounds ? m.left : m.character ? '◆' : ''}
          </span>
        ))}
      </div>
    )
  }
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
      {models.map(m => (
        <div
          key={m.key}
          className={`min-w-0 border px-1 py-2 text-center font-mono text-[9px] ${
            !m.left ? 'border-crimson-bright bg-crimson/20 text-crimson-bright'
              : m.left < m.wounds ? 'border-gold-bright text-gold-bright' : 'border-rim-bright text-parchment-dim'
          } ${m.key === hit ? 'die-hit' : ''}`}
        >
          {m.wounds <= 8 ? (
            <div className="flex justify-center gap-0.5 mb-1.5">
              {Array.from({ length: m.wounds }, (_, i) => <span key={i} className={`wound-pip ${i < m.left ? '' : 'lost'}`} />)}
            </div>
          ) : <div className="text-sm font-bold mb-1">{m.left}/{m.wounds}</div>}
          <div className="truncate">{m.left ? m.label : '✕ caído'}</div>
        </div>
      ))}
    </div>
  )
}
