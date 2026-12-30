import express, { Router } from 'express'
import { asyncHandler } from '../asyncHandler.js'
import { sanitizeArmy } from '../lib/yellowscribeArmy.js'

// Yellowscribe sends no CORS headers, so the browser can't call it: this forwards the army and
// returns the code the Tabletop Simulator mod asks for. Their server keeps it about 10 minutes.
const BASE_URL = process.env.YELLOWSCRIBE_URL || 'https://yellowscribe.link'
const QUERY = 'modules=MatchedPlay&uiHeight=700&uiWidth=1200&decorativeNames=false'
const WINDOW_MS = 60_000
const PER_WINDOW = 6

const recent = new Map()
function tooMany(userId, now = Date.now()) {
  const times = (recent.get(userId) ?? []).filter(t => now - t < WINDOW_MS)
  if (times.length >= PER_WINDOW) return true
  recent.set(userId, [...times, now])
  return false
}

export const yellowscribeRouter = Router()

yellowscribeRouter.post(
  '/',
  express.json({ limit: '1mb' }),
  asyncHandler(async (req, res) => {
    const army = sanitizeArmy(req.body)
    if (!army) return res.status(400).json({ error: 'La lista no se puede convertir.' })
    if (tooMany(req.user.id)) return res.status(429).json({ error: 'Demasiados códigos seguidos. Espera un minuto.' })

    let code
    try {
      const response = await fetch(`${BASE_URL}/getArmyCode?${QUERY}`, {
        method: 'POST',
        body: JSON.stringify(army),
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      })
      const text = await response.text()
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      code = JSON.parse(text.slice(0, 1000)).code
      if (typeof code !== 'string' || !/^[0-9a-f]{8}$/.test(code)) throw new Error('respuesta inesperada')
    } catch (err) {
      console.error('Yellowscribe:', err.message)
      return res.status(502).json({ error: 'Yellowscribe no responde. Inténtalo más tarde.' })
    }
    res.json({ code })
  }),
)
