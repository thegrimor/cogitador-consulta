import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readEligibility, isEligible, fieldableDatasheets } from './eligibility.mjs'

const unit = (name, keywords = [], factionKeywords = [], role = 'Other') => ({ name, keywords, factionKeywords, role })

const stratagem = (when, target) => ({
  description: `<b>WHEN:</b> ${when}<br><br>${target === null ? '' : `<b>TARGET:</b> ${target}<br><br>`}<b>EFFECT:</b> Something.`,
})

// Vocabulary = every keyword and unit name the matcher may meet.
const units = {
  kabalites: unit('Kabalite Warriors', ['Infantry', 'Battleline'], ['Drukhari', 'Kabal']),
  wyches: unit('Wyches', ['Infantry'], ['Drukhari', 'Wych Cult']),
  havocs: unit('Havocs', ['Infantry', 'Havocs'], ['Heretic Astartes']),
  obliterators: unit('Obliterators', ['Infantry', 'Obliterators'], ['Heretic Astartes']),
  custodes: unit('Custodian Guard', ['Infantry'], ['Adeptus Custodes']),
  bikes: unit('Vertus Praetors', ['Mounted'], ['Adeptus Custodes']),
  tank: unit('Caladius Grav-tank', ['Vehicle'], ['Adeptus Custodes']),
  sentinels: unit('Scout Sentinels', ['Vehicle', 'Smoke'], ['Astra Militarum']),
  guard: unit('Cadian Shock Troops', ['Infantry'], ['Astra Militarum']),
  rubric: unit('Rubric Marines', ['Infantry', 'Psyker'], ['Thousand Sons']),
  tzaangors: unit('Tzaangor Enlightened', ['Mounted', 'Mutant'], ['Thousand Sons']),
  helbrute: unit('Helbrute', ['Vehicle', 'Psyker'], ['Thousand Sons']),
  captain: unit('Captain', ['Infantry'], ['Adeptus Astartes'], 'Characters'),
  vigilators: unit('Vigilator Squad', ['Infantry'], ['Anathema Psykana']),
}

const eligible = (s, context) => {
  const result = readEligibility(s, Object.values(units), context)
  assert.equal(result.unresolved, undefined, result.unresolved)
  return Object.keys(units).filter(k => isEligible(units[k], result))
}

test('"That X unit" matches the unit name', () => {
  assert.deepEqual(eligible(stratagem('Your Shooting phase.', 'That <span class="kwb">KABALITE WARRIORS</span> unit.')), ['kabalites'])
})

test('slash between unit types is an OR', () => {
  assert.deepEqual(eligible(stratagem('Any phase.', 'That <span class="kwb">HAVOCS/OBLITERATORS</span> unit.')), ['havocs', 'obliterators'])
})

test('INFANTRY/MOUNTED only alternates that word, the rest still applies', () => {
  assert.deepEqual(eligible(stratagem('Any phase.', 'That INFANTRY/MOUNTED THOUSAND SONS PSYKER unit.')), ['rubric'])
  assert.deepEqual(eligible(stratagem('Any phase.', 'One friendly ADEPTUS CUSTODES INFANTRY/MOUNTED unit.')), ['custodes', 'bikes'])
})

test('slash between whole phrases', () => {
  assert.deepEqual(eligible(stratagem('Any phase.', 'One friendly SCOUT SENTINEL/ASTRA MILITARUM INFANTRY unit.')), ['sentinels', 'guard'])
})

test('exclusions', () => {
  assert.deepEqual(
    eligible(stratagem('Any phase.', 'One friendly ADEPTUS CUSTODES unit (excluding MONSTER/VEHICLE units).')),
    ['custodes', 'bikes'],
  )
})

test('conditions after "unit" do not narrow the match', () => {
  assert.deepEqual(
    eligible(stratagem('Fight phase.', 'One friendly unengaged ADEPTUS CUSTODES INFANTRY unit within 6" of that enemy unit.')),
    ['custodes'],
  )
})

test('"That unit" takes the restriction from WHEN', () => {
  assert.deepEqual(
    eligible(stratagem('Fight phase, when a friendly KABALITE WARRIORS unit is selected to fight.', 'That unit.')),
    ['kabalites'],
  )
})

