import { useState } from 'react'

// Unit portraits live outside git, in a Railway volume the backend serves at /img/units/<datasheetId>.webp
// (see server/src/routes/unitImages.js). Same base as the API: empty = same origin (dev proxy / single
// service), VITE_API_BASE_URL when the frontend is deployed separately.
export const UNIT_IMAGE_BASE = `${import.meta.env.VITE_API_BASE_URL ?? ''}/img/units`

const SIZES = {
  sm: 'w-10 h-[52px]',
  md: 'w-14 h-[74px]',
  lg: 'w-28 h-[148px]',
} as const

/**
 * A unit's portrait, or nothing when that datasheet has no image yet — the volume is filled
 * gradually, so a missing file is the normal case and must not leave an empty box. Render it with
 * `key={datasheet.id}` where the datasheet can change under the same instance.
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
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    <img
      src={`${UNIT_IMAGE_BASE}/${encodeURIComponent(datasheetId)}.webp`}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`${SIZES[size]} shrink-0 object-cover object-top border border-rim-bright bg-surface-3 ${className}`}
    />
  )
}
