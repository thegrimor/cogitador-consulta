import type { DefenderGroup } from '../../utils/allocation'
import type { DamageEvent } from '../../utils/rollSimulation'

/** Units bigger than this are drawn with small bases. */
const MAX_BIG = 12

/** A base's rim: one arc per wound, the lost ones dark. */
function ring(left: number, wounds: number): string {
  const step = 360 / wounds
  const gap = wounds === 1 ? 0 : Math.min(7, step / 4)
  const stops = Array.from({ length: wounds }, (_, i) =>
    `transparent ${i * step}deg ${i * step + gap}deg, ${i < left ? '#3ecb93' : '#5b2a22'} ${i * step + gap}deg ${(i + 1) * step}deg`)
  return `conic-gradient(${stops.join(', ')})`
}

/** The defending unit after `events`, as the round bases it stands on. */
export function Models({ groups, events, current }: { groups: DefenderGroup[]; events: DamageEvent[]; current?: DamageEvent }) {
  const remaining = new Map<string, number>()
  for (const e of events) remaining.set(`${e.group}:${e.model}`, e.left)
  const models = groups.flatMap((g, i) => {
    const wounds = Math.max(1, g.W)
    return Array.from({ length: Math.max(1, g.count) }, (_, m) => ({
      key: `${i}:${m}`, name: g.count > 1 ? `${g.label} ${m + 1}` : g.label,
      initial: g.character || g.boss ? g.label.charAt(0) : '', wounds, left: remaining.get(`${i}:${m}`) ?? wounds,
    }))
  })
  const hit = current ? `${current.group}:${current.model}` : ''
  const small = models.length > MAX_BIG
  const dead = models.filter(m => !m.left).length
  return (
    <div className={`bases${small ? ' bases-small' : ''}`} role="group" aria-label={`${dead} caídas de ${models.length} miniaturas`}>
      {models.map(m => (
        <span
          key={m.key}
          title={`${m.name}: ${m.left} de ${m.wounds}`}
          className={`base${m.left ? '' : ' base-dead'}${m.key === hit ? ' base-hit' : ''}`}
          style={{ background: ring(m.left, m.wounds) }}
        >
          <em>{!m.left ? '✕' : m.left < m.wounds ? m.left : m.initial}</em>
        </span>
      ))}
    </div>
  )
}
