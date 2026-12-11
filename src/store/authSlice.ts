import { createSelector, createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { UserSettings } from '@/types'

export interface AuthUser {
  id: string
  username: string
  settings?: Partial<UserSettings>
}

export interface AuthState {
  user: AuthUser | null
  token: string | null
  status: 'idle' | 'loading' | 'authenticated' | 'error'
  error: string | null
}

const initialState: AuthState = {
  user: null,
  token: null,
  status: 'idle',
  error: null,
}

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    authLoading: state => {
      state.status = 'loading'
      state.error = null
    },

    credentialsSet: (state, action: PayloadAction<{ user: AuthUser; token: string }>) => {
      state.user = action.payload.user
      state.token = action.payload.token
      state.status = 'authenticated'
      state.error = null
    },

    settingsChanged: (state, action: PayloadAction<Partial<UserSettings>>) => {
      if (state.user) state.user.settings = { ...state.user.settings, ...action.payload }
    },

    credentialsCleared: state => {
      state.user = null
      state.token = null
      state.status = 'idle'
      state.error = null
    },

    authFailed: (state, action: PayloadAction<string>) => {
      state.status = 'error'
      state.error = action.payload
      state.user = null
      state.token = null
    },
  },
})

export const { authLoading, credentialsSet, credentialsCleared, authFailed, settingsChanged } = authSlice.actions
export const authReducer = authSlice.reducer

export function selectAuthUser(state: { auth: AuthState }): AuthUser | null {
  return state.auth.user
}

const DEFAULT_SETTINGS: UserSettings = { confirmRemoveUnit: true, nestAttachedUnits: true }

/** The account's preferences with the defaults filled in. */
export const selectSettings = createSelector(
  (state: { auth: AuthState }) => state.auth.user?.settings,
  (settings): UserSettings => ({ ...DEFAULT_SETTINGS, ...settings }),
)

export function selectAuthToken(state: { auth: AuthState }): string | null {
  return state.auth.token
}

export function selectAuthStatus(state: { auth: AuthState }): AuthState['status'] {
  return state.auth.status
}

export function selectAuthError(state: { auth: AuthState }): string | null {
  return state.auth.error
}
