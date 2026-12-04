#!/usr/bin/env node
// Matches a folder of unit pictures to datasheet ids, converts them to small webp portraits and
// either writes them to a directory (the local/Railway volume) or uploads them to the backend.
//
//   npm run import-unit-images -- <folder> [--out=server/data/unit-images] [--dry]
//   npm run import-unit-images -- <folder> --upload=https://<backend> --token=<UNIT_IMAGES_UPLOAD_TOKEN>
//
// File names are matched against datasheet ids and names (accents/case/punctuation ignored):
// "Grand Master in Nemesis Dreadknight.png" -> grand-master-in-nemesis-dreadknight. A name shared
// by several factions' datasheets (Rhino, Land Raider...) is applied to all of them — put the file
// in a subfolder named after the faction (<folder>/grey-knights/Rhino.png) to restrict it to that
// faction. Anything it can't match is listed at the end; nothing is guessed.
//
// A faction can also borrow pictures from other factions' folders: a faction's entry in
// public/data/catalog/factions.json may carry `imageSources` (faction ids, priority order). Genestealer
// Cults fields Astra Militarum and Tyranids units as allied copies whose pictures only exist in those
// books' folders. Borrowing only fills datasheets that got no picture from their own faction's folder.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const folder = args.find(a => !a.startsWith('--'))
const dry = args.includes('--dry')
const upload = flag('upload')?.replace(/\/$/, '')
const token = flag('token') ?? process.env.UNIT_IMAGES_UPLOAD_TOKEN
const outDir = path.resolve(ROOT, flag('out') ?? 'server/data/unit-images')

if (!folder) {
  console.error('Uso: npm run import-unit-images -- <carpeta> [--out=dir | --upload=URL --token=T] [--dry]')
  process.exit(1)
}
if (upload && !token) {
  console.error('--upload necesita --token (o UNIT_IMAGES_UPLOAD_TOKEN).')
  process.exit(1)
}

const slug = s =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// slug(name | id) -> [{ id, factionId }]
const index = new Map()
const factionIds = new Set()
const datasheetsByFaction = new Map() // factionId -> [{ id, name }]
const factionsDir = path.join(ROOT, 'public/data/factions')
// faction id -> other faction ids whose picture folders it may draw from (catalog/factions.json `imageSources`).
const EXTRA_SOURCES = Object.fromEntries(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/catalog/factions.json'), 'utf8'))
    .filter(f => f.imageSources?.length)
    .map(f => [f.id, f.imageSources]),
)
for (const f of fs.readdirSync(factionsDir).filter(f => f.endsWith('.json'))) {
  const factionId = f.replace(/\.json$/, '')
  factionIds.add(factionId)
  const own = []
  datasheetsByFaction.set(factionId, own)
  for (const ds of JSON.parse(fs.readFileSync(path.join(factionsDir, f), 'utf8')).datasheets ?? []) {
    if (!ds.isVirtual) own.push({ id: ds.id, name: ds.name })
    for (const key of new Set([slug(ds.id), slug(ds.name)])) {
      if (!index.has(key)) index.set(key, [])
      index.get(key).push({ id: ds.id, factionId })
    }
  }
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) yield* walk(p)
    else if (/\.(png|jpe?g|webp)$/i.test(e.name)) yield p
  }
}

const unmatched = []
const shared = []
const borrowed = []
const done = new Set()
let written = 0

// The Warhammer Community folder layout: "<Unit> - miniatura.png" (the tight crop, used here) next to
// "<Unit> - banner.png" (wide, ignored), inside "Codex - <Faction>" / "Codex Supplement - <Chapter>" folders.
// A folder is read as a faction restriction when what follows its " - " slugs to a faction id.
const folderFaction = dirName => {
  const s = slug(dirName.replace(/^.* - /, ''))
  return factionIds.has(s) ? s : factionIds.has(slug(dirName)) ? slug(dirName) : null
}

const toWebp = (file, { trim = false } = {}) =>
  (trim ? sharp(file).trim({ threshold: 30 }) : sharp(file))
    .resize(240, 320, { fit: 'cover', position: 'top' })
    .webp({ quality: 78 })
    .toBuffer()

