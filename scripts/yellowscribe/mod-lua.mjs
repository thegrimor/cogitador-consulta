// Runs the Tabletop Simulator mod's own Lua (copied in ./mod, CC0, from
// github.com/ThePants999/Yellowscribe at 468302e; "-2025" is the version at 5a49a1f, still on players'
// tables) over an army, and returns what the player would get. TTS itself is replaced by stubs.
import fs from 'node:fs'
import fengari from 'fengari'

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari
const read = file => fs.readFileSync(new URL(`./mod/${file}`, import.meta.url), 'utf8')

/** The mod runs on MoonSharp, which has `|a| expr` lambdas. Standard Lua needs `function`. */
function translate(source) {
  const lambda = /(?<=[(,=]\s*|\n\s*)\|([\w\s,]*)\|/g
  let out = source
  for (let m; (m = lambda.exec(out));) {
    // Commented-out code has lambdas too, and they must stay as they are.
    if (out.slice(out.lastIndexOf('\n', m.index) + 1, m.index).includes('--')) continue
    const start = m.index + m[0].length
    const end = expressionEnd(out, start)
    out = `${out.slice(0, m.index)}function(${m[1]}) return ${out.slice(start, end).trim()} end${out.slice(end)}`
    lambda.lastIndex = m.index
  }
  return out
}

/** The first unmatched closing bracket or comma from `start`, ignoring what is inside strings. */
function expressionEnd(code, start) {
  let depth = 0
  for (let i = start; i < code.length; i++) {
    const c = code[i]
    if (c === '"' || c === "'") {
      while (++i < code.length && code[i] !== c) if (code[i] === '\\') i++
    } else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) { if (depth-- === 0) return i }
    else if (c === ',' && depth === 0) return i
  }
  return code.length
}

/** A Lua literal, byte by byte, as TTS's JSON.decode would hand the value over. */
function literal(v) {
  if (v === null || v === undefined) return 'nil'
  if (typeof v === 'string') {
    return `"${[...Buffer.from(v, 'utf8')].map(b => (b >= 32 && b < 127 && b !== 34 && b !== 92
      ? String.fromCharCode(b) : `\\${String(b).padStart(3, '0')}`)).join('')}"`
  }
  if (typeof v !== 'object') return String(v)
  if (Array.isArray(v)) return `{${v.map(literal).join(',')}}`
  return `{${Object.entries(v).map(([k, x]) => `[${literal(k)}]=${literal(x)}`).join(',')}}`
}

function run(L, code, name) {
  if (lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring(`=${name}`)) !== lua.LUA_OK
    || lua.lua_pcall(L, 0, 1, 0) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)))
  const out = lua.lua_isstring(L, -1) ? new TextDecoder().decode(lua.lua_tostring(L, -1)) : ''
  lua.lua_pop(L, 1)
  return out
}

function state() {
  const L = lauxlib.luaL_newstate()
  lualib.luaL_openlibs(L)
  return L
}

// Anything of TTS that is called and whose result doesn't matter.
const STUBS = `
local function anything()
  return setmetatable({}, { __index = function() return anything() end, __call = function() return anything() end })
end
UI, Player = anything(), anything()
-- MoonSharp's table.sort returns the table, and the older mod relies on it.
local sort = table.sort
function table.sort(t, f) sort(t, f) return t end
function log() end
function print() end
function broadcastToAll(msg) error("broadcast: " .. msg) end
function getObjectFromGUID() return nil end
function spawnObject() return anything() end
function getObjectsWithTag() return {} end
Wait = { frames = function() end, time = function() end, condition = function() end }
SPAWNED = {}
function spawnObjectData(s) SPAWNED[#SPAWNED + 1] = s.data end
self = { UI = anything(), clearButtons = function() end, createButton = function() end,
  getPosition = function() return { x = 0, y = 0, z = 0 } end, getGUID = function() return "abc123" end }
local function quote(s) return '"' .. s:gsub('[%c"\\\\]', function(c) return string.format("\\\\u%04x", c:byte()) end) .. '"' end
function json(v)
  if type(v) == "string" then return quote(v) end
  if type(v) ~= "table" then return tostring(v) end
  local out = {}
  if v[1] ~= nil then
    for _, x in ipairs(v) do out[#out + 1] = json(x) end
    return "[" .. table.concat(out, ",") .. "]"
  end
  for k, x in pairs(v) do out[#out + 1] = quote(tostring(k)) .. ":" .. json(x) end
  return "{" .. table.concat(out, ",") .. "}"
end
`

/**
 * Loads the army, gives every model card a figure and presses "create army".
 * Returns one object per spawned figure: { name, description, tags, script }.
 */
export function createArmy(army, { version = 'current' } = {}) {
  const L = state()
  run(L, STUBS, 'stubs')
  run(L, translate(read(version === 'current' ? 'yellow-machine.lua' : `yellow-machine-${version}.lua`)), 'mod')
  const data = { armyData: army.units, edition: army.edition, order: army.order, uiHeight: '700', uiWidth: '1200', baseScript: '' }
  const out = run(L, `
    url = ""
    DATA = ${literal(data)}
    JSON = { decode = function() return DATA end }
    handleResponse({ text = "" }) -- as if the server had answered
    loadEditedArmy(DATA) -- the mod keeps DATA.armyData itself, so what follows reaches it
    for _, unit in pairs(DATA.armyData) do
      for _, model in pairs(unit.models.models) do
        model.associatedModels = { { GUID = "x", Tags = {} } }
        model.associatedModelBounds = { size = { x = 1, y = 1, z = 1 } }
      end
    end
    createArmy()
    local out = {}
    for _, s in ipairs(SPAWNED) do
      out[#out + 1] = { name = s.Nickname, description = s.Description, tags = s.Tags, script = s.LuaScript }
    end
    return json(out)
  `, 'create')
  return out === '[]' || out === '{}' ? [] : JSON.parse(out)
}

/** The data card of a unit, built from the script its leader figure carries. */
export function dataCard(script) {
  const L = state()
  run(L, STUBS, 'stubs')
  run(L, `
    XML, VALUES = {}, {}
    self.UI = { setValue = function(id, v) VALUES[id] = v end, setAttribute = function() end }
    function getObjectsWithTag() return {} end
  `, 'ui')
  run(L, `${script}\n${translate(read('data-card-constants.lua'))}\n${translate(read('data-card.lua'))}\nbuildUI()`, 'card')
  return JSON.parse(run(L, 'return json({ unit = unitData, ui = VALUES })', 'out'))
}
