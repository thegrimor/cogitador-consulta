import { createAsyncThunk } from '@reduxjs/toolkit'
import { api, ApiError } from '@/infrastructure/api/client'
import { authLoading, credentialsSet, credentialsCleared, authFailed, settingsChanged } from './authSlice'
import { hydrateRosters, resetRosters } from './rosterSlice'
import type { AppDispatch, RootState } from './index'
import type { RosterList, UserSettings } from '@/types'
import { SM_CHAPTER_CONTENT } from '@/core/constants/smChapterDatasheets'
import { DEATHWATCH_FACTION_ID } from '@/core/constants/allies'
import { upgradeWeaponIds } from '@/core/utils/weaponIdMigration'

const LEGACY_ROSTERS_KEY = 'cogitador-consulta-rosters'

/** Older localStorage rosters (pre-`detachmentIds[]`) carried a single `detachmentId`
 * field. Same migration store/index.ts used to run on every load, applied here instead
 * since it now only matters for this one-time import. */
function normalizeLegacyRoster(roster: RosterList): RosterList {
  const legacy = roster as unknown as RosterList & { detachmentId?: string | null }
  if (Array.isArray(roster.detachmentIds)) return roster
  return { ...roster, detachmentIds: legacy.detachmentId ? [legacy.detachmentId] : [] }
}

/** From this date a `space-marines` list can legitimately hold Deathwatch content (allies, through
 * Deathwatch Support), so only a list untouched since before it can still be a mislabelled
 * Deathwatch army. Every edit bumps `updatedAt`, and adding an ally is an edit. */
const DEATHWATCH_ALLIES_SINCE = '2026-12-10'

/** Rosters saved before the Space Marines chapter split all carry `space-marines`, including
 * the ones that were really a chapter army — so their unit picker would now offer the
 * parent's content instead of their chapter's. Reassign them, by the most certain signal
 * available: a chapter-specific detachment first (a list with Inner Circle Task Force is Dark
 * Angels whether or not it holds a single Dark Angels unit), then any unit only one chapter
 * can field.
 *
 * A roster that names two different chapters is left alone rather than reassigned to one of
 * them, which would hide the other's units from the picker. Only lists built before the split
 * can be mixed like that, since nothing can build one now. Their entries still render either
 * way — `RosterEditPage` resolves those from all datasheets, not the faction-scoped list — so
 * the cost of leaving them is that the picker offers core content only. */
export function inferChapterFaction(roster: RosterList): RosterList {
  if (roster.factionId !== 'space-marines') return roster

  const byDetachment = new Set<string>()
  const byUnit = new Set<string>()
  for (const [factionId, content] of Object.entries(SM_CHAPTER_CONTENT)) {
    if (roster.detachmentIds.some(id => content.detachmentIds.includes(id))) byDetachment.add(factionId)
    if (roster.entries.some(e => content.datasheetIds.includes(e.datasheetId))) byUnit.add(factionId)
  }

  if (roster.updatedAt >= DEATHWATCH_ALLIES_SINCE) {
    byDetachment.delete(DEATHWATCH_FACTION_ID)
    byUnit.delete(DEATHWATCH_FACTION_ID)
  }

  const matches = byDetachment.size > 0 ? byDetachment : byUnit
  if (matches.size !== 1) return roster
  return { ...roster, factionId: [...matches][0] }
}

/** Applies the reassignment above and the weapon option id upgrade (`weaponIdMigration.ts`), and
 * writes back whichever rosters changed, so it settles once instead of being recomputed on every
 * login. A failed write is not worth failing the login over: the change still holds in memory for
 * this session and is retried next time. `updatedAt` is left alone on purpose. */
async function migrateRosters(token: string, rosters: RosterList[]): Promise<RosterList[]> {
  const migrated = await Promise.all(rosters.map(r => upgradeWeaponIds(inferChapterFaction(r))))
  for (const [i, roster] of migrated.entries()) {
    if (roster === rosters[i]) continue
    try {
      await api.putRoster(token, roster)
    } catch {
      // Keep the in-memory change; next login retries the write.
    }
  }
  return migrated
}

/** One-time courtesy: if this account has no rosters yet on the server and this browser
 * still holds pre-account rosters under the old localStorage key, adopt them into the
 * account instead of silently orphaning them. The legacy key is removed once migrated (or
 * once found empty) so this only ever runs once per browser. */
