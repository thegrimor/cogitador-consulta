// Mathhammer only offers a stratagem to the datasheets that list it, so one listed nowhere
// never shows up. If this fails after a data import, run `npm run strat-map -- --write`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const DIR = new URL('../../public/data/factions/', import.meta.url)
const factions = Object.fromEntries(fs.readdirSync(DIR).filter(f => f.endsWith('.json'))
  .map(f => [f.replace('.json', ''), JSON.parse(fs.readFileSync(new URL(f, DIR), 'utf8'))]))

// Its own file's datasheets: another faction's list can hold the same id for a different card.
// Deathwatch Support lives in Space Marines' file but only targets Deathwatch units.
const LISTED_ELSEWHERE = new Set(['blackstar-extraction', 'kraken-rounds-deathwatch-support',
  'dragonfire-rounds-deathwatch-support', 'hellfire-rounds-deathwatch-support'].map(id => `space-marines:${id}`))

test('every stratagem is listed by a datasheet of its own faction', () => {
  const missing = Object.entries(factions).flatMap(([factionId, faction]) => {
    const listed = new Set(faction.datasheets.flatMap(d => d.stratagemIds ?? []))
    return faction.stratagems.filter(s => !listed.has(s.id)).map(s => `${factionId}:${s.id}`)
      .filter(key => !LISTED_ELSEWHERE.has(key))
  })
  assert.equal(missing.length, 0, `${missing.length} unlisted, e.g. ${missing.slice(0, 5).join(', ')}`)
})
