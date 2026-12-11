// Adds every stratagem no datasheet lists to the `stratagemIds` of the units its card can
// target, so Mathhammer offers it. Dry run by default; `--write` saves. Stratagems already
// listed by a datasheet of their own faction are never touched.
import fs from 'node:fs'
import { readEligibility, isEligible, fieldableDatasheets } from './eligibility.mjs'

const DIR = new URL('../../public/data/factions/', import.meta.url)

// Words a card uses that no datasheet carries: the detachment's own rule defines them.
const ALIASES = {
  'cohort-acquisitus': { 'RECON AUGURY': 'PTERAXII/INFILTRATORS/RANGERS/SERBERYS RAIDERS/SERBERYS SULPHURHOUNDS' },
  'contagion-engines': { 'CONTAGION ENGINE': 'FOETID BLOAT-DRONE/FOETID BLOAT-DRONE WITH HEAVY BLIGHT LAUNCHER/HELBRUTE/MYPHITIC BLIGHT-HAULER' },
  'heroes-of-the-uprising': { KILLER: 'KELERMORPH/LOCUS/REDUCTUS SABOTEUR/SANCTUS' },
  'houndpack-lance': { 'War Dog Character': 'WAR DOG' },
  // Selfless Service: a vehicle must be a Character or Walker, which rules out the grav tanks.
  'emissaries-imperatus': { '(only a CHARACTER/WALKER VEHICLE unit if selecting a VEHICLE unit)': '(excluding GRAV-ASSAULT units)' },
}

// Armies whose datasheets are copied into another faction's file as allies.
const ALLY_KEYWORDS = {
  'chaos-daemons': ['Heretic Astartes'],
  'chaos-knights': ['Heretic Astartes'],
  'genestealer-cults': ['Astra Militarum', 'Tyranids'],
  'imperial-knights': ['Adeptus Mechanicus'],
}

const write = process.argv.includes('--write')
const files = Object.fromEntries(fs.readdirSync(DIR).filter(f => f.endsWith('.json')).map(f => {
  const raw = fs.readFileSync(new URL(f, DIR), 'utf8')
  return [f.replace('.json', ''), { raw, data: JSON.parse(raw), name: f }]
}))
const factions = Object.fromEntries(Object.entries(files).map(([id, f]) => [id, f.data]))
const datasheets = Object.values(factions).flatMap(f => f.datasheets)

let mapped = 0
const unresolved = []
for (const [factionId, faction] of Object.entries(factions)) {
  const pool = fieldableDatasheets(factionId, factions)
  // Only this file's lists count: another army's may hold the same id for a different card.
  const listed = new Set(faction.datasheets.flatMap(d => d.stratagemIds ?? []))
  for (const stratagem of faction.stratagems) {
    if (listed.has(stratagem.id)) continue
    const eligibility = readEligibility(stratagem, datasheets, { aliases: ALIASES[stratagem.detachmentId] })
    const units = eligibility.unresolved ? [] : pool
      .filter(ds => isEligible(ds, eligibility, { allyKeywords: ALLY_KEYWORDS[factionId] }))
    if (!units.length) {
      unresolved.push(`${factionId}: ${stratagem.id} — ${eligibility.unresolved ?? 'no datasheet matches'}`)
      continue
    }
    const additions = units.filter(unit => !unit.stratagemIds.includes(stratagem.id))
    for (const unit of additions) unit.stratagemIds.push(stratagem.id)
    if (additions.length) mapped++
  }
}

let changed = 0
for (const { raw, data, name } of Object.values(files)) {
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  const next = JSON.stringify(data, null, 2).replace(/\n/g, eol) + (raw.endsWith('\n') ? eol : '')
  if (next === raw) continue
  changed++
  if (write) fs.writeFileSync(new URL(name, DIR), next)
}

console.log(`${mapped} stratagems mapped, ${changed} files ${write ? 'written' : 'would change (--write to save)'}`)
if (unresolved.length) console.log(`Unresolved (${unresolved.length}):\n  ${unresolved.join('\n  ')}`)
