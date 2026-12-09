# Faction Pack sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npm run fp-update` downloads the Warhammer 40,000 Faction Pack PDFs, extracts their text and rules updates, and applies the unambiguous errata to `public/data/factions/<slug>.json`, reporting everything else.

**Architecture:** A folder of small ESM modules under `scripts/faction-pack-sync/` (pure functions in `lib/`, thin CLIs `fetch.mjs` / `extract.mjs` / `apply.mjs` on top), modelled on `scripts/mfm-sync/`. Text comes out of PDFs with `pdfjs-dist` (column-aware); errata are parsed into structured entries, resolved against the faction JSON, and written only when the target is found uniquely and the instruction shape is recognised. New detachments/datasheets are never imported: their extracted text is saved for a later AI step.

**Tech Stack:** Node 24 ESM (`.mjs`), `node --test`, `pdfjs-dist@4` (new devDependency, `legacy/build/pdf.mjs`), Puppeteer (existing devDependency).

**Spec:** `docs/superpowers/specs/2026-12-09-faction-pack-sync-design.md`

## Global Constraints

- Windows; no Python; the installed `pdftotext` is xpdf 4.00 with no crop flags — do not use it.
- `public/data/pdf/` and every generated folder (`dumps/`, `new-content/`, `reports/`) are gitignored; `manifest.json` is committed.
- `apply` is dry-run by default; JSON is only written with `--write`. JSON is written as `JSON.stringify(data, null, 2) + '\n'` (utf8), exactly like `scripts/mfm-sync/sync.mjs`.
- Never write when ambiguous: target not found, several matches, or unrecognised instruction → report only.
- Never modify `effect` / `options` on any entity. If an entity that has one gets new text, list it under "Effect needs re-check".
- Applying the same pack twice must change nothing.
- Stored text is HTML for stratagems (`<b>WHEN:</b> … <br><br><b>TARGET:</b> … <br><br><b>EFFECT:</b> …`, each ALL-CAPS keyword word wrapped as `<span class="kwb">WORD</span>`) and plain text for enhancements/most abilities (keywords in Title Case, e.g. "Death Guard model only"). Typographic apostrophe `’` is used in stored text. Page references like `(pg 71)` are not stored.
- Points, DP and dispositions are out of scope (`npm run mfm-update`). Legends, Event Companion, core rules: download/list only.
- Update `CLAUDE.md` (Commands + data-pipeline notes) in the same change (repo maintenance rule).
- Branch: `feat/faction-pack-sync` (descriptive name, per CLAUDE.md).

## Review Focus

- A pack page laid out differently (full-width table, 3 columns): entries must come out `kind: 'unknown'` and be reported, never mis-applied.
- The same stratagem/enhancement name existing in two detachments of one faction: the pack's detachment heading must disambiguate; if it doesn't, skip and report.
- Re-running on an already-applied pack, including text that differs only by `(pg N)`, straight vs curly quotes, or `kwb` spans: zero writes.
- An entity that carries `effect`/`options` receiving new text: text changes, effect untouched, listed for re-check.
- An erratum naming a detachment/entity the JSON does not have at all (never imported): reported as "new content candidate", not as an error.

---

### Task 1: Scaffolding, shared names, npm scripts

**Files:**
- Create: `scripts/faction-pack-sync/lib/names.mjs`, `scripts/faction-pack-sync/lib/names.test.mjs`, `scripts/faction-pack-sync/lib/paths.mjs`
- Modify: `package.json` (scripts + `pdfjs-dist` devDependency), `.gitignore`

**Interfaces:**
- Produces: `normName(s: string): string` — lowercase, accents stripped, `’‘'` removed, every non-alphanumeric run removed (`"Nurgle’s Gift"` → `"nurglesgift"`).
- Produces: `factionIdFromTitle(title: string, factionIds: string[]): string | null` — strips a leading `"Faction Pack:"`, compares `normName` of the rest to `normName` of each id.
- Produces: `paths.mjs` exporting `REPO_ROOT`, `FACTIONS_DIR` (`public/data/factions`), `PDF_DIR` (`public/data/pdf`), `FP_DIR` (`scripts/faction-pack-sync`), `DUMPS_DIR`, `NEW_CONTENT_DIR`, `REPORTS_DIR`, `MANIFEST_PATH` (`FP_DIR/manifest.json`).

