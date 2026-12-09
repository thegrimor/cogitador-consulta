# Faction Pack sync — design

Date: 2026-12-09. Status: awaiting approval.

## Intent and why

Every time GW publishes a Faction Pack (rules updates, new detachments, new datasheets), the
owner currently has an AI agent read the PDFs and edit the faction JSON. That burns tokens
and is slow, for work that is mostly mechanical. `scripts/mfm-sync/` already proved the
alternative for points: a deterministic script does everything it can match with certainty and
writes a report of what it could not. This is the same idea for Faction Packs.

Hybrid by decision of the owner: **scripts do download, extraction and the patterned errata;
an AI step handles only genuinely new detachments/datasheets, reading text the scripts already
extracted** (so the AI never touches a PDF and never has to find the relevant pages).

## Goals

- (Today the page lists 20 Faction Packs plus the Event Companion and two rules PDFs; 20
  packs hold ~234 `Change to:` entries and ~50 add/replace/remove ones.)
- One command downloads every Warhammer 40,000 PDF from
  https://www.warhammer-community.com/en-gb/downloads/warhammer-40000/ that is new or changed.
- One command turns each Faction Pack into readable per-page text and a structured list of its
  rules updates.
- One command applies the rules updates it can resolve with certainty to
  `public/data/factions/<slug>.json`, dry-run by default, idempotent, with a report of the rest.
- New detachments/datasheets are detected and their extracted text is saved to files an AI
  agent can be pointed at.

## Non-goals

- Points, detachment DP and dispositions: stay with `npm run mfm-update`. Packs contain none.
- Automatically importing new datasheets (stat lines, weapon tables) or new detachments with
  their stratagems/enhancements. Column-split tables are unreliable (the Orks migration
  showed this); that is the AI step.
- Legends datasheets, Event Companions, Core Rules: downloaded and listed as changed, never
  applied.
- Authoring or editing `effect`/`options` (CombatEffect) fields.

## Anti-goals (would be a failure even if it "works")

- Writing a wrong value. Anything ambiguous (entity not found, several matches, instruction
  shape not recognised) goes to the report and the JSON is left untouched.
- Overwriting an `effect`/`options` field. If an entity's text changes and it carries an
  `effect`, the text is updated and the entity is listed in the report as "effect needs
  re-checking" (CLAUDE.md: a stored effect that doesn't match the text is worse than none).
- Re-applying the same pack twice and getting a different result.

## Constraints

- Windows, no Python installed, and the `pdftotext` on this machine is xpdf 4.00 (no column
  crop flags). Extraction therefore uses `pdfjs-dist` (new devDependency, pure Node, gives
  each text fragment's x/y so columns can be split exactly); discovery uses Puppeteer (already
  a devDependency). The existing `extract-text.py` is not usable here. (Corrected after
  approval: the first draft assumed poppler's `pdftotext -x/-W`; verified it does not exist
  here, and that pdfjs-dist splits the two columns of a Rules Updates page cleanly.)
- The downloads page is client-rendered: plain `fetch` returns no links; it must be rendered.
- `public/data/pdf/` is gitignored; PDFs are never committed. Pack PDFs carry
  `FACTION PACK: VERSION x.y` and a "Legal for matched play from" date on page 1.
- JSON text is HTML: stratagem descriptions use `<b>WHEN:</b>`/`<b>TARGET:</b>`/
  `<b>EFFECT:</b>` separated by `<br><br>`, and each keyword word is wrapped in
  `<span class="kwb">`. Enhancement and some ability descriptions are plain text. The writer
  must produce whatever shape the target field already uses.
- Datasheet ids are global across factions (CLAUDE.md); a name can match entities in several
  faction files — resolution must be scoped by the pack's faction family.

## Approaches considered

1. **Everything by script, including new datasheets/detachments.** Rejected: weapon and
   model tables in these PDFs come out interleaved; a wrong stat silently ships.
2. **Scripts for fetch + extract + errata, report-only for the rest, no AI.** Safe, but leaves
   the new-content work entirely manual.
3. **Chosen: (2) plus an AI step fed only with the pre-extracted text of new content.**
   Same safety as (2); the AI work is bounded to a few pages of clean text per faction.

## Design

