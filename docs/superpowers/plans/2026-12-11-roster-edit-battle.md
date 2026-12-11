# Modo Editar / Batalla Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Execution is native (this session), as the user asked: implement everything, test with Playwright, report.

**Goal:** Separar montar una lista de consultarla, con adjuntos anidados, duplicar, confirmar al quitar y ajustes por usuario.

**Architecture:** La lógica nueva es pura y va en `src/core/utils/rosterView.ts`; los componentes solo la pintan. Los ajustes viven en `users.settings` y llegan en el objeto de usuario.

**Tech Stack:** React, Redux Toolkit, Express, Postgres, `node:test`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-11-roster-edit-battle-design.md`

## Global Constraints

- Textos de interfaz en español. El formato de las armas no cambia.
- Editar en `gold-bright`, Batalla en `deck-hold`. Ajustes activados por defecto.
- No se hace commit sin que el usuario lo pida.

## Review Focus

- Unidad con equipo sin perfil de arma (vox-caster): en Batalla debe seguir viéndose.
- Arma pagada que no viene de una regla (`wargearSelections`): en Batalla su perfil debe salir.
- Unidad cuyo equipo no casa con ningún perfil: en Batalla se muestran todos, nunca una tabla vacía.
- Adjuntos a una entrada borrada, encadenados o en ciclo: ninguna unidad desaparece de la lista.
- Backend antiguo sin `settings`: la app usa los valores por defecto.

### Task 1: Lógica pura

**Files:** Create `src/core/utils/rosterView.ts`, `scripts/roster-view/view.test.mjs`; modify `src/store/rosterSlice.ts`, `src/types/index.ts`, `package.json` (`roster-test`).

**Produces:**
- `buildRosterBlocks<T extends {entry, datasheet}>(items: T[], nest: boolean): { unit: T; attached: T[]; role: string }[]`
- `resolveCarriedLoadout(datasheet, entry, wargearCosts): { quantities: Map<string, number>; extras: { name: string; qty: number }[] }`
- `duplicateEntry({ rosterId, entryId })`, `setBattleReady({ id, battleReady })`
- `RosterList.battleReady?: boolean`, `UserSettings { confirmRemoveUnit: boolean; nestAttachedUnits: boolean }`

- [ ] Tests primero, verlos fallar, implementar, verlos pasar.

### Task 2: Ajustes por usuario

**Files:** `server/src/db.js`, `server/src/routes/auth.js`, `src/infrastructure/api/client.ts`, `src/store/authSlice.ts`, `src/store/authThunks.ts`, `src/shared/components/AccountMenu`, `SettingsModal`.

**Produces:** `PUT /api/auth/settings` (solo claves booleanas conocidas), `selectSettings(state): UserSettings`, thunk `updateSettings(patch)`.

### Task 3: Pantalla de la lista

**Files:** `src/pages/RosterEditPage.tsx`, `RosterEntryRow`, `WeaponSelector`, `ConfirmDialog`.

**Consumes:** Task 1 y 2.

### Task 4: Datos y arranque

Buscar opciones y equipo por defecto sin perfil de arma, empezando por el `power weapon` Kasrkin; añadir solo lo que tenga fuente. `server/README.md`: `node server/src/index.js`. Actualizar `CLAUDE.md`.

### Task 5: Comprobación

`npm run roster-test`, `npm run lint`, `npm run build`, y recorrido con Playwright contra el servidor real con Postgres en memoria (PGlite) en la carpeta temporal.