- [ ] **Step 1:** `git checkout -b feat/faction-pack-sync main` (the spec and plan files are untracked and come along); commit them first: `docs: faction pack sync design and plan`.
- [ ] **Step 2: Write the failing test** in `names.test.mjs` (`node:test`): `normName("Nurgle’s Gift") === "nurglesgift"`; `normName("T'au Empire") === "tauempire"`; `factionIdFromTitle("Faction Pack: Emperor's Children", ids) === "emperors-children"`; `factionIdFromTitle("Faction Pack: T'au Empire", ids) === "tau-empire"`; `factionIdFromTitle("Warhammer Event Companion", ids) === null`, with `ids` read from `public/data/catalog/factions.json`.
- [ ] **Step 3:** Run `node --test scripts/faction-pack-sync/` — Expected: FAIL (module not found).
- [ ] **Step 4:** Implement `names.mjs` and `paths.mjs`. Add to `package.json`: `"fp-test": "node --test scripts/faction-pack-sync/"`, `"fp-fetch"`, `"fp-extract"`, `"fp-apply"` (each `node scripts/faction-pack-sync/<x>.mjs`), `"fp-update": "node scripts/faction-pack-sync/fetch.mjs && node scripts/faction-pack-sync/extract.mjs && node scripts/faction-pack-sync/apply.mjs"`; `npm i -D pdfjs-dist@4`. Add to `.gitignore`: `/scripts/faction-pack-sync/dumps/`, `/scripts/faction-pack-sync/new-content/`, `/scripts/faction-pack-sync/reports/`.
- [ ] **Step 5:** `npm run fp-test` — Expected: PASS.
- [ ] **Step 6:** Commit `feat: faction-pack-sync scaffolding`.

### Task 2: Discover and download packs

**Files:**
- Create: `scripts/faction-pack-sync/lib/links.mjs`, `lib/links.test.mjs`, `lib/manifest.mjs`, `lib/manifest.test.mjs`, `fetch.mjs`, `__fixtures__/links.json`
- Test: the two `.test.mjs` files

**Interfaces:**
- Consumes: `factionIdFromTitle`, `paths.mjs`.
- Produces: `classifyLinks(cards: {h: string, txt: string}[], factionIds: string[]): { packs: {factionId: string, title: string, url: string}[], others: {title: string, url: string}[] }`; throws `Error('no faction packs found')` when `packs` would be empty.
- Produces: `loadManifest(): Record<string, {version: string, legalFrom: string, sha256: string, url: string}>` (`{}` if the file is missing), `saveManifest(m): void`, `sha256File(path): string`.
- `fetch.mjs` flags: `--faction=a,b`, `--force`. Behaviour: render the downloads page with Puppeteer (networkidle2 + 4 s, same launch args style as `scripts/mfm-sync/dump.mjs`), build `cards` from `a[href$=".pdf"]` with visible text, `classifyLinks`, download each pack to a temp file, and if its sha256 differs from the local `PDF_DIR/<slug>.pdf` (or `--force`) move the old file to `<slug>.prev.pdf` and store the new one. Prints `new|unchanged <slug>`; does **not** touch the manifest (only `apply --write` does).

- [ ] **Step 1:** Save `__fixtures__/links.json` = the 21 `{h, txt}` cards captured from the live page on 2026-12-09 (20 `Faction Pack: …` + `Warhammer Event Companion`); the capture script is in the plan's Task 2 notes: Puppeteer `page.evaluate` over `a[href*=".pdf"]` keeping those with non-empty `innerText`.
- [ ] **Step 2: Write failing tests:** `classifyLinks(fixture, ids).packs.length === 20`; the Death Guard pack's `factionId === "death-guard"` and `url` contains `faction_pack_death_guard`; `others` contains the Event Companion; `classifyLinks([], ids)` throws `/no faction packs/`; every pack `factionId` is in `ids`. Manifest test: `saveManifest` then `loadManifest` round-trips using a temp path override (`process.env.FP_MANIFEST` read by `paths.mjs`).
- [ ] **Step 3:** Run `npm run fp-test` — Expected: FAIL.
- [ ] **Step 4:** Implement `links.mjs`, `manifest.mjs`, `fetch.mjs`. If a link's title does not map to a faction id, keep it in `others` (never guess).
- [ ] **Step 5:** `npm run fp-test` — Expected: PASS. Then `npm run fp-fetch -- --faction=death-guard` — Expected: prints `new death-guard` or `unchanged death-guard`, and `public/data/pdf/death-guard.pdf` exists with the `.prev.pdf` kept only when it changed.
- [ ] **Step 6:** Commit `feat: faction-pack-sync fetch`.

