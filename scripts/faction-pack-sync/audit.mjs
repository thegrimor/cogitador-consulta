#!/usr/bin/env node
// Read every downloaded Faction Pack whole (datasheets, detachments, errata, struck text; Legends left out) and report
// where our JSON differs. Report only: it never writes to public/data.
//   node scripts/faction-pack-sync/audit.mjs [--faction=a,b]
import fs from 'node:fs';
import path from 'node:path';
import { toColumns, pageLines } from './lib/pdfText.mjs';
import { extractItems } from './lib/pdfItems.mjs';
import { parseToc } from './lib/toc.mjs';
import { loadCurrent } from './lib/current.mjs';
import { auditDatasheets } from './lib/datasheetAudit.mjs';
import { auditDetachments } from './lib/detachmentAudit.mjs';
import { auditStruck, auditNewText, auditReplacedAbilities } from './lib/errataAudit.mjs';
import { PDF_DIR, FACTIONS_DIR, REPORTS_DIR } from './lib/paths.mjs';

const only = process.argv.slice(2).find(a => a.startsWith('--faction='))?.slice(10).split(',');
// Chapter packs also print Space Marines content, which lives in the parent's file.
const CHAPTERS = ['black-templars', 'blood-angels', 'dark-angels', 'deathwatch', 'space-wolves'];
const load = slug => JSON.parse(fs.readFileSync(path.join(FACTIONS_DIR, `${slug}.json`), 'utf8'));

const report = ['# Auditoría de Faction Packs', '', 'Cada línea es «mira esta página»: la lectura del PDF puede equivocarse.', ''];
for (const slug of loadCurrent()) {
  const pdf = path.join(PDF_DIR, `${slug}.pdf`);
  if ((only && !only.includes(slug)) || !fs.existsSync(pdf) || !fs.existsSync(path.join(FACTIONS_DIR, `${slug}.json`))) continue;
  const own = load(slug);
  const parent = CHAPTERS.includes(slug) ? load('space-marines') : {};
  const data = { ...own };
  for (const key of ['datasheets', 'detachments', 'stratagems', 'enhancements']) data[key] = [...(own[key] ?? []), ...(parent[key] ?? [])];

  const pages = await extractItems(pdf);
  // Struck text is text GW removed: it says what to take out or replace, and is never read as current.
  const lines = pages.map(p => ({ pageNumber: p.pageNumber, columns: toColumns(p.items.filter(i => !i.struck), p.width) }));
  const toc = parseToc(pageLines(lines[0]));
  const header = lines.find(p => pageLines(p)[1] === 'RULES UPDATES');
  const from = header?.pageNumber ?? toc.rulesUpdates;
  const to = toc.legends ?? lines.length + 1;
  // Page 1 ("What's New") carries changes too, some of them nowhere else.
  const updates = lines.filter(p => p.pageNumber === 1 || (from && p.pageNumber >= from && p.pageNumber < to)).flatMap(pageLines);

  // Legends is out of scope: nothing from its section is compared.
  const inScope = pages.filter(p => !toc.legends || p.pageNumber < toc.legends);
  const sheets = auditDatasheets(inScope, data.datasheets);
  const dets = auditDetachments(lines.map(pageLines), toc, data);
  const sections = [
    ['Retirado por el pack (tachado) y que aún tenemos: quitar o sustituir', auditStruck(inScope, data)],
    ['Habilidades sustituidas', auditReplacedAbilities(updates, data.datasheets)],
    ['Texto nuevo de errata que no tenemos', auditNewText(updates, data)],
    ['Destacamentos', dets.findings],
    ['Fichas', Object.entries(sheets.diffs).flatMap(([name, d]) => d.map(x => `${name}: ${x}`))],
    ['Fichas del pack que no tenemos', sheets.missing],
    ['Sin poder leer', sheets.unparsed],
  ].filter(([, list]) => list.length);

  report.push(`## ${slug} (fichas comparadas: ${sheets.checked}, destacamentos: ${dets.checked})`, '');
  for (const [title, list] of sections) report.push(`### ${title}`, '', ...list.map(x => `- ${x}`), '');
  console.log(`${slug.padEnd(22)} ${sections.map(([t, l]) => `${t}: ${l.length}`).join(' · ') || 'sin diferencias'}`);
}

fs.mkdirSync(REPORTS_DIR, { recursive: true });
const file = path.join(REPORTS_DIR, `audit-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
fs.writeFileSync(file, report.join('\n') + '\n');
console.log(`\nInforme: ${path.relative(process.cwd(), file)}`);
