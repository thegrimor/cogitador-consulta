// Tool definitions + dispatcher for the /api/chat rules assistant (routes/chat.js). Each tool
// is a thin wrapper over gameDataIndex.js that formats the result as plain text for the model
// — the model never sees raw game-data JSON, only these formatted summaries, which keeps
// responses grounded in public/data instead of the model's training-data memory of the rules.
import {
  listFactions,
  getDatasheet,
  getDetachments,
  getStratagems,
  getEnhancements,
  getArmyRules,
  getCoreStratagems,
  listUniversalEffects,
  searchCoreRules,
  listPhases,
  getPhase,
  searchMissions,
  getMissionMatchup,
} from './gameDataIndex.js'
import { getAppCore } from './appCore.js'
import { stripHtml, normalize } from './textUtils.js'

// Some factions (Space Marines especially, with 50+ chapter-specific detachments) have enough
// detachments/stratagems/enhancements that formatting *all* of them in one tool result would be
// tens of thousands of tokens — cap each list-returning tool at a character budget and tell the
// model how to narrow the query (by detachmentId) instead of silently truncating with no signal.
const MAX_TOOL_RESULT_CHARS = 12000

function joinCapped(items, formatter, hint) {
  const chunks = []
  let used = 0
  for (const item of items) {
    const text = formatter(item)
    if (used + text.length > MAX_TOOL_RESULT_CHARS && chunks.length > 0) break
    chunks.push(text)
    used += text.length + 2
  }
  let result = chunks.join('\n\n')
  if (chunks.length < items.length) {
    result += `\n\n[Mostrando ${chunks.length} de ${items.length} — el resto no cabe en una sola consulta.${hint ? ` ${hint}` : ''}]`
  }
  return result
}

function formatWeapon(w) {
  const rules = w.rules ?? {}
  const flags = Object.entries(rules)
    .filter(([key, value]) => key.startsWith('is') && value === true)
    .map(([key]) => key.slice(2))
  const extras = []
  if (rules.antiEntries?.length) {
    extras.push(...rules.antiEntries.map(a => `Anti-${a.keyword} ${a.threshold}+`))
  }
  if (rules.meltaValue) extras.push(`Melta ${rules.meltaValue}`)
  if (rules.cleaveValue) extras.push(`Cleave -${rules.cleaveValue}`)
  if (rules.sustainedHitsValue) extras.push(`Sustained Hits ${rules.sustainedHitsValue}`)
  if (rules.rapidFireValue) extras.push(`Rapid Fire ${rules.rapidFireValue}`)
  const ruleText = [...flags, ...extras].join(', ')
  return `- ${w.name} [${w.type}] Rango ${w.range}, A${w.A}, HP/HA${w.bsWs}, F${w.S}, PA${w.AP}, D${w.D}${ruleText ? ` — ${ruleText}` : ''}`
}

function formatDatasheet(ds) {
  const lines = [`${ds.name} — ${ds.factionName} (${ds.role})`]
  if (ds.keywords?.length) lines.push(`Palabras clave: ${ds.keywords.join(', ')}`)
  if (ds.factionKeywords?.length) lines.push(`Palabras clave de facción: ${ds.factionKeywords.join(', ')}`)

  lines.push('', 'Perfiles:')
  for (const m of ds.models ?? []) {
    lines.push(`- ${m.name}: M${m.M} T${m.T} Sv${m.Sv} SvInv${m.invSv}${m.invSvRangedOnly ? ' (solo contra disparos)' : ''} H${m.W} Ld${m.Ld} OC${m.OC}`)
  }

  if (ds.unitComposition?.length) {
    lines.push('', 'Composición:')
    for (const c of ds.unitComposition) lines.push(`- ${stripHtml(c)}`)
  }

  if (ds.loadout) lines.push('', stripHtml(ds.loadout))

  if (ds.weapons?.length) {
    lines.push('', 'Armamento:')
    for (const w of ds.weapons) lines.push(formatWeapon(w))
  }

  if (ds.abilities?.length) {
    lines.push('', 'Habilidades:')
    for (const a of ds.abilities) lines.push(`- ${a.name}: ${stripHtml(a.description)}`)
  }

  if (ds.options?.length) {
    lines.push('', 'Opciones de equipo:')
    for (const o of ds.options) lines.push(`- ${stripHtml(o.description)}`)
  }

  if (ds.pointsCosts?.length) {
    lines.push('', 'Coste en puntos:')
    for (const p of ds.pointsCosts) lines.push(`- ${p.description}: ${p.points} pts`)
  }

  if (ds.wargearCosts?.length) {
    lines.push('', 'Sobrecoste de armamento:')
    for (const w of ds.wargearCosts) lines.push(`- ${w.name}: +${w.points} pts`)
  }

  if (ds.damagedDescription) {
    lines.push('', `Dañada (≤${ds.damagedW} Heridas restantes): ${stripHtml(ds.damagedDescription)}`)
  }

  return lines.join('\n')
}