### Task 3: Column-aware text extraction and contents page

**Files:**
- Create: `scripts/faction-pack-sync/lib/pdfText.mjs`, `lib/toc.mjs`, `lib/toc.test.mjs`, `extract.mjs`, `__fixtures__/death-guard-p1.txt`, `__fixtures__/death-guard-p7.txt`, `__fixtures__/death-guard-p8.txt`

**Interfaces:**
- Produces: `extractPages(pdfPath: string): Promise<{ pageNumber: number, columns: string[][] }[]>` — per page, two arrays of lines (left = fragments with `x < width/2`, right = the rest; fragments clustered into a line when `|Δy| < 3`, joined left-to-right, empty lines dropped). Prototype verified on Death Guard p.7 (clean columns, curly quotes, `•` bullets).
- Produces: `parseToc(page1Lines: string[]): { version: string, legalFrom: string, detachments: {name: string, page: number}[], datasheets: {name: string, page: number}[], rulesUpdates: number | null, legends: number | null }` — `legalFrom` ISO (`"2026-12-09"`), `version` like `"1.4"`.
- `extract.mjs` flags: `--faction=a,b`. For each pack in `PDF_DIR` (skip `*.prev.pdf`): writes `DUMPS_DIR/<slug>/pNN.txt` (left column then right column), `toc.json`, and `rules-updates.txt` (the lines of the Rules Updates pages, left then right per page, in page order, up to the Legends page). Also writes `NEW_CONTENT_DIR/<slug>.md` listing every TOC detachment/datasheet whose `normName` matches no detachment name / datasheet name in `<slug>.json`, followed by those pages' text; the file is not written when nothing is new.

- [ ] **Step 1:** From `public/data/pdf/death-guard.pdf` (new v1.4) run the prototype once and save pages 1, 7, 8 as fixtures (`death-guard-p1.txt` etc., columns concatenated as `extract.mjs` will write them).
- [ ] **Step 2: Write failing tests** (`toc.test.mjs`, reading the p1 fixture): `version === "1.4"`; `legalFrom === "2026-12-09"`; `detachments` equals `[{Contagion Engines,2},{Flyblown Host,3},{Paragons of Putrescence,4}]`; `datasheets` equals `[{Defiler,5}]`; `rulesUpdates === 7`; `legends === 9`.
- [ ] **Step 3:** `npm run fp-test` — Expected: FAIL.
- [ ] **Step 4:** Implement `pdfText.mjs` (`getDocument` from `pdfjs-dist/legacy/build/pdf.mjs`, `useSystemFonts: true`, y flipped with the viewport height) and `toc.mjs`; then `extract.mjs`.
- [ ] **Step 5:** `npm run fp-test` — PASS. `npm run fp-extract -- --faction=death-guard` — Expected: `dumps/death-guard/` has 18 page files + `toc.json` + `rules-updates.txt`; `new-content/death-guard.md` lists only items not in `death-guard.json` (inspect it; if Defiler is already in the JSON it must be absent).
- [ ] **Step 6:** Commit `feat: faction-pack-sync extract`.

### Task 4: Errata parser

**Files:**
- Create: `scripts/faction-pack-sync/lib/errata.mjs`, `lib/errata.test.mjs`

**Interfaces:**
- Consumes: the `rules-updates.txt` lines (fixtures `death-guard-p7.txt` + `death-guard-p8.txt`).
- Produces: `parseErrata(lines: string[]): ErrataEntry[]` where
  `ErrataEntry = { context: string, target: string, section: string | null, targetKind: 'stratagem'|'enhancement'|'detachment-rule'|'ability'|'army-rule'|'unknown', datasheet: string | null, instruction: {kind: 'change-to'|'replace-with'|'add-following'|'add-inline'|'change-x-to-y'|'unknown', from?: string, to?: string}, text: string | null, raw: string }`.
- Rules: `context` is the nearest preceding heading (`ARMY RULES`, `<NAME> DETACHMENT`, `DATASHEETS`, `FAQS`). A target line is the non-instruction line immediately before an instruction line; a trailing word `Enhancement|Stratagem|Detachment Rule|Ability` sets `targetKind`; `, X Section` sets `section` (`Effect`, `When`, `Target`, `Restrictions`); `"Datasheet, Ability Ability"` sets `datasheet`. Quoted text opens with `` ` ‘ ' `` and closes with `’ '` and may span lines and bullets; keep line breaks as `\n`. Strip `(pg N)` from `text`. Instruction shapes covered: `Change to:`, `Replace with the following`, `Add the following`, `Add '…'`, `Change <A> to <B>` (e.g. `Change 9" to 8"`); everything else (`Remove …`, `Change the following … characteristics:` tables, FAQ Q/A) → `kind: 'unknown'` with `raw` preserved.