test('missing TARGET uses WHEN, and CHARACTER includes role Characters', () => {
  assert.deepEqual(
    eligible(stratagem('The Fight phase, when a friendly ADEPTUS ASTARTES CHARACTER unit is selected to fight.', null)),
    ['captain'],
  )
})

test('an unrestricted unit matches everything', () => {
  assert.equal(
    eligible(stratagem('Your Shooting phase, when a unit is selected to shoot.', null)).length,
    Object.keys(units).length,
  )
})

test('two alternative noun phrases', () => {
  assert.deepEqual(
    eligible(stratagem('Any phase.', 'One friendly ADEPTUS CUSTODES INFANTRY unit or one friendly VIGILATOR SQUAD unit.')),
    ['custodes', 'vigilators'],
  )
})

test('unknown words are reported, never guessed', () => {
  const result = readEligibility(stratagem('Any phase.', 'That GRAV-ASSAULT unit.'), Object.values(units))
  assert.match(result.unresolved, /GRAV-ASSAULT/)
})

test('an alias stands in for a keyword the datasheets do not carry', () => {
  assert.deepEqual(
    eligible(stratagem('Any phase.', 'That GRAV-ASSAULT unit.'), { aliases: { 'GRAV-ASSAULT': 'CALADIUS GRAV-TANK' } }),
    ['tank'],
  )
})

test('ordinary prose after "that" or "one" is not a unit description', () => {
  assert.deepEqual(
    eligible(stratagem(
      'Your opponent’s Shooting phase.',
      'One friendly ADEPTUS CUSTODES INFANTRY unit that was selected as the target of one or more of the attacking unit’s attacks.',
    )),
    ['custodes'],
  )
})

test('"one other" still names the unit', () => {
  assert.deepEqual(eligible(stratagem('Any phase.', 'One other KABALITE WARRIORS unit.')), ['kabalites'])
})

test('an allied copy needs the card to name its own army', () => {
  const priest = unit('Tech-priest Dominus', ['Infantry', 'Dominus'], ['Imperial Knights', 'Adeptus Mechanicus'])
  const knight = unit('Knight Castellan', ['Vehicle', 'Dominus'], ['Imperial Knights'])
  const options = { allyKeywords: ['Adeptus Mechanicus'] }
  const read = target => readEligibility(stratagem('Any phase.', target), [priest, knight])

  assert.equal(isEligible(priest, read('That IMPERIAL KNIGHTS DOMINUS unit.'), options), false)
  assert.equal(isEligible(knight, read('That IMPERIAL KNIGHTS DOMINUS unit.'), options), true)
  assert.equal(isEligible(priest, read('That ADEPTUS MECHANICUS unit.'), options), true)
  assert.equal(isEligible(priest, read('One friendly unit.'), options), false)
})

test('chapters and Space Marines share datasheets, except successor-chapter characters', () => {
  const factions = {
    'space-marines': { datasheets: [{ id: 'captain', factionKeywords: [] }, { id: 'calgar', factionKeywords: ['Ultramarines'] }] },
    'dark-angels': { datasheets: [{ id: 'azrael', factionKeywords: ['Dark Angels'] }] },
    orks: { datasheets: [{ id: 'boyz', factionKeywords: [] }] },
  }
  const ids = id => fieldableDatasheets(id, factions).map(d => d.id)

  assert.deepEqual(ids('dark-angels'), ['azrael', 'captain'])
  assert.deepEqual(ids('space-marines'), ['captain', 'calgar', 'azrael'])
  assert.deepEqual(ids('orks'), ['boyz'])
})

test('WHEN may name the unit with just "a"', () => {
  assert.deepEqual(
    eligible(stratagem('Your Shooting phase, when a KABALITE WARRIORS unit is selected to shoot.', null)),
    ['kabalites'],
  )
})

test('"a" in TARGET is the enemy being shot, not a second eligible unit', () => {
  assert.deepEqual(
    eligible(stratagem('Any phase.', 'One friendly ADEPTUS CUSTODES INFANTRY unit targeting a VEHICLE unit.')),
    ['custodes'],
  )
})