function formatStratagem(s) {
  return (
    `${s.name} [${s.type}, ${s.cpCost} PE] — destacamento: ${s.detachmentId}, ` +
    `turno: ${s.turn}, fase: ${s.phase}\n${stripHtml(s.description)}`
  )
}

function formatEnhancement(e) {
  return `${e.name} (+${e.cost} pts) — destacamento: ${e.detachmentName}\n${stripHtml(e.description)}`
}

// Mission cards: primary and secondary use slightly different shapes (tiers vs. rows, markdown
// **bold** vs. HTML <b> for emphasis) but both score via a list of { text, vp, perUnit?,
// cumulative?, or? } items grouped into { when, trigger } sections, and some cards additionally
// carry an actionable "action" box (see scripts/scrape-mission-actions.mjs / MissionActionBox).
function formatMissionScoreItem(item) {
  const prefix = item.cumulative ? '  + ' : item.or ? '  o ' : '• '
  const perUnit = item.perUnit ? ' (por unidad)' : ''
  return `${prefix}${stripHtml(item.text)}${perUnit} — ${item.vp} PV`
}

function formatMissionSection(section) {
  const header = [section.when, section.trigger].filter(Boolean).join(' · ')
  const items = (section.tiers ?? section.rows ?? []).map(formatMissionScoreItem)
  return [header, ...items].filter(Boolean).join('\n')
}

function formatMissionAction(action) {
  const lines = [`Acción — ${action.title}:`]
  for (const row of action.rows ?? []) lines.push(`  ${row.k}: ${stripHtml(row.v)}`)
  return lines.join('\n')
}

function formatMissionCard(card, kind) {
  const lines = [`[${kind}] ${card.name}`]
  if (card.kindLabel) lines.push(card.kindLabel)
  if (card.deck) lines.push(`Mazo: ${card.deck}`)
  if (card.whenDrawn) lines.push('', stripHtml(card.whenDrawn))
  for (const section of card.sections ?? []) {
    const formatted = formatMissionSection(section)
    if (formatted) lines.push('', formatted)
  }
  if (card.action) lines.push('', formatMissionAction(card.action))
  return lines.join('\n')
}

function formatAbility(a) {
  return `${a.name}: ${stripHtml(a.description)}`
}

function formatPhase(p) {
  const lines = [`${p.ref} ${p.name} (${p.group})`, p.summary, '']
  for (const s of p.subsections) lines.push(`${s.ref} ${s.name}: ${stripHtml(s.description)}`)
  return lines.join('\n')
}

