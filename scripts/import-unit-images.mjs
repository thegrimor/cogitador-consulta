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
const factionsDir = path.join(ROOT, 'public/data/factions')
for (const f of fs.readdirSync(factionsDir).filter(f => f.endsWith('.json'))) {
  const factionId = f.replace(/\.json$/, '')
  factionIds.add(factionId)
  for (const ds of JSON.parse(fs.readFileSync(path.join(factionsDir, f), 'utf8')).datasheets ?? []) {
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
const done = new Set()
let written = 0

for (const file of walk(path.resolve(folder))) {
  const key = slug(path.basename(file, path.extname(file)))
  let targets = index.get(key)
  if (!targets) {
    unmatched.push(path.relative(folder, file))
    continue
  }
  const parent = path.basename(path.dirname(file))
  if (factionIds.has(parent)) targets = targets.filter(t => t.factionId === parent)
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
  const webp = await sharp(file).resize(240, 320, { fit: 'cover', position: 'top' }).webp({ quality: 78 }).toBuffer()
  for (const id of ids) {
    if (upload) {
      const res = await fetch(`${upload}/api/unit-images/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/webp', Authorization: `Bearer ${token}` },
        body: webp,
      })
      if (!res.ok) {
        console.error(`✗ ${id}: ${res.status} ${await res.text()}`)
        process.exitCode = 1
        continue
      }
    } else {
      fs.mkdirSync(outDir, { recursive: true })
      fs.writeFileSync(path.join(outDir, `${id}.webp`), webp)
    }
    done.add(id)
    written++
  }
}

console.log(`${dry ? '[dry] ' : ''}${done.size} datasheets con imagen${dry ? '' : ` (${written} archivos ${upload ? 'subidos' : `escritos en ${outDir}`})`}.`)
if (shared.length) console.log(`\nNombre compartido por varias facciones (aplicada a todas):\n  ${shared.join('\n  ')}`)
if (unmatched.length) console.log(`\nSin emparejar (${unmatched.length}):\n  ${unmatched.join('\n  ')}`)