Folder `scripts/faction-pack-sync/`, README in the same style as `scripts/mfm-sync/README.md`.
npm scripts: `fp-fetch`, `fp-extract`, `fp-apply`, and `fp-update` chaining the three.

**1. fetch** — render the downloads page, collect every `assets.warhammer-community.com/*.pdf`
link with its visible title and "Updated" date, map Faction Pack titles to faction ids in
`catalog/factions.json` (explicit map for names that differ, e.g. T'au Empire, Emperor's
Children). Compare against `scripts/faction-pack-sync/manifest.json` (committed: per faction,
pack version, date, sha256 of the last applied PDF). Download new/changed files to
`public/data/pdf/<slug>.pdf`, keeping the previous one as `<slug>.prev.pdf`. A page that renders
no PDF links fails loudly (same lesson as `mfm-sync`'s `looksComplete`: validate content, not
just that something loaded).

**2. extract** — for each pack, use the contents page to locate the Detachments, Datasheets,
Rules Updates and Legends sections. Extract text per page and per column with `pdfjs-dist`
(split fragments at half the page width, cluster by y into lines; `-layout` text interleaves
columns). Quotes come out curly (‘ ’), bullets as `•`. Output, gitignored,
`scripts/faction-pack-sync/dumps/<slug>/pNN.txt` plus `rules-updates.json`: a list of
`{ context, target, kind, instruction, text }` entries where `context` is the detachment
heading (e.g. TALLYBAND SUMMONERS DETACHMENT), `target` is the named element
(`Beckoning Blight Enhancement`, `Shambling Wall Stratagem, Effect Section`,
`Worldblight Detachment Rule`, `Mortarion, Inflamed Reprisal Ability`), and `instruction` is
`change-to`, `add`, `remove` or `unknown`. Detachment and datasheet names found in the
Detachments/Datasheets sections are compared with the JSON; any not present are written to
`new-content/<slug>.md` (page text, in order) — this is the AI step's input.

**3. apply** — for each `rules-updates.json` entry:
- Resolve `target` to one entity in the faction's family (by name, within the stated
  detachment when there is one). Zero or several matches → report, no write.
- `change-to` replaces the whole text (or the named section: WHEN/TARGET/EFFECT of a
  stratagem); `add` appends or inserts where the instruction says (e.g. army-rule
  "Add the following:" creates a new ability, "Add '…'" to a named section appends). Anything
  else → report.
- Convert the new text to the field's format (HTML with `<b>` section labels and `kwb` spans,
  or plain text, matching what that field holds today).
- Idempotence: if the normalised text already equals the stored text (or already contains the
  added text) it is counted "already applied", not rewritten.
- The weapon-characteristics table (`WEAPON / CHANGES / UNITS`) is a second parser inside this
  stage; if it cannot be read confidently it is reported, not guessed.
- Default is `--dry` (prints per-entity before/after). `--write` modifies the JSON. Output
  report goes to `scripts/faction-pack-sync/reports/` in the same shape as `mfm-sync`
  (Applied / Already applied / Needs manual review / Effect needs re-check / New content).
- The manifest is updated only after a `--write` run with no hard errors.

**4. AI step (not a script)** — after `fp-update`, the owner points an agent at
`new-content/<slug>.md` and the migration checklist in
`scripts/pdf-codex-tools/CODEX-MIGRATION-PROCESS.md`. Out of scope to automate.

## Verification

No test suite exists. Verification is: save `dg-new.pdf`'s extracted text as a fixture and run
`node --test` over the errata parser (expected: the 14 Change-to/Add entries parsed, the
weapon table flagged or parsed); then a `--dry` run over all 17 packs reviewed by the owner
before the first `--write`. Death Guard's Mortarion "Inflamed Reprisal" is already applied in
the repo and is the idempotence check.

## Left to the builder

Exact regexes and heading detection, column-crop coordinates per page template, the
faction-title → id map, how the report is formatted, whether `fp-apply` can run per faction
(`--faction=slug`, as `mfm-sync` does).

## Calls made without the owner (to confirm)

- Manifest committed to the repo (so any machine knows the last applied version); PDFs and
  dumps stay gitignored.
- `--dry` is the default for `fp-apply`; `fp-update` does not write unless `--write` is passed.
- Weapon-table parsing is in scope but allowed to fail into the report.
