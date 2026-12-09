#!/usr/bin/env node
// Download new/changed Warhammer 40,000 Faction Pack PDFs into public/data/pdf/<slug>.pdf.
//   node scripts/faction-pack-sync/fetch.mjs [--faction=a,b] [--force]
// Does NOT touch manifest.json (only `apply --write` records a pack as applied).
import fs from 'node:fs';
import path from 'node:path';
import { classifyLinks } from './lib/links.mjs';
import { sha256File } from './lib/manifest.mjs';
import { saveCurrent } from './lib/current.mjs';
import { REPO_ROOT, PDF_DIR } from './lib/paths.mjs';

const URL_PAGE = 'https://www.warhammer-community.com/en-gb/downloads/warhammer-40000/';
const args = process.argv.slice(2);
const only = args.find(a => a.startsWith('--faction='))?.slice(10).split(',');
const force = args.includes('--force');

const factionIds = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'public/data/catalog/factions.json'), 'utf8')).map(f => f.id);

let puppeteer;
try { puppeteer = (await import('puppeteer')).default; } catch { puppeteer = (await import('puppeteer-core')).default; }
const launchArgs = ['--no-sandbox'];
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
if (proxy) launchArgs.push(`--proxy-server=${proxy}`);
const browser = await puppeteer.launch({ headless: true, executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined, args: launchArgs });

let cards;
try {
  const page = await browser.newPage();
  await page.goto(URL_PAGE, { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise(r => setTimeout(r, 4000));
  cards = await page.evaluate(() =>
    [...document.querySelectorAll('a')]
      .filter(a => /\.pdf/.test(a.href) && a.innerText.trim())
      .map(a => ({ h: a.href, txt: a.innerText.trim().replace(/\s+/g, ' ') })));
} finally {
  await browser.close();
}

const { packs, others } = classifyLinks(cards, factionIds);
fs.mkdirSync(PDF_DIR, { recursive: true });
saveCurrent(packs.map(p => p.factionId));

let changed = 0;
for (const p of packs) {
  if (only && !only.includes(p.factionId)) continue;
  const res = await fetch(p.url);
  if (!res.ok) { console.log(`FAIL ${p.factionId}: HTTP ${res.status}`); process.exitCode = 1; continue; }
  const buf = Buffer.from(await res.arrayBuffer());
  const dest = path.join(PDF_DIR, `${p.factionId}.pdf`);
  const tmp = dest + '.download';
  fs.writeFileSync(tmp, buf);
  if (!force && fs.existsSync(dest) && sha256File(dest) === sha256File(tmp)) {
    fs.unlinkSync(tmp);
    console.log(`unchanged ${p.factionId}`);
    continue;
  }
  if (fs.existsSync(dest)) fs.renameSync(dest, path.join(PDF_DIR, `${p.factionId}.prev.pdf`));
  fs.renameSync(tmp, dest);
  changed++;
  console.log(`new       ${p.factionId}`);
}
console.log(`\n${changed} pack(s) downloaded. Other PDFs on the page (not downloaded): ${others.map(o => o.title).join('; ') || 'none'}`);