export const chatTools = [
  {
    name: 'search_rules',
    description:
      'Reglas generales, no ligadas a una facción. type: "glossary" (qué significa un término; usa ' +
      'query), "phases" (índice de la secuencia de juego), "phase" (procedimiento completo de una ' +
      'sección; query = id o nombre en inglés, p. ej. "Shooting Phase"), "core_stratagems" ' +
      '(estratagemas básicos), "universal_effects" (cobertura, arma pesada...), "mission" (ficha de ' +
      'una misión; query = nombre) o "mission_matchup" (qué misión primaria toca; ownDeck y ' +
      'opponentDeck son Take and Hold, Purge the Foe, Disruption, Reconnaissance o Priority Assets).',
    input_schema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['glossary', 'phases', 'phase', 'core_stratagems', 'universal_effects', 'mission', 'mission_matchup'],
        },
        query: { type: 'string' },
        ownDeck: { type: 'string' },
        opponentDeck: { type: 'string' },
      },
      required: ['type'],
    },
  },
  {
    name: 'army_data',
    description:
      'Datos de una facción. type: "factions" (lista de facciones), "army_rules", "detachments" ' +
      '(con sus reglas), "stratagems" o "enhancements" (todas menos "factions" necesitan faction; ' +
      'las dos últimas admiten detachment para acotar). Para saber qué puede usar una unidad ' +
      'concreta usa unit_data.',
    input_schema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['factions', 'army_rules', 'detachments', 'stratagems', 'enhancements'] },
        faction: { type: 'string', description: 'Id o nombre de la facción.' },
        detachment: { type: 'string', description: 'Id o nombre del destacamento.' },
      },
      required: ['type'],
    },
  },
  {
    name: 'unit_data',
    description:
      'Ficha completa de una unidad: composición, perfiles, armas, habilidades, opciones, puntos, ' +
      'quién la lidera, a quién lidera, y qué estratagemas y mejoras puede usar. unit admite nombre ' +
      '(en inglés, o una parte) o id. Si hay varias coincidencias devuelve la lista. Con detachment ' +
      'da el texto completo de sus estratagemas y mejoras; sin él, solo los nombres por destacamento. ' +
      'Para BUSCAR unidades usa keyword y/o ability (o solo faction): devuelve la lista de nombres ' +
      'que cumplen todos los filtros, p. ej. "unidades de Necrons con Deep Strike".',
    input_schema: {
      type: 'object',
      properties: {
        unit: { type: 'string', description: 'Nombre o id. Omítelo para buscar con los filtros.' },
        faction: { type: 'string', description: 'Opcional. Para un capítulo de Marines, ponlo aquí.' },
        detachment: { type: 'string', description: 'Opcional, con unit.' },
        keyword: { type: 'string', description: 'Palabra clave en inglés: Infantry, Vehicle, Character, Fly...' },
        ability: { type: 'string', description: 'Nombre de habilidad en inglés, o una parte: Deep Strike, Stealth...' },
      },
    },
  },
  {
    name: 'calculate_damage',
    description:
      'Calcula con Mathhammer el daño esperado de una unidad atacando a otra. Úsala siempre que ' +
      'pidan daño, bajas o probabilidades: no hagas las cuentas tú. Activa sola las habilidades ' +
      'propias de las unidades; estratagemas, posturas, reglas de ejército y cobertura hay que ' +
      'pedirlas en rules (la respuesta lista las disponibles). Usa el equipo inicial de la ficha ' +
      'salvo que indiques weapons.',
    input_schema: {
      type: 'object',
      properties: {
        attacker: { type: 'string', description: 'Nombre o id de la unidad atacante.' },
        defender: { type: 'string', description: 'Nombre o id de la unidad objetivo.' },
        combatType: { type: 'string', enum: ['ranged', 'melee'] },
        attackerFaction: { type: 'string' },
        defenderFaction: { type: 'string' },
        attackerModels: { type: 'integer', description: 'Miniaturas atacantes (por defecto, el mínimo).' },
        defenderModels: { type: 'integer', description: 'Miniaturas objetivo (por defecto, el mínimo).' },
        attackerDetachments: { type: 'array', items: { type: 'string' } },
        defenderDetachments: { type: 'array', items: { type: 'string' } },
        character: { type: 'string', description: 'Personaje unido a la unidad atacante.' },
        enhancement: { type: 'string', description: 'Mejora del atacante (nombre).' },
        weapons: {
          type: 'array',
          description: 'Armas concretas en lugar del equipo inicial; incluye todas las que ataquen.',
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, count: { type: 'integer' } },
            required: ['name'],
          },
        },
        rules: { type: 'array', items: { type: 'string' }, description: 'Reglas a activar, por nombre.' },
        halfRange: { type: 'boolean', description: 'A media distancia (Rapid Fire, Melta).' },
        overwatch: { type: 'boolean' },
      },
      required: ['attacker', 'defender', 'combatType'],
    },
  },
]

