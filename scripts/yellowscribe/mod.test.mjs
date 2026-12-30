// What the player gets on the table: the Tabletop Simulator mod's own Lua run over the armies we
// send, after the server's cleaning. Every datasheet, on the current mod and on an older copy.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { loadData } from './load.mjs'
import { createArmy, dataCard } from './mod-lua.mjs'

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
after(() => vite.close())
const { buildYellowscribeArmy } = await vite.ssrLoadModule('/src/core/utils/yellowscribe.ts')
const { sanitizeArmy } = await vite.ssrLoadModule('/server/src/lib/yellowscribeArmy.js')
const data = await loadData(vite)

/** One army per faction holding every one of its datasheets at its largest size. */
const armies = [...Map.groupBy(data.datasheets, d => d.factionId)].map(([factionId, sheets]) => {
  const entries = sheets.map((d, i) => ({ id: `e${i}`, datasheetId: d.id, modelCount: d.modelCountMax }))
  return { factionId, army: sanitizeArmy(buildYellowscribeArmy({ factionId, detachmentIds: [], entries }, data).army) }
})

for (const version of ['current', '2025']) {
  test(`${version} mod: every figure is created with all its weapons and abilities`, () => {
    for (const { factionId, army } of armies) {
      const figures = createArmy(army, { version })
      for (const id of army.order) {
        const unit = army.units[id]
        const where = `${factionId}: ${unit.name}`
        const mine = figures.filter(f => Object.values(f.tags).includes(`uuid:${unit.uuid}`))
        assert.equal(mine.length, unit.models.totalNumberOfModels, where)
        assert.equal(mine.filter(f => f.script).length, 1, `${where}: unit script`)
        const text = mine.map(f => f.description).join('\n')
        for (const name of [...Object.keys(unit.weapons), ...Object.keys(unit.abilities)]) {
          assert.ok(text.includes(name), `${where}: ${name} missing from the figures`)
        }
      }
    }
  })
}

test('the data card of every unit lists its profiles, weapons and abilities', () => {
  for (const { factionId, army } of armies) {
    for (const figure of createArmy(army).filter(f => f.script)) {
      const unit = army.units[army.order.find(id => Object.values(figure.tags).includes(`uuid:${id}`))]
      const { ui } = dataCard(figure.script)
      const where = `${factionId}: ${unit.name}`
      for (const [section, record] of [['models11e', unit.modelProfiles], ['weapons10e11e', unit.weapons], ['abilities', unit.abilities]]) {
        for (const name of Object.keys(record)) {
          assert.ok(ui[section]?.includes(`>${name}</Text>`), `${where}: ${name} missing from ${section}`)
        }
      }
    }
  }
})

test('an older mod still writes attacks and WS/BS on the figures, which table weapon bars read', () => {
  for (const { factionId, army } of armies) {
    const lines = createArmy(army, { version: '2025' }).flatMap(f => f.description.split('\n'))
    for (const line of lines.filter(l => / S:\S* AP:/.test(l))) {
      assert.match(line, /A:\S+ (WS|BS):\S+ S:/, `${factionId}: ${line}`)
    }
  }
})

test('an older mod fails on weapons without a type, as it did on the table', () => {
  const army = structuredClone(armies[0].army)
  for (const unit of Object.values(army.units)) for (const w of Object.values(unit.weapons)) delete w.type
  assert.throws(() => createArmy(army, { version: '2025' }), /local 's'/)
})
