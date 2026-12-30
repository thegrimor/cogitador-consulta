import { createServer } from 'vite'
import { loadData } from './load.mjs'
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
const ys = await vite.ssrLoadModule('/src/core/utils/yellowscribe.ts')
const { sanitizeArmy } = await vite.ssrLoadModule('/server/src/lib/yellowscribeArmy.js')
const data = await loadData(vite)
const warn = []
let n = 0, rej = 0, maxBytes = 0, mism = 0, inexact = 0
for (const d of data.datasheets) for (const size of new Set([d.modelCountMin, d.modelCountMax])) for (const pick of ['none', 'first', 'last']) {
  const sel = Object.fromEntries(d.weaponOptionRules.filter(r => r.choices.length).map(r => [r.id, r.choices.map((_, i) => Number(pick !== 'none' && i === (pick === 'first' ? 0 : r.choices.length - 1)))]))
  const roster = { factionId: d.factionId, entries: [{ id: 'e', datasheetId: d.id, modelCount: size, weaponOptionSelections: pick === 'none' ? {} : sel }] }
  const { army, warnings } = ys.buildYellowscribeArmy(roster, { ...data, datasheets: [d] })
  n++
  if (army.order.length && !sanitizeArmy(army)) { rej++; if (rej < 8) console.log('REJECT', d.id, size, pick) }
  maxBytes = Math.max(maxBytes, JSON.stringify(army).length)
  for (const w of warnings) { if (w.includes('perfil')) warn.push(`${d.factionId}/${d.id} ${w}`); if (w.includes('revisa')) { inexact++; if (pick === 'none') mism++ } }
}
console.log({ n, rej, maxBytes, inexact, inexactNoPicks: mism })
console.log([...new Set(warn)].join('\n'))
await vite.close()