// ── Name lookup ──────────────────────────────────────────────────────────────
// The model (and the user) type names, not ids. Every lookup accepts either and, when it can't
// settle on one, throws a message listing the options so the model can retry or ask.

class LookupError extends Error {}

function findOne(items, wanted, label, describe = i => i.name) {
  const q = normalize(wanted)
  let found = items.filter(i => i.id === wanted)
  if (!found.length) found = items.filter(i => normalize(i.name) === q)
  if (!found.length) found = items.filter(i => normalize(i.name).includes(q))
  if (found.length === 1) return found[0]
  if (!found.length) throw new LookupError(`No hay ${label} que coincida con "${wanted}".`)
  throw new LookupError(
    `Varias coincidencias de ${label} para "${wanted}": ${found.slice(0, 25).map(i => `${describe(i)} [${i.id}]`).join('; ')}.`,
  )
}

const findFaction = (faction) => findOne(listFactions(), faction, 'facción')

function findUnit(core, unit, faction) {
  const factionId = faction ? findFaction(faction).id : null
  const all = core.gameData.datasheets.filter(d => !d.isVirtual)
  const pool = factionId ? core.datasheetsForFaction(all, factionId) : all
  const datasheet = findOne(pool, unit, 'unidad', d => `${d.name} (${d.factionId})`)
  return { datasheet, factionId: factionId ?? datasheet.factionId }
}

function findDetachments(core, names, factionId) {
  const available = core.forFaction(core.gameData.detachments, factionId)
  return (names ?? []).map(n => findOne(available, n, 'destacamento'))
}

// ── Tools ────────────────────────────────────────────────────────────────────

function searchRules({ type, query = '', ownDeck = '', opponentDeck = '' }) {
  switch (type) {
    case 'glossary': {
      const rules = searchCoreRules(query)
      return rules.length
        ? rules.map(r => `${r.name} [${r.category}]: ${r.summary}\n${stripHtml(r.description)}`).join('\n\n')
        : 'Sin coincidencias.'
    }
    case 'phases':
      return joinCapped(listPhases(), p => `${p.ref} ${p.name} [${p.id}] (${p.group}): ${p.summary}`)
    case 'phase': {
      const phase = getPhase(query)
      return phase ? formatPhase(phase) : `No se encontró ninguna fase/sección con id "${query}".`
    }
    case 'core_stratagems':
      return joinCapped(getCoreStratagems(), formatStratagem)
    case 'universal_effects':
      return listUniversalEffects()
        .map(e => `${e.name}: ${stripHtml(e.description)}`)
        .join('\n\n')
    case 'mission': {
      const { primary, secondary } = searchMissions(query)
      if (!primary.length && !secondary.length) return 'Sin coincidencias.'
      const cards = [
        ...primary.map(c => formatMissionCard(c, 'Misión primaria')),
        ...secondary.map(c => formatMissionCard(c, 'Misión secundaria')),
      ]
      return joinCapped(cards, card => card, 'Acota más el nombre para reducir el resultado.')
    }
    case 'mission_matchup': {
      const { decks, missionName } = getMissionMatchup(ownDeck, opponentDeck)
      return missionName
        ? `Con "${ownDeck}" contra "${opponentDeck}" se juega: ${missionName}.`
        : `Mazo no reconocido: "${ownDeck}" y/o "${opponentDeck}". Mazos válidos: ${decks.join(', ')}.`
    }
    default:
      return `Tipo desconocido: "${type}".`
  }
}

