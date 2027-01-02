# faction-pack-sync

Deterministic (no AI) pipeline for the Warhammer 40,000 **Faction Pack** PDFs published at
https://www.warhammer-community.com/en-gb/downloads/warhammer-40000/ — download them, read them,
and apply the unambiguous rules errata to `public/data/factions/<slug>.json`. Points, DP and
dispositions are **not** in the packs: those stay with `npm run mfm-update`.

```bash
npm run fp-fetch     # render the page (Puppeteer), download new/changed packs to public/data/pdf/<slug>.pdf
npm run fp-extract   # pdfjs-dist -> dumps/<slug>/pNN.txt, toc.json, rules-updates.txt, new-content/<slug>.md
npm run fp-apply     # DRY RUN: parse errata, plan edits, write reports/apply-<ts>.md (nothing is changed)
npm run fp-apply -- --write      # same, but writes the JSON and records the pack in manifest.json
npm run fp-audit     # read every pack whole and report where our JSON differs (never writes), ~5 min
npm run fp-update    # fetch + extract + apply (dry run) + audit
npm run fp-test      # node --test over lib/*.test.mjs
```
Every command accepts `--faction=slug1,slug2` (except `fp-update`, which runs them all).

## Which packs are processed
`fp-fetch` writes `public/data/pdf/fp-current.json` with the packs the page lists **today**.
`fp-extract` and `fp-apply` only touch those. `public/data/pdf/` also holds older PDFs
(superseded codex-era packs: Orks, Space Marines, Custodes, …) that must never be applied.

## What `fp-apply` does with each erratum
Parsed from the "Rules Updates" pages (`lib/errata.mjs`), resolved against the faction JSON
(`lib/plan.mjs`), and written only when the target is found **uniquely** and the instruction is one of:
`Change to:` · `Add '…'` (appends once) · `Change X to Y` (exactly one occurrence) — for
stratagem sections (WHEN/TARGET/EFFECT/RESTRICTIONS), enhancements, detachment rules and datasheet
abilities. The result is converted to the field's own format (`<span class="kwb">` keywords for
HTML fields, Title Case for plain ones, `’` apostrophes, `(pg N)` dropped).

Everything else goes to the report as **Needs manual review**, never guessed:
`Replace with the following` (replaces the whole rule, name included), bullet lists (stored as HTML),
army rules (structured HTML), characteristic tables (weapon/unit stats), `Remove …`, FAQ entries,
ambiguous or missing targets, and the first entry after a table (its target text is polluted).
An erratum naming a detachment the JSON doesn't have is listed as **New content candidate**.
If the changed entity carries `effect`/`options` (Mathhammer) the text is updated, the effect is
**not** touched, and it appears under **Effect needs re-check**.

Re-running is safe: text that already matches (ignoring tags, quotes, case, page refs) is "Already applied".

## `fp-audit`: the whole pack against our JSON
`apply` only reads the errata it can apply safely. `audit` reads everything and writes
`reports/audit-<ts>.md`, per faction:
- **Struck-through text** we still show. Struck text is text GW **removed**: it says what to take out or
  replace and is never read as current text anywhere in the audit.
- **Abilities replaced by name** ("Replace with the following: 'Tactical Leader …'") that a datasheet lacks.
- **New errata text** we do not hold, including page 1 ("What's New").
- **Reprinted detachments**: stratagem list, CP, text, enhancements and rules.
- **Reprinted datasheets**: profile, invulnerable save, weapons, keywords, abilities, options; and the
  sheets the pack prints that we do not have.

**Legends is left out.** Every line means "look at that page": PDF layout can fool it (split titles,
abilities spread over two columns, wording that differs without changing the rule). Confirm before editing data.

## New detachments and datasheets (the AI step)
`fp-extract` writes `new-content/<slug>.md` for every detachment/datasheet listed in a pack's
contents page that the JSON does not have, with those pages' text. Hand that file plus
`scripts/pdf-codex-tools/CODEX-MIGRATION-PROCESS.md` to an agent; it never has to open a PDF.

## Files
- `manifest.json` (committed) — per faction: pack version, legal-from date, sha256 of the applied PDF.
- gitignored: `dumps/`, `new-content/`, `reports/`, and everything under `public/data/pdf/`.

## Known limits
- Weapon/unit characteristic tables come out interleaved even with pdfjs → always manual.
- A pack's text can carry PDF spacing artefacts (e.g. a missing space before an italic word);
  `fp-apply`'s report shows before/after for every applied edit — review it before `--write`.
- Chaos Daemons' pack has FAQs only under "Rules Updates" (0 errata): normal.
- The first write reformats short inline JSON arrays (e.g. `disposition`), same as `mfm-sync`.