- [ ] **Step 1: Write failing tests** against the Death Guard fixtures:
  - an entry with `context "SHAMBLEROT VECTORIUM DETACHMENT"`, `target "Shambling Wall"`, `targetKind "stratagem"`, `section "Effect"`, `kind "change-to"`, text starting `When an enemy unit is making attacks`.
  - `target "Beckoning Blight"`, `targetKind "enhancement"`, `context "TALLYBAND SUMMONERS DETACHMENT"`, text starting `DEATH GUARD model only.` and ending `instead of more than 8".`
  - `target "Worldblight"`, `targetKind "detachment-rule"`, text ends `is Afflicted.` (no `(pg 71)`).
  - `target "Nurgle's Gift"`, `section "Contagion Range"`, `kind "add-inline"`, text `Contagion Range cannot be greater than 12" after modifiers.`
  - an `add-following` entry in context `ARMY RULES` whose text starts `Strategic Commander` and ends `gain 1CP.`
  - the weapon-characteristics table block produces one entry with `kind "unknown"` and `raw` containing `Bolt Pistol`.
  - `parseErrata([])` returns `[]`; a line sequence with an instruction but no target yields `target ""` and is not dropped.
- [ ] **Step 2:** `npm run fp-test` — Expected: FAIL.
- [ ] **Step 3:** Implement `parseErrata`. Approach: scan for instruction lines first, then walk back for the target and forward for the quoted block.
- [ ] **Step 4:** `npm run fp-test` — PASS. Also run it over all 20 extracted packs (a throwaway loop, not committed) and confirm `change-to` entries are in the same order of magnitude as the ~234 `Change to:` lines counted in the PDFs; list the `unknown` ones.
- [ ] **Step 5:** Commit `feat: faction-pack-sync errata parser`.

### Task 5: Field text conversion

**Files:**
- Create: `scripts/faction-pack-sync/lib/fieldText.mjs`, `lib/fieldText.test.mjs`

**Interfaces:**
- Produces: `sameText(a: string, b: string): boolean` — equal after removing HTML tags, `(pg N)`, collapsing whitespace, mapping `‘’'` to one apostrophe, lowercasing.
- Produces: `toFieldText(newText: string, existing: string): string` — if `existing` contains `kwb` spans, return `newText` with each ALL-CAPS word of 2+ letters (not `CP`, `BS`, `WS`, `D3`/`D6` dice, numbers) wrapped as `<span class="kwb">WORD</span>` and apostrophes as `’`; otherwise plain text with ALL-CAPS runs converted to Title Case (`DEATH GUARD model only` → `Death Guard model only`) and `’`.
- Produces: `splitStratagem(html: string): { when: string, target: string, effect: string, restrictions: string | null }` and `joinStratagem(parts): string` — inverse pair over the `<b>LABEL:</b> text` sections joined by `<br><br>`; `joinStratagem(splitStratagem(x)) === x` for every stratagem in `death-guard.json`.
- Produces: `applySection(existingHtml: string, section: 'Effect'|'When'|'Target'|'Restrictions', newText: string): string` — replaces only that part, converting with `toFieldText`.

- [ ] **Step 1: Write failing tests:** `sameText("…is Afflicted (pg 71).", "…is Afflicted.")` is true for the Worldblight pair; `sameText` of a `kwb`-spanned and a plain version of "friendly DEATH GUARD unit" is true; `toFieldText("DEATH GUARD model only. Each time a PLAGUE LEGIONS unit…", plainExistingBeckoningBlight)` starts `Death Guard model only. Each time a Plague Legions unit`; `toFieldText("a friendly DEATH GUARD unit", htmlWithKwb)` contains `<span class="kwb">DEATH</span> <span class="kwb">GUARD</span>`; round-trip `joinStratagem(splitStratagem(d)) === d` for all stratagems in `death-guard.json` and `necrons.json`; `applySection(shamblingWallHtml, 'Effect', X)` leaves the WHEN and TARGET text byte-identical.
- [ ] **Step 2:** `npm run fp-test` — Expected: FAIL.
- [ ] **Step 3:** Implement. The round-trip test over real data is the guard: if a stratagem does not round-trip, `splitStratagem` must return `null` and callers treat the target as unwritable (report).
- [ ] **Step 4:** `npm run fp-test` — PASS.
- [ ] **Step 5:** Commit `feat: faction-pack-sync field text conversion`.

