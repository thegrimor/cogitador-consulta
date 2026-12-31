// Datasheets as the app builds them (see useGameData), for tests.
import fs from 'node:fs'

export async function loadData(vite) {
  const { parseUnitSlots, parseWeaponOptionRules } = await vite.ssrLoadModule('/src/core/utils/weaponOptions.ts')
  const dir = new URL('../../public/data/factions/', import.meta.url)
  const datasheets = []
  const enhancements = []
  const wargearCostMap = {}
  const detachmentAbilities = []
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    const faction = JSON.parse(fs.readFileSync(new URL(file, dir), 'utf8'))
    enhancements.push(...faction.enhancements)
    for (const det of faction.detachments) {
      detachmentAbilities.push(...det.abilities.map(a => ({ ...a, detachmentId: det.id })))
    }
    for (const d of faction.datasheets) {
      const unitSlots = parseUnitSlots(d.unitComposition)
      wargearCostMap[d.id] = d.wargearCosts
      datasheets.push({
        ...d,
        factionId: file.replace('.json', ''),
        weapons: d.weapons.map(w => ({ ...w, ...w.rules })),
        defaultWeaponGroups: d.defaultWeaponGroups ?? [],
        unitSlots,
        weaponOptionRules: parseWeaponOptionRules(d.options, unitSlots, d.weapons.map(w => w.name)),
      })
    }
  }
  return { datasheets, enhancements, detachmentAbilities, wargearCostMap }
}
