import { useEffect, useState } from 'react'
import { api } from '@/infrastructure/api/client'
import { useAppSelector } from '@/store/hooks'
import { selectAuthToken } from '@/store/authSlice'

// Unit portraits live outside git, in a Railway volume the backend serves at /img/units/<datasheetId>.webp
// (see server/src/routes/unitImages.js). Same base as the API: empty = same origin (dev proxy / single
// service), VITE_API_BASE_URL when the frontend is deployed separately. Reading needs a login: the app
// trades the session for a short-lived image token and sends it as ?t=.
export const UNIT_IMAGE_BASE = `${import.meta.env.VITE_API_BASE_URL ?? ''}/img/units`

const REFRESH_AFTER_MS = 11 * 60 * 60 * 1000 // tokens last 12h

let cached: { session: string; token: string; at: number } | null = null
let inflight: { session: string; promise: Promise<string> } | null = null

// One token per session, shared by every image on screen. Offline (or any failure) resolves to '' so the
// <img> still tries the bare URL: the service worker answers it from its cache without needing a token.
function loadImageToken(session: string): Promise<string> {
  if (cached && cached.session === session && Date.now() - cached.at < REFRESH_AFTER_MS) {
    return Promise.resolve(cached.token)
  }
  if (inflight?.session === session) return inflight.promise
  const promise = api
    .unitImageToken(session)
    .then(r => {
      cached = { session, token: r.token, at: Date.now() }
      return r.token
    })
    .catch(() => '')
    .finally(() => {
      if (inflight?.promise === promise) inflight = null
    })
  inflight = { session, promise }
  return promise
}

function useImageToken(): string | null {
  const session = useAppSelector(selectAuthToken)
  const [state, setState] = useState<{ session: string; token: string } | null>(null)
  useEffect(() => {
    if (!session) return
    let live = true
    loadImageToken(session).then(token => live && setState({ session, token }))
    return () => {
      live = false
    }
  }, [session])
  // No session (logged out) or token not ready yet: show nothing.
  return session && state?.session === session ? state.token : null
}

const SIZES = {
  sm: 'w-10 h-[52px]',
  md: 'w-14 h-[74px]',
  lg: 'w-28 h-[148px]',
} as const

// Served from the same volume as the real portraits (uploaded by scripts/import-unit-images.mjs from "anonimus.png").
const PLACEHOLDER_ID = 'anonymous'

/**
 * A unit's portrait; the generic one when that datasheet has no image yet (the volume is filled gradually, so a
 * missing file is the normal case); nothing when not even that exists or the visitor is not logged in. Render it
 * with `key={datasheet.id}` where the datasheet can change under the same instance.
 */
export function UnitImage({
  datasheetId,
  size = 'md',
  className = '',
}: {
  datasheetId: string
  size?: keyof typeof SIZES
  className?: string
}) {
  const token = useImageToken()
  // 0 = the datasheet's own portrait, 1 = the generic one (it has none), 2 = nothing to show (not even that).
  const [stage, setStage] = useState<0 | 1 | 2>(0)
  if (token === null || stage === 2) return null
  const query = token ? `?t=${encodeURIComponent(token)}` : ''
  return (
    <img
      src={`${UNIT_IMAGE_BASE}/${stage === 0 ? encodeURIComponent(datasheetId) : PLACEHOLDER_ID}.webp${query}`}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setStage(s => (s === 0 ? 1 : 2))}
      className={`${SIZES[size]} shrink-0 object-cover object-top border border-rim-bright bg-surface-3 ${className}`}
    />
  )
}
