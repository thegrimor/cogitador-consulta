#!/usr/bin/env node
// Apply the rules updates of each extracted Faction Pack to public/data/factions/<slug>.json.
//   node scripts/faction-pack-sync/apply.mjs [--faction=a,b] [--write]
// Dry run by default. Only `--write` changes JSON files and records the pack in manifest.json.
import fs from 'node:fs';
import path from 'node:path';
import { parseErrata } from './lib/errata.mjs';
import { planEntry } from './lib/plan.mjs';
import { applyEdits, renderReport } from './lib/report.mjs';
import { loadManifest, saveManifest, sha256File } from './lib/manifest.mjs';
import { loadCurrent } from './lib/current.mjs';
import { FACTIONS_DIR, DUMPS_DIR, PDF_DIR, REPORTS_DIR } from './lib/paths.mjs';

const args = process.argv.slice(2);
const write = args.includes('--write');
const only = args.find(a => a.startsWith('--faction='))?.slice(10).split(',');

const current = loadCurrent();
const slugs = fs.existsSync(DUMPS_DIR)
  ? fs.readdirSync(DUMPS_DIR).filter(s => current.includes(s) && fs.existsSync(path.join(DUMPS_DIR, s, 'rules-updates.txt')) && (!only || only.includes(s)))
  : [];
if (!slugs.length) { console.error('No dumps found: run fp-extract first.'); process.exit(1); }

const results = [];
const done = [];
let failed = false;
for (const slug of slugs) {
  try {
    const file = path.join(FACTIONS_DIR, `${slug}.json`);
    const faction = JSON.parse(fs.readFileSync(file, 'utf8'));
    const work = structuredClone(faction);
    const toc = JSON.parse(fs.readFileSync(path.join(DUMPS_DIR, slug, 'toc.json'), 'utf8'));
    const lines = fs.readFileSync(path.join(DUMPS_DIR, slug, 'rules-updates.txt'), 'utf8').split('\n').filter(Boolean);
    // Plan sequentially against the working copy so two errata on one field build on each other.
    const plans = parseErrata(lines).map(entry => {
      const plan = planEntry(entry, work);
      applyEdits(work, [plan]);
      return plan;
    });
    results.push({ factionId: slug, version: toc.version, plans });
    const changed = plans.filter(p => p.status === 'apply');
    if (!write) for (const p of changed) for (const e of p.edits) console.log(`[${slug}] ${p.label}\n  → ${e.path.join('.')}: ${String(e.value).slice(0, 110)}`);
    if (write && changed.length) fs.writeFileSync(file, JSON.stringify(work, null, 2) + '\n', 'utf8');
    done.push({ slug, toc });
    const c = s => plans.filter(p => p.status === s).length;
    console.log(`${slug.padEnd(22)} v${toc.version}  apply ${c('apply')}  already ${c('already')}  manual ${c('manual')}  new-content ${c('new-content')}`);
  } catch (e) {
    failed = true;
    console.error(`FAIL ${slug}: ${e.message}`);
  }
}

fs.mkdirSync(REPORTS_DIR, { recursive: true });
const reportPath = path.join(REPORTS_DIR, `apply-${Date.now()}.md`);
fs.writeFileSync(reportPath, renderReport(results), 'utf8');
console.log(`\nReport: ${reportPath}${write ? '' : '\n(dry run — nothing written; use --write)'}`);

if (write && !failed) {
  const manifest = loadManifest();
  for (const { slug, toc } of done) {
    manifest[slug] = { version: toc.version, legalFrom: toc.legalFrom, sha256: sha256File(path.join(PDF_DIR, `${slug}.pdf`)) };
  }
  saveManifest(manifest);
}
process.exit(failed ? 1 : 0);