function armyData({ type, faction, detachment }) {
  if (type === 'factions') return JSON.stringify(listFactions())
  if (!faction) return 'Falta faction.'
  const { id: factionId } = findFaction(faction)
  const detachmentId = detachment ? findOne(getDetachments(factionId), detachment, 'destacamento').id : undefined
  const narrow = 'Vuelve a llamar con detachment para acotar el resultado.'

  switch (type) {
    case 'army_rules':
      return joinCapped(getArmyRules(factionId), formatAbility)
    case 'detachments': {
      const all = getDetachments(factionId)
      const list = detachmentId ? all.filter(d => d.id === detachmentId) : all
      if (!list.length) return 'Sin destacamentos para esa facción.'
      return joinCapped(
        list,
        d =>
          `${d.name} [${d.id}] (${d.disposition}, ${d.dp} PD)\n` +
          d.abilities.map(a => `  - ${formatAbility(a)}`).join('\n'),
        'Vuelve a llamar con detachment para ver el resto.',
      )
    }
    case 'stratagems': {
      const list = getStratagems(factionId, detachmentId)
      return list.length ? joinCapped(list, formatStratagem, narrow) : 'Sin estratagemas para ese filtro.'
    }
    case 'enhancements': {
      const list = getEnhancements(factionId, detachmentId)
      return list.length ? joinCapped(list, formatEnhancement, narrow) : 'Sin mejoras para ese filtro.'
    }
    default:
      return `Tipo desconocido: "${type}".`
  }
}

/** Units matching every given filter, grouped by faction: names only, the sheet is a second call. */
function listUnits(core, { unit, faction, keyword, ability }) {
  if (!faction && !keyword && !ability) return 'Indica unit, o al menos faction, keyword o ability.'
  const factionId = faction ? findFaction(faction).id : null
  const all = core.gameData.datasheets.filter(d => !d.isVirtual)
  const found = (factionId ? core.datasheetsForFaction(all, factionId) : all).filter(d =>
    (!unit || normalize(d.name).includes(normalize(unit))) &&
    (!keyword || [...d.keywords, ...d.factionKeywords].some(k => normalize(k) === normalize(keyword))) &&
    (!ability || d.abilities.some(a => normalize(a.name).includes(normalize(ability)))),
  )
  if (!found.length) return 'Ninguna unidad cumple esos filtros.'
  const groups = listFactions()
    .map(f => ({ name: f.name, units: found.filter(d => d.factionId === f.id).map(d => d.name).sort() }))
    .filter(g => g.units.length)
  return `${found.length} unidades:\n` + joinCapped(
    groups,
    g => `${g.name}: ${g.units.join(', ')}`,
    'Vuelve a llamar con faction u otro filtro para ver el resto.',
  )
}

async function unitData({ unit, faction, detachment, keyword, ability }) {
  const core = await getAppCore()
  if (!unit || keyword || ability) return listUnits(core, { unit, faction, keyword, ability })
  const { gameData } = core
  const { datasheet, factionId } = findUnit(core, unit, faction)
  const [chosen] = detachment ? findDetachments(core, [detachment], factionId) : []
  const detachments = chosen ? [chosen] : core.forFaction(gameData.detachments, factionId)
  const detachmentIds = detachments.map(d => d.id)
  const nameOf = id => gameData.datasheets.find(d => d.id === id)?.name

  const lines = [formatDatasheet(getDatasheet(datasheet.id))]

  const names = ids => [...new Set(ids.map(nameOf).filter(Boolean))].join(', ')
  const leaders = names(gameData.attachedMap[datasheet.id] ?? [])
  if (leaders) lines.push('', `Puede ser liderada o apoyada por: ${leaders}`)
  const leads = names(gameData.leaderMap[datasheet.id] ?? [])
  if (leads) lines.push('', `Puede liderar o apoyar a: ${leads}`)

  const stratagems = core.stratagemsFor(gameData, datasheet, detachmentIds).filter(s => s.detachmentId)
  const enhancements = core.enhancementsFor(gameData, datasheet, { characterId: null, detachmentIds })

  const section = (title, items, full) => {
    lines.push('', `${title}${chosen ? ` (${chosen.name})` : ''}:`)
    if (!items.length) {
      lines.push('- Ninguno según los datos.')
    } else if (chosen) {
      lines.push(joinCapped(items, full))
    } else {
      const groups = detachments
        .map(d => ({ d, own: items.filter(i => i.detachmentId === d.id) }))
        .filter(g => g.own.length)
      lines.push(joinCapped(
        groups,
        g => `- ${g.d.name}: ${g.own.map(i => i.name).join(', ')}`,
        'Vuelve a llamar con detachment para ver el resto.',
      ))
    }
  }
  section('Estratagemas que puede usar', stratagems, formatStratagem)
  section('Mejoras que puede llevar', enhancements,
    e => formatEnhancement({ ...e, detachmentName: chosen?.name }))

  return lines.join('\n')
}