// Writes (or uploads) one portrait under a datasheet id. Returns false when the upload was refused.
async function emit(id, webp) {
  if (upload) {
    const res = await fetch(`${upload}/api/unit-images/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/webp', Authorization: `Bearer ${token}` },
      body: webp,
    })
    if (!res.ok) {
      console.error(`✗ ${id}: ${res.status} ${await res.text()}`)
      process.exitCode = 1
      return false
    }
  } else {
    fs.mkdirSync(outDir, { recursive: true })
    fs.writeFileSync(path.join(outDir, `${id}.webp`), webp)
  }
  return true
}

// The generic portrait shown when a datasheet has none (UnitImage falls back to /img/units/anonymous.webp):
// "anonimus.png" at the top of the folder. Its white margin is trimmed before the usual crop.
const PLACEHOLDER_ID = 'anonymous'
const root = path.resolve(folder)

// factionId -> Map(slug of the file's unit name -> file), for the borrowing pass below.
const filesByFaction = new Map()

for (const file of walk(root)) {
  const base = path.basename(file, path.extname(file))
  if (/ - banner$/i.test(base)) continue
  if (path.dirname(file) === root && /^anonimus|^anonymous$/i.test(base)) {
    if (!dry) await emit(PLACEHOLDER_ID, await toWebp(file, { trim: true }))
    console.log(`${dry ? '[dry] ' : ''}Imagen genérica: ${PLACEHOLDER_ID}.webp`)
    continue
  }
  const key = slug(base.replace(/ - miniatura$/i, ''))
  const parent = folderFaction(path.basename(path.dirname(file)))
  if (parent) {
    if (!filesByFaction.has(parent)) filesByFaction.set(parent, new Map())
    if (!filesByFaction.get(parent).has(key)) filesByFaction.get(parent).set(key, file)
  }
  let targets = index.get(key)
  if (!targets) {
    unmatched.push(path.relative(folder, file))
    continue
  }
  if (parent) targets = targets.filter(t => t.factionId === parent)
  const ids = [...new Set(targets.map(t => t.id))]
  if (ids.length === 0) {
    unmatched.push(`${path.relative(folder, file)} (la carpeta "${parent}" no tiene esa unidad)`)
    continue
  }
  if (ids.length > 1) shared.push(`${path.relative(folder, file)} -> ${ids.join(', ')}`)
  if (dry) {
    ids.forEach(id => done.add(id))
    continue
  }
  const webp = await toWebp(file)
  for (const id of ids) {
    if (await emit(id, webp)) {
      done.add(id)
      written++
    }
  }
}

// Borrowing pass: a datasheet that got nothing from its own faction's folder tries each source faction's
// folder in order, matching the datasheet's name against the file's unit name.
for (const [factionId, sources] of Object.entries(EXTRA_SOURCES)) {
  for (const ds of datasheetsByFaction.get(factionId) ?? []) {
    if (done.has(ds.id)) continue
    for (const source of sources) {
      const file = filesByFaction.get(source)?.get(slug(ds.name))
      if (!file) continue
      if (dry || (await emit(ds.id, await toWebp(file)))) {
        done.add(ds.id)
        if (!dry) written++
        borrowed.push(`${ds.id} <- ${source}/${path.basename(file)}`)
      }
      break
    }
  }
}

console.log(`${dry ? '[dry] ' : ''}${done.size} datasheets con imagen${dry ? '' : ` (${written} archivos ${upload ? 'subidos' : `escritos en ${outDir}`})`}.`)
if (borrowed.length) console.log(`\nTomadas de la carpeta de otra facción (${borrowed.length}):\n  ${borrowed.join('\n  ')}`)
if (shared.length) console.log(`\nNombre compartido por varias facciones (aplicada a todas):\n  ${shared.join('\n  ')}`)
if (unmatched.length) console.log(`\nSin emparejar (${unmatched.length}):\n  ${unmatched.join('\n  ')}`)

// Datasheets still without a picture will show the generic one.
const missing = []
for (const [factionId, list] of datasheetsByFaction) {
  const none = list.filter(d => !done.has(d.id))
  if (none.length) missing.push(`${factionId}: ${none.length}`)
}
if (missing.length) console.log(`\nDatasheets sin imagen propia (se verá la genérica):\n  ${missing.join('\n  ')}`)