### Task 6: Resolve targets and plan edits

**Files:**
- Create: `scripts/faction-pack-sync/lib/plan.mjs`, `lib/plan.test.mjs`

**Interfaces:**
- Consumes: `ErrataEntry`, `sameText`, `toFieldText`, `applySection`, `splitStratagem`, `normName`; a faction object (`{detachments, stratagems, enhancements, armyRules, datasheets}`).
- Produces: `planEntry(entry: ErrataEntry, faction: object): Plan` where
  `Plan = { status: 'apply'|'already'|'manual'|'new-content', reason?: string, edit?: { path: (string|number)[], value: string }, effectRecheck?: boolean, label: string }`.
- Resolution: `stratagem`/`enhancement` by `normName(name)` within `faction.stratagems|enhancements`, narrowed by `context` → detachment (`normName("TALLYBAND SUMMONERS DETACHMENT")` minus the word detachment matches `detachments[].name`/`id`); `detachment-rule` → `detachments[].abilities[]`; `ability` with `datasheet` → that datasheet's `abilities[]`; `army-rule` or `context "ARMY RULES"` → `armyRules[]`. 0 matches → `manual` (or `new-content` when the named detachment itself is absent from `faction.detachments`); >1 matches → `manual` ("ambiguous"). A `section` that is not Effect/When/Target/Restrictions (e.g. `Contagion Range`, `Skullsquirm Blight`) → `manual` ("subpart"). `change-to`/`replace-with` → whole text (or the stratagem section); `add-inline` → append the sentence to the end if not already contained; `add-following` and `change-x-to-y` apply only where the target is unique (`x`→`y` replaces the exact substring once; zero or several occurrences → `manual`); `unknown` → `manual`. `status: 'already'` when `sameText(current, new)` (or the added sentence is already contained). `effectRecheck` is true when the matched entity has `effect` or `options`.

- [ ] **Step 1: Write failing tests** with small in-memory faction objects mirroring the real shapes, plus one test reading `death-guard.json`: Beckoning Blight `change-to` with the pack text → `status 'already'` (JSON already holds it); the same with an altered word → `apply`, `edit.path` ends in `description`, other fields untouched; two stratagems named identically in two detachments, entry context naming one → resolves to that one; context naming neither → `manual` with `reason` matching /ambiguous/; an entity with `effect` → `effectRecheck === true` and `effect` not in the edit path; entry whose context detachment is absent → `new-content`; `Nurgle's Gift` + section `Skullsquirm Blight` → `manual` /subpart/; `change-x-to-y` `9"`→`8"` on text containing `9"` once → `apply`, containing it twice → `manual`.
- [ ] **Step 2:** `npm run fp-test` — Expected: FAIL.
- [ ] **Step 3:** Implement `planEntry`. Pure: it returns the edit, never mutates `faction`.
- [ ] **Step 4:** `npm run fp-test` — PASS.
- [ ] **Step 5:** Commit `feat: faction-pack-sync planning`.

### Task 7: Apply CLI, report, manifest

