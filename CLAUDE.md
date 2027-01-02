# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Maintenance rule

**Update this file as part of the task, not after.** When a task adds a route, a data file, a store slice, or changes an architectural pattern described below, update the relevant section in the same change. Stale docs here have previously caused wrong assumptions about what's implemented — don't let this file drift from the code again.

## Naming language

**Names in the project are in English**: files, folders, functions, variables, types, chat tool
names and their parameters, npm scripts and branches. What the player reads (UI copy, tool
descriptions, the chat's answers, comments already written in Spanish) stays in Spanish.

## Branch naming

**Use descriptive branch names** that say what the change does, in kebab-case with a type prefix —
`feat/password-recovery`, `fix/roster-points-tiers`, `data/custodes-points`, `docs/claude-md-branches` —
never an opaque or auto-generated id. If the session or harness designates a specific branch to
work on (e.g. a `ccr-...` name), push there as instructed — **and also push the same commits to a
descriptive branch** (`git push origin HEAD:refs/heads/fix/roster-points-tiers`) so the work is
findable by name, and tell the user both names. Whenever the branch name is yours to choose,
follow this rule.

## Commands

```bash
npm run dev      # Dev server (Vite HMR)
npm run build    # tsc -b && vite build
npm run lint     # ESLint
npm run preview  # Preview production build

npm run server:install  # one-time: npm install inside server/
npm run server           # backend (Express) with reload, http://localhost:8787

npm run extract-pdf:install                              # one-time: pip install pymupdf
npm run extract-pdf -- "path/to/book.pdf" <first> <last> [outFile]  # cheap PDF text-layer dump

npm run chat-test   # the chat assistant's tools over the real data (scripts/chat-tools/)
npm run ys-test     # checks the Tabletop Simulator export over every datasheet (scripts/yellowscribe/)
npm run mh-test     # mathhammer engine against exact cases and Monte Carlo (scripts/mathhammer/)
npm run roster-test # node:test over the roster screen's pure logic (scripts/roster-view/)
npm run strat-map   # lists stratagems no unit offers (DRY RUN; `-- --write` to save); strat-test checks it
npm run wopt-test   # weapon option ids stay put + the `wor-N` migration, see "Weapon option ids"
npm run wo-test     # checks weapon-option choices name real weapons (run after importing data)
npm run mfm-update                                                   # render all MFM pages (headless Chromium) + sync, no AI
npm run mfm-dump                                                     # only the render step -> scripts/mfm-sync/dumps/
npm run fp-update                                                    # Faction Pack PDFs: fetch + extract + DRY-RUN apply (no AI), see
                                                                     # scripts/faction-pack-sync/README.md; `npm run fp-apply -- --write`
                                                                     # to write; also fp-fetch / fp-extract / fp-apply / fp-test
npm run fp-audit    # reads every Faction Pack whole (errata, struck text, detachments, datasheets; no Legends)
                    # and reports where our JSON differs; never writes, ~5 min
npm run mfm-sync -- --dumps=<dir> [--faction=slug1,slug2] [--dry]   # sync points/DP/disposition/
                                                                     # canBeLedBy from rendered
                                                                     # MFM dumps, see scripts/mfm-sync/README.md
```

The frontend needs the backend running to do anything with the `Ejército` area (login, and
every roster read/write) — `npm run dev` alone serves the static app fine but `/api/*` calls
404 without `npm run server` also running, and the backend itself needs `server/.env` (copy
from `server/.env.example`) with a `DATABASE_URL` pointing at a Postgres instance — it won't
boot without one. Vite's dev server proxies `/api` to `http://localhost:8787` (see
`vite.config.ts`); in production the backend can serve the built `dist/` itself, or the
frontend can be deployed separately and point at the backend via `VITE_API_BASE_URL` (see
`server/README.md`).

