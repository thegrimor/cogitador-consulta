import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatTools, executeChatTool } from '../../server/src/lib/chatTools.js'

test('every declared tool has an executor', async () => {
  for (const { name } of chatTools) {
    await assert.doesNotReject(executeChatTool(name, {
      type: 'factions', unit: 'x', attacker: 'x', defender: 'x', combatType: 'ranged',
    }), name)
  }
})

test('unit_data gives composition, stratagems and enhancements', async () => {
  const text = await executeChatTool('unit_data', { unit: 'Intercessor Squad', faction: 'Dark Angels' })
  assert.match(text, /Composición:\n- 1 Intercessor Sergeant/)
  assert.match(text, /Estratagemas que puede usar:\n- /)
  assert.match(text, /Wrath of the Rock/) // chapter content on an inherited datasheet
  assert.match(text, /Mejoras que puede llevar:/)
})

test('unit_data with a detachment gives the full stratagem text', async () => {
  const text = await executeChatTool('unit_data', {
    unit: 'Intercessor Squad', faction: 'space-marines', detachment: 'Gladius Task Force',
  })
  assert.match(text, /ARMOUR OF CONTEMPT \[/)
})

test('an ambiguous name lists the options', async () => {
  assert.match(await executeChatTool('unit_data', { unit: 'Kasrkin' }), /Varias coincidencias.*genestealer-cults/)
})

test('calculate_damage returns figures and picks one profile per weapon', async () => {
  const text = await executeChatTool('calculate_damage', {
    attacker: 'Intercessor Squad', attackerFaction: 'space-marines', defender: 'Boyz', combatType: 'ranged',
  })
  assert.match(text, /Daño esperado: \d+\.\d\d/)
  assert.match(text, /5× Bolt Rifle - [^\n]*no usados: Bolt Rifle - /)
})

test('calculate_damage applies a requested rule', async () => {
  const input = { attacker: 'Intercessor Squad', attackerFaction: 'space-marines', defender: 'Boyz', combatType: 'ranged' }
  const damage = async extra => Number(/Daño esperado: ([\d.]+)/.exec(await executeChatTool('calculate_damage', { ...input, ...extra }))[1])
  assert.ok(await damage({ rules: ['Cobertura'] }) < await damage({}))
})

test('unit_data lists the units matching every filter', async () => {
  const text = await executeChatTool('unit_data', { faction: 'Necrons', ability: 'deep strike' })
  assert.match(text, /^\d+ unidades:\nNecrons: /)
  const vehicles = await executeChatTool('unit_data', { faction: 'Necrons', ability: 'deep strike', keyword: 'Vehicle' })
  assert.ok(parseInt(vehicles) < parseInt(text))
})
