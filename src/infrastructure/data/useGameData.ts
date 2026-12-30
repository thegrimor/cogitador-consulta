import { useState, useEffect } from 'react'
import type { GameData, PhaseData } from '@/types'
import { buildGameData, type CatalogJson, type FactionJson } from './buildGameData'

async function fetchJson<T>(path: string): Promise<T> {
  const r = await fetch(path)
  if (!r.ok) throw new Error(`Error cargando ${path}: ${r.status}`)
  return r.json() as Promise<T>
}

const EMPTY_STATE: GameData = {
  factions: [],
  datasheets: [],
  detachments: [],
  detachmentAbilities: [],
  stratagems: [],
  datasheetStratagems: {},
  armyRulesByFaction: {},
  pointsCosts: [],
  pointsCostMap: {},
  wargearCostMap: {},
  leaderMap: {},
  attachedMap: {},
  enhancements: [],
  datasheetEnhancements: {},
  datasheetOptions: {},
  datasheetDetachmentAbilities: {},
  sources: [],
  sourceMap: {},
  lastUpdate: '',
  coreRules: [],
  coreRulesMap: {},
  coreCombatEffects: [],
  phases: [],
  loading: true,
  error: null,
}

export function useGameData(): GameData {
  const [state, setState] = useState<GameData>(EMPTY_STATE)

  useEffect(() => {
    let cancelled = false

    async function load() {
      try {
        const factionsIndex = await fetchJson<{ id: string; name: string }[]>('/data/catalog/factions.json')
        const [catalog, phases, ...factionJsons] = await Promise.all([
          fetchJson<CatalogJson>('/data/catalog/core-rules.json'),
          fetchJson<PhaseData[]>('/data/catalog/phases.json'),
          ...factionsIndex.map(f => fetchJson<FactionJson>(`/data/factions/${f.id}.json`)),
        ])
        if (cancelled) return

        setState(buildGameData(factionsIndex, catalog, phases, factionJsons))
      } catch (err) {
        if (!cancelled) setState(s => ({ ...s, loading: false, error: String(err) }))
      }
    }

    load()
    return () => { cancelled = true }
  }, [])

  return state
}
