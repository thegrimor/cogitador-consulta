import { useEffect, useState } from 'react'
import type { AllocationResult } from '../utils/allocation'
import type { AllocationRequest } from '../utils/allocationRequest'

// One answer per question, shared by the two mounted calculators (mobile and desktop).
const done = new Map<string, AllocationResult>()
const waiting = new Set<() => void>()
let worker: Worker | null = null
let busy: string | null = null

function ask(key: string, request: AllocationRequest) {
  if (done.has(key) || busy === key) return
  // A newer question replaces the one in hand, which would only delay it.
  if (busy !== null) { worker?.terminate(); worker = null }
  if (!worker) {
    worker = new Worker(new URL('../utils/allocation.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<{ key: string; result: AllocationResult }>) => {
      busy = null
      done.set(event.data.key, event.data.result)
      if (done.size > 8) done.delete(done.keys().next().value!)
      waiting.forEach(wake => wake())
    }
  }
  busy = key
  worker.postMessage({ key, request })
}

/** The allocation for `key`, or null while it is being worked out (or when there is nothing to). */
export function useAllocation(key: string | null, request: () => AllocationRequest): AllocationResult | null {
  const [, setTick] = useState(0)
  useEffect(() => {
    const wake = () => setTick(t => t + 1)
    waiting.add(wake)
    return () => { waiting.delete(wake) }
  }, [])
  useEffect(() => {
    if (key !== null) ask(key, request())
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return key === null ? null : done.get(key) ?? null
}
