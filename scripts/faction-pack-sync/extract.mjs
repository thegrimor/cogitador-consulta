#!/usr/bin/env node
// Turn each downloaded Faction Pack PDF into per-page text + a rules-updates dump, and list the
// detachments/datasheets the pack documents that our JSON does not have yet (new-content/<slug>.md).
//   node scripts/faction-pack-sync/extract.mjs [--faction=a,b]
import fs from 'node:fs';
import path from 'node:path';
import { extractPages, pageLines } from './lib/pdfText.mjs';
import { parseToc } from './lib/toc.mjs';
import { normName } from './lib/names.mjs';
import { loadCurrent } from './lib/current.mjs';
import { PDF_DIR, FACTIONS_DIR, DUMPS_DIR, NEW_CONTENT_DIR } from './lib/paths.mjs';

const only = process.argv.slice(2).find(a => a.startsWith('--faction='))?.slice(10).split(',');
const stripDetachment = s => normName(s).replace(/detachment$/, '');
const pad = n => String(n).padStart(2, '0');

const current = loadCurrent();
fs.mkdirSync(NEW_CONTENT_DIR, { recursive: true });
const slugs = fs.readdirSync(PDF_DIR)
  .filter(f => f.endsWith('.pdf') && !f.endsWith('.prev.pdf'))
  .map(f => f.slice(0, -4))
  .filter(s => current.includes(s) && fs.existsSync(path.join(FACTIONS_DIR, `${s}.json`)) && (!only || only.includes(s)));
if (!only) {
  // Drop dumps of packs the page no longer lists, so apply can never use them.
  for (const d of fs.existsSync(DUMPS_DIR) ? fs.readdirSync(DUMPS_DIR) : []) if (!current.includes(d)) fs.rmSync(path.join(DUMPS_DIR, d), { recursive: true, force: true });
}

for (const slug of slugs) {
  const pages = await extractPages(path.join(PDF_DIR, `${slug}.pdf`));
  const toc = parseToc(pageLines(pages[0]));
  const dir = path.join(DUMPS_DIR, slug);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const p of pages) fs.writeFileSync(path.join(dir, `p${pad(p.pageNumber)}.txt`), pageLines(p).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'toc.json'), JSON.stringify(toc, null, 2) + '\n');

  // Rules Updates pages: from the TOC page up to (excluding) the Legends page.
  // The TOC page number is occasionally off by one (Chaos/Imperial Knights): trust the page headed "RULES UPDATES".
  const header = pages.find(p => pageLines(p)[1] === 'RULES UPDATES');
  if (header && toc.rulesUpdates !== header.pageNumber) toc.rulesUpdates = header.pageNumber;
  if (toc.rulesUpdates) {
    const end = toc.legends ?? pages.length + 1;
    const ru = pages.filter(p => p.pageNumber >= toc.rulesUpdates && p.pageNumber < end).flatMap(pageLines);
    fs.writeFileSync(path.join(dir, 'rules-updates.txt'), ru.join('\n') + '\n');
  }

  // Detachments / datasheets documented by the pack but missing from our JSON.
  const faction = JSON.parse(fs.readFileSync(path.join(FACTIONS_DIR, `${slug}.json`), 'utf8'));
  const haveDet = new Set(faction.detachments.map(d => stripDetachment(d.name)));
  const haveSheet = new Set(faction.datasheets.map(d => normName(d.name)));
  const items = [
    ...toc.detachments.map(i => ({ ...i, kind: 'Detachment', missing: !haveDet.has(stripDetachment(i.name)) })),
    ...toc.datasheets.map(i => ({ ...i, kind: 'Datasheet', missing: !haveSheet.has(normName(i.name)) })),
  ];
  const sectionEnd = toc.rulesUpdates ?? pages.length + 1;
  const missing = items.filter(i => i.missing);
  const file = path.join(NEW_CONTENT_DIR, `${slug}.md`);
  fs.rmSync(file, { force: true });
  if (missing.length) {
    const parts = missing.map(i => {
      const next = items.map(x => x.page).filter(p => p > i.page).sort((a, b) => a - b)[0] ?? sectionEnd;
      const text = pages.filter(p => p.pageNumber >= i.page && p.pageNumber < next).map(p => `--- page ${p.pageNumber}\n${pageLines(p).join('\n')}`).join('\n');
      return `## ${i.kind}: ${i.name} (pack p.${i.page})\n\n${text}\n`;
    });
    fs.writeFileSync(file, `# ${slug} — pack v${toc.version} (${toc.legalFrom}): content not in ${slug}.json\n\n${parts.join('\n')}`);
  }
  console.log(`${slug.padEnd(22)} v${toc.version}  pages ${pages.length}  new: ${missing.map(m => m.name).join(', ') || '-'}`);
}