const MAX_LISTED_RULES = 30

async function calculateDamageTool(input) {
  const core = await getAppCore()
  const attacker = findUnit(core, input.attacker, input.attackerFaction)
  const defender = findUnit(core, input.defender, input.defenderFaction)
  // A chapter army fields the parent's datasheets, so the army faction is not always the sheet's.
  const attackerDetachments = findDetachments(core, input.attackerDetachments, attacker.factionId)
  const defenderDetachments = findDetachments(core, input.defenderDetachments, defender.factionId)
  const character = input.character
    ? findUnit(core, input.character, attacker.factionId).datasheet
    : null
  const enhancement = input.enhancement
    ? findOne(
      core.gameData.enhancements.filter(e => attackerDetachments.some(d => d.id === e.detachmentId)),
      input.enhancement,
      'mejora (indica attackerDetachments)',
    )
    : null

  const result = core.simulate(core.gameData, {
    attacker: {
      unit: { ...attacker.datasheet, factionId: attacker.factionId },
      models: input.attackerModels,
      detachmentIds: attackerDetachments.map(d => d.id),
      character,
      enhancementId: enhancement?.id,
      weapons: input.weapons,
    },
    defender: {
      unit: { ...defender.datasheet, factionId: defender.factionId },
      models: input.defenderModels,
      detachmentIds: defenderDetachments.map(d => d.id),
    },
    combatType: input.combatType,
    rules: input.rules,
    halfRange: input.halfRange,
    overwatch: input.overwatch,
  })

  const n = v => v.toFixed(2)
  const phase = input.combatType === 'melee' ? 'combate' : 'disparo'
  const lines = [
    `${result.attackerModels}× ${attacker.datasheet.name}${character ? ` + ${character.name}` : ''} contra ` +
      `${result.defenderModels}× ${defender.datasheet.name} (${phase})`,
  ]
  if (!result.weapons.length) {
    lines.push('', `Sin armas de ${phase} con ese equipo.`)
  } else {
    lines.push(
      '',
      `Daño esperado: ${n(result.totalDamage)} (rango P10–P90: ${n(result.percentile10)}–${n(result.percentile90)})`,
      `Bajas esperadas: ${n(Math.min(result.totalKills, result.defenderModels))} de ${result.defenderModels}`,
    )
    if (result.killProbability !== null) {
      lines.push(`Probabilidad de destruirla: ${Math.round(result.killProbability * 100)}%`)
    }
    lines.push('', 'Armas:')
    for (const w of result.weapons) {
      const other = w.otherProfiles.length ? ` (mejor perfil; no usados: ${w.otherProfiles.join(', ')})` : ''
      lines.push(`- ${w.count}× ${w.name}${w.fromCharacter ? ' [personaje]' : ''}: ${n(w.damage)} de daño bruto${other}`)
    }
  }
  lines.push('', `Reglas aplicadas: ${result.activeRules.join('; ') || 'ninguna'}`)
  if (result.availableRules.length) {
    const rest = result.availableRules.length - MAX_LISTED_RULES
    lines.push(
      '',
      `Reglas disponibles sin aplicar: ${result.availableRules.slice(0, MAX_LISTED_RULES).join('; ')}` +
        (rest > 0 ? `; y ${rest} más` : ''),
    )
  }
  if (result.warnings.length) lines.push('', `Avisos: ${result.warnings.join(' ')}`)
  return lines.join('\n')
}

const EXECUTORS = {
  search_rules: searchRules,
  army_data: armyData,
  unit_data: unitData,
  calculate_damage: calculateDamageTool,
}

export async function executeChatTool(name, input) {
  const execute = EXECUTORS[name]
  if (!execute) throw new Error(`Herramienta desconocida: "${name}".`)
  try {
    return await execute(input)
  } catch (err) {
    // A name that didn't resolve is an answer for the model, not a failure.
    if (err instanceof LookupError) return err.message
    throw err
  }
}
