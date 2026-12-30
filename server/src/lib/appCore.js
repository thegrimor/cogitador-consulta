// Runs the frontend's own TypeScript (game data model, Mathhammer) inside the backend, so the
// chat gives the same answers as the app instead of keeping a second copy of the rules.
// Node strips the types itself (>= 22.18); the only thing missing is how Vite resolves imports
// (the `@/` alias and extensionless paths), which the hook below adds for files under src/.
import fs from 'node:fs'
import * as nodeModule from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const SRC = path.join(ROOT, 'src')
const SRC_URL = pathToFileURL(SRC + path.sep).href

// Optional call: on an older Node the server must still boot (only these tools fail).
nodeModule.registerHooks?.({
  resolve(specifier, context, nextResolve) {
    const alias = specifier.startsWith('@/')
    const relative = specifier.startsWith('.') && context.parentURL?.startsWith(SRC_URL)
    if (!alias && !relative) return nextResolve(specifier, context)
    const base = alias
      ? path.join(SRC, specifier.slice(2))
      : fileURLToPath(new URL(specifier, context.parentURL))
    const file = [`${base}.ts`, path.join(base, 'index.ts')].find(f => fs.existsSync(f))
    return file ? nextResolve(pathToFileURL(file).href, context) : nextResolve(specifier, context)
  },
})

const load = relPath => import(pathToFileURL(path.join(SRC, relPath)).href)
const readData = relPath => JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', relPath), 'utf8'))

let corePromise

/** Loaded on first use, not at boot: if it fails, only the tools that need it fail. */
export function getAppCore() {
  corePromise ??= (async () => {
    const [{ buildGameData }, { simulate }, scope, family] = await Promise.all([
      load('infrastructure/data/buildGameData.ts'),
      load('features/mathhammer/utils/simulate.ts'),
      load('features/mathhammer/utils/panelScope.ts'),
      load('core/constants/factionFamily.ts'),
    ])
    const factions = readData('catalog/factions.json')
    const gameData = buildGameData(
      factions,
      readData('catalog/core-rules.json'),
      readData('catalog/phases.json'),
      factions.map(f => readData(`factions/${f.id}.json`)),
    )
    return { gameData, simulate, ...scope, ...family }
  })()
  return corePromise
}