**Files:**
- Create: `scripts/faction-pack-sync/apply.mjs`, `lib/report.mjs`, `lib/report.test.mjs`
- Modify: `scripts/faction-pack-sync/lib/manifest.mjs` (nothing new if Task 2's covers it)

**Interfaces:**
- Consumes: `parseErrata`, `planEntry`, `loadManifest`/`saveManifest`/`sha256File`, `toc.json` per faction.
- Produces: `applyEdits(faction: object, plans: Plan[]): object` (deep-set each `edit.path`, returns the same object) and `renderReport(results: {factionId: string, version: string, plans: Plan[]}[]): string` with sections **Applied**, **Already applied**, **Needs manual review** (each with its reason), **Effect needs re-check**, **New content candidates**.
- `apply.mjs` flags: `--faction=a,b`, `--write` (absent = dry run, prints per-edit before/after, writes nothing), `--dry` accepted as a no-op alias. For each faction with a `dumps/<slug>/rules-updates.txt` it loads the JSON, plans every entry, and with `--write` saves the JSON; writes the report to `REPORTS_DIR/apply-<timestamp>.md`; **only after a `--write` run in which no faction raised an exception** it records `{version, legalFrom, sha256, url}` in the manifest for the factions processed.

- [ ] **Step 1: Write failing test:** `renderReport` on two fixture results contains the headings above in that order and the total counts; `applyEdits` on a copy of `death-guard.json` with one `apply` plan changes exactly that field (deep-equal everything else).
- [ ] **Step 2:** `npm run fp-test` — Expected: FAIL.
- [ ] **Step 3:** Implement the three pieces. `apply.mjs` must exit non-zero if a faction file fails to parse.
- [ ] **Step 4:** `npm run fp-test` — PASS. Then, with Task 3's dumps present: `node scripts/faction-pack-sync/apply.mjs --faction=death-guard` — Expected: no file modified (`git status` clean for `public/data`), report lists Mortarion/Worldblight-style entries under Already applied or Needs manual review, none under errors.
- [ ] **Step 5:** Idempotence check: run `apply.mjs --faction=death-guard --write` twice; `git diff --stat public/data/factions/death-guard.json` after the second run equals the one after the first (revert both with `git checkout` afterwards, then commit the code only).
- [ ] **Step 6:** Commit `feat: faction-pack-sync apply and report`.

### Task 8: Characteristic tables (best effort)

**Files:**
- Create: `scripts/faction-pack-sync/lib/tables.mjs`, `lib/tables.test.mjs`
- Modify: `lib/errata.mjs` / `lib/plan.mjs` only to route `unknown` entries whose `raw` starts `Change the following weapon characteristics` or `Change the following unit characteristics` through `parseCharacteristicTable`.

**Interfaces:**
- Produces: `parseCharacteristicTable(raw: string): { kind: 'weapon'|'unit', rows: {names: string[], changes: Record<string, string>, units: string[]}[] } | null` — `null` when the rows cannot be matched with certainty (e.g. the Death Guard weapon table, whose cells come out interleaved); never a partial guess.
- `plan.mjs` turns a parsed weapon row into edits on the named weapons of the listed datasheets (field names from `public/data/factions/*.json` weapon objects: `strength`, `ap`, `range`, `attacks`, `damage`); a unit not found → `manual`.

- [ ] **Step 1: Write failing tests:** the Death Guard weapon-table fixture returns `null` today OR, if parsed, every row's `changes` and `units` match the PDF page by eye — whichever the implementation honestly achieves, the test pins it; add a small synthetic, well-formed table (`WEAPON / CHANGES / UNITS` with one row `Bolt Pistol | S5 AP -1 | Plague Marines`) that must parse to `{names:['Bolt Pistol'], changes:{strength:'5', ap:'-1'}, units:['Plague Marines']}`.
- [ ] **Step 2:** `npm run fp-test` — Expected: FAIL.
- [ ] **Step 3:** Implement. If real tables cannot be read reliably, ship `parseCharacteristicTable` returning `null` for them and keep the synthetic case; the report already lists them under manual review.
- [ ] **Step 4:** `npm run fp-test` — PASS. Commit `feat: faction-pack-sync characteristic tables`.

### Task 9: Docs, full dry run, owner review

**Files:**
- Create: `scripts/faction-pack-sync/README.md`
- Modify: `CLAUDE.md` (Commands block: `fp-fetch`, `fp-extract`, `fp-apply`, `fp-update`, `fp-test`; one paragraph in the data-pipeline section: what it applies, what it never touches, the AI step reading `new-content/<slug>.md`, and that the manifest is committed)

- [ ] **Step 1:** Write the README in the style of `scripts/mfm-sync/README.md`: the four commands, the report sections, the manifest, how to hand `new-content/<slug>.md` to an agent together with `scripts/pdf-codex-tools/CODEX-MIGRATION-PROCESS.md`, and the known limits (tables, sub-part errata, no Space Marines pack on the page today).
- [ ] **Step 2:** `npm run fp-fetch && npm run fp-extract && npm run fp-apply` (dry) over all 20 packs. Expected: no exception; report written. Read it and fix parser/planner bugs found (add a test for each).
- [ ] **Step 3:** Show the owner the report totals (Applied / Already applied / Manual / Effect re-check / New content) and wait for approval before any `--write` over all factions.
- [ ] **Step 4:** After approval: `npm run fp-apply -- --write`, validate every `public/data/factions/*.json` parses, `npm run build` passes, commit the data on its own branch/commit separate from the tool code.
- [ ] **Step 5:** Commit `docs: faction-pack-sync readme and CLAUDE.md`; push `feat/faction-pack-sync`.
