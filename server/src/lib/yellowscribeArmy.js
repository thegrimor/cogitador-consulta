// Rebuilds a Yellowscribe army from the request body, keeping only the fields the TTS mod reads and
// cleaning every string: they end up inside Lua code on the table. Same rules as
// src/core/utils/yellowscribe.ts (keep both in step). Returns null for anything malformed, because a
// bad body must never reach their server.

const MAX_UNITS = 100
const MAX_ENTRIES = 100
const MAX_TEXT = 6000

// Single characters only: deleting a sequence such as "]=]" can leave a new one behind.
const base = s =>
  // eslint-disable-next-line no-control-regex
  s.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029$]/g, '').replace(/\[/g, '(').replace(/\]/g, ')')

class Invalid extends Error {}
const fail = () => {
  throw new Invalid()
}

const text = v => (typeof v === 'string' && v.length <= MAX_TEXT ? v : fail())
const name = v => base(text(v)).replace(/\n/g, ' ').replace(/\\/g, '').replace(/"/g, '″').replace(/&/g, 'and').replace(/[<>]/g, '')
const stat = v => base(text(v)).replace(/[\n\\<>&]/g, '')
const desc = v => base(text(v)).replace(/&/g, 'and')
const count = v => (Number.isInteger(v) && v >= 0 && v <= 500 ? v : fail())
const id = v => (/^[0-9a-f]{8,32}$/.test(v) ? v : fail())
const object = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : fail())
const list = (v, map) => (Array.isArray(v) && v.length <= MAX_ENTRIES ? v.map(map) : fail())

function record(v, key, map) {
  const entries = Object.entries(object(v))
  if (entries.length > MAX_ENTRIES) fail()
  return Object.fromEntries(
    entries.map(([k, value]) => {
      const clean = key(k)
      if (!clean || clean === '__proto__') fail()
      return [clean, map(object(value))]
    }),
  )
}

const fields = (spec, v) => Object.fromEntries(Object.entries(spec).map(([k, clean]) => [k, clean(v[k])]))

const PROFILE = { name, m: stat, t: name, sv: name, w: name, ld: name, oc: name, insv: name }
const WEAPON = { name, type: name, range: stat, a: name, bsws: name, s: name, ap: name, d: name, abilities: name, shortAbilities: name, number: count }

function unit(v) {
  const weapons = record(v.weapons, name, w => fields(WEAPON, w))
  const models = record(object(v.models).models, id, m => ({
    name: name(m.name),
    ...(m.profileID === undefined ? {} : { profileID: name(m.profileID) }),
    number: count(m.number),
    abilities: list(m.abilities, name),
    weapons: list(m.weapons, w => {
      const weapon = { name: name(object(w).name), number: count(w.number) }
      // The mod looks every carried weapon up by name and crashes on a missing one.
      return Object.hasOwn(weapons, weapon.name) ? weapon : fail()
    }),
  }))
  const modelProfiles = record(v.modelProfiles, name, p => fields(PROFILE, p))
  if (Object.keys(models).length === 0 || Object.keys(modelProfiles).length === 0) fail()
  return {
    uuid: id(v.uuid),
    name: name(v.name),
    factionKeywords: list(v.factionKeywords, name),
    keywords: list(v.keywords, name),
    rules: [],
    isSingleModel: v.isSingleModel === true,
    abilities: record(v.abilities, name, a => ({ name: name(a.name), desc: desc(a.desc) })),
    modelProfiles,
    weapons,
    models: { models, totalNumberOfModels: count(v.models.totalNumberOfModels) },
  }
}

export function sanitizeArmy(body) {
  try {
    const source = object(object(body).units)
    const order = Array.isArray(body.order) ? body.order : fail()
    if (order.length === 0 || order.length > MAX_UNITS || new Set(order).size !== order.length) fail()
    const units = Object.fromEntries(
      order.map(uuid => {
        const u = unit(object(Object.hasOwn(source, id(uuid)) ? source[uuid] : null))
        return u.uuid === uuid ? [uuid, u] : fail()
      }),
    )
    return { edition: '11e', order, units }
  } catch (err) {
    if (err instanceof Invalid) return null
    throw err
  }
}
