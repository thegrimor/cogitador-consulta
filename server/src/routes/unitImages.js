import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { timingSafeEqual } from 'node:crypto'
import { signToken, verifyToken } from '../auth.js'
import { requireAuth } from '../middleware/requireAuth.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Where the portraits live. In Railway, mount a volume and point this at it (e.g. /data/unit-images);
// locally it defaults to server/data/unit-images (gitignored). Deliberately NOT inside the repo's
// public/ — the images are not committed.
export const UNIT_IMAGES_DIR = path.resolve(
  process.env.UNIT_IMAGES_DIR || path.join(__dirname, '..', '..', 'data', 'unit-images'),
)
fs.mkdirSync(UNIT_IMAGES_DIR, { recursive: true })

const MAX_BYTES = 400 * 1024
// Datasheet ids are lowercase slugs; anything else would be a path-traversal attempt.
const ID_RE = /^[a-z0-9][a-z0-9-]{0,99}$/

function tokenMatches(given) {
  const expected = process.env.UNIT_IMAGES_UPLOAD_TOKEN
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Reading needs a login, but an <img> tag can't send a bearer header, so the app first trades its session
// for a short-lived, image-only token (GET /api/unit-images/token) and puts it in the URL (?t=...). The
// long-lived session token never goes into a URL, and an image token can't be used as a session.
const IMAGE_TOKEN_TTL_MS = 12 * 60 * 60 * 1000

export function requireImageToken(req, res, next) {
  const payload = verifyToken(typeof req.query.t === 'string' ? req.query.t : '')
  if (payload?.scope !== 'img') return res.status(401).end()
  next()
}

export const unitImagesStatic = express.static(UNIT_IMAGES_DIR, {
  index: false,
  extensions: false,
  maxAge: '7d',
})

// A missing portrait is the normal case: answer a plain 404 instead of falling through to the SPA
// fallback (which would serve index.html with a 200 and poison the service-worker cache).
export const unitImagesNotFound = (_req, res) => res.status(404).end()

// Upload: `PUT /api/unit-images/:id` with the raw webp as body and `Authorization: Bearer
// <UNIT_IMAGES_UPLOAD_TOKEN>`. Disabled (404) when the token env var is unset.
export const unitImagesRouter = express.Router()

unitImagesRouter.get('/token', requireAuth, (req, res) => {
  res.json({ token: signToken({ sub: req.user.id, scope: 'img' }, IMAGE_TOKEN_TTL_MS) })
})

unitImagesRouter.put(
  '/:id',
  (req, res, next) => {
    if (!process.env.UNIT_IMAGES_UPLOAD_TOKEN) return res.status(404).json({ error: 'No disponible.' })
    const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
    if (!tokenMatches(given)) return res.status(401).json({ error: 'Token inválido.' })
    next()
  },
  express.raw({ type: 'image/webp', limit: MAX_BYTES }),
  (req, res) => {
    const { id } = req.params
    if (!ID_RE.test(id)) return res.status(400).json({ error: 'Id de datasheet inválido.' })
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Se esperaba un cuerpo image/webp.' })
    }
    // RIFF....WEBP magic bytes — don't store arbitrary uploads under an image name.
    if (req.body.subarray(0, 4).toString() !== 'RIFF' || req.body.subarray(8, 12).toString() !== 'WEBP') {
      return res.status(400).json({ error: 'No es un webp válido.' })
    }
    fs.writeFileSync(path.join(UNIT_IMAGES_DIR, `${id}.webp`), req.body)
    res.status(204).end()
  },
)