async function migrateLegacyRostersIfEmpty(
  token: string,
  serverRosters: RosterList[],
): Promise<RosterList[]> {
  if (serverRosters.length > 0) return serverRosters

  let legacyRaw: string | null
  try {
    legacyRaw = localStorage.getItem(LEGACY_ROSTERS_KEY)
  } catch {
    return serverRosters
  }
  if (!legacyRaw) return serverRosters

  try {
    const legacy = JSON.parse(legacyRaw) as { rosters?: RosterList[] }
    const rosters = (legacy.rosters ?? []).map(normalizeLegacyRoster)
    if (rosters.length === 0) {
      localStorage.removeItem(LEGACY_ROSTERS_KEY)
      return serverRosters
    }
    for (const roster of rosters) {
      await api.putRoster(token, roster)
    }
    localStorage.removeItem(LEGACY_ROSTERS_KEY)
    return rosters
  } catch {
    // Malformed legacy data — leave it alone rather than risk losing it.
    return serverRosters
  }
}

async function fetchAndHydrateRosters(dispatch: AppDispatch, token: string) {
  const { rosters } = await api.listRosters(token)
  const adopted = await migrateLegacyRostersIfEmpty(token, rosters)
  const finalRosters = await migrateRosters(token, adopted)
  dispatch(hydrateRosters(finalRosters))
}

function authErrorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

/** Runs once on app load. Validates any persisted token and, only if it's still good,
 * repopulates roster state from the backend. Every path — valid token, invalid token, no
 * token — routes through `resetRosters` first so a stale reload never shows a previous
 * session's lists. */
export const bootstrapAuth = createAsyncThunk<void, void, { state: RootState; dispatch: AppDispatch }>(
  'auth/bootstrap',
  async (_, { dispatch, getState }) => {
    const token = getState().auth.token
    if (!token) {
      dispatch(resetRosters())
      return
    }
    dispatch(authLoading())
    try {
      const { user } = await api.me(token)
      dispatch(resetRosters())
      dispatch(credentialsSet({ user, token }))
      await fetchAndHydrateRosters(dispatch, token)
    } catch {
      dispatch(resetRosters())
      dispatch(credentialsCleared())
    }
  },
)

export const login = createAsyncThunk<
  boolean,
  { username: string; password: string },
  { dispatch: AppDispatch }
>('auth/login', async ({ username, password }, { dispatch }) => {
  dispatch(authLoading())
  try {
    const { token, user } = await api.login(username, password)
    dispatch(resetRosters())
    dispatch(credentialsSet({ user, token }))
    await fetchAndHydrateRosters(dispatch, token)
    return true
  } catch (err) {
    dispatch(authFailed(authErrorMessage(err, 'No se pudo iniciar sesión.')))
    return false
  }
})

export const register = createAsyncThunk<
  boolean,
  { username: string; password: string },
  { dispatch: AppDispatch }
>('auth/register', async ({ username, password }, { dispatch }) => {
  dispatch(authLoading())
  try {
    const { token, user } = await api.register(username, password)
    dispatch(resetRosters())
    dispatch(credentialsSet({ user, token }))
    await fetchAndHydrateRosters(dispatch, token)
    return true
  } catch (err) {
    dispatch(authFailed(authErrorMessage(err, 'No se pudo crear la cuenta.')))
    return false
  }
})

export const resetPassword = createAsyncThunk<
  boolean,
  { username: string; password: string },
  { dispatch: AppDispatch }
>('auth/resetPassword', async ({ username, password }, { dispatch }) => {
  dispatch(authLoading())
  try {
    const { token, user } = await api.resetPassword(username, password)
    dispatch(resetRosters())
    dispatch(credentialsSet({ user, token }))
    await fetchAndHydrateRosters(dispatch, token)
    return true
  } catch (err) {
    dispatch(authFailed(authErrorMessage(err, 'No se pudo restablecer la contraseña.')))
    return false
  }
})

/** Also used internally whenever we switch accounts, so no roster mutation from the
 * previous session can land on the new one mid-flight. */
export const logout = createAsyncThunk<void, void, { dispatch: AppDispatch }>(
  'auth/logout',
  async (_, { dispatch }) => {
    dispatch(resetRosters())
    dispatch(credentialsCleared())
  },
)

/** Applies a preference at once and saves it on the account; undone if the save fails. */
export const updateSettings = createAsyncThunk<void, Partial<UserSettings>, { state: RootState; dispatch: AppDispatch }>(
  'auth/updateSettings',
  async (patch, { dispatch, getState }) => {
    const { token, user } = getState().auth
    if (!token || !user) return
    const previous = Object.fromEntries(
      Object.keys(patch).map(key => [key, user.settings?.[key as keyof UserSettings] ?? true]),
    )
    dispatch(settingsChanged(patch))
    try {
      await api.putSettings(token, patch)
    } catch (err) {
      dispatch(settingsChanged(previous))
      throw err
    }
  },
)