One-off data scripts (run manually with `node scripts/<file>.mjs`, not wired to package.json,
except `extract-pdf`/`extract-pdf:install` above which delegate to `extract-text.py`):
- `scrape-mission-actions.mjs` — fills the back-of-card `action` text into `public/data/missions.json`
- `fix-mixed-role-default-weapons.mjs` — one-off migration that authored `defaultWeaponGroups` (see
  "Mixed-role units and `defaultWeaponGroups`" under Army builder below) for every mixed-role
  datasheet it could confidently resolve from its own `loadout` text; re-runnable and idempotent
  (only ever adds/overwrites a datasheet's `defaultWeaponGroups` on a fully-resolved match, never
  touches one it can't fully account for) — `node scripts/fix-mixed-role-default-weapons.mjs
  [--dry]` prints a report of any datasheet it can't confidently resolve, for manual authoring.
- `audit-combat-effects.mjs` — triage tool for the Mathhammer combat-effect data audit (see
  "CombatEffect authoring convention" under Mathhammer below): walks every
  `public/data/factions/<slug>.json`, finds every Ability/DetachmentAbility/Stratagem/Enhancement
  (and each `options[].effect` variant) carrying an `effect`, and dumps one Markdown file per
  faction with the bearer name, the HTML-stripped rule text, and the full `effect` JSON side by
  side — so checking a stored effect against its real card text doesn't require re-extracting
  each block from raw JSON by hand. `node scripts/audit-combat-effects.mjs [outDir]
  [--faction=<slug>,...]` (outDir defaults to `./audit-output`, gitignored scratch output — the
  tool only collects data for review, it never edits the faction JSON itself).
- `scripts/pdf-codex-tools/` — **read `CODEX-MIGRATION-PROCESS.md` here before starting any
  future full-codex faction migration** — step-by-step checklist (full-replace-vs-patch
  decision, what to check in the PDF first, extraction, JSON authoring, and a data-quality trap
  to avoid up front rather than clean up after: don't leave the PDF's flavour-text sentence at
  the start of ability/enhancement/stratagem descriptions — this app's convention, confirmed
  against every other faction, is to start at the mechanical rule text). `README.md` in the same
  folder covers the PDF-reading/OCR mechanics specifically: `extract-text.py` (PyMuPDF-based
  plain-text-layer extraction — deps in `requirements.txt`, install via `npm run
  extract-pdf:install` (or `pip install -r scripts/pdf-codex-tools/requirements.txt` directly),
  no system deps; run via `npm run extract-pdf -- <pdf> <first> <last> [outFile]`, see Commands
  above) is the cheap first step, good for most pages (army rules, detachments, stratagems,
  enhancements) where the PDF's text layer isn't broken; it flags pages whose extracted text
  looks mangled so you know which ones need OCR instead. `render-and-ocr.mjs` (poppler
  `pdftoppm` + Tesseract OCR) is the fallback
  for when the text layer produces garbage on a book's datasheet pages (a broken embedded-font
  glyph mapping, not a layout issue — confirmed on the Orks 11th-ed codex across every
  `pdftotext` mode). OCR reads pixels instead, so it doesn't care that the text layer is
  broken, and it's near-free token-wise for prose (ability text, wargear options, keywords) —
  it's unreliable for the numeric weapon/model stat tables specifically, which still need a
  visual check (or the TSV-based positional table reconstruction sketched in that README, not
  yet built). `render-and-ocr.mjs`'s poppler/tesseract install via `winget`.
- `scripts/sm-chapter-split/` — the one-off that turned the five Space Marines chapters with
  their own detachments (Black Templars, Blood Angels, Dark Angels, Deathwatch, Space Wolves)
  into real factions, leaving `space-marines` as their parent. Re-runnable from a clean
  checkout (`--dry` reports the split without writing) and it refuses to run twice. Also
  generates `src/core/constants/smChapterDatasheets.ts`. Read its README before touching the
  Space Marines data — **see "Faction inheritance" below for the model it produced.**
- `scripts/orks-11th-ed-migration/` — one-off pipeline used to rebuild `orks.json` wholesale
  from the actual 11th-edition Codex PDF (not a Faction Pack dataslate) when that codex
  replaced the old Ork data generation entirely; kept as a worked reference for the next
  faction that gets a real new-codex release rather than a points update (used the *visual*
  read-every-page-image approach, before `scripts/pdf-codex-tools/` existed — next time, start
  with that instead). See that folder's README for the full methodology and the gaps this run
  left open (points/DP/disposition placeholders, empty `canBeLedBy`, heuristic
  stratagem/enhancement/detachmentAbility cross-references).
  **The detachment `dp`/`disposition` placeholders and the empty `canBeLedBy` have since been
  closed against the MFM** and
  that README is stale on those points: all 15 Ork detachments now carry real values. The
  placeholders were badly wrong, not merely incomplete — 13 of 15 `dp` values and 12 of 15
  dispositions changed, including 7 detachments stored at `dp: 0`. Orks turn out to be almost
  entirely 1 DP (only War Horde is 3), which is why the guessed 2s and 3s looked plausible.
  `canBeLedBy` was nearly right and needed 3 fixes: `bannernob` added to `boyz`/`nobz`, and
  `beastboss-on-squigosaur` removed from `beast-snagga-boyz` (that datasheet has neither a Leader
  nor a Support ability, so it cannot lead anything). Orks now matches the MFM exactly, 41/41.

**Auditing `canBeLedBy` against the MFM.** Each unit block on an MFM faction page may carry a
`LEADER` *or* a `SUPPORT` tag, and the line right after it is the comma-separated list of units it
attaches to. **Both feed `canBeLedBy`** — the Core rules text stored on a Support datasheet says
so explicitly ("Both of these abilities allow such units to lead other friendly units"), and the
Ork data already mixed them. Reading only the `LEADER` tag reports every Support character as a
spurious extra. Two more traps, both hit on the first attempt here:
- A unit with tiered pricing has several `YOUR ... COST` headers, and only the first is preceded
  by the unit name; walking back from a later one yields a price line, which invents phantom units
  and truncates the real block. Skip a candidate name that looks structural (`N models`, a
  `(+N) N pts` price, another header).
- **Space Marines family swept too (2026-09-22)** — `space-marines.json` + the five chapter files,
  against all six MFM pages (every leader's list agrees across the pages it appears on). The 11th-ed
  PDF migration had emptied `canBeLedBy` on every core datasheet (Intercessors went from 32 leaders
  to 0; the leaks commit did not cause it), so no core Captain/Lieutenant/etc. could lead anything.
  38 bodyguard datasheets rewritten; cross-chapter leaders the MFM no longer lists (e.g. Azrael on
  Crusader Squad) and 5 dead ids with no datasheet anywhere were dropped. Four characters the MFM
  tags `SUPPORT` still carried the Core `Leader` ability — Cato Sicarius, Castellan, Crusade Ancient,
  Sanguinary Priest — and were switched to `Support`. Deliberately **not** touched: Imperial Agents
  Inquisitors in chapter `canBeLedBy` (not audited against the Agents page), and `captain-on-bike`
  on Outriders (user-confirmed, but the MFM has no Captain on Bike entry at all). **Datasheets the
  MFM lists that don't exist in our data**: Tactical Squad, Devastator Squad, Eradicator Squad,
  Lieutenant in Reiver Armour, Pedro Kantor, Uriel Ventris, Marneus Calgar in Armour of
  Antilochus — once one is added, give it the MFM's leader list too.
- The per-datasheet bodyguard list is **not** recoverable from our own JSON: the `Leader`/`Support`
  ability `description` holds the generic Core rules boilerplate, not the unit's own list. So
  `canBeLedBy` is the only place that knowledge lives, and the MFM tags are the only external
  cross-check. Orks could be confirmed two ways only because the *presence* of a Leader/Support
  ability is checkable locally.
- `scripts/space-marines-11th-ed-migration/` — same kind of rebuild, but for a **partial**
  PDF: `public/data/pdf/Space Marine Codex - 11th Edition.pdf` (72 pages, confirmed incomplete
  with the user) covers only the core/generic Adeptus Astartes content (army rules, 15
  detachments, 85 datasheets), not the full previous roster. Per explicit user instruction,
  this migration **replaced only the "core" slice** of `space-marines.json` with what the PDF
  actually contains and **left untouched** everything chapter-locked to Dark Angels, Deathwatch,
  Space Wolves, Black Templars or Blood Angels — so `space-marines.json` became a mix of this
  new codex's core roster plus five untouched, differently-sourced chapter rosters. **Those
  five have since moved out into their own faction files** (see `scripts/sm-chapter-split/`
  and "Faction inheritance" below), so the mix now lives across six files rather than one, and
  a chapter file's text still comes from that older, different source — check which file a
  datasheet is in before assuming which codex printing its text came from. See that folder's README for the classification
  rule (`classification.json`), the same points-placeholder/heuristic-cross-reference caveats
  as Orks, and two real bugs this run found and fixed along the way (a `render-and-ocr.mjs`
  filename-padding bug, and a pre-existing `WeaponCard.tsx` invalid-HTML nested-button bug that
  no previously-existing datasheet happened to trigger).

**2026-09-22 detachment update, sourced from a pre-release preview, not the final codex.** GW
gave tabletopbattles.com a preview copy of the (at-time-of-writing still unpublished) full
11th-edition Codex: Space Marines, and that site published a "Detachment Focus" tactics-article
series (2026-09-19/20) covering every detachment across the core book and all five chapter
books. Every detachment id already existed in our data from the prior PDF migration + chapter
split above — this pass was a reconciliation against those articles, not a from-scratch import,
run as six parallel agents (one per faction file: `space-marines.json` + the five chapter
files). Real drift found and fixed: several `space-marines.json` core detachments (Assault/
Tactical/Devastator Brethren, Terminator Storm Force, Tacticus Attack/Firestorm Force, Phobos
Shadow/Shock Force, Gravis Linebreaker/Siege Force, Ironclad Champions, Gauntlet Task Force) had
an empty `disposition` and `0`-cost enhancement placeholders, now filled in; Black Templars'
Faith-Fuelled Resolve was modeling the wrong stat entirely (+1 OC instead of a conditional +1 A);
Blood Angels' Wrath of the Doomed detachment ability was a stale prior-edition rule (Fanatical
Celerity) replaced with the new codex's actual rule (Sanguinius' Fury), and two Encarmine
Speartip enhancement costs were stale; Space Wolves' Champions of Fenris and Saga of the
Beastslayer each had one outdated mechanic detail corrected. Dark Angels and Deathwatch needed
no changes — already accurate from the prior pass.

**Astra Militarum detachment rules re-stated from the GW app (2026-12-10, user screenshots).** Designation Force (Signal Flares range 12"→24", new
*Enemy Position Identified*), Abhuman Auxiliaries (same ability for Commissar/Ratlings) and Bridgehead Strike (Fire Zone Purge rewritten: Warlord-Officer
gives Tempestus Scions Battleline +1 OC, +1 to hit only if set up this turn, Command Squad gets Enemy Position Identified). **Bridgehead Strike's
"Only the Best" was removed** — the app's rules page shows Fire Zone Purge as the only detachment rule — and its id dropped from the 32 datasheets
that carried it. *Enemy Position Identified* is modelled as `ignoresCover: true` ranged, `requiresAttackerKeyword: astra militarum` (the [IGNORES COVER]
convention; a toggle, since it is once per phase per army). Not modelled: OC/Battleline, detection range, the designation itself.

**Chapter files: stats and weapon profiles brought to 11th ed (2026-12-10).** In the five chapter files, model
stats and the numbers/keywords of every weapon whose name matches were taken from Wahapedia 11th ed
(unofficial; it agreed with the codex-derived `space-marines.json` on 243/246 stats and 185/190 weapon
profiles). **Still previous-edition:** renamed/added/removed weapons (e.g. Combi-weapon and Chainfist
profiles, bolt rifle fire modes, Hunter profiles), wargear options, composition and ability text. Doing
those changes loadouts and weapon-option rules, so saved lists' picks need checking.

**Two caveats future edits should know about:**
- **This is preview/provisional data, not the final published rules.** The source articles
  themselves say points and rules are "subject to change until published on Warhammer Community
  or the 40K App" — same caveat this file already carries for MFM points, but here it applies to
  the rule text itself, not just costs. Re-verify every Space Marines-family detachment
  (`space-marines.json` + `black-templars`/`blood-angels`/`dark-angels`/`deathwatch`/
  `space-wolves`) against the official codex once it actually publishes, the same way the MFM
  sweep already does for points.
- **The source is tactics journalism, not a verbatim rules reprint** — stratagem/enhancement/
  ability text was reconstructed from prose analysis (mechanic described in sentence form, mixed
  with tactical commentary), not copied from a clean rules block, so wording may not exactly
  match the eventual official card text even where the mechanic itself is right. This pass was
  also **text/data only**: no `effect`/`options` (CombatEffect) fields were added for any of
  these detachments' stratagems/enhancements/abilities, so none of this new content is yet
  playable in Mathhammer — that's a separate future pass following the "CombatEffect authoring
  convention" below, best done only once the rules are confirmed non-provisional.
- **Saga of the Great Wolf restored (2026-12-10).** It had been deleted from `space-marines.json` on
  2026-09-19 only because tabletopbattles.com's coverage-hub page did not link it; the MFM v1.7 lists
  it (2 DP, Take and Hold). It now lives in `space-wolves.json`, with rule text taken from Wahapedia
  (2.8.1, October 2026; not an official source). **The MFM's `DETACHMENTS` section is the authority on
  which detachments exist** — never delete one for being absent from a third-party list. `mfm-sync`
  only updates existing detachments, so compare the dump's names against the data to find missing ones
  (a name mismatch looks the same as a gap: GSC's "Brood Brothers Auxilia" was only misnamed).
  **Deathwatch Support** was restored the same day into `space-marines.json` (an ally detachment: the
  MFM lists it for Space Marines and chapters but not Deathwatch, which still inherits it). Its
  500-point Deathwatch allies are implemented, see "Deathwatch allies" under Army builder.
- **Dark Angels points + two rule details from a leak (2026-09-22), not the MFM.** Per explicit
  user instruction, `dark-angels.json` carries leaked 11th-ed prices that break the MFM-only rule
  below: Azrael 150, Lazarus 80, Asmodai 80, Ezekiel 110, Belial 100, Sammael 120, Deathwing
  Terminator Squad 190/380, Deathwing Knights 255 (1st unit), Ravenwing Black Knights 85 (3 models,
  1st-2nd units), Ravenwing Command Squad 115 (1st-2nd), Land Speeder Vengeance 150 (1st-2nd), and
  Inner Circle Companions set equal to `space-marines.json`'s Bladeguard Veteran Squad. The leak
  gave only one number per unit; the user's rule for the tiered units was "raise the other tiers by
  the same amount" (6-model tiers doubled), so every later-copy/6-model price is derived, not
  leaked. The leak also said Azrael's Lion Helm lost its 4+ invulnerable save, but the user chose
  to leave his rules untouched and change only his price. `outrider-squad`'s `canBeLedBy` was empty and is now
  `captain-on-bike`, `chaplain-on-bike` and `ravenwing-command-squad` (user-confirmed; the Command
  Squad is a Support unit for Outriders or Black Knights). The Deathwing
  plasma cannon is 0 pts, which is what the data already had. Re-check all of this against the MFM
  once it publishes.
- **Lion El'Jonson re-stated from Wahapedia 11th ed (2026-12-17):** InSv 4+ (was 3) with the once-per-battle 3+ in
  The Emperor's Shield (an option in Mathhammer), Martial Exemplar / No Hiding From the Watchers apply to ADEPTUS ASTARTES
  (not just DARK ANGELS), Master Strategist text corrected, the invented "The Watchers" ability removed, and the army
  rules Combat Doctrines / Transhuman Strategist added. **`public/data/pdf/dark-angels.pdf` was deliberately not used:**
  it is Faction Pack v1.1 of 22 July 2026, superseded: the Warhammer Community page now lists v1.3 of 30 September
  2026 (Dark Angels, Space Wolves, Blood Angels), and the Dark Angels one holds only Legends datasheets, nothing for
  Lion. Where the old v1.1 differs from Wahapedia (Fealty - Sweep 16 attacks vs 12, All Secrets Revealed at the end of
  the opponent's turn vs in your Command phase, no 3+ InSv) the data keeps Wahapedia's. **`fp-fetch` currently fails
  ("no faction packs found")**: the page's PDF links now have empty `innerText`, which `fetch.mjs` filters on; the
  chapter packs are also not in `fp-current.json` for the same reason.
- **`space-marines.json` points batch sourced from a community "Art of War" review table, not
  the MFM (2026-09-28).** Per explicit user instruction, two screenshots of a fan/community
  points-review table for a still-unpublished "Codex Space Marines V11" were applied directly to
  `space-marines.json`, overriding the MFM-only sourcing rule above for this specific batch (same
  kind of explicit, user-directed exception as the Dark Angels leak above). Covers: the Victrix
  Honour Guard Chapter Ancient's Banner of Macragge wargear cost (20→15), Brutalis Dreadnought and
  Invictor Tactical Warsuit (both restructured from a single flat price into a 1st-2nd-units/
  3rd+-unit tier pair), Rhino and Impulsor (restructured into a 1st-3rd-units/4th+-unit tier pair;
  Impulsor also gained an "orbital comms array" wargear cost), Storm Speeder Thunderstrike (tiered
  1st-2nd/3rd+), Eradicator Squad (both the Melta and the Heavy Bolter loadout variants gained a
  3rd+-unit tier on top of their existing 3/6-model tiers), Inceptor Squad (same 3rd+-unit tier
  added on top of its 3/6-model tiers), Terminator Squad (gained a 3rd+-unit tier on top of its
  existing 5/10-model tiers — the 10-model 3rd+ price was derived by doubling the 5-model 3rd+
  price, matching how the pre-existing 5/10 tiers related, since the source table only pictured
  the 5-model row), Invader ATV's 2-model price (120→130), Desolation Marines (gained a "per
  Vengor Launcher" wargear cost), and a swap of Kayvaan Shrike's and Aethon Shaan's prices (95/105
  had been stored backwards relative to the source table's "Kayvaan Shrike"/"'Caven' (Raven
  Guard)" rows — Aethon Shaan is the only other Raven-Guard-flavoured named character in the file,
  so "Caven" was read as referring to him). Every other named character, generic character,
  Infantry/Gravis/Terminator squad, and Land Raider/Speeder/Gladiator price the table listed was
  already correct and left untouched. **Not applied**: Repulsor Executioner (the table's "+10
  Laser Destroyer" wargear option doesn't match this datasheet's actual data shape — Heavy Laser
  Destroyer is already its fixed default weapon, not a paid swap-on, and the table's 260 base
  doesn't match the stored 255/275 per-copy tier either — left as-is rather than guessed); "Kais
  (nuevo personaje Ultramarine)" (a brand-new character the table names but that has no datasheet
  in the JSON at all — needs full stat-line authoring, not just a price, so it's still missing).
  This is preview/provisional, unofficial data, same caveat as the Dark Angels leak — re-verify
  the whole batch against the real MFM once the actual codex publishes.
- **Core Space Marines characters had no enhancement mappings for most detachments (fixed 2026-09-29).**
  `RosterEditPage`/`usePanelState` offer an enhancement to a datasheet only if it is in that
  datasheet's `enhancementIds` — *or* if **no** datasheet carries it at all (the "unmapped ⇒
  unrestricted" fallback). The PDF migration's core Captain/Lieutenant/Apothecary Biologis/etc.
  carried none of the later-added detachments' enhancements, while a few chapter-derived
  characters still did (which made those enhancements "mapped" and switched the fallback off), so
  e.g. Spearpoint Task Force was unusable on any generic character. Every non-Upgrade SM-family
  enhancement was re-mapped from its own "X model only" clause (non-Epic Characters of the
  chapter file + inherited core; a datasheet's name counts as a keyword, since Techmarine has no
  such keyword). Left alone: `Upgrade enhancement`/"unit only" ones (non-character units), and
  three Deathwing-only Dark Angels enhancements (every Deathwing character is an Epic Hero).
  Same shape may exist in other factions' zero-carrier keyword-restricted enhancements (they
  currently work only via the permissive fallback, offered to every unit).
- One of the parallel agents editing `space-marines.json` observed `defaultWeaponNames[].count`
  values elsewhere in that same file (and, it turned out, in the untouched `orks.json`) getting
  silently reset to `1` mid-task. The cause wasn't pinned down — no PostToolUse hook is
  configured in this project's or the global `.claude/settings.json`, so "a hook" was the
  agent's guess, not a confirmed cause — but the corruption was real (confirmed via `git diff`)
  and unrelated to this task's edits. `space-marines.json` was repaired in-place by the agent
  that noticed it; `orks.json`'s corruption was caught and reverted separately while reviewing
  this batch. If a future session sees unexplained `count: 1` resets on datasheet
  weapons after using the Edit tool, this is a known unresolved flake worth investigating
  properly rather than a one-off.

**Adeptus Custodes full-file replace (2026-10-01), from a 24-page phone-photo excerpt (pages
92-115) of the new Codex: Adeptus Custodes, not the full book.** Unlike the Space Marines PDF
migration (which left the rest of the old file in place), the user explicitly asked to **strip
out everything this pass didn't itself add or rewrite** — so `adeptus-custodes.json` now
contains *only* what these 24 pages cover: 13 detachments (the generic `guardians-of-the-throne`
plus 8 new Unique Shield Hosts — Solar Watch, Shadowkeepers, Emperor's Chosen, Emissaries
Imperatus, Dread Host, Aquilan Shield, Honoured Companions, Grav-Assault Force — and 4 more whose
abilities were authored fresh: `auric-champions`, `null-maiden-vigil`, `might-of-the-moritoi`,
`lions-of-the-emperor`), 41 stratagems, 29 enhancements, and 18 datasheets (`custodian-guard`
kept its pre-existing id despite the new codex renaming it "Custodian Guard Sodality";
`custodian-wardens`, `allarus-custodians`, `vertus-praetors`, `contemptor-galatus-dreadnought`,
`contemptor-achillus-dreadnought`, `telemon-heavy-dreadnought`, `blade-champion`,
`shield-captain`, `shield-captain-in-allarus-terminator-armour`,
`shield-captain-on-dawneagle-jetbike`, `trajann-valoris`, plus brand-new
`sentinel-guard-sodality`/`gyrfalcon-jetbike-sodality` and the old combined Venatari/Aquilon
Terminators split into pairs per the new book:
`venatari-with-kinetic-destroyers`/`venatari-with-verutum-lances`,
`aquilon-terminators-solarite-power-gauntlets`/`aquilon-terminators-solarite-power-talons`).
**Every other previously-existing Custodes detachment, datasheet, stratagem and enhancement
(Shield Host, Talons of the Emperor, Solar Spearhead, Silent Hunters, Tharanatoi Hammerblow,
Venerable Contemptor/Land Raider, Caladius, Coronus, Agamatus/Sagittarum/Pallas, Orion/Ares,
Aleya, Valerian, Knight-Centura, Prosecutors, Vigilators, Witchseekers, and all of their
stratagems/enhancements) was deleted outright, not merely left alone — this faction's
previous-edition content no longer exists anywhere in this file, recoverable only from git
history.** `armyRules` was fully rewritten too: the faction-wide **Martial Ka'tah** ability and a
new **Aegis of the Emperor** (Feel No Pain 5+ vs mortal wounds) were corrected/added from GW's
own official "New army rules from Codex: Adeptus Custodes" Warhammer Community preview article
(a confirmed primary source, not the photographed pages). **Known consequence of the full
delete, not yet followed up:** this file is now a partial-roster faction (18 of what was
previously ~35+ datasheets) until the rest of the new codex gets transcribed the same way — any
feature that assumes a faction's datasheet list is complete (roster legality checks, Mathhammer
unit pickers, the chat assistant) will undercount Adeptus Custodes until the remaining
detachments/datasheets from the full book are migrated in a follow-up pass.

**Known placeholders, deliberately visible rather than guessed:** every new/replaced detachment
has `dp: 0` and `disposition: "SIN DATOS MFM"` (neither value appears anywhere in the source
pages — DP/disposition are only printed on the MFM's own per-faction page, not in the codex
book), and every new/replaced datasheet's `pointsCosts` uses the existing placeholder string
convention (`"Sin puntos oficiales para esta edición del codex todavía"`, 0 pts) plus `cost: 0`
on every new enhancement — all of this needs a real `npm run mfm-sync` pass (or manual MFM
lookup) once this faction's page reflects the new codex. `canBeLedBy`/`detachmentAbilityIds`
eligibility for the new stratagems/enhancements was inferred from each one's own keyword
restriction text (e.g. "ADEPTUS CUSTODES INFANTRY model only") checked against each touched
datasheet's own keywords — not cross-checked against the untouched datasheets, which may also
qualify for some of these and don't yet reference them.

**Custodes follow-up from a second photo batch (2026-10-01).** Added `caladius-grav-tank`,
`caladius-annihilator-grav-tank`, `pallas-grav-attack` and `coronus-grav-carrier` (the Grav-Assault
vehicles; the Annihilator is brand new) with the 0-pt placeholder `pointsCosts`. The Coronus transport
capacity was 9 from the photo (smudged), later set to 8 by the points list below. Knight-Centura, Prosecutors and Vigilators were
re-stated to the new book (M 7", Gun Stock, Anti-Psyker, 4-10 models, no Aegis of the Emperor, faction keyword
`Anathema Psykana`; Knight-Centura is now Support, not Leader). Vertus Praetors, Gyrfalcon, Wardens, Blade
Champion, Shield-Captain and Trajann already matched the photos.
Weapon conditionals like `[LETHAL HITS: MONSTER/VEHICLE]` set the plain boolean flag (so the badge shows) **and** a
`rules.keywordConditions` entry (`lethalHits`/`sustainedHits`/`devastatingWounds` → `{anyOf?, noneOf?}`, lowercase
keywords); `calculateDamage` only applies the ability when the defender satisfies it. Custodes' four conditional
weapons carry it (Galatus Warblade and Iliastus Accelerator Cannon `sustainedHits` noneOf monster/vehicle, Arachnus
Blaze Carronade `lethalHits` anyOf monster/vehicle, Executioner Greatblade `devastatingWounds` anyOf psyker); other
every faction's conditional weapons carry it (a test checks it).
`Weapon.blastValue` (N of "Blast N") is derived from the weapon description in `reconstructWeapon` (no JSON field) and drives the badge ("Blast 2") and the math: Blast N adds N attacks per 5 models in the target (`floor(models/5) × N`, N defaulting to 1).
`[CLOSE-QUARTERS]` weapons carry `rules.isCloseQuarters` (set from the weapon description for every faction: 106 weapons) and
show a "Close-Quarters" badge; it is display-only, the damage calculator does not model close-quarters shooting.

**Custodes datasheet audit against the codex photos (2026-10-06).** Re-checked 15 datasheets against the
photographed pages (Vertus Praetors, Gyrfalcon, Vigilators, Pallas, Coronus, both Caladius, Wardens, Blade
Champion, Shield-Captain, Allarus, both Aquilon, Sentinel Guard). Fixed: Twin Corvae Las-pulser D `2` → `D3+2`;
Stand Vigil text is "if **any** of the following apply" (was written as "and"); "Slayers" → "Slayer of Tyrants".
Also set missing `isAssault`/Rapid Fire/Precision weapon flags, and Destructor Optics/Dread Foe/Impenetrable
Defence/Stand Vigil/Dacatarai now use `excludesTargetKeywords` instead of an infantry-only approximation.
**Full re-audit against the complete 24-page codex PDF (2026-10-06, `11th_Custodes.pdf`, book pp. 92-115 — datasheets,
all 13 detachments, stratagems, enhancements).** Datasheet stats/weapons/keywords all matched except the items above.
Detachment fixes: Moritoi Ancients (below Starting Strength is re-roll Hit rolls **of 1**, not all; now two `options`
tiers); In Auramite Clad (×2) `apMod` was `+1` for a *defensive* "-1 AP" — defensive AP reduction is `apMod: -1`
(`+1` is the attacker improving AP); Prime Target (dropped a bogus `rerollDamageOf1`, split into per-roll `options` incl. the new `rerollOneDamage`);
Auriferous Orb is `ANTI-non-MONSTER/VEHICLE 2+` (was written `ANTI-INFANTRY/MONSTER/VEHICLE`); Bane of Abominations and
Grim Responsibility split into per-keyword `options` (CHARACTER/MONSTER[/VEHICLE]); Magna Imperator split into
one-hit/one-wound `options`; Flare Shields (4+ InSv vs ranged) is `invulnerableSave: 4`. Dawneagle Shield-Captain had **no** Leader ability in our data, yet `vertus-praetors.canBeLedBy` listed it —
the MFM v1.6 tags it `LEADER` (Gyrfalcon Jetbike Sodality, Vertus Praetors), so the Core Leader ability was added (2026-10-14).
**Witchseekers and the Anathema Psykana Rhino re-stated to the new book (2026-10-06, from a low-resolution photo).**
Both were still previous-edition data: Witchseekers M 7"/Scouts 7", `Flamer [ANTI-PSYKER 4+, ASSAULT, BLAST 1, TORRENT]`
S4 AP-1 D1, `Gun Stock`, 4-10 models, new Sanctified Flames, faction keyword `Anathema Psykana`, no Aegis of the
Emperor; Rhino faction keyword `Anathema Psykana`, Hunter-killer Missile D3+3, Storm Bolter S5 AP-1, Assault Vehicle +
Transport (12 ANATHEMA PSYKANA INFANTRY) replacing Self Repair/One Shot. **Unreadable in the photo, left as they were
(old values, may be wrong): the Flamer's range, Attacks and BS column** (currently 12"/D6/N/A).
**Martial Ka'tah (2026-10-17)**: the army rule is now the Command-phase "readied" text only; the six ka'tah abilities (Rendax, Kaptaris, Dacatarai, Calistus, Salvus, Conservai) are their own `armyRules` entries (`group: "Ka’tah"`) and carry the effects. The old stance `options` on `martial-katah` (and its 18 datasheet copies) were removed — they duplicated Dacatarai/Rendax.
**"Ignore modifiers"** rules use the `ignore*Penalties` flags, never an opposite bonus (see the CombatEffect convention).
**Known gap**: Shield-Captain and Trajann list the army rule **Aquila Commander** in the photos, but its text was
never photographed, so it exists nowhere in `armyRules` yet.

**Custodes points and enhancement costs, user-supplied spreadsheet (2026-10-03), not the MFM.** Per explicit user
instruction, a "Datasheet / First / Second / Third" spreadsheet (plus an Enhancement / Detachment / Points table)
overrides the MFM-only rule and supersedes the two earlier user lists. Each datasheet's three columns became tiers:
equal across the board = no tier; First=Second≠Third = `(1st-2nd units)` / `(3rd+ unit)`; Second=Third≠First =
`(1st unit)` / `(2nd+ unit)` (`parseTierRange` reads these). Values (1st / 2nd / 3rd copy): Trajann 265;
Shield-Captain 205/225/225 (the datasheet's default loadout includes the Praesidium Shield, so this is the
spreadsheet's "+shield" row); Allarus Shield-Captain 185/205/205; Dawneagle 205/225/225; Blade Champion
175/175/195; Sentinel Guard and Custodian Guard 240 (1st-3rd units) / 270 (4th+ unit) — the spreadsheet's 240/240/270 would read as 3rd+, but the +30 was confirmed to start at the **fourth** unit by Xandre Ramos (2026-10-05); Wardens 2 models 200/230/230, 3 models 295/325/325;
Allarus 2 models 180/180/210, 3 models 270/270/300; Aquilon Gauntlets 285/285/315, Talons 275/275/305 (fixed 3
models); Venatari Kinetic 255/255/280, Lances 270/270/300; Telemon 280/310/310; Galatus 220/220/250; Achillus
230/230/260; Vertus Praetors 2 models 220/240/240, 3 models 330/350/350; Gyrfalcon 260/280/280 (fixed 2);
Pallas 135 flat; Coronus 225/225/245; Caladius 230/230/260; Caladius Annihilator 250/250/280; Knight-Centura
55; Prosecutors 45/50/80/90 (4/5/9/10 models); Vigilators 50/55/90/100; Witchseekers 55/60/100/110;
Anathema Psykana Rhino 70 (1st-3rd) / 80 (4th+). Coronus transport capacity is 8.
**Superseded for the Shield-Captain by the MFM v1.6 pass below** (base 180/200 + a paid `per Praesidium Shield`).
Spreadsheet notes "Shields"/"Spears"/"Pistols" next to the Sentinel/Custodian
Guard and Venatari rows are just loadout labels.
Enhancement costs (same spreadsheet): Guardians of the Throne Bane of Abominations 20 / Eagle's Eye 30 /
Castellan's Mark 25 / Emperor's Light 15; Aquilan Shield Not a Shell Wasted 10 / Pareldor's Caducatrix 30;
Auric Champions Inspirational Exemplar 10 / Superior Creation 30 / Shroud of the Hidden Blade 20; Dread Host
Auric Exemplar 15 / Flawless Bladework 15; Emissaries Imperatus Auriferous Orb 20 / Edge of the Blade 15;
Emperor's Chosen From the Hall of Armouries 15 / Radiant Mantle 40; Grav-Assault Force Anti-Gravitic Mobility
15 / Combat Deployment 20; Honoured Companions Arae-Shrike 20 / Celeritous Sentries 15; Lions of the Emperor
Lightning Descent 20 and **Leonine Ferocity 20** (the spreadsheet says "Fierce Conqueror" 20; our data has
Leonine Ferocity, so it was matched by elimination; the user chose to keep the name "Leonine Ferocity" and only apply the 20 pts — both Lions enhancements are 20 either way); Might of the
Moritoi Augury Uplink 30 (this is Telemon's "5+ FNP" upgrade, a Dreadnought-only enhancement) / Memento Moritoi 30;
Null-Maiden Vigil Huntress' Eye 10 / Oblivion Knight 15; Shadowkeepers Genalchemic Warding 30 / Unstoppable
Destroyer 25; Solar Watch Auric Eagle 15 / Sally Forth 30. No Custodes enhancement is a `cost: 0` placeholder
any more.
Detachments (user): every `dp` is 1 except `guardians-of-the-throne`, the one with 6 stratagems, which is 3;
`disposition`: Aquilan Shield and Honoured Companions TAKE AND HOLD, Solar Watch and Grav-Assault Force
RECONNAISSANCE, Shadowkeepers/Auric Champions/Dread Host PURGE THE FOE, Lions of the Emperor and Null-Maiden Vigil
DISRUPTION, Emperor's Chosen and Emissaries Imperatus PRIORITY ASSETS, Might of the Moritoi TAKE AND HOLD,
Guardians of the Throne `["PRIORITY ASSETS","PURGE THE FOE"]`. Re-verify everything against the MFM once published.

**Custodes checked against the MFM v1.6 (2026-10-14), which now carries the new codex** (`npm run mfm-sync`, Custodes
dump). Everything from the user spreadsheet above already matched the MFM — all datasheet tiers, all 13 detachments'
`dp`/`disposition` and all 29 enhancement costs/`upgrade` flags. Only differences, now applied: **Shield-Captain is
180 (1st) / 200 (2nd+) with `per Praesidium Shield` 25 pts as paid wargear (`max: 1`)**, so the old 205/225 is
base + shield. Note the roster UI treats paid wargear as opt-in, so a default Shield-Captain shows 180 until the
player ticks the shield; `gyrfalcon-jetbike-sodality.canBeLedBy` gained the Dawneagle Shield-Captain.
**Not in our data yet (MFM lists them)**: Ares Gunship (580/610), Orion Assault Dropship (690/740), Custodian Guard
Sodality with Adrasite/Pyrithite Spears, Sagittarum Custodians Sodality (Shield-Captain/Trajann lead them) — need
full datasheets from the book before they can be added. The MFM also tags Aquilan Shield, Dread Host, Emissaries
Imperatus, Emperor's Chosen, Shadowkeepers and Solar Watch `UNIQUE: SHIELD HOST`; Honoured Companions and
Grav-Assault Force are **not** unique. Our data already matches exactly: those six carry
`exclusivityTag: "UNIQUE SHIELD HOST"` (enforced by `DetachmentSelectModal`). The inquisitor ids in `custodian-guard`/
`sentinel-guard-sodality` `canBeLedBy` are **correct**: they come from the Imperial Agents MFM page, where Inquisitor,
Coteaz, Draxus and Greyfax lead `BATTLELINE IMPERIUM INFANTRY` (both Custodes squads carry the Battleline + Imperium
keywords). The same rule means the three `space-marines.json` datasheets with the Battleline keyword (Intercessor,
Assault Intercessor, Heavy Intercessor Squad) were missing those four and now have them (2026-10-14); matching is by
the keyword, not the `Battleline` role, so Victrix, Jump Pack Assault Intercessors and Hellblasters (role only) are not
included. Other Imperium factions' Battleline units were already covered.

**Imperial Knights Imperial Armour datasheets (2027-01-02).** The Faction Pack v1.3 reprints them in full and
`fp-apply` never compares reprinted datasheets that already exist (only "Rules Updates" errata), so Acheron,
Castigator and both Acastus were stale until compared by eye against the PDF pages. Do that comparison for every
pack that reprints datasheets; the other factions' packs have not been checked. A datasheet with the
*A Class of Their Own* ability takes no Enhancement (`isBarredFromEnhancements`). `ModelProfile.invSvRangedOnly`
marks an invulnerable save that only works against ranged attacks (shown "5*" with the footnote
`INV_RANGED_ONLY_NOTE`, ignored against melee weapons; the Tabletop Simulator export sends "5+*" plus an
"Invulnerable*" ability saying so);
set for Imperial Knights (codex Knights checked against Wahapedia), the six non-Legends Titans (Titanicus and
Aeldari, per their packs) and the Chaos Knights Imperial Armour sheets; Chaos codex Knights have not been checked.

No general test suite: only the narrow `node:test` ones (`roster-test`, `strat-test`, `fp-test`, `ys-test`, `mh-test`, `chat-test`).

## Architecture

**Warhammer 40K 11th edition data consultation + army-building + damage-calculation app**, all in Spanish. `public/data/catalog/core-rules.json`'s `sources[].edition` field was bumped `10` → `11` across all 72 entries to match — that's a metadata label only; the rule/stratagem/glossary *text* itself hasn't been re-audited for 11th-edition content changes, since neither this file's history nor a live source for that verification is available here. Four areas, reachable from the nav bar (`Archivo` / `Ejército` / `Mathhammer` / `Simular`, the last being Mathhammer with the dice to throw) and the home page:

1. **Catalog** (`Archivo`) — browse factions, datasheets, detachments, stratagems, enhancements.
2. **Reglamento** (core rules) — rules glossary, phases reference.
3. **Misiones** — primary/secondary mission card browser plus a mission matcher tool.
4. **Ejército** (roster/army builder) — create and edit army lists, with points, wargear, enhancements, and QR import/export. Requires a logged-in account (see Backend below) — lists are stored server-side per user, not in `localStorage`.
5. **Mathhammer** — probabilistic damage calculator between an attacker and defender unit, with a modifier panel for auras/stratagems/abilities.

### Data layer

All game data is JSON, hand-maintained directly — there is no CSV, no scraper, and no generator script (there used to be; the CSV source, the `modifiers.ts` combat-modifier catalog, and the build pipeline that folded one into the other were deleted once the JSON was verified correct and the app fully migrated onto it). The JSON *is* the source of truth: `public/data/factions/<slug>.json` (one per faction) + `public/data/catalog/factions.json` + `public/data/catalog/core-rules.json` + `public/data/catalog/phases.json` + `public/data/missions.json`. `src/infrastructure/data/useGameData.ts` fetches all of the faction/catalog JSON in parallel, flattens them (`buildGameData.ts`, pure: the chat backend runs it too) into the `GameData` shape the app has always used, and exposes it via `GameDataContext` (read through `useGameDataContext()`). `src/infrastructure/data/useMissionsData.ts` separately fetches `missions.json` for the Misiones pages. `phases.json` (`PhaseData[]`, types in `src/types/index.ts`) used to be a static array in `src/core/constants/phasesData.ts`; that file now only keeps the `PHASE_GROUPS` display-order constant — the phase content itself moved to JSON so the chat backend (`server/src/lib/gameDataIndex.js`) can read it too, same as every other domain JSON file.

**Datasheet `id`s must be unique across every faction file, not just within one.** `useGameData.ts`
builds several lookup structures — `datasheetById`-style `Map`/`Record` keyed by plain `id`
(`pointsCostMap`, `wargearCostMap`, `leaderMap`, `attachedMap`, `datasheetOptions`,
`datasheetStratagems`, `datasheetEnhancements`, `datasheetDetachmentAbilities`, and every
`datasheets.find(d => d.id === x)`/`new Map(datasheets.map(d => [d.id, d]))` call site across
`RosterEditPage.tsx`, `roster.ts`, `rosterExport.ts`, `DatasheetDetailPage.tsx`,
`usePanelState.ts`) — by flattening `datasheets` across *all* faction JSON files into one array
and indexing by that bare `id`. Two different, real, differently-priced/statted units in two
different faction files sharing the same `id` silently collide: a `Map` keeps whichever faction
was processed last (`factionsIndex` order in `catalog/factions.json`), a plain `.find()`/`.filter()`
keeps whichever was processed first — inconsistently, depending on which call site you're looking
at — so the "loser" faction's copy becomes wholly unreachable in some views and the "winner"'s
data leaks into the other's pages in others (found for real: Grey Knights' own Land Raider/Land
Raider Crusader/Land Raider Redeemer/Rhino datasheets shared plain ids `land-raider`/
`land-raider-crusader`/`land-raider-redeemer`/`rhino` with Space Marines' unrelated, differently-
priced copies — a Grey Knights datasheet page showed both factions' price tiers concatenated into
one list, and depending on lookup site, a Grey Knights roster entry for one of these could
silently render Space Marines' stats/price instead of its own). Fixed by suffixing the Grey
Knights copies' ids to `land-raider-grey-knights` etc. (2026-09-28), the same disambiguation
convention already used for the Genestealer Cults/Chaos Knights/Imperial Knights cross-faction
ally copies mentioned below. **When adding a new faction or a new datasheet, grep every other
faction file for the same `id` first** (or run a script like the one used to find this: parse
every `factions/<slug>.json`'s `datasheets[].id`, group by id, flag any group spanning more than
one file) — a same-named unit (Land Raider, Rhino, and any other generic Imperium/Chaos vehicle
multiple factions field natively rather than as a scoped ally copy) is exactly the shape that
collides. **Caveat:** this rename does nothing for any roster already saved server-side before
the fix with a Grey Knights entry referencing the old bare id — such an entry would have been
silently mis-resolving to the Space Marines datasheet already (a pre-existing bug, not something
this fix introduces), and will need the unit removed and re-added after the fix ships.

**The same bare-`id`-collision shape exists for `stratagems[].id` and `enhancements[].id` too**
(checked the same day, across every entity type built from `factions/<slug>.json`): `gameData.
stratagems`/`gameData.enhancements` are likewise flattened across every faction into one global
array, and a `Datasheet`'s `stratagemIds`/`enhancementIds` are just id strings resolved against
that global array — same collision shape as the datasheet one above. Found 4 stratagem collisions
(`unstoppable-advance`: Adeptus Custodes/Space Marines; `tactical-withdrawal`: Astra Militarum/
Space Marines; `kraken-rounds`: Deathwatch/Imperial Agents; `aggressive-disembarkation`: Space
Marines/World Eaters) and 1 enhancement collision (`hunters-eye`: Imperial Knights/Space Marines)
— all genuinely different, independently-authored rules that happened to slugify to the same id,
not ally copies of each other. All 5 fixed the same way, suffixed with their own faction
(`unstoppable-advance-adeptus-custodes`/`unstoppable-advance-space-marines`, etc.) — unlike the
Grey Knights vehicles above, *both* colliding sides got suffixed here, since neither is the
"original" the other copied. Every `stratagemIds`/`enhancementIds` reference to the old id, in
every datasheet in the same faction file, was renamed in the same pass (a literal find-and-replace
of the exact quoted id string is safe and sufficient here, since no other id is a substring of
another). **Practical impact differed by entity type**: every stratagem lookup in the frontend
(`UnitPanel`, `DatasheetDetailPage`, `usePanelState.ts`) already filters by `detachmentId` (itself
collision-free) *in addition to* matching the stratagem's own id, so the 4 stratagem collisions
were latent, not live, bugs — fixed for robustness, not because anyone had seen wrong stratagem
text yet. The enhancement collision was live: `resolveEntryEnhancementCost` (`roster.ts`, and the
identical pattern in `rosterExport.ts`) resolves `entry.enhancementId` against the full global
`enhancements` array with a plain `.find(e => e.id === ...)`, no detachment/faction filter at
all — a Space Marines roster with "Hunter's Eye" equipped was silently pulling whichever faction's
copy sorted first in `factionsIndex` order (Imperial Knights, in this case; only invisible because
both factions' copies happened to cost the same 25 points — a future colliding enhancement with
different costs on each side would have shown a visibly wrong roster total). **Checked and
confirmed clean**: `detachments[].id` (0 collisions) and `detachmentAbilities` (ability `id`s
nested inside `detachments[].abilities[]`, 0 collisions). **Checked and deliberately left alone**:
`armyRules[].id` (`Ability` objects) — 8 cross-faction collisions found (e.g. `synapse`/
`shadow-in-the-warp` between Genestealer Cults/Tyranids, `battle-focus` between Aeldari/Drukhari),
but these are never resolved through a global id-keyed lookup anywhere in the app — `Ability`
objects are embedded in full on each datasheet (not referenced by id string the way stratagems/
enhancements are), and `armyRulesByFaction` is written once per faction and never read back by a
cross-faction id search — so an id repeating across two related factions here is the same
intentional "same rule, shared id" denormalization the "CombatEffect authoring convention"
section already documents *within* one faction, just extended across a lore-related pair (a
Genestealer Cults unit sharing a Tyranid rule, an Aeldari/Drukhari split rule) rather than a bug.
Confirmed by grepping `src/` for any `.abilities.find(`/cross-datasheet ability flatMap — none
exist. **`server/src/lib/gameDataIndex.js` (the chat backend) does not share this bug class**: its
lookups take a `factionId` up front and scope through `factionFamily(factionId)` before searching,
rather than flattening every faction into one array first the way `useGameData.ts` does — a
structurally safer design that happened to avoid this whole shape of bug from the start.

### Faction inheritance (Space Marines chapters)

Most factions are self-contained, but the five Space Marines chapters with their own
detachments are **child factions of `space-marines`**: `black-templars`, `blood-angels`,
`dark-angels`, `deathwatch` and `space-wolves` each have a real entry in `catalog/factions.json`
and a real `public/data/factions/<id>.json`, but **that file holds only what the chapter adds —
never a copy of the parent's content.** What a chapter can field is "its own + the parent's",
applied at read time by `src/core/constants/factionFamily.ts` (`forFaction`,
`forFactionFromMap`, `datasheetsForFaction`, `belongsToFaction`, `isSameFactionFamily`). Use
those helpers instead of comparing `factionId` with `===` anywhere content is scoped to a
faction — a plain `===` silently drops everything a chapter inherits. `server/src/lib/
gameDataIndex.js` keeps its own copy of the same rules so the chat answers agree with the app.

Inheritance is one-way and has exactly one exception:

- The parent `space-marines` is the plain Codex army (67 generic datasheets **plus** the 18
  named characters of successor chapters that have no detachments of their own — Ultramarines,
  Imperial Fists, Iron Hands, Raven Guard, Salamanders, White Scars, listed as
  `SM_SUCCESSOR_CHAPTERS` in `chapters.ts`). It never sees a child's content.
- Those 18 successor characters are the exception: they belong to the parent alone and are
  **not** inherited, so a Dark Angels list can't field Marneus Calgar. This is why datasheets
  get `datasheetsForFaction`/`datasheetBelongsToFaction` while detachments, stratagems and
  enhancements use the blanket `forFaction`.
- `resolveCostsForFactionContext` in `roster.ts` decides "is this an ally?" with
  `isSameFactionFamily`, not `!==` — an inherited core datasheet inside a chapter roster is not
  an allied Assigned Agent, and pricing it as one picks the wrong tier.

**A `catalog/factions.json` entry without its `factions/<id>.json` file is an outage, not a
degraded state**: both `useGameData.ts` and `gameDataIndex.js` load one file per catalog entry,
and the backend does it with an uncaught `readFileSync` at module load — so the missing file
takes down auth and rosters along with the chat.

Rosters saved before the split all carry `space-marines`. `authThunks.ts` reassigns them on
login (chapter-specific detachment first, then any unit only one chapter can field, reading the
generated `smChapterDatasheets.ts` because rosters are fetched before `GameDataContext` holds
any datasheets); a roster naming two chapters at once is left alone rather than forced into one.

**Limit set by the user (2026-12-31): a task may change what only the Mathhammer reads (`effect`/`options`) in
the JSON, but not values** (stats, weapon profiles and abilities, points, costs, rule text) unless the user asks.

To correct or add data (fix a rule, add a new codex release, patch an errata), edit the relevant `public/data/factions/<slug>.json` (or `public/data/catalog/*.json`) file directly — there's no regeneration step to run afterward.

**For core game rules (not points — see the MFM rule below for those) this project's own JSON
(`public/data/catalog/core-rules.json`, `public/data/catalog/phases.json`, the relevant
`public/data/factions/<slug>.json`) is the source of truth to check first**, before memory or an
external wiki/search — the whole point of this app is that it already holds this data. Only fall
back to an external source (the official Warhammer Community core rules, Wahapedia as a secondary
cross-check) when the specific rule genuinely isn't represented in the JSON, and when that happens,
add the missing rule into the appropriate JSON file rather than only hardcoding it into application
logic, so the next lookup doesn't have to leave the project again. **Known gap, not yet closed:**
`maxCopiesAllowed` in `src/core/utils/roster.ts` (the battle-size duplicate-datasheet cap — how many
copies of the same datasheet a roster may contain, doubled for Battleline/Dedicated Transports) was
hardcoded from memory with the wrong numbers (every role capped identically, no Battleline doubling)
and had to be corrected via a live web search, because neither `core-rules.json` nor `phases.json`
documents this rule anywhere — it exists only as a hardcoded table in `roster.ts`, not as project
data. Adding it to `core-rules.json` (or `phases.json`, alongside the other army-composition/battle-size
content) is the right follow-up next time this area is touched, so this rule stops depending on
memory or an external lookup entirely.

**Points values (`pointsCosts`/`wargearCosts`) must always be sourced from the official Munitorum
Field Manual at https://mfm.warhammer-community.com/en** (GW's own canonical, actively-maintained
points reference — v1.7 as of this writing, 28 of 30 pages synced on 2026-12-09, see the v1.7 note below) — never from a
third-party wiki (Wahapedia etc.) or
from memory, and never trust one of those against the MFM without rechecking: doing exactly that
during the Imperial Agents fix below (sourcing the "Assigned Agent" prices from Wahapedia instead
of the MFM) produced several outright wrong values that had to be corrected a second time once
the MFM was actually checked — including two vehicles (Imperial Rhino, Inquisitorial Chimera)
Wahapedia showed with an Assigned Agent price hike that the MFM shows has no such distinction at
all. **This site is a client-rendered SPA — `curl`/`WebFetch` return an empty shell with no
prices in it, and asking WebFetch's summarizer model to read it anyway produces confident-looking
but fabricated numbers (caught by their being internally implausible, e.g. a 175-point Rhino) —
you must render it with a real browser to get the actual table.** A headless Chromium works: the
sandbox has one preinstalled (see the environment's own Playwright note), reachable from a plain
Node script even without a local `playwright` install —
`import { chromium } from '<global node_modules path>/playwright/index.mjs'`, launched with
`executablePath` pointing at the preinstalled browser binary and `args: ['--ignore-certificate-errors',
'--proxy-server=<the sandbox's HTTPS_PROXY value>']` (the outbound proxy's CA isn't in Chromium's
trust store) — then `page.goto(...)`, `page.waitForTimeout(...)` for the client render, and
`page.innerText('body')` to get the real text. On the Imperial Agents faction page specifically,
the plain-text dump lists every unit **twice**: the first pass (right after `UNITS`) is the
native "AGENTS OF THE IMPERIUM Detachment" price, the second pass (right after `EVERY MODEL HAS
THE IMPERIUM KEYWORD`) is the "Assigned Agent" (ally) price — diff the two passes per unit rather
than assuming a unit that only appears to differ actually does (most units repeat the identical
number in both passes; only some genuinely differ, and one — Exaction Squad — is actually
*cheaper* as an Assigned Agent, so don't assume the ally price is always the higher one).

**Applying a new MFM version no longer needs a scraper written from scratch or an LLM agent per
faction — use `npm run mfm-sync` (see `scripts/mfm-sync/README.md`).** It's a deterministic
parser+matcher: render every faction's page to a `.txt` dump (same Chromium approach as above,
still a manual/one-off step since it needs a real browser), then `npm run mfm-sync --
--dumps=<dir>` applies every points/wargear/enhancement-cost/detachment-dp+disposition/
same-file-`canBeLedBy` fix it can match with certainty, and writes a report of anything it
couldn't safely resolve on its own (tier splits added/removed, name mismatches, cross-file
Space Marines leader relationships) for a manual or targeted-LLM follow-up. The v1.4→v1.5 sync
(2026-09-30) is what this tool was built for — 413 values corrected across all 29 factions in
one run, versus dispatching ~30 separate LLM audits (the first attempt at that sync, before this
tool existed, burned a large amount of tokens and hit rate limits well before finishing).

**v1.6 sync (2026-11-26).** Changed `space-marines`, `black-templars`, `space-wolves` and `adepta-sororitas`.
It **supersedes the community "Art of War" batch** above wherever the two differ. Two matcher bugs were fixed:
enhancement names with two parentheticals ("(one per army) (Upgrade)") now match, and two prices sharing tier
and model count are told apart by label (Wolf Guard Headtakers with/without Hunting Wolves had been given the
same price) — if no label matches, the tool reports it instead of taking the first. Crusader Squad's 20-model
price (305) was fixed by hand: the MFM lists its roles in a different order from our label. Known permanent
"manual review" lines, checked and correct: Sir Hekhtur (no own price) and Tidewall Shieldline's
"+ 1 Tidewall Defence Platform"; Crusader Squad is also reported, for the label order above.

**Faction Pack errata: `npm run fp-update` (`scripts/faction-pack-sync/`, added 2026-12-09, README there).** The
Faction Packs on the Warhammer Community downloads page carry rules errata (`Change to:` / `Add '…'` / `Change X to Y`),
new detachments and datasheets, FAQs — no points. The script downloads the packs (page is client-rendered → Puppeteer),
reads them with `pdfjs-dist` (the `pdftotext` on the dev machine is xpdf and cannot crop columns), parses the errata and
applies only the unambiguous ones to the faction JSON; dry run by default, idempotent, with a report of everything it
would not guess (replace-with, bullet lists, army rules, stat tables, ambiguous targets). It **never touches `effect`/
`options`**: a changed entity that has one is listed under "Effect needs re-check". New detachments/datasheets are not
imported — `new-content/<slug>.md` holds their extracted text for an agent. Only the packs the page lists today are
processed (`public/data/pdf/fp-current.json`); older PDFs in that folder are superseded and must not be applied.
Pack text can carry PDF spacing artefacts, so read the report's before/after before running `--write`.

**`npm run fp-audit` reads each pack whole (2027-01-02, part of `fp-update`)** and reports differences without writing:
struck-through text we still show, abilities replaced by name, errata text we lack, reprinted detachments and
datasheets (Legends left out). **Struck text is text GW removed** — use it to find what to delete or replace, never
copy it back. Its lines are leads to check on the page, not facts. Before this, nothing compared reprinted
datasheets or saw strikethrough, and both hid real errors.

**Page 1 "What's New" and struck text carry changes too (applied 2027-01-02).** Several packs list changes only there
(Commissars, Shadow Legion, Chaos Knights Imperial Armour), and struck text means the words were removed. Render the page
to see exactly how much is struck before editing. The Astra Militarum two-Leader sentence was removed only for Cadians,
Catachan and Krieg (the pack names those three; Tempestus Scions keeps it).

**`fp-apply` does not compare the detachments a pack reprints in full against ones we already have** — it only applies the
"Rules Updates" errata and extracts brand-new ones. That left previous-edition rules in the data (Bridgehead Strike,
Armoured Warhost, Cabal of Chaos, Drukhari's three raiding detachments, ...). All reprinted detachments were compared by
hand against the 2026-12-09 packs on 2026-12-10 and fixed; repeat that comparison whenever a new pack version arrives
(compare stratagem *names* too: a detachment can keep its count and swap one). Pack points/enhancement costs lose to the
MFM. The same pass added the MFM's `UNIQUE: X` tags (`exclusivityTag`) and missing `(Upgrade)` flags — `mfm-sync` writes
neither, so check both after a sync or a codex import.

**v1.7 sync (2026-12-09), via `npm run mfm-update`.** 836 changes across 28 faction files (570 in the first pass,
266 in the second; mostly points, plus some `dp`/`disposition`, enhancement costs and tier rebuilds). Things to know:
- **`dump.mjs` can save a half-rendered page as complete.** `looksComplete` only requires `N pts` and `DETACHMENTS`,
  and the detachment enhancements already satisfy both, so 10 factions (Adepta Sororitas, Custodes, Chaos Knights,
  Death Guard, Emperor's Children, Grey Knights, Imperial Agents, Votann, Space Wolves, Thousand Sons) were dumped
  with no `UNITS` section (1-2 KB instead of 6+ KB) on the first run with concurrency 3. Re-dumping them with
  `--concurrency=1` fixed it. After any dump, check that every `dumps/*.txt` contains a `UNITS` line before syncing
  (not yet enforced in `looksComplete` — the right fix is to require `UNITS` there). The sync is idempotent, so
  re-running it after a re-dump only reports what the first pass missed.
- **Adeptus Titanicus was not synced**: `titan-legions` and `chaos-titan-legions` fail `looksComplete` on every
  attempt (their pages evidently have no `DETACHMENTS` section the script recognises). Their values are still v1.6-era.
- **Overrides earlier hand-set values**: Custodes Shield-Captain `per Praesidium Shield` 25→35, Dark Angels Ravenwing
  Command Squad back to 135 (1st) / 155 (2nd+) — i.e. the leaked 115/135 noted under the Dark Angels leak above is
  gone — and Custodes tiers now follow the MFM (e.g. Wardens/Vertus/Telemon/Gyrfalcon/Pallas rebuilt as
  1st-2nd / 3rd+). Lion El'Jonson 415→385.
- **Structural rebuilds worth double-checking against the live MFM** (could be real v1.7 changes or a parser
  misreading, not yet verified): Emperor's Children Chaos Terminators collapsed to a single `5 models` 155 (lost the
  10-model and per-copy tiers), Emperor's Children Fiends and Astra Militarum Tempestus Scions lost their per-copy
  tier, Genestealer Cults Atalan Jackals lost the 9-model tier.
- **Manual review left (6):** Crusader Squad (two sizes, several prices fit), Sir Hekhtur and Tidewall Shieldline
  (permanent, see v1.6), and enhancements "Periapt of Torments" (Drukhari Exhibition of Slaughter) and "Null Nodules"
  (Tyranids Crusher Stampede), which the MFM doesn't list.

**Missing paid wargear (2026-12-09).** `mfm-sync` only ever patched `wargearCosts` entries the JSON already had, so an
MFM item with no entry (Carnifexes' Heavy Venom Cannon +5, Hive Tyrant +10, the Leman Russ weapon swaps, Terminator
Chainfists, ...) cost nothing in rosters. It now reports "MFM wargear ... is missing from wargearCosts" (never adds it),
and the 47 items it found across 27 datasheets in 8 factions were added by hand at the MFM price. Run the sync dry after
any codex import and read that line.

**Upgrade enhancements mapped to the wrong units (2026-12-09).** An Upgrade's "X unit only" clause must match its
carriers in `enhancementIds`: a mapped enhancement turns the unmapped-fallback off, so a wrong mapping both gives it to
units that cannot take it and hides it from the ones that can (Tyranids' Enhanced Senses was on four Monster characters,
not on Carnifexes). Fixed for Enhanced Senses, Space Marines' Venerable Champion (now Dreadnoughts only, including the
Blood Angels/Space Wolves ones; Epic Hero Dreadnoughts excluded), Death Guard's Insectile Murmuration (Plague Marines only)
and Orks' Targetin' Gizmos/Boss Boomer (Wagons only). A script comparing each upgrade's clause with its carriers finds this
shape in seconds; rerun it after importing a codex.

**A full `pointsCosts` audit against the MFM (every non-Legends faction page, all 23 factions in
`catalog/factions.json`) was run once, catching real bugs beyond the two above.** The recurring
shapes, all worth checking for again on any future faction edit:
- **A per-copy surcharge tier (the `"(2nd+ unit)"`-style split) silently missing entirely** —
  the JSON has one flat price where the MFM has two (e.g. Adeptus Custodes' Allarus Custodians/
  Vertus Praetors, Chaos Daemons' Fiends/Poxbringer/Contorted Epitome, Orks' Painboss/Beast Snagga
  Boyz, several Chaos Space Marines squads also used by Chaos Daemons/Chaos Knights as allies).
  This is the single most common bug shape found — always check whether the MFM shows one
  "YOUR ... COST" block or two before trusting a single stored price.
- **A titanic super-heavy off by roughly a missing leading digit** — Adeptus Titanicus' four
  Titans, Aeldari's Revenant/Phantom Titan, and T'au's Manta were all stored at 1/10th to 1/20th
  their real MFM cost (e.g. 100 stored vs. 1,100 actual). Sanity-check any suspiciously round,
  suspiciously low price on a unit that fluffed-wise should cost a four-figure sum.
- **A plain typo in the model-count label** — Orks' Gretchin was mislabeled "11 Gretchin" for
  what both the points (80) and the MFM agree is a 20-model unit, which would silently break
  `resolveModelCount`'s match for a 20-model roster entry.
- **`space-marines.json`'s ~85 "core" datasheets from the PDF migration (see that migration's
  README, referenced above) were still carrying the literal placeholder `pointsCosts` entry
  `"Sin puntos oficiales para esta edición del codex todavía"` / `0` pts** — the PDF used for that
  migration didn't include a points section. All of them now have real MFM values; the migration's
  own README is stale on this point and should be treated as historical, not current. A same-named
  datasheet that's chapter-locked (Blood Angels/Dark Angels/Space Wolves/Black Templars/
  Deathwatch) is priced from that chapter's own MFM page, not the core `space-marines` one — check
  `factionKeywords` for a chapter tag before assuming which page applies. Two space-marines.json
  entries remain genuinely unresolved and are not bugs: `kaius-konorius` has no published points
  anywhere on the MFM (current or Legends) — the placeholder is accurate, not stale, for now — and
  `marneus-calgar` no longer matches any current-or-Legends MFM entry under that plain name (the
  MFM only has "Marneus Calgar in Armour of Antilochus", a Legends-tagged variant with a different
  loadout than what's stored) — this needs a content/identity check, not just a price swap, before
  touching it.
- **A cross-faction ally copy (an "Assigned Agent"-style datasheet duplicated verbatim into
  another faction's own JSON, e.g. Genestealer Cults' `-genestealer-cults`-suffixed Astra
  Militarum/Tyranids units, Chaos Knights'/Chaos Daemons' Chaos Space Marines allies, Drukhari's
  Harlequin units now folded into the Aeldari book, Imperial Knights' Adeptus Mechanicus allies)
  drifting out of sync with the source faction's own, correctly-updated copy** — verify against
  the *actual* home faction's MFM page, not the borrowing faction's own (which usually doesn't
  list the unit at all). Genestealer Cults' copies of ~25 Astra Militarum vehicles/squads
  (Leman Russ variants, super-heavies, Chimera, Taurox, etc.) had drifted the furthest — stale
  single prices with the tier split missing entirely, in some cases by 20-40 points.
- A handful of "not found on this faction's own MFM page" hits are just a **plural/singular or
  apostrophe-style name mismatch** with an already-correct price (Aeldari's "Vypers" vs. MFM's
  "Vyper", Death Guard's "Myphitic Blight-hauler" vs. MFM's "-haulers", Orks' "Big'ed Bossbunka"
  which only appears under the MFM page's "Show Legends" toggle at an unchanged price) — confirm
  the price via a name-insensitive cross-check before treating these as bugs.
- Enhancement/Stratagem/detachment-DP costs were spot-checked (Adeptus Custodes, all clean) but
  not swept with the same rigor as datasheet `pointsCosts` — a dedicated pass here would need a
  parser that normalizes MFM's typographic apostrophes/special characters (Ø, ê, ë) against this
  app's plain-ASCII ones first, since a first attempt at this produced mostly false "not found"
  hits from that encoding mismatch rather than real gaps. **Orks has since been swept** (see the
  migration note above). Each MFM faction page ends with a `DETACHMENTS` section that carries
  both the DP cost and the Force Disposition, one block per detachment, in the shape
  `NAME` / `<n>DP` / one line per disposition / `ENHANCEMENTS` — so `dp` and `disposition` are
  both checkable from the same render that the `pointsCosts` sweep already does. Re-render before
  trusting a surprising result rather than assuming a parser bug: Orks really does come back as
  14×1 DP, and two renders agreed.
- **A `disposition` holding two values is a real array**, e.g. `["PRIORITY ASSETS", "TAKE AND
  HOLD"]` — `dispositionList` (`src/core/constants/missionDeckColors.ts`) splits an array and
  nothing else, so a comma-joined string would render as one badge with the comma inside it. The
  dataset is already consistent here (5 two-disposition detachments — Space Marines' Gladius Task
  Force and Blade of Ultramar, Blood Angels' Angelic Inheritors, Deathwatch's Black Spear Task
  Force, Orks' War Horde — all arrays; 234 single strings; 0 comma-joined). Match the Space
  Marines entries when adding another. Beware of auditing this with `set[det.disposition]` as an
  object key: JS coerces an array to `"A,B"`, which makes correct array entries look like
  comma-joined strings — that misreading briefly landed in this file as a fake bug report.

Ability/Stratagem/Enhancement/DetachmentAbility entities carry an optional `effect?: CombatEffect` (or `options?: {name, effect}[]` for mutually-exclusive variants like Ka'tah stances or Doctrina Imperatives) — the mathhammer calculator derives its toggleable rule list directly from whichever of these are in scope for the current selection (see `src/features/mathhammer/utils/deriveRules.ts`) instead of matching against a separate flat catalog.

All domain types are in `src/types/index.ts` (`Datasheet`, `Ability`, `CombatEffect`, etc.) — these are what both the JSON files and the live app agree on.

### Backend (`server/`)

Standalone Node/Express app (its own `package.json`, run via `npm run server` from the root —
see Commands above). Persistence is Postgres via `pg` directly (no ORM): `server/src/db.js`
holds a `users` table and a `rosters` table (id/user_id/timestamps as real columns, the full
`RosterList` blob in a `jsonb` column), with the schema created on boot
(`CREATE TABLE IF NOT EXISTS` — no separate migration step to run). `DATABASE_URL` is
required; the process refuses to start without it. Auth is still dependency-free —
`server/src/auth.js` does scrypt password hashing and HMAC-signed (JWT-shaped, not JWT-library)
tokens using only Node's built-in `crypto`. `id` columns are `TEXT`, not `UUID` — `RosterList.id`
is just `string` on the TS side, and a strict UUID column 500s on anything that doesn't parse
as one.

Route handlers are async (`server/src/asyncHandler.js` wraps them so a rejected promise reaches
the error middleware instead of hanging the request) since every `store.*` call now goes over
the network to Postgres. `db.js` also attaches a `pool.on('error', ...)` handler — without it,
an idle Postgres connection going bad (a DB restart, a network blip, Railway recycling the
connection) is an *unhandled* `'error'` event that crashes the whole Node process, not just
the one in-flight query. Confirmed by forcibly killing the DB connection under a running
server: process died without the handler, survived and kept serving `/api/health` with it.

- `GET /api/health` → `{ status: 'ok' }`, backed by a real `SELECT 1` against Postgres (not
  just "the process is up") — set as the Railway service's Healthcheck Path.
- `POST /api/auth/register`, `POST /api/auth/login` → `{ token, user }`
- `POST /api/auth/reset-password` `{ username, password }` → `{ token, user }` — **password
  recovery by username alone, no email/token, on purpose**: the app is invite-only, so anyone
  who knows a username may reset it (any account takeover is possible if registration is ever
  opened). Frontend: `/forgot-password` (`ForgotPasswordPage`, linked from the login form).
  `ALLOW_PASSWORD_RESET=false` in `server/.env` disables it. Switch to an email-token flow
  before opening registration publicly.
- `GET /api/auth/me` (bearer token) → `{ user }`
- `PUT /api/auth/settings` (bearer token) → `{ settings }`: merges the known boolean preferences
  (`confirmRemoveUnit`, `nestAttachedUnits`; both default **on**, see `selectSettings`) into the
  `users.settings` jsonb column. Every auth response carries `user.settings` (only what was changed).
  A new preference needs `SETTING_KEYS` in `routes/auth.js`, `UserSettings` and `SettingsModal`.
- `GET /api/rosters` / `PUT /api/rosters/:id` / `DELETE /api/rosters/:id` (bearer token, all
  scoped to the authenticated user; `PUT` upserts a full `RosterList` by id) —
  `server/src/routes/rosters.js`
- `POST /api/yellowscribe` (bearer token, 6 per minute per user) → `{ code }` — forwards an army to
  Yellowscribe, see "Tabletop Simulator export" below (`server/src/routes/yellowscribe.js`; `YELLOWSCRIBE_URL`
  overrides the upstream)
- `POST /api/chat` → Server-Sent Events stream (`text`/`error`/`done`), public (no auth — it's a
  stateless rules lookup, nothing user-scoped) — `server/src/routes/chat.js`. See "Chat
  assistant" below.

CORS (`CORS_ORIGIN` env var, comma-separated origins) matters only when the frontend is
deployed on a different origin than this backend — same-origin requests (Vite's dev proxy, or
this same process serving `dist/`, see below) never go through it. Auth is Bearer-token only
(no cookies), so an unset `CORS_ORIGIN` just means "allow any origin," not a credential leak —
still worth setting once the frontend's real URL is known.

`server/src/index.js` can also serve the built `dist/` and SPA-fall-back to `index.html` for
any non-`/api` route, *if* `dist/` exists next to it — useful for a single-service deploy. When
the frontend is hosted separately (its own Railway service, Vercel, Netlify...), point it at
this backend via the frontend's `VITE_API_BASE_URL` build-time env var (read in
`src/infrastructure/api/client.ts`; empty/unset means same-origin `/api`, which is what local
dev and the single-service deploy both rely on). See `server/README.md` for the Railway
walkthrough.

### Chat assistant

A floating rules-assistant widget (`ChatWidget`, in-character as "Grimor Inferior", mounted
globally in `AppShell` — bottom-right, every page). It's a thin tool-use loop, not a RAG index:
`server/src/routes/chat.js` calls the Claude API (`@anthropic-ai/sdk`, model `claude-haiku-4-5`)
with four tools (`server/src/lib/chatTools.js`). The game data is never sent as context; the model
only sees the plain text a tool formats.

- `search_rules` — glossary, phases, core stratagems, universal effects, mission cards and matchup.
- `army_data` — factions, army rules, detachments, stratagems, enhancements (of a whole faction).
- `unit_data` — one datasheet with composition, who leads it / whom it leads, and the stratagems and
  enhancements **that unit** can use (names per detachment; full text when `detachment` is given).
  With `keyword` and/or `ability` (or only `faction`) it instead lists the unit names matching all of them.
- `calculate_damage` — runs Mathhammer, so the model never does the maths.

Tools take names as well as ids; an ambiguous or unknown name comes back as a list/message for the
model, not an error. List results are capped at ~12k chars with a hint to narrow the query.

**The backend runs the frontend's TypeScript** (`server/src/lib/appCore.js`): a resolve hook for `@/`
and extensionless imports plus Node's own type stripping (**Node ≥ 22.18**, `engines` in the root
`package.json`), loaded on the first `unit_data`/`calculate_damage` call, so an older Node breaks only
those two. It reuses `buildGameData`, and from `src/features/mathhammer/utils/`: `panelScope.ts`
(characters/stratagems/enhancements a selection can use, shared with `usePanelState`), `defaults.ts`
(rules on by default, shared with `MathhammerPage`) and `simulate.ts` (the page's calculation without
the UI). Anything imported from there must stay free of React, the DOM and `import.meta.env`.
`simulate` differs from the page in three ways: weapons come from the datasheet's default loadout
(or `weapons`), a weapon with several profiles uses the best one against that target, and rules that
need a choice (stratagems, stances, cover) are applied only when named in `rules`. Which rules
are in scope, how modifiers combine, the front target and the volley live in `utils/matchup.ts`, which the page
and `simulate.ts` both call: put such logic there, never in either caller. Its damage, kills, P10-P90 and
kill chance come from the exact distribution (with damage allocation, as on the page); the per-weapon
figures are gross.

The other lookups use `server/src/lib/gameDataIndex.js` (all faction JSON indexed in memory at
startup; faction-scoped lookups walk the parent/child family — see "Faction inheritance" above).
`ChatWidget`'s empty-conversation state shows a static greeting that is never sent to the API.

The route is public (no `requireAuth`) and stateless — conversation history lives only in the
browser tab (`useChatStream` hook), round-tripped in full on every request; nothing is
persisted server-side or tied to an account. Responses stream back as Server-Sent Events
(`text` chunks, then `done`, or `error`) over a manual `client.messages.stream()` + tool-result
loop (not the SDK's tool runner, to keep the SSE forwarding straightforward) — capped at 6 tool
iterations per turn. Requires `ANTHROPIC_API_KEY` in `server/.env`; without it the route
replies `503` instead of the process failing to boot, so the rest of the app (auth, rosters,
catalog) works fine with the key unset.

### State: Redux (`roster` + `auth`)

`src/store/index.ts` configures a Redux store (RTK) with two slices: `roster`
(`src/store/rosterSlice.ts`) and `auth` (`src/store/authSlice.ts`). `RootState`/`AppDispatch`
typed hooks are in `src/store/hooks.ts`. `App` is wrapped in `<Provider store={store}>` in
`main.tsx`. Only the auth **token** is persisted to `localStorage` (key
`cogitador-consulta-auth`) via a `store.subscribe` call in `store/index.ts` — roster data is
no longer mirrored to `localStorage` directly (it used to be, under
`cogitador-consulta-rosters`; that's what let one user's lists bleed into another's on reload,
which is exactly the bug this rework fixes). Rosters are fetched fresh from the backend and
live only in memory, scoped to whichever account is currently authenticated.

**Auth flow** (`src/store/authThunks.ts`, `src/infrastructure/api/client.ts`):
`bootstrapAuth()` (dispatched once, from `AppShell`, on app load) validates a persisted token
against `GET /api/auth/me`; `login()`/`register()` call the matching endpoint. All three —
plus `logout()` — follow the same shape: dispatch `resetRosters()` first (or on failure),
*then* update `auth` state, *then* fetch and `hydrateRosters()`. That ordering is what
guarantees a page reload, a login, a fresh registration, or a logout never shows a mix of two
users' lists — there is never a moment where `auth.user` points at one account while
`roster.rosters` still holds another's data. `rosterSlice`'s `hydrateRosters`/`resetRosters`
reducers exist only for this — regular roster mutations never call them directly.

Three migrations live in `authThunks.ts`, all applied to rosters as they're fetched. The first
reassigns pre-chapter-split Space Marines rosters to their chapter faction (see "Faction
inheritance" above). The second upgrades old `wor-N` weapon pick ids (see "Weapon option ids"
under Army builder). The third is a courtesy import: if an account has zero rosters on the backend
and the browser still has pre-login rosters under the legacy `cogitador-consulta-rosters` key,
`login()`/`register()` adopt them into the account (via `PUT`) once, then delete the legacy key.

**Sync to backend** (`src/store/rosterSyncMiddleware.ts`): a Redux middleware, not thunks
threaded through every call site. It watches every `roster/*` action (except
`hydrateRosters`/`resetRosters`, which move data *from* the server or clear it), and — only
when `auth.token` is set — debounces a `PUT /api/rosters/:id` of the affected roster (id read
off `action.payload.rosterId ?? action.payload.id`), or fires `DELETE` immediately for
`deleteRoster`. This is why roster components (`RosterEditPage`, `AddUnitModal`, etc.) dispatch
the plain `rosterSlice` actions exactly as before — none of them know or care that a backend
exists.

`RequireAuth` (`src/shared/components/RequireAuth`) gates the `/roster/*` route subtree —
unauthenticated visitors are redirected to `/login` (preserving `?next=`); a token still being
validated by `bootstrapAuth()` shows `LoadingScreen` instead of bouncing. **`RequireAuth` only
waits for the auth check, not for `hydrateRosters`** — so a `/roster/:id` page can mount, and run
its first render, before any roster is in the store. Never seed editable form state from `roster`
in a `useState` initialiser there: the initial value is applied once, the guard's "Lista no
encontrada" early return happens after the hooks have run, and when the roster finally arrives the
draft is stuck at its empty starting value. `RosterEditPage`'s name/limit inputs keep their draft
as `string | null` (null = not being edited, render the live roster value) for exactly this reason
— they shipped blank on any connection slow enough to lose that race. `AccountMenu`
(`src/shared/components/AccountMenu`) in the header is a login link when logged out, or a
profile dropdown (avatar initial + username, click to reveal a "Cerrar Sesión" button) when
logged in — same open/close-on-outside-click pattern as `ThemePicker`, which it sits next to
in `AppShell`'s header. Session tokens (`server/src/auth.js`) last 1 year, meant to persist
per device until an explicit logout rather than silently expiring.

Implemented: create/edit/list rosters with points limits, detachment selection (with Detachment Points cost), enhancements, wargear-option legality enforcement and per-weapon surcharges, multi-tier unit costs, leader attachment, allies for Imperium factions, and import/export in Munitorum text format (plus BattleScribe/Listhammer and newrecruit.eu import) plus QR (scan or photo upload).

### Tabletop Simulator export (Yellowscribe)

The "Código yellowscribe" button in the QR export modal (`YellowscribeCode`) turns the list into a code the
Yellowscribe mod loads (it expires in about 10 minutes). Nothing is sent until it is pressed. The format is
**undocumented**: it mirrors their parser and what the Lua mod reads (github.com/ThePants999/Yellowscribe), and
their service accepts anything and answers with a code, so a wrong body only fails on the table.
`core/utils/yellowscribe.ts` builds it; `distributeLoadout` hands out weapons model by model, since the app only
stores totals. The server rebuilds the body from a whitelist (`server/src/lib/yellowscribeArmy.js`) because it
needs its own copy of the cleaning: **every string ends up inside Lua on the table** (lists arrive by QR), so
`$`, `[`, `]` are removed character by character; keep both copies in step. The mod finds "Damaged: N-M" inside
the `Core` ability when there is one, and matches a model to its stat line by exact name. Old copies of the mod on
players' tables don't know `edition: "11e"`: they write each weapon on the figure as `range` + `type`, so, like New
Recruit, `type` carries `A:x WS:y` (they also crash without it) and a melee `range` is lowercase `melee`; table weapon
bars (e.g. LCT's `statHelper`) read those lines. Their data card has no 11e weapon table either; New Recruit patches it
with Lua injected into `factionKeywords`, which we deliberately don't do. Detachment rules and
stratagems are not sent. The one detachment effect that is: `DetachmentAbility.weaponGrants` (weapon abilities
given **at all times**, e.g. Starshatter Arsenal's [ASSAULT] on Vehicle/Mounted ranged weapons) is printed on those weapons.
Conditional grants (on disembarking, by battle round, by choice) don't go there.
`Datasheet.tabletopNameWithWeapon` names a unit's figures "<name> w/ <melee weapon>" (stat line in `profileID`, as New
Recruit does), for army-spawning mods that pick the model by name; only Canoptek Wraiths have it.
`scripts/yellowscribe/mod.test.mjs` runs the mod's Lua (copied in `mod/`, CC0; the current version and a 2025 one still
on players' tables) through `mod-lua.mjs` (fengari, TTS stubbed): every figure and data card of every datasheet. It
proves what the mod does with the data, not how TTS draws it, and the server's stored script is not fetched. Refresh
the copies from their repo when the mod changes.

### Unit images (portraits)

Not in git, on purpose (they're not ours to publish). The backend serves a directory at `/img/units/<datasheet-id>.webp`
(`server/src/routes/unitImages.js`; `UNIT_IMAGES_DIR`, a Railway volume in production, `server/data/unit-images` locally,
gitignored) and a token-gated `PUT /api/unit-images/:id` (`UNIT_IMAGES_UPLOAD_TOKEN`; unset = 404). **Reading needs a login**:
an `<img>` can't send a bearer header, so the app calls `GET /api/unit-images/token` (session-authenticated) for a 12h token
scoped `img` and puts it in the URL as `?t=` (`requireImageToken`; a session token or a missing one is a 401, so the 1-year
session never ends up in a URL). Logged-out visitors (e.g. the public catalog) see no portraits. `scripts/import-unit-images.mjs`
(`npm run import-unit-images -- <folder> [--out=dir | --upload=URL --token=T] [--dry]`, needs the `sharp` devDependency) matches
file names to datasheet ids/names, converts to 240x320 webp and writes or uploads them; a name shared by several factions is applied
to all of them unless the file sits in a `<faction-id>/` subfolder. It also reads the Warhammer Community folder layout: `<Unit> - miniatura.png`
is the one used, `- banner` files are skipped, and a `Codex - <Faction>` / `Codex Supplement - <Chapter>` folder restricts the match to that
faction (Combat Patrol, Legends and Imperial Armour files mostly end up unmatched, since those units have no datasheet here).
**Each faction can also draw pictures from other factions' folders** via `imageSources` on that faction's entry in `public/data/catalog/factions.json` (list of
faction ids, priority order; typed on `Faction`, used only by the script — `listFactions` in `gameDataIndex.js` strips it from the chat tool's output): Genestealer Cults → Astra Militarum + Tyranids, Imperial Knights → Adeptus Mechanicus, Chaos Daemons/Chaos Knights →
Chaos Space Marines, Drukhari → Aeldari, the five SM chapters → Space Marines, and so on. It is a second pass that only fills datasheets with no
picture from their own faction's folder, matching the datasheet *name* against the file's unit name, and the run ends by listing what is still
uncovered (those show the generic portrait). Add `imageSources` to a faction whenever it fields allied copies of another book's units. The frontend's `UnitImage` (`src/shared/components/UnitImage`)
renders it in `RosterEntryRow`, `AddUnitModal`, the `DatasheetDetailPage` header and each row of `FactionDatasheetsPage`, and when the file is missing (the volume fills gradually)
falls back to a generic portrait, `/img/units/anonymous.webp` (made by the import script from `anonimus.png` at the top of the source folder, white margin
trimmed), rendering **nothing** only if that is missing too. Workbox caches `/img/units/*` `CacheFirst` (`matchOptions.ignoreSearch`, because `?t=` rotates; offline, a failed token fetch makes the `<img>` try the bare URL, which the cache answers); Vite's dev proxy forwards it to the backend. The base
URL follows `VITE_API_BASE_URL`, like the API. Not yet shown in Mathhammer's unit panel or the roster list cards.

### Theme system

29 faction themes defined in `src/themes/themes.ts` (the 24 factions plus the five Space Marines chapter factions). Each theme is a set of CSS custom property values. `useTheme` (in `src/shared/hooks/useTheme.ts`) writes them to `data-theme` on `<html>`, which activates overrides defined in `src/index.css` under `[data-theme="<id>"]` blocks. Colors referenced in Tailwind classes (`bg-crimson`, `text-parchment-dim`, etc.) are CSS variables defined in `@theme` in `index.css` — they update automatically when the theme changes. Persisted to localStorage via `ThemePicker`.

### PWA (installable app)

The frontend is an installable Progressive Web App via `vite-plugin-pwa` (config in
`vite.config.ts`, `mode: 'generateSW'` — Workbox-generated service worker, not a hand-written
one). `registerSW()` (from the `virtual:pwa-register` module the plugin provides — typed via
`vite-plugin-pwa/client` in `tsconfig.app.json`'s `types`) is called once in `main.tsx` with
`{ immediate: true }`; it's a no-op in `npm run dev` (the plugin only emits a service worker for
production builds), so `npm run build && npm run preview` is the only way to actually exercise
install/offline behavior locally.

- Manifest (`manifest.webmanifest`, generated at build time from the `manifest` option in
  `vite.config.ts`) — name/short_name/colors/icons. `theme_color`/`background_color` are
  `#080808` (`--color-surface`), matching the app's dark shell regardless of the active faction
  theme.
- Icons live under `public/icons/` (192/512/maskable-512 PNGs + a 180px `apple-touch-icon.png`),
  generated from `public/favicon.svg` centered on a `#080808` square. They're not wired to any
  npm script — regenerate by re-running the puppeteer-based rasterization script used to create
  them (render the SVG in a sized `<body>` via `page.setContent` + `page.screenshot`; `puppeteer`
  is already a devDependency) if `favicon.svg` ever changes.
- Runtime caching (`workbox.runtimeCaching` in `vite.config.ts`): `/data/*` (the faction/catalog/
  mission JSON under `public/data`, ~15MB total) is `StaleWhileRevalidate` — served from cache
  instantly (and offline) once visited, refreshed in the background on every fetch, *not*
  eagerly precached on install (that data is excluded from `globPatterns`, which only precaches
  the built JS/CSS/HTML/icons — precaching the full 15MB would make the first install slow).
  `/api/*` (auth, rosters, chat) is `NetworkOnly` — those responses are per-user/dynamic and must
  never be served stale or offline.
- `registerType: 'autoUpdate'` means a new deployed build's service worker activates and reloads
  the page automatically on the next visit, without a manual "update available" prompt — there's
  no in-app update-toast UI.

### Routing

Routes defined in `src/core/constants/routes.ts` with helper functions (`factionPath`, `datasheetPath`, `mathhammerAttackerPath`, etc.). Router tree configured in `src/App.tsx` (nested under `AppShell`, data-provided by `GameDataProvider`).

```
/                                          → redirect to /catalog
/catalog                                   → CatalogPage (faction grid)
/catalog/factions/:factionId               → FactionPage
/catalog/factions/:factionId/datasheets    → FactionDatasheetsPage
/catalog/factions/:factionId/detachments   → FactionDetachmentsPage
/catalog/factions/:factionId/army-rules    → FactionArmyRulesPage
/catalog/datasheets/:datasheetId           → DatasheetDetailPage (full GW-style sheet)
/catalog/detachments/:detachmentId         → DetachmentDetailPage

/core-rules                                → CoreRulesPage (rules glossary)
/core-rules/phases                         → PhasesListPage
/core-rules/phases/:phaseId                → PhaseDetailPage

/missions/primary                          → MissionsPrimaryListPage
/missions/primary/:cardId                  → MissionPrimaryDetailPage
/missions/secondary                        → MissionsSecondaryListPage
/missions/secondary/:cardId                → MissionSecondaryDetailPage
/missions/matcher                          → MissionMatcherPage (pick two players' primary mission decks)

/roster                                    → RosterListPage   (behind RequireAuth)
/roster/new                                → RosterNewPage    (behind RequireAuth)
/roster/:rosterId                          → RosterEditPage   (behind RequireAuth)

/mathhammer                                → MathhammerPage (?faction=&datasheet=&detachments=&character=&roster=)
/simulate                                  → MathhammerPage in `simulator` mode (dice throw)

/login                                     → LoginPage (login + register, toggled in one form; ?next= to return after auth)
/forgot-password                           → ForgotPasswordPage (reset password by username, logs in on success)
```

**Back navigation in the catalog**: the datasheet/detachment lists link to detail pages with
router `state` (`CatalogBackState` in `routes.ts`: the list's `listFactionId`, plus `fromList`).
The detail page's back button ("← <Facción> · Datasheets/Destacamentos") pops history when it
came straight from the list (so filters survive — `FactionDatasheetsPage` keeps its role/search
filters in `?role=&q=` for this), otherwise pushes that faction's list; a chapter list opening
an inherited Space Marines entry goes back to the chapter list, not the parent's.

`RosterList`/`RosterEntry` types are in `src/types/index.ts`. Roster CRUD (`createRoster`, `deleteRoster`, `renameRoster`, `setPointsLimit`, `setDetachments`, `addEntry`, ...) lives in `rosterSlice.ts`; totals are recomputed on every entry mutation. The legacy single-`detachmentId` → `detachmentIds[]` shape migration now lives in `authThunks.ts`'s legacy-import path (see above) since that's the only place old shapes can still surface from.

Everything else (catalog, core rules, missions, mathhammer) is local component state / derived from `GameDataContext` — there's no global store for it.

### Army builder (`/roster`, requires login)

- **Editar / Batalla** (`RosterList.battleReady`, switch in the sticky bar; fixed colours
  `mode-edit`/`mode-battle` because faction themes repaint the golds). Battle view removes every
  control that changes the list (add, duplicate, remove, option editor, size/attach/Warlord/
  enhancement pickers, detachment change, name and limit editing) and the composition/loadout box,
  and shows only carried weapons plus an "Equipo:" line for gear with no weapon profile. Edit view
  keeps every profile, the uncarried ones dimmed but readable. Not carried by text export or QR.
- **Attached units** are drawn as one block, characters above the unit they join, filed under
  Personajes with "(líder)"/"(apoyo)" after the name (`buildRosterBlocks`, setting
  `nestAttachedUnits`). `duplicateEntry` copies the loadout but never Enhancement, Warlord or
  attachment; removing a unit asks first (setting `confirmRemoveUnit`).
- **List warnings** (`rosterWarnings`, `core/utils/rosterWarnings.ts`): an amber box above the units, in both
  views, with advisory messages (no Warlord; a `Support` unit not attached to any unit) plus the Deathwatch ally
  problems. Nothing is blocked. Add new checks in that function.
- `resolveCarriedLoadout` (`core/utils/rosterView.ts`) is what the screen shows as carried: it adds
  paid weapons no option rule grants, which `resolveWeaponQuantities` leaves out.
- The Kasrkin Sergeant's `power weapon` option **has a profile** (A3, 4+, S4, AP-2, D1; added 2026-12-13 per
  Wahapedia 11th ed, at the user's instruction). An earlier note here said the Faction Pack errata deletes it and
  that it must stay missing; that was never checked against the errata PDF and Wahapedia still lists it, so don't
  remove it on the strength of that old claim.
- **A weapon-option choice with no matching profile does nothing when picked** (Rogal Dorn / Leman Russ Commander's
  meltagun and plasma cannon, Chaos Lord's chainsword were all missing this way, 2026-12-13). The app matches names
  trimmed, lowercased and without a "– standard" suffix (`weaponBaseName`), tolerating a plural; a trailing space in
  a profile name is harmless. When one is missing, copy the profile from a sibling datasheet and check it against
  Wahapedia (`wahapedia.ru/wh40k11ed/factions/<faction>/<Datasheet-Name>`, plain HTML, readable with `curl`).
- `RosterListPage` / `RosterNewPage` / `RosterEditPage` — list, create, and edit rosters.
  **`RosterCard` actions are a "⋯" menu (2026-12-11):** one 44px kebab button per card opens a `role="menu"` with
  Exportar (QR) / Duplicar / Eliminar (closes on outside tap, Escape, or choosing an item). The menu is a sibling of the
  card's `NavLink`, never a child (a button inside an `<a>` is invalid HTML). `duplicateRoster` (`rosterSlice.ts`) copies a
  whole list under a new id (name + " (copia)", fresh entry ids, `attachedToEntryId` remapped, Warlord/enhancements kept —
  unlike `duplicateEntry`, which leaves those on the original) and sits right after the original; it is in the sync
  middleware's `IMMEDIATE_SYNC_ACTIONS` and its payload carries the NEW roster id as `id`, which is what the middleware reads.
  **Fonts:** `index.css` names Orbitron/Share Tech Mono but nothing loads them, so the app renders the system `sans-serif`/
  `monospace`; mockups must use those fallbacks, not the real web fonts, or they won't match the app.
- `AddUnitModal`, `WeaponSelector`, `WeaponOptionsEditor`, `CostVariantPicker`, `DetachmentSelectModal`, `RosterEntryRow`, `RosterCard` — the editing UI: adding units, picking wargear loadouts/options, resolving cost variants (e.g. per-model-count pricing), selecting detachments, and rendering each entry.
- **Adding units is a modal (`AddUnitModal`), not an inline panel.** It used to be an always-mounted
  `AddUnitPanel` block at the bottom of `RosterEditPage`, with a *second* copy of itself inside a
  separate "Aliados" accordion; both are gone. The modal is full-screen on mobile and a centered
  `max-w-3xl` panel from `sm:` up, opened from the primary button in the sticky points bar (and
  from the empty-state CTA). It carries the live points budget in its own header — the page's
  sticky bar is behind the backdrop while it's open, so "quedan N pts" has to be repeated there or
  the player is picking blind. It stays open after each add (the per-datasheet `×N` badge is the
  confirmation) since adding several units in a row is the normal case. Its open state is a
  history entry (router `state.addUnit`), not a `useState`, so the browser/phone back gesture
  closes it back to the roster instead of leaving the page. Each datasheet row has the same ▸/▾
  dropdown as `RosterEntryRow` (one open at a time, read-only: composition/loadout, stats, weapons at the
  minimum model count, abilities, link to the Ficha). Allies are a source
  switcher inside it, not a separate component — see the Imperial Agents bullet below.
- Both `AddUnitModal` (the unit picker) and `RosterEditPage`'s own entry list group datasheets into the same 4 GW-app-style display buckets — Personajes / Battleline / Transporte Dedicado / Otros — via `groupByRoleCategory`/`roleCategoryLabel` in `src/core/utils/roster.ts`, which bucket every raw `Datasheet.role` string (there are many more of these across factions than 4 - Fire Support, Transport, Fortifications, "Other Datasheets", etc. - see `ROLE_PRIORITY`) onto `ROLE_CATEGORY_LABELS`'s 4 labels, same priority order as `compareByRolePriority`/`rolePriority`. `AddUnitModal`'s filter tabs are these 4 categories (plus "Todos"), not one tab per raw role.
  **Known data gap:** `ROLE_PRIORITY` keys the transport bucket on the role string
  `'Dedicated Transports'` (37 datasheets across most factions), but `space-marines.json` came out
  of its PDF migration using `'Transport'` (8 datasheets — Rhino, Impulsor, …), which falls through
  to the default and lands them in "Otros", so "Transporte Dedicado" never renders for Space
  Marines. Not fixed here because `maxCopiesAllowed` doubles the duplicate-datasheet cap for
  Battleline/Dedicated Transports — renaming the role changes roster legality, not just grouping.
- Points math (`resolveCostsForUnitIndex`, `sumDetachmentPoints`, model-count resolution, rule selection caps) lives in `src/core/utils/roster.ts`; weapon-option/loadout parsing is in `src/core/utils/weaponOptions.ts`.
  **Mixed-role units and `defaultWeaponGroups`:** a unit whose sub-roles carry different base
  wargear (e.g. Dark Angels' Deathwing Knights: 1 Knight Master with a great weapon, 4 Deathwing
  Knights with a mace) can't have every `defaultWeaponNames` entry multiplied by the unit's whole
  `modelCount` — that gives every weapon the full squad size (x5) regardless of who actually
  carries it, confirmed wrong against the official app (1/4, not 5/5). The fix is **not** a
  runtime parser of the datasheet's free-text `loadout` field — an early version of this fix did
  read `loadout` prose live in `resolveWeaponQuantities` on every render (regex-matching "is
  equipped with", guessing at pluralization, etc.), and it was exactly as fragile as that sounds:
  a single-`<br>` vs double-`<br>` separator alone silently broke it for several factions. That
  approach was reverted. Instead, `Datasheet.defaultWeaponGroups` (`DefaultWeaponGroup[]`, in
  `types/index.ts`) is a **hand-authored, static** field — a flat list of `{ role?, fixedCount?,
  weapons }` groups (one per distinct loadout clause: a `role` scales with the roster entry's
  `modelCount` for a variable-size unit via `resolveRoleCounts`, `fixedCount` is an absolute
  number for named individuals within a fixed-size unit) — and `resolveWeaponQuantities`
  (`roster.ts`) just sums `weapon.count × group's resolved model count` across whichever groups
  exist, with **no text parsing at request time at all**. A uniform-loadout datasheet (every
  model carries the same gear — the overwhelming majority) has an empty `defaultWeaponGroups` and
  keeps the original flat `defaultWeaponNames × modelCount` multiplier.
  `scripts/fix-mixed-role-default-weapons.mjs` is the one-off migration that *authored* this data:
  it still reads each datasheet's `loadout` text, but only once, offline, to populate the JSON —
  never as a live runtime dependency — and it refuses to write a partial result (if it can't
  confidently account for every `defaultWeaponNames` entry, it leaves the datasheet untouched and
  lists it for manual review, since a partial write would silently drop an unresolved weapon from
  the roster's weapon table entirely, worse than the old whole-unit-multiplier fallback). Of the
  124 faction-wide datasheets with more than one "is equipped with"/"are equipped with" clause in
  their `loadout` (the candidate population for this bug shape), the script auto-resolved 112 and
  6 more were hand-authored directly (`Saint Celestine`, `Hastarii Fusiliers`, `Ravenwing Command
  Squad`, `Voidsmen-at-arms`, `Imperial Navy Breachers`, `Squighog Boyz` — each too irregular for
  the script's rules: a typo'd role name, an "every other model" whole-unit-relative subject, an
  Ork "z"-plural, etc.). **Two remain a known, documented gap**: Deathwatch's `Decimus Kill Team`
  and Imperial Agents' `Aquila Kill Team` (identical content) use a genuine "for every 5 models in
  the unit, 1 Deathwatch Veteran is equipped with..." *scaling* clause that neither `role` nor
  `fixedCount` can represent — extending the schema with a third, scaling group kind is the right
  follow-up if this ever actually matters at the table. Along the way this also fixed two
  unrelated latent bugs in `parseUnitSlots`/`matchRole` (`weaponOptions.ts`) that the script's
  development surfaced: a range like `"0‑4 Kill Team Intercessors..."` using a non-breaking hyphen
  (U+2011) instead of a plain `-` silently produced no slot at all (fixed in the shared production
  parser too, not just the script — it affected `WeaponOptionsEditor`'s role-based option counts
  for four Deathwatch Kill Team datasheets independently of this issue); and irregular English
  plurals in role names (`"Guardsman"`/`"Guardsmen"`, `"Wolf"`/`"Wolves"`, `"Nob"`/`"Nobz"`)
  weren't recognized by the existing singular/plural matching (kept as a script-only improvement,
  since it was purely in service of one-time data authoring, not a runtime need).
  End-to-end verified against the real app for Deathwing Knights only (screenshot-confirmed 1/4);
  the rest were verified by re-deriving each datasheet's correct per-weapon count independently
  and diffing against both the old and new computed values, plus spot-checking a handful of the
  generated JSON directly (Tankbustas, Company Heroes, Cadian Command Squad, Boyz) — not
  individually screenshotted in the app.
  **Paid wargear that a weapon-option rule grants is priced from that rule's pick, not from a second control
  (2026-11-26).** 59 of the 66 `wargearCosts` items (Skorpius' `per Ferrumite cannon`, Terminators' Cyclone, Defilers'
  Hades lascannon...) name a weapon that a swap/add rule in `options` also hands out; they used to render twice
  (a "+Npts · Equipado" box *and* the swap box) and were independent, so the loadout and the price could disagree.
  `wargearRuleCoverage` (`roster.ts`) matches the cost's weapon name against every rule choice: if covered,
  `resolveEntryWargearSurcharge(entry, datasheet, wargearCosts)` counts `selection × choiceQty` from
  `weaponOptionSelections` and ignores `wargearSelections[name]`; `WeaponOptionsEditor` hides that item's own box and
  shows "(+Npts)" beside the choice; import (`resolveImportedRoster`) no longer writes `wargearSelections` for it. Items no
  rule grants (Chapter Ancient's banner, Banner of Macragge, and 5 whose option text doesn't parse into a rule: Shield-Captain's
  shield, Ravager dark lance, Ridgerunners mining laser, Meganobz Killsaw, Crisis flamer) keep the standalone box and `wargearSelections`.
  **Weapon option ids (2026-12-11).** `RosterEntry.weaponOptionSelections` (also the QR payload's `w`) is keyed by
  `WeaponOptionRule.id` = `wo-<hash of the option line's text>` (markup, case and punctuation ignored; `-2`, `-3`
  for a repeated line), unique within a datasheet. So inserting, removing or reordering options never moves a pick;
  **rewording an option's text drops the saved picks for it** (the unit falls back to its base weapon), and so
  does changing how the hash is computed (that one for every list). Before this the ids were `wor-N`, a counter
  across all faction files, so adding an option anywhere shifted every later one. `core/utils/weaponIdMigration.ts`
  renames them using the frozen table `core/constants/legacyWeaponOptionIds.ts` (numbering of the data at
  `4bc5f5b`, written by `scripts/weapon-option-ids/freeze-legacy.mjs`, lazy-loaded; **never regenerate it after a
  data change**), applied to server and legacy-localStorage lists on login (`authThunks.ts`) and to scanned QR codes
  (`RosterListPage`). Text import matches weapons by name and needs nothing. Out-of-range numbers are left in place.
  **Known damage, not repaired:** the numbering shifted on 2026-09-01, 09-17, 09-20, 09-23 and 10-01; picks made
  before the last shift (late 10-01) are mostly lost or land on another option of the same datasheet, in every
  faction but Adepta Sororitas (and Custodes picks made after 10-01 11:36). The old numberings can be rebuilt from
  git history if recovering them is ever wanted.
  **A weapon whose real name contains " and " or "," stays one weapon in `parseWeaponOptionRules` (2026-11-28).**
  The option text is split into bundles on commas/" and ", so "transonic razor and chordclaw" used to become two
  weapons (`transonic razor`, `chordclaw`) that match no profile: the swap never removed the base weapon (Sicarian
  Ruststalkers showed ×5 razor-and-chordclaw *and* ×5 blades) and the Princeps' "transonic blades and chordclaw" was
  counted as blades + a stray chordclaw. `parseWeaponOptionRules(options, slots, weaponNames)` now takes the datasheet's
  own weapon names (`useGameData.ts` passes them) and keeps any such name whole. 12 rules in 9 datasheets changed
  (Ruststalkers, Acolyte Hybrids, Hive/Winged Hive Tyrant, Tyrant Guard, Intercessor Squad, Kroot War Shaper, Jakhals);
  every new combined name is a real profile. Any other caller of the parser must pass the names too.
  **Unit sizes (2026-12-10).** `modelCountMin`/`modelCountMax` are the smallest and largest size in the
  datasheet's `pointsCosts` (17 datasheets held sums of every number in `unitComposition`, e.g. a 10-model
  Kill Team stored as 34). A composition listed at two sizes ("… **OR** …", Cadians, Jakhals, Decimus, Wolf
  Scouts) is merged by `parseUnitSlots` into one slot per role, **by position** (names differ in number), with
  `firstMax` = the max in the first size; `squadBossRole` uses it so a Sergeant that becomes two is still
  the boss. Mathhammer still gives every default weapon the whole unit's minimum size.
  **"You cannot select the same weapon more than twice per unit" (2026-12-10).** That footnote (a separate `*` option on
  15 datasheets: Kasrkin, Cadian, Krieg, Tempestus Scions/Command Squad, Catachan Command Squad, Corsair Skyreavers, Raptors, and
  the Genestealer Cults/Drukhari/Chaos copies) used to be inert text, so one `exclusive` rule could hand all its slots to a single
  weapon (4 meltaguns on a Kasrkin squad). `parseWeaponOptionRules` now reads it into `WeaponOptionRule.maxPerChoice` (+ `maxPerChoiceFrom`
  for "...unless it contains 20 models, in which case twice") and applies it to every rule whose head carries a lone `*` (`**` is the
  unrelated "a model can only take one of these options"), or whose own text says "(you cannot select the same option more than
  once)". `ruleChoiceMax` (needs the model count) caps each choice's stepper with `ruleChoiceLimit`; the rule's total cap is unchanged.
  The footnote no longer shows under "revisar manualmente" (`isChoiceLimitFootnote`). Import does not enforce it (the GW app's lists already do).
  **"can be equipped with 1 additional X" (2026-12-10).** `splitBundleWith` (`weaponOptions.ts`) now drops a leading "additional": the choice
  used to be named `additional cognis heavy stubber`, matched no weapon profile, and picking it changed neither the loadout nor the count
  (Onager Dunecrawler; same wording on 4 more datasheets in Aeldari, Death Guard, Orks and Grey Knights).
  **Alternatives written inline are separate choices (2026-12-11).** Without a `<ul>`, GW writes them as
  "1 A or 1 B", "1 A, 1 B or 1 C", "A and B, or C and D" or "one of the following: 1 A; 1 B"; `inlineAlternatives`
  (`weaponOptions.ts`) splits those ("1 A and 1 B", or a comma list with no "or", stays one bundle taken together).
  Before this they became one weapon with a name no profile has, so picking it changed nothing. The parser also
  drops bracketed asides ("(that model’s boltgun cannot be replaced)"), a leading "one", and the few wording slips
  in `WORDING_SLIPS` — **fix such a slip there, not in the JSON**, so the option’s text stays as it is. Rules keep
  their count and order and no choice changed position; a saved pick on a rule that gained choices no longer
  matches its length and falls back to the default loadout. `npm run wo-test` covers this.
  **Not handled:** "replace its A **or** B with…" (`fromWeapons` is read as one unmatched name, so the new weapon
  is added and nothing removed: Havocs, Corsair Voidreavers, Hearthkyn, Hernkyn Yaegirs, Cthonian Beserks, Einhyr
  Hesyr, Canoptek Macrocytes, Wulfen Dreadnought), and "Nobs" not matching the `Nobz` role (Boyz’ three Nob
  options stay unparsed).
  **Squads with a boss model are shown split into "Jefe" and "Normales" (2026-11-28).** `squadBossRole(unitSlots)`
  (`roster.ts`) returns the one single-model slot (min=max=1) of a unit that also has larger slots — Princeps, Sister
  Superior, Ranger Alpha, Knight Master (233 datasheets). Units with none (lone characters, uniform squads) or with
  several named singles (Sanctifiers, Voidsmen, Decimus Kill Team) are not split. `resolveSquadWeaponSplit(datasheet,
  entry)` gives the loadout per group; the two maps always add up to `resolveWeaponQuantities` (checked on every
  boss datasheet, min/max size, with no/first/last picks). Attribution: default weapons by `defaultWeaponGroups[].role`
  (a roleless group counts for the boss only when no group names it — Saint Celestine), or `defaultWeaponNames` for every model;
  a rule that names a role goes to it, a rule that names none ("every model", "for every 5 models", "1 model in this
  unit") goes to the normal models unless they don't carry the weapon being swapped. `WeaponSelector` (`split` prop)
  renders one table per group listing every profile, dimmed (no "xN") when that group does not carry it; `WeaponOptionsEditor` groups options as Jefe / Normales /
  "Todo el escuadrón" (rules with no role + standalone wargear) and shows each group's own base count. Mathhammer's unit
  panel and the datasheet page are not split.
  Points are never cached on a `RosterEntry`/`RosterList` (no `pointsCost`, `wargearSurcharge`, or `totalPoints` fields) — `RosterEntry` only stores the player's choices (`modelCount`, `wargearSelections`, `weaponOptionSelections`, `enhancementId`). Every points figure is resolved fresh from the current `pointsCostMap`/`wargearCostMap`/`enhancements` at read time via `resolveEntryBaseCost` / `resolveEntryWargearSurcharge` / `resolveEntryEnhancementCost` / `resolveEntryPoints` (base + wargear, what the roster editor shows per unit) / `resolveEntryTotalPoints` (+ enhancement, for export text) / `resolveRosterTotalPoints` (whole-roster grand total) — all in `src/core/utils/roster.ts`. This means a correction to a datasheet's points in the JSON data is reflected on every saved roster immediately, with nothing to re-save; it also shrinks what's persisted (backend `PUT /api/rosters/:id`, QR payload).
- Imperial Agents datasheets (`public/data/factions/imperial-agents.json`) are the only ones that get taken as an ally into a foreign faction's roster (the "Agentes del Imperio" source tab inside `AddUnitModal`; `ALLY_FACTION_ID` and `canTakeImperialAgents` both live in `src/core/constants/allies.ts` — the id must match the faction JSON's own `id`, not GW's in-game "AoI" shorthand, which isn't a real `factionId` anywhere in the data), and *some* of them (not all — check the MFM per the rule above rather than assuming) are priced differently for that than for a native Agents of the Imperium army — GW's own "Assigned Agent" vs "AGENTS OF THE IMPERIUM Detachment" distinction, which isn't always a price *increase* (Exaction Squad's ally price is lower). This is encoded as a `"(Assigned Agent)"`/`"(...Detachment)"` annotation on the relevant `pointsCosts` entries — a separate trailing `(...)` group from the `"(2nd+ unit)"`/`"(1st to 3rd units)"` surcharge-tier suffix on the one datasheet needing both (Sisters of Battle Immolator: `"1 model (1st to 3rd units) (Assigned Agent)"`) — `parseTierRange` checks every parenthetical group in a description rather than assuming the tier is the only or last one, and `isAssignedAgentCost` matches the annotation anywhere in the string for the same reason. `resolveCostsForFactionContext` in `roster.ts` picks the right context by comparing the entry's datasheet `factionId` against the roster's own `factionId`, and every points-resolution call site (`resolveRosterTotalPoints`, `rosterExport.ts`'s export/import, `RosterEditPage`, `AddUnitModal`) filters through it before `resolveCostsForUnitIndex`. Skipping this filter at a new call site doesn't error — it just silently grabs whichever tier happens to sort first, so a roster's total quietly comes out wrong by the price gap (seen for real: an imported list with allied Inquisitorial Agents undercounting by exactly the Detachment/Assigned-Agent gap).
  **Which factions may take them** is `canTakeImperialAgents` in `src/core/constants/allies.ts`, a
  hand-keyed set of the 13 Imperium faction slugs. It must stay keyed on the slug ids from
  `catalog/factions.json`: this predicate previously read `THEMES.find(t => t.faction ===
  roster.factionId)?.group === 'imperium'`, but `Theme.faction` holds GW short codes (`'SM'`,
  `'AoI'`) and exists only as a display label for `ThemePicker`, so the lookup never matched, the
  flag was permanently `false`, and the allied-Agents picker had never rendered for any faction at
  all. Same trap `factionColors.ts` already warns about — never match a `factionId` against
  anything in `themes.ts`.
- **Deathwatch allies** (`deathwatch-support` detachment). A Space Marines or chapter roster (not Deathwatch,
  which fields them natively) gets a "Deathwatch" source tab in `AddUnitModal` **only while that detachment is
  selected**, next to "Agentes del Imperio" (the modal takes a list of `AllySource`s, each with an optional
  points `budget`). Predicates and constants are in `core/constants/allies.ts`; points and validation in
  `core/utils/deathwatchAllies.ts`. Rules: every Deathwatch *datasheet* counts towards 500 pts with wargear and
  enhancement (a Marine character attached to a Kill Team does not); the modal blocks an add that would exceed
  it, and later excess (enhancement, size, wargear) shows a warning on the page; no allied Deathwatch model can
  be Warlord (`resolveWarlord` takes the roster's faction); a Kill Team, or a unit attached to one, only gets
  Deathwatch Support enhancements, and attaching drops any other. Removing the detachment keeps the units and
  warns. Mathhammer has no Deathwatch allies. Daemons have no such mechanism: each Chaos faction file carries
  its own copies.
  **`inferChapterFaction` (`authThunks.ts`) must not reassign these lists to Deathwatch**: it ignores the
  Deathwatch signals for any roster updated on or after 2026-12-10.
- Export to the GW-app plain-text format (`sectionHeader`, `battleSizeLabel`, `entryBody`, etc.) is in `src/core/utils/rosterExport.ts`: lowercase `points`, disposition line after the detachment, no Total/Limit footer, and every unit lists its full resolved loadout (`resolveWeaponQuantities`; squads nest weapons under each model role via `unitSlots`/`defaultWeaponGroups`). Text import (`RosterListPage`'s "Importar Lista" box) goes through `parseRosterText`, which dispatches by format: `parseMunitorumRosterText` (same file) handles the GW-app export plus its close cousins (Listhammer, BattleScribe, and their Spanish translations — all share one line grammar, distinguished by regex variants); `parseNewRecruitText` (`src/core/utils/parseNewRecruit.ts`, picked via `isNewRecruitText`) handles newrecruit.eu's export, a genuinely different line grammar (a "+"-bordered ALL-CAPS metadata banner, inline `: weapon, weapon` tails instead of separate weapon-bullet lines) kept in its own module for that reason. Both parsers funnel into the same `ParsedRosterText`/`ParsedUnit` shape, so `resolveImportedRoster` (datasheet/detachment/enhancement matching, wargear/weapon-option resolution, leader attachment) is format-agnostic and lives once in `rosterExport.ts`. Adding another source format means adding another `parseXText` producing that same shape, not touching `resolveImportedRoster`. The GW app joins several detachments as "A, B and C", so the detachment line is split on commas as well as "+"/"and"/"y". A bullet naming a priced wargear item (Banner of Macragge) is treated as wargear, never counted as a model. Imported points are ignored: totals are always recomputed from the data.
- QR import/export (`RosterQrExportModal`, `RosterQrScanModal`) round-trips a compact roster payload through `lz-string` compression + `qrcode.react` (render) / `qr-scanner` (scan) in `src/core/utils/rosterQrCode.ts`. There's also a BCP-list text importer (`src/features/mathhammer/utils/parseBcpList.ts`) that parses copy-pasted army lists.
- Enhancement-to-unit attachment rules are in `src/core/constants/enhancementAttachments.ts`.
- **Detachment rules, army rules and stratagems live in one "Consulta de reglas" block at the bottom of
  `RosterEditPage`, not on each unit card.** `RulesReference` (`src/shared/components/RulesReference`) is a plain
  "Consulta de reglas" heading (no outer accordion to open first) followed by three collapsible sections (Reglas de
  Destacamento, Reglas de Ejército, Estratagemas); inside each one everything is listed in full, no further folds: detachment rules and stratagems under
  each selected detachment's name, army rules (`forFactionFromMap`) sectioned by the data's own `Ability.group`
  through `groupArmyRules` (`src/core/utils/armyRules.ts`, also used by `FactionArmyRulesPage`). So grouping is a
  data decision, not a code exception: Custodes' Martial Ka'tah and its six stances share `group: "Ka'tah"`, while
  rules that would be a group of one (Aegis of the Emperor, Daughters of the Abyss) carry no `group`, otherwise
  they print a redundant heading. `RosterEntryRow`/`AbilityList` no longer take `detachmentAbilities`, drop
  `Faction`-type abilities, and no longer link to the detachment/army-rule pages; a unit card keeps only its own
  and "Habilidades Comunes" abilities.
- **Enhancements vs. Upgrades: `Enhancement.upgrade`.** GW's "Upgrade" enhancements go on non-character
  units; every other enhancement is for characters. The data carries that as `upgrade: true` on the enhancement
  (76 entries). **Source of truth: the MFM tags upgrades with `(Upgrade)` next to the enhancement's
  name** on each faction page's `DETACHMENTS` section (Custodes' new-codex detachments aren't on the MFM yet, so
  those 6 are the user-confirmed ones). The flag was first inferred from the id suffix / "Upgrade enhancement" /
  "X unit only" text and then swept against all 28 MFM pages (2026-10-03): the inference was exact for Space
  Marines (9/9) and the Orks missed 2, and 13 more were added across Grey Knights, Aeldari, Drukhari, Death
  Guard and Chaos Knights.
  **`mfm-sync` now sets it (2026-12-10).** It used to strip "(Upgrade)" for name-matching and never read it, so every codex
  import left new upgrades unflagged and the app offered them to characters (Designation Force's Long-range Scout / Recon Star;
  11 found across Astra Militarum, Chaos Daemons and Genestealer Cults, all now `upgrade: true`). The sync only *sets* the flag, never
  clears it (the MFM has typos). `canBearUnmappedEnhancement` also matches the clause plural-insensitively ("SCOUT SENTINEL unit only"
  vs the datasheet "Scout Sentinels"). The 8 Aeldari Anhrathe "unit only" enhancements are not MFM Upgrades and stay unflagged. Beware: an MFM name can repeat across editions/detachments (its Augury Uplink is an
  old Solar Spearhead enhancement, not the Might of the Moritoi one) and the MFM has typos ("Upgarde"). Set it
  on any new upgrade you author. `canBearUnmappedEnhancement` (`roster.ts`) is the single rule, used by `RosterEditPage` and
  Mathhammer's `usePanelState`: an enhancement in a datasheet's `enhancementIds` is always offered; otherwise,
  if no datasheet maps it, a non-upgrade goes to CHARACTERs only, and an upgrade goes to whichever unit its "X
  model/unit only" clause names (`A/B`/`A or B` = either, `(excluding Y units)` honoured, every word covered by its keywords/name; "unit only" never goes to a character), or to any non-character if it names none. `RosterEntryRow` shows the "Mejora" picker when the
  unit is a character or has any available. "Character" (`isCharacterDatasheet`) is the CHARACTER keyword *or* role `Characters`, because the Space Marines PDF-migration characters (Kayvaan Shrike, Librarian in Terminator Armour…) lack the keyword. This is what lets Custodes Dreadnoughts take Might of the Moritoi's
  Augury Uplink/Memento Moritoi.
- **Warlord: `RosterEntry.isWarlord` + `resolveWarlord` (`roster.ts`).** Characters get a "Warlord" check in
  `RosterEntryRow`; `setEntryWarlord` keeps one per army. A datasheet whose ability text says "it must be your
  Warlord" (`isMandatoryWarlord`, 10 datasheets) overrides the pick: exactly one such unit in the list is the Warlord
  (check shown locked, "obligatorio", nobody else can be picked); two or more means the player chooses between those
  only. Export writes `• Warlord` under the unit's name line (after `Attached as`); the parser reads it back.
- **Epic Hero characters can never bear an Enhancement.** `RosterEditPage` and Mathhammer's `usePanelState` both
  return no enhancements for a *character* with the `Epic Hero` keyword (`isBarredFromEnhancements` in
  `roster.ts`). A non-character unit that merely carries the keyword (Victrix Honour Guard) can still take an
  Upgrade. It has to be explicit: the "unmapped enhancement => unrestricted" fallback would otherwise offer every
  unmapped enhancement to them (seen with Trajann Valoris, who carries no `enhancementIds`). Attached units do
  not yet share keywords with their leader/support for enhancement eligibility.
- **Attached units: one leader + one support per bodyguard unit** (rule text: `core-rules.json`
  `UA012`/`000008346`/`CO054`). A character's kind comes from
  `attachmentKind` in `roster.ts` (Core `Support` ability → support, anything else — Core `Leader`,
  or an Enhancement-only attachment — → leader; no datasheet carries both). `isAttachmentSlotTaken`
  is the single check: `RosterEditPage` uses it to grey out a target whose slot for that kind is
  already filled ("líder/apoyo ocupado"), and `resolveImportedRoster` uses it so an imported list
  never stacks two leaders (or two supports) on the same unit. `setEntryAttachment` in the slice does
  not re-validate. The "unless otherwise stated" exceptions live in `EXTRA_LEADER_SLOTS` (`roster.ts`) — add any future one there: T'au Kroot Carnivores
  (two non-duplicate leaders at 20 models) and the Astra Militarum Battleline squads + Tempestus Scions (Cadian, Krieg, Catachan; also their 3 Genestealer
  Cults copies): up to two leaders, duplicates allowed, at most one a Command Squad (matched by datasheet name; 2026-12-10, before this only 1 could attach).
  The support cap stays at one.
  The GW app exports a support as `• Attached as: Support (Character)`; export writes the same
  label and the parser reads it (plus Spanish `Apoyo`) as `attachmentRole: 'Support'`. Mathhammer
  still models only one attached character (`?character=`).

### Mathhammer (`/mathhammer`)

Standalone feature folder at `src/features/mathhammer/`. Computes what an attacker unit's weapons do to a defender profile: an **exact distribution** of models destroyed and wounds lost (not a normal approximation), plus a per-weapon table of expected values.

- `utils/mathhammer.ts` `weaponAttack` / `copyOutcome` — the attack sequence of one weapon copy (hit and wound dice, re-rolls, Lethal/Sustained/Devastating); shared by the per-weapon table (`calculateDamage`, **gross** damage: overkill not discarded) and by
- `utils/distribution.ts` `damageDistribution` — walks the defender's state: excess damage of an attack is lost, the wounded model keeps taking damage, Devastating mortals go after the normal damage and reach one model each. Weapons resolve in list order. "Re-roll one Damage roll" is pooled as one per copy of the group.
- A rule of one weapon tied to the target goes in that weapon's `rules.keywordConditions` (applied by itself, no toggle):
  `successfulWoundsCritical` makes every successful Wound roll critical (the Red Terror's Swallow Whole).
- Rules that look optional are decisions taken once per weapon: [LETHAL HITS] rolls to wound instead when Devastating makes that better; a die is never re-rolled twice ; the same weapon ability from two sources does not stack (`max`) — both confirmed by the user, neither is in `core-rules.json`; snap shooting (overwatch) allows no Hit re-rolls.
- **Damage allocation** (`utils/allocation.ts`, `utils/defenderGroups.ts`, core rules 05.02.01/05.03/06.02/24.28):
  whenever the defender has more than one kind of model (model lines, attached character, wargear bearers) the damage
  is walked group by group with each group's own W/Sv/InSv/FNP, saves resolved from the lowest die up, Toughness the
  bodyguards' highest. **Always in the defender's favour**: the best order per weapon and the best single order for the
  whole attack are both computed and the one losing fewest characters, then models, then wounds is shown; the player
  can fix an order. A squad's leader model (Nob, Sergeant: the one or two the composition sets apart from a larger
  rank and file) is by default kept until last among non-Characters; a selector lets it take damage first. Four or more kinds of non-character model only search the first two places. Model counts per line
  are guessed from `unitComposition` (`modelLines`) and editable; which line is a Character comes from the data
  and is not editable. Characters without
  the keyword only count as such when the sheet is a lone model (Wardens of Ultramar are bodyguard-like soakers).
  Attacks are not split per model when choosing within a group.
- **Cover and Stealth** do the same thing (+1 to the attacker's BS against ranged attacks) and never add up: `effects.benefitOfCover` / `effects.stealth` on a defender effect — **never `hitMod: -1` or `bsMod: 1`** (`hitMod: -1` is only a real "-1 to the Hit roll"). **[IGNORES COVER]** (weapon keyword, or `effects.ignoresCover: true` on a rule — never `bsMod: -1`, which is only a real BS improvement) cancels cover but never Stealth (WA016).
- A compound ANTI keyword (`monster/vehicle`, `non-monster/vehicle`) is matched by `antiApplies`.
- "Re-roll one Damage roll" is one per weapon copy (pooled over the group when there are mortal wounds), so a per-unit ability is still overstated.
- Saved toggles store `knownDefaults` so a new own ability turns on; default weapon counts come from `defaultWeaponQuantity` (`roster.ts`); the defender's model profile and model count live in `MathhammerPage`.
- **Known approximations**: the automatic [LETHAL HITS] choice with Devastating judges one critical on its own (up to ~2% off); re-rolls only re-roll failures (never fishing for criticals); "re-roll one Hit/Wound" is granted per weapon copy, overstating per-unit abilities.
- **[CLOSE-QUARTERS] / [PISTOL]** (`utils/closeQuarters.ts`, `legalShots`, used by the page and the chat): outside
  MONSTER/VEHICLE each model fires its pistols or its other ranged weapons, so the two kinds share the unit's
  models; what the player picked last wins and the other kind keeps the models left over.
- **Not modelled**: wounds the attacker takes back (self-inflicted tests, Hazardous), attacks redirected to another unit (Mortal Thralls), Psychic (beyond the Feel No Pain against it), Indirect Fire, Conversion, per-weapon Heavy/Lance, a second attached defender unit (leader and support at once).
- **Firing Deck** (`utils/firingDeck.ts`, core rule UA005): with a transport as attacker, `FiringDeck` adds embarked units
  (`PanelSelection.passengerIds`) whose ranged, non-[ONE SHOT] weapons are appended to the transport's datasheet
  (`Weapon.deck`, named "<arma> (<unidad>)"), at most X models in total (`fitDeck`; Heavy Weapons Squads count 2). Who
  fits is parsed from the transport's "Transport" ability text (`canEmbark`; capacity itself is not checked). Rules for
  those weapons only use `weapons: { has: ['firingDeck'] }`. The chat's `calculate_damage` does not take passengers.
- **Dice simulation** (nav section "Simular", `/simulate`: `MathhammerPage` with `simulator`, whose "Resultado" tab
  is "Tirada" and holds the "Tirar los dados" button; `/mathhammer` has no button. Re-rolled dice get a screen of
  their own): `utils/rollSimulation.ts` (`rollVolley`) throws
  the configured attack once, die by die, and `components/DiceSimulation/` animates it (full screen, a history entry
  so the back gesture closes it; the request is snapshotted and thrown when the button is pressed, so going back
  and forward shows the same throw; a reload drops that history entry, in `MathhammerPage`). Dice and bases keep
  their own colours, not the faction theme's (`DiceSimulation.css`). **It holds no rules of its
  own beyond the walk**: die faces and re-roll limits come from `weaponAttack` (`hitFaces`, `woundFaces`, `rolls`),
  who takes each wound from `allocationContext` (`allocation.ts`), the allocation order from the exact result.
  A new mechanic in `copyOutcome`/`packetStep`/`allocation.ts` must be added there too, with a case in
  `rollSimulation.test.mjs` (40,000 throws against the exact distribution). One intended difference: "1 mortal
  wound per successful wound" uses the wounds actually rolled, while the exact figure treats them as independent.
- Tests: `npm run mh-test` (`scripts/mathhammer/`).

- `types.ts` — `CombatModifiers` (every numeric/boolean modifier a rule can apply), `ModifierRule` (a single rule's targeting conditions + effects, keyed by faction/detachment/enhancement/datasheet/leader/keyword), `DamageBreakdown` (per-weapon calculation output).
- `utils/deriveRules.ts` — derives the modifier panel's toggleable rule list directly from the `effect`/`options` fields on whichever Ability/Stratagem/Enhancement/DetachmentAbility are in scope for the current selection (see Data layer above) — there's no separate flat rule catalog. Also exports `isRuleApplicable` (+ its `RuleVisibilityContext`), the single predicate deciding whether a given rule is currently in scope (combat type, equipped enhancement, weapon-conditional keywords like Heavy/Lance/Torrent/Indirect/Psychic, ANTI-/target-/attacker-keyword requirements). `UnitPanel` uses it to build the rules it shows as toggleable, and `MathhammerPage` runs the player's *active* modifier ids through the same check before calling `resolveModifiers` — a rule can fall out of scope after being toggled on (e.g. switching the selected weapon from melee to ranged after activating a melee-only Ka'tah stance) without the player un-toggling it, so both call sites must agree on what counts as "applicable" or a hidden rule keeps silently contributing its effect.
- `utils/mathhammer.ts` — the core probability math (see above).
  `feelNoPainMortalThreshold` (CombatModifiers) is a Feel No Pain that only covers mortal wounds — the calculator applies it to the Devastating Wounds share of failed saves (best of it and `feelNoPainThreshold`); Custodes' Aegis of the Emperor uses it. Use it for "FNP x+ against mortal wounds" instead of `feelNoPainThreshold`, which hits all damage.
  `isRuleApplicable` lowercases both sides of the `requiresAttackerKeyword` check: `UnitPanel` passes lowercased keywords but `MathhammerPage` passed them in original case, so a rule showed as a toggle yet was silently dropped at calculation time (found with Cawl's Shroudpsalm aura, 2026-10-06). Verify a new `requiresAttackerKeyword` rule changes the damage figure, not just that its button appears.
- `components/`: `UnitSelector` (pick attacker/defender), `UnitPanel`, `ModifierPanel` (toggle applicable rules/stratagems; each card shows the concrete effect from `utils/describeEffects.ts` up front, the full rule behind "Ver regla"), `DamageCalculator` + `ResultSummary` (the answer first: likely range from `utils/summary.ts`, one bar chart with a bar per target model (chance that at least that many die), who is left per kind of model; settings and per-weapon detail folded), plus `StatsBar`/`WeaponCard`/`AbilityList`/`StratList` variants local to this feature.
- `hooks/usePanelState.ts` — panel selection state, synced to the `?faction=&datasheet=&detachments=&character=&roster=` query params via `mathhammerAttackerPath`.
- **Default-active own abilities** (`MathhammerPage.tsx`): a selected unit's or attached
  character's own (non-`isOption`) ability rules — `ModifierRule.datasheetId`/`leaderDatasheetId`
  scoped, i.e. what `deriveModifierRules` derives from `selectedUnit.abilities`/
  `selectedCharacter.abilities` — turn on automatically instead of requiring a manual toggle click,
  the same way an equipped Enhancement's rules already auto-toggle. `ownAbilityIds()` computes this
  set; it seeds `attackerIdsArr`/`defenderIdsArr` when a unit first resolves with no saved
  per-unit localStorage state, and a pair of `useEffect`s mirror the existing enhancement
  auto-toggle pattern to add/remove a character's own ids the moment it's attached/swapped/detached.
  Stratagems and mutually-exclusive `options[]` variants (e.g. Ka'tah stances) are deliberately
  excluded — those still need an explicit player choice (a CP cost, or a pick between
  alternatives).
- **What the player turns off stays off** (across reload and side swap). The per-unit localStorage state keeps
  `knownDefaults` (every rule that turns on by itself for unit, character and enhancement, `autoIds`) plus the
  character and enhancement it was saved with; `turnedOff` state covers attaching them again. Restore seeds from
  `autoIds`, and `withNewDefaults` drops saved ids that were only on as defaults and are no longer granted (two
  characters can share a rule id, on for one and `optIn` for the other). This logic has regressed repeatedly: check
  swap and reload in the browser after touching it.
- **Attached units and keywords** (`utils/unitKeywords.ts`): an attached character adds its keywords to the unit;
  a `perModel: true` effect only applies to models whose own datasheet has the required keyword. A defender's
  `bearerOnly` rule from a character or enhancement reaches only the character's allocation group.
- [SUSTAINED HITS D3] rolls the D3 (`Weapon.sustainedHitsDice`, derived from the description; no JSON field).
- A bare `Feel No Pain X+` Core ability is also read by name and always applies; one that carries its own `effect`
  is only a toggle (auto-on unless `optIn`). Identical auras from two datasheets are one button (`withoutCopies`).
- **Stealth** has no toggle and no `effect` on the datasheet ability: `MathhammerPage` reads it by name
  (`hasAbilityNamed`) and sets `stealth` on the merged modifiers.
- **A weapon's `line` is not unique** inside a datasheet (plasma profiles share one; many copied datasheets are all
  0). Identify a weapon with `weaponKey` (`utils/weaponKey.ts`, line + name + range); saved attacker selections go
  through `restoreUnitWeapons`, which also reads the old `weaponLines` format. Never add nameless weapon rows.
- **Selected weapons only live while their owner is on the attacker side** (`ownedWeapons`, applied during render in
  `MathhammerPage`): removing the attached character or changing faction/unit drops them, and a new character starts
  without the previous one's `char:` quantities and half-range toggles.
- **Sticky mobile tab bar**: on the `md:hidden` mobile layout, the Atacante/Resultado/Defensor tab
  switcher is `sticky` (`style={{ top: 'var(--header-h, 2.5rem)' }}`, same convention
  `RosterEditPage`'s sticky points bar already uses) so it stays reachable below the app header
  while scrolling a long weapons/abilities list in whichever tab is open, instead of scrolling out
  of view and forcing a scroll back to the top to switch tabs. Desktop's 3-column layout is
  unchanged — only the middle results column has ever had its own `sticky`/bounded-height wrapper.

**A new stratagem must be listed in `stratagemIds`, or Mathhammer never offers it.** `usePanelState` shows a unit
only the stratagems its datasheet lists, and detachment passes kept adding the card without listing it (282 found
on 2026-12-11). After adding or importing stratagems run `npm run strat-map` (dry run; `-- --write` saves) and
`npm run strat-test`. `scripts/stratagem-mapping/` reads eligibility from the card's TARGET (or WHEN) clause against
datasheet keywords and names, covers chapter/parent datasheets, gives allied copies only cards naming their own
army, and reports anything it cannot read instead of guessing — words a detachment rule defines ("CONTAGION ENGINE",
"KILLER") go in `ALIASES` in `map.mjs`. It only fills stratagems no datasheet of that faction lists: already-listed
ones are never revisited, so give a **new datasheet** its `stratagemIds` yourself.

**`CombatEffect` authoring convention** — read this in full before adding/editing an `effect` on
an Ability, Stratagem, Enhancement or DetachmentAbility in `public/data/factions/*.json` (this
is the checklist a future codex import must follow — a two-pass full-game audit, see below,
found that skipping any one of these produces a real, silent mismodel, not just an incomplete
one). The payload must actually represent the ability's real text, and its scoping fields must
match who the text says benefits. Before touching the stored `effect` at all, read the real text
and independently work out from scratch what it *should* be — don't start from "does the stored
value look plausible."

- `effects` should only use `CombatModifiers` keys that represent what the rule text describes.
  If the text describes something this app doesn't model in `CombatModifiers` (Leadership,
  healing wounds, Lone Operative, Objective Control, a SET/override of a characteristic
  other than Save or Damage (those have `setSave`/`setDamage`/`zeroOneDamage`, see below), a
  condition tied to one specific dice-roll outcome like "on a Critical Wound", a per-attack
  numeric comparison like "if this attack's Strength is greater than the target's Toughness"),
  **do not** invent a loose substitute modifier — leave `effect` off entirely (or leave that one
  sub-clause unrepresented, if the rest of the ability *is* representable) rather than attach a
  wrong one. A stored `strengthMod`/`hitMod`/`damageReduction` that doesn't correspond to the text
  is worse than no effect, since it silently mismodels the rule rather than just omitting it —
  and `damageReduction` in particular is a strictly *subtractive* modifier floored at 1 damage in
  `mathhammer.ts`, so it can never actually reach a "set Damage to 0" result no matter what value
  is stored.
- **"You can re-roll one Hit/Wound roll" (no "of 1") is a single-use reroll of any one die in the
  pool, regardless of what it shows.** This is a genuinely different mechanic from `rerollXOf1`
  (rerolls every qualifying die across the whole sequence that shows a natural 1) and `rerollAllX`
  (unlimited reroll of every die), and conflating it with either was tried and reverted twice
  before a precise, purpose-built mechanic was added: `rerollOneHit`/`rerollOneWound` in
  `CombatModifiers` (`src/types/index.ts`), spent by `copyOutcome` on the first failed die of each
  weapon copy. Use these two fields for this exact phrasing — don't fall
  back to `rerollXOf1`/`rerollAllX` as a stand-in, and don't leave the ability unmodeled either.
  Don't confuse this with "re-roll **a** Hit roll **of 1**" (note the "of 1") — that phrasing
  genuinely means "for every Hit roll that comes up a natural 1, you may re-roll it," which
  `rerollHitsOf1` represents exactly, no new mechanic needed. The tell is the word "of": "one Hit
  roll" (no value named) → `rerollOneHit`/`rerollOneWound`; "a Hit roll **of 1**" (a value named)
  → `rerollHitsOf1`/`rerollWoundsOf1`.
  `rerollOneDamage` covers "re-roll one Damage roll" the same way (`distribution.ts` spends it on the first roll worth
  re-rolling given the wounds left; zero for fixed Damage). Give it its own `options[]` entry like Hit/Wound.
  **Always split `rerollOneHit`/`rerollOneWound` into separate `options[]` entries, one per reroll
  type, even when the ability's own wording grants both simultaneously with "and" rather than
  offering a choice with "or".** This was tried the other way first (a single combined `effect`
  with both fields set together for the AND-phrased case, keeping `options[]` only for the
  OR-phrased case) and reverted once it became clear the modifier panel needs each reroll type as
  its own independently toggleable button regardless of the ability's phrasing — for an AND-phrased
  ability (e.g. Code Chivalric: "you can re-roll one Hit roll and you can re-roll one Wound roll"),
  the user just toggles both of that ability's option-buttons on to get the full effect; for an
  OR-phrased ability (e.g. "re-roll one Hit roll, one Wound roll **or** one saving throw"), they
  toggle only the one they're choosing. Either way: one `options[]` entry per named reroll type,
  each carrying only its own field (and `bearerOnly: true` on each if the ability's wording
  restricts it, per the `bearerOnly` rule above) — plus, for the OR case, a no-op option for any
  named choice this app doesn't model (e.g. "saving throw" reroll has no corresponding
  `CombatModifiers` field), so the option list still accounts for every real choice without
  inventing an effect for the unrepresentable one.
- **"Select one of the following" / "select either X or Y" is always `options[]`, one entry per
  choice, never a single combined or single-branch effect.** This is the single most common
  authoring bug found across the whole dataset. Two sub-cases both need a split, but for
  different reasons:
  - A true either/or between **independent** abilities ("select either [LETHAL HITS] or
    [SUSTAINED HITS 1]", "improve BS by 1 or WS by 1") — each option should carry only its own
    branch's effect.
  - A **replacement** of the same field's strength under an escalated condition ("re-roll a Hit
    roll of 1; if X, you can re-roll the Hit roll *instead*", "[SUSTAINED HITS 1]; if Below
    Half-strength, [SUSTAINED HITS 2] instead") — this needs a base-tier option and an
    upgraded-tier option, **not** just the weaker tier kept alone (dropping the escalation
    understates the ability) and **not** both values summed into one effect (double-counts it).
  - Contrast this with a **genuine additive superset** — "add 1 to the Hit roll; add 1 to the
    Wound roll *as well* if [unrepresentable condition]" — where the correct move is the
    opposite: keep only the unconditional baseline field and drop the rarer conditional add-on
    entirely, with **no** options split (adding an "as well" option here would let a user
    incorrectly toggle the Wound bonus without the Hit bonus, or without the condition ever being
    checked at all). The tell: does the escalation replace the same field's *value*, or add a
    *different* field on top? Replace → options. Add-on to a real but unrepresentable condition →
    drop the add-on, no split.
- **"excluding MONSTER/VEHICLE units" on the target → `excludesTargetKeywords: ["monster", "vehicle"]`**
  (`CombatEffect`/`ModifierRule`; the rule is hidden when the defender has ANY listed keyword). Never approximate it
  with `requiresTargetKeyword: "infantry"` — that silently drops Mounted, Beasts, Swarms, etc. Only the *target*
  side is supported: an exclusion on the *beneficiary* ("friendly units (excluding MONSTER/VEHICLE)", e.g.
  Captain-General) is still unmodelled.
- **A rule that addresses a unit by title ("VIGILATOR SQUAD unit", "TRUSTED SENTINEL") is matched against the
  datasheet's *name* too**: Mathhammer's attacker/defender keyword lists include `selectedUnit.name`
  (`MathhammerPage`, `UnitPanel`), so `requiresAttackerKeyword: "vigilator squad"` works without inventing a keyword the
  book doesn't print. The datasheet name must therefore equal the book title (Custodes' Vigilators/Witchseekers were
  renamed `Vigilator Squad`/`Witchseeker Squad`).
- The schema's `requiresAttackerKeyword`/`requiresTargetKeyword`/`requiresAntiKeyword` are all
  **single-string only** — no AND/OR of two keywords anywhere in the dataset. If the text ORs two
  real keywords (**"MONSTER or VEHICLE"**, **"Infantry or Mounted"**, two named unit types that
  are each real, distinct, non-dominant keywords in this faction's own datasheets), and *neither*
  one covers virtually the whole eligible population by itself, **split into `options[]`, one per
  keyword** — do not collapse to whichever one keyword happens to be listed first (this was the
  single largest bug category found in the full-game audit: dozens of "vs Monster or Vehicle"
  abilities silently kept only the Vehicle branch). Collapsing to one keyword is only correct when
  that keyword is genuinely dominant (e.g. a chapter/legion `factionKeywords` entry that already
  covers ~100% of that book's roster, so the OR's other side is unreachable in practice) — check
  this against the faction's actual datasheet keyword lists, don't assume.
- If the text restricts who benefits ("friendly KHORNE unit", "select one enemy unit ... friendly
  ADEPTUS MECHANICUS unit that targets it", "if it is a VEHICLE model"), set
  `requiresAttackerKeyword` (restriction on who attacks) or `requiresTargetKeyword` (restriction
  on the target/defender) to that keyword, lowercased-compared against
  `[...datasheet.keywords, ...datasheet.factionKeywords]` in `UnitPanel.tsx`'s `visibleRules`
  filter. Note that for a `target: "defender"` rule, `requiresAttackerKeyword` and
  `requiresTargetKeyword` end up checking the *same* unit in practice — the defender panel's own
  `selectedUnit` (what `requiresAttackerKeyword` compares against) and the `defenderKeywords` prop
  every panel receives (what `requiresTargetKeyword` compares against) both resolve to whichever
  unit is loaded in the defender/right-hand panel — so either field works for a plain
  self-restriction; the choice only matters once `appliesToNearby` puts the rule on *other* units'
  panels (see below), where `requiresAttackerKeyword` is what actually gates who the buffed unit
  must be.
- **"Mark an enemy unit, then that unit's own attacks are worse"** (suppressed, stunned, "-1 to Hit while...") →
  `onMarkedEnemy: true` with attacker-type modifiers (`hitMod: -1`, `woundMod`, `bsMod`, `wsMod`, `attacksMod`) and
  **never a `target`**. It is not a rule for its owner: when that army is loaded as *defender*, `deriveDebuffRules`
  offers it on the attacker's panel under "Penalizadores que sufres", never on by itself. `excludesAttackerKeywords`
  for "excluding MONSTER/VEHICLE"; an OR of keywords is two `options`. "Attacks that target your unit get -1" is an
  ordinary `target: "defender"` rule, not this.
- If the rule benefits a friendly unit **other than its own bearer** — a classic proximity aura
  ("while a friendly X unit is within 6\" of this model..."), a "mark an enemy unit, then units
  that attack it get +1" mechanic, or "pick one other friendly model within X\" and buff it" —
  set `appliesToNearby: true` so `deriveRules.ts`'s aura loop offers it on *other* units' panels,
  not just the bearer's own card. Leave it unset when the bearer is the only beneficiary.
  `appliesToNearby` works on datasheet Abilities and on Enhancements (offered to other units of the selected
  detachment as `aura-enh:<id>`, never on by itself, hidden on the bearer); on Stratagems and DetachmentAbilities it
  is a no-op. An Enhancement that only buffs its own bearer's unit must not set it.
- **Narrow defences** (all `target: "defender"`): `feelNoPainPsychicThreshold` (only against [PSYCHIC] weapons; keep
  `feelNoPainMortalThreshold` too when the card covers both), `feelNoPainDamage1Threshold` (weapon's printed D is 1),
  `halveDamage` (rounds up, before additions/reductions), `setDamage` ("change the Damage to 1"), `setSave` ("a Save
  characteristic of X+", used when better than the model's), `zeroOneDamage` ("change the Damage to 0", once):
  `firstSave` (the card forces the first failed save), `highestSave` (the player picks a failed save), `highestAny`
  (the player picks an attack at allocation, mortals included). The zeroed attack is only in the distribution, not in
  the per-weapon table, and with dice damage it is a heuristic. "Ignore Damage penalties" cancels halve/set/zero.
  `saveModDamage1` is "+1 to the armour save against Damage 1 attacks" (printed D; armour only, not InSv), and
  `psychicWoundMod` a Wound-roll penalty that only reaches [PSYCHIC] weapons (used with `onMarkedEnemy`).
- **`characterAlone: true`**: "this CHARACTER has Feel No Pain" is offered when a Character is in the defending unit
  and reaches only the Character model.
- **`bearerModel: true`** (+ `optIn`): defensive wargear only some models carry ("The bearer has a 4+ invulnerable
  save"); the player says how many and they are allocated as models of their own. `setWounds` / `woundsMod` change the
  Wounds characteristic (Storm Shield, Slabshield, Relic Shield).
- If the ability's own wording is "this model"/"the bearer" (not "models in this unit") **and**
  the bearer's datasheet has the Leader ability (can attach to and lead another unit), set
  `bearerOnly: true` — otherwise the Mathhammer calculator lets the bonus leak onto the whole
  attached unit's attacks instead of just that one character's own. This is only consulted on the
  **attacker** side of the calculation (`MathhammerPage.tsx` splits `attackerBearerMods` out
  separately; the defender side applies all matching rules unfiltered), so it's a no-op to set on
  a `target: "defender"` effect — don't add it there even if the text says "the bearer."
- "[IGNORES COVER]" on the bearer's own attacks → `ignoresCover: true`, no `target` (defaults to attacker).
  "Stealth" → `stealth: true`, "Benefit of Cover" → `benefitOfCover: true`, both `target: "defender"`,
  `combatType: "ranged"`. A "Stealth, and -1 to Hit in melee" card needs both: the effect plus an `options[]` melee `hitMod: -1` with `"always": true` (an option that is part of the card, not a choice: it defaults on like the ability itself).
- **"Ignore (any or all) modifiers to X" is never a `+1`**: use the matching flag, only for what the text names —
  `ignoreBsWsPenalties` (BS/WS), `ignoreHitPenalties`, `ignoreWoundPenalties`, `ignoreStrengthPenalties`,
  `ignoreApPenalties`, `ignoreDamagePenalties`. "WS/BS … any roll or test (excluding saves)" = BS/WS + Hit + Wound.
  A conditional extra ("if you spend 1YP" / "if CRYPTEK") is an `options[]` entry. They drop penalties only (so
  also Cover/Stealth for BS), and `mergeMods` drops them per source.
- **Invulnerable saves → `invulnerableSave: X`** (the X of the card), `target: "defender"`, whether reactive or
  permanent. The calculator takes the best of it and the model's own InSv; AP and `saveMod` never touch it.
  **`feelNoPainThreshold` is only a general Feel No Pain** and `saveMod` only a relative bonus to the Sv characteristic
  ("+1 Sv"); a card that *sets* Sv uses `setSave`. Two different saves by
  keyword or condition are `options[]`. A Feel No Pain the app cannot scope (only against Psychic attacks or Damage 1,
  or only for a CHARACTER model in the unit — the defender has no attached character) gets no `effect`: several of
  these auto-activated against every weapon (2026-12-31). `scripts/mathhammer/defence.test.mjs` checks the data.
  Defender rules see the defender's own keywords as "the target", so `requiresTargetKeyword` works on them too.
- Always double check `combatType` (`'melee'`/`'ranged'`/omitted = either) and `target`
  (`'attacker'`/`'defender'`, defaults to `'attacker'` if omitted) match the text — including
  *duration*, not just the trigger phase: an effect whose WHEN clause fires in one phase but whose
  wording says "until the end of the turn" (rather than "until the end of the phase") carries over
  into whichever phase comes next before that turn ends, so a `combatType` restricting it to only
  the triggering phase's attack type is usually wrong.
- **`weapons` (`WeaponFilter`)** limits a rule to some weapons: `names`/`notNames` (name fragments), `has`/`lacks`
  (traits such as `torrent`, `melta`, `psychic`). Applied per weapon (`modsForWeapon`). Use it instead of giving the
  bonus to every weapon.
- **`mortals` (`MortalWounds`)**: mortal wounds inflicted apart from the attacks ("roll six D6: for each 4+…",
  charge impacts, mines). `{rolls: N | 'models' | 'targetModels', table: [[lowest roll, '1'|'D3'|…]], max?}`, with
  `effects: {}` if the rule does nothing else; `optIn`, or an `options[]` entry per variant. Added after the weapons
  (`utils/mortals.ts`, both damage paths), stopped by Feel No Pain, carried over between models. Only wounds on
  the enemy: self-inflicted tests, Deadly Demise and on-save reactions are not modelled.
- **Rule ids in Mathhammer**: stratagem rules are `strat:<id>`; any other two different rules sharing an id get an
  `@source` suffix on the later one (`withDistinctIds`, `deriveRules.ts`).
- **Dice and characteristic mechanics** (all `CombatModifiers`): `sixOneHit`/`sixOneWound`/`sixOneDamage` ("change one
  roll to an unmodified 6": `volleyGroups` gives it to a single copy of the hardest-hitting weapon; a save changed to 6
  is a defender `zeroOneDamage: 'highestSave'`), `oneWeaponAttacks` (same split, "one ranged weapon gets [RAPID FIRE 1]"),
  `critWoundApMod`/`critWoundAp` (AP on Critical Wounds; their saves are a separate pool), `mortalPerWound` (counted per
  successful wound and added to the mortals pool, independent of what those wounds did), `rerollWoundsOf1And2`,
  `hitFailUpTo`/`hitFailFace` (defender), `successfulHitsCritical`, `attacksSet`/`damageSet`/`bsWsSet` (characteristic
  becomes a value), `rerollAttacks`, and `noBlast` also as a defender rule. Counts the app cannot know (models embarked,
  mortals suffered, saves made) are one `options[]` entry per number.
- **`Enhancement.grantsWeapon`**: the weapon an enhancement gives (a full weapon row, read only by Mathhammer;
  `utils/grantedWeapon.ts` adds it to the attached character, else to the unit).
- **`optIn: true`** on a `CombatEffect`: conditional (once per battle, needs a roll, distance or state) or only some
  models/optional wargear. It is offered but never turned on by itself. Options never turn on by themselves unless
  `always: true`.
- **Strength against Toughness** is representable: `woundModIfStronger` (S > T), `woundModIfNotStronger` (S <= T),
  `woundModIfWeaker` (S < T), compared per weapon. `toughnessMod` changes the target's Toughness (Death Guard's -1).
  Never use a flat `woundMod` for these.
- Army-rule-shaped abilities (`Ability`/`DetachmentAbility` entries that apply to the whole
  faction, e.g. Doctrina Imperatives, Harbingers of Dread, Cabal of Sorcerers, Code Chivalric) are
  frequently **denormalized** — the same `id` repeats once per datasheet that carries the ability,
  but only the first occurrence (usually inside `armyRules[]`) actually carries the `effect`/
  `options`; the rest are bare `{id, name, description, type}` stubs with no effect data at all.
  When editing one of these, check every occurrence's shape before assuming the `id` is unique
  (a plain-text search will find several near-identical hits) — editing the wrong occurrence is a
  silent no-op, not an error.

A two-pass audit covering all ~1858 `effect` entries across every faction (first a pattern-based
sweep for known bug shapes, then a from-scratch, independent-re-derivation re-audit once the
first pass turned out to be missing real bugs by only checking against a list of already-known
shapes) found roughly 330 mismodeled entries spanning every rule above — `scripts/
audit-combat-effects.mjs` (see "One-off data script" above) is the tool that made re-checking
this systematically, faction by faction, possible, and is the right starting point for auditing
any faction this hasn't already been run against (e.g. right after importing a new codex).

### Core rules & missions

- `CoreRulesPage` renders `public/data/catalog/core-rules.json` (categories: `weapon_ability`, `unit_ability`, `concept`, `phase`) — a glossary of terminology. `PhasesListPage`/`PhaseDetailPage` render `public/data/catalog/phases.json` (`GameData.phases`) — the step-by-step sequence of play (Battle Round, the five phases, terrain, objectives, stratagem timing, etc.); grouped for the list view via `PHASE_GROUPS` in `src/core/constants/phasesData.ts`. Glossary vs. procedure are deliberately separate data sources, not duplicates.
- Missions pages read `public/data/missions.json` via `useMissionsData`. `MissionMatcherPage` looks up the primary-mission card for a pair of decks via `missions.matrix.grid[ownDeck][opponentDeck]`, using per-deck colors from `src/core/constants/missionDeckColors.ts` and slugging via `src/core/utils/missionText.ts`. `PrimaryMissionSections` and `MissionActionBox` render card contents; secondary missions get a "Con acción" badge when they have actionable text.

### Visual style

The UI imitates the official GW Warhammer app: faction color bar in headers (`bg-crimson`), stat boxes, weapon tables (`<table>` not cards), abilities as `Name: description`, keywords at the bottom. Typography uses `font-display` (Orbitron) for headers and `font-mono` (Share Tech Mono) for data. Sizes are mostly `text-[8px]`–`text-[10px]` with `uppercase tracking-widest`. All UI copy is in Spanish.

### Shared components (`src/shared/components/`)

- `RuleHtml` (+ `enrichRuleHtml` in `src/core/utils/ruleHtml.ts`) — renders rule text with badges and links. A keyword shared by ≥2 datasheets of the faction (e.g. DESTROYER CULT, CANOPTEK, INFANTRY, MOUNTED; `listableKeywords` — not a datasheet name, not a faction keyword, and not one carried by >80% of the faction's units (IMPERIUM, CHAOS); matching is singular/plural-insensitive via `keywordStem`, and ALL CAPS or Title Case, never lowercase) written in caps/`.kwb` in the text becomes a gold `button.kw-list` (dotted underline, ▾; gold so it reads differently from unit links, which take the faction colour). The list is scoped to the text's own faction family and only to its *native* units (`nativeDatasheets`: a datasheet whose faction keywords name another faction — the Astra Militarum/Tyranids copies inside Genestealer Cults, Chaos Space Marines copies in Chaos Daemons — is an ally copy and is left out), so INFANTRY in a Marines text lists only Marines units; tapping it opens a popup (portal, same look as `RuleTooltip` but click-triggered so it works on touch; closes on outside tap, Esc, scroll or ✕) listing those units as links to their datasheets, without leaving the page. Needs the `factionId` prop.
  The same component also highlights **army/faction rules named in the text** (`linkifyArmyRules`: Reanimation Protocols, Cult Ambush, Battle Focus…; the family's `armyRulesByFaction` entries via `forFactionFromMap`) as a crimson dotted `button.rule-ref` (ⓘ); tapping opens the same kind of popup with the rule's own description. Exact name in Title Case or ALL CAPS only, never inside an existing link/button, and it runs after the keyword pass, so a name that is also a keyword (Synapse on Tyranids) stays a keyword button. Needs the `factionId` prop.
  **Every list that shows rule text must render it through `RuleHtml`** (roster/add-unit `AbilityList`, Mathhammer's
  `AbilityList`/`StratList`, enhancement descriptions); stripping the HTML to plain text silently loses all highlighting.
- `RuleTooltip` — wraps any rule badge; shows description on hover. Feed it `getRuleDescription(name)` from `src/core/constants/weaponRules.ts`.
- `AppShell` / `NavBar` / `ThemePicker` — page chrome, top nav (Archivo/Ejército/Mathhammer), faction theme switcher.
- `Modal` — small centred dialog (portal, Escape, tap outside); `SettingsModal` — account preferences.
- `AccountMenu` — header login link, or a profile dropdown (avatar + username → Cerrar Sesión) when logged in. `RequireAuth` — route-gate wrapper (`<Outlet/>` if authenticated, else redirect to `/login`); not itself in the header, used in `App.tsx`'s router tree.
- `ChatWidget` — global floating rules-assistant button + panel, mounted once in `AppShell` (not route-gated, works logged out). `useChatStream` drives the `POST /api/chat` SSE stream. See "Chat assistant" above.
- `StatsBar`, `WeaponCard`, `AbilityList`, `StratList` — generic datasheet-display building blocks (also duplicated as leaner variants under `src/features/mathhammer/components/` for that feature's own layout needs).
- `VpBadge`, `LoadingScreen`, `ErrorScreen` — small utility components.
- Roster-specific: `AddUnitModal`, `WeaponSelector`, `WeaponOptionsEditor`, `CostVariantPicker`, `DetachmentSelectModal`, `RosterCard`, `RosterEntryRow`, `RosterQrModal/*`.
- Mission-specific: `PrimaryMissionSections`, `MissionActionBox`.
