/** The allocation search can take seconds, so it runs off the page's thread. */
import { allocationDistribution } from './allocation'
import type { AllocationRequest } from './allocationRequest'

self.onmessage = (event: MessageEvent<{ key: string; request: AllocationRequest }>) => {
  const { key, request: { mods, ...input } } = event.data
  self.postMessage({ key, result: allocationDistribution({ ...input, modsFor: (w, g) => mods[w][g] }) })
}
