/** Loads the engine under test through Vite and builds weapons/targets for the tests. */
import { createServer } from 'vite'

export async function loadEngine() {
  const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } })
  const math = await vite.ssrLoadModule('/src/features/mathhammer/utils/mathhammer.ts')
  const dist = await vite.ssrLoadModule('/src/features/mathhammer/utils/distribution.ts')
  return { vite, ...math, ...dist }
}

export const weapon = (o = {}) => ({
  line: 1, name: 'w', description: '', range: '24', type: 'Ranged', A: '1', bsWs: '3', S: 4, AP: 0, D: '1',
  isTorrent: false, isBlast: false, blastValue: 0, isDevastatingWounds: false, isLethalHits: false, isHeavy: false,
  isTwinLinked: false, isMelta: false, meltaValue: 0, cleaveValue: 0, sustainedHitsValue: 0, antiEntries: [],
  isIgnoresCover: false, rapidFireValue: '', ...o,
})

export const model = (o = {}) => ({ line: 1, name: 'm', M: '6"', T: 4, Sv: '3+', invSv: '', W: 2, ...o })

/** Largest |z| between exact probabilities and simulated frequencies. */
export function maxZ(exact, freq, trials) {
  let worst = 0
  for (let i = 0; i < exact.length; i++) {
    const p = Math.min(1, Math.max(0, exact[i]))
    const se = Math.sqrt(Math.max(p * (1 - p), 5 / trials) / trials)
    worst = Math.max(worst, Math.abs(p - freq[i]) / se)
  }
  return worst
}
