#!/usr/bin/env node
// Renders every MFM faction page with headless Chromium and writes one <slug>.txt per faction
// (the input `sync.mjs` expects). No LLM involved. See README.md Step 1.
//
// Usage:
//   node scripts/mfm-sync/dump.mjs [--out=<dir>] [--faction=slug1,slug2] [--concurrency=3]
//
// --out defaults to scripts/mfm-sync/dumps (gitignored). Faction list comes from
// public/data/catalog/factions.json; adeptus-titanicus maps to the MFM's two Titan pages.
//
// Env (only if needed): PUPPETEER_EXECUTABLE_PATH (use an existing Chrome/Chromium),
// HTTPS_PROXY (passed to Chromium as --proxy-server; on a sandbox with a CA-injecting proxy also
// set MFM_IGNORE_CERT_ERRORS=1).

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'https://mfm.warhammer-community.com/en';

const args = process.argv.slice(2);
const argVal = (k) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const OUT = path.resolve(argVal('out') ?? path.join(__dirname, 'dumps'));
const only = argVal('faction')?.split(',');
const CONCURRENCY = Number(argVal('concurrency') ?? 3);

// MFM slugs that differ from our faction ids (one id -> several pages, concatenated by sync.mjs
// as separate files: sync.mjs reads each page's own <slug>.txt).
const EXTRA_PAGES = { 'adeptus-titanicus': ['chaos-titan-legions', 'titan-legions'] };

const factions = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'public/data/catalog/factions.json'), 'utf8'));
let slugs = factions.flatMap(f => EXTRA_PAGES[f.id] ?? [f.id]);
if (only) slugs = slugs.filter(s => only.includes(s) || only.some(o => (EXTRA_PAGES[o] ?? []).includes(s)));
if (!slugs.length) { console.error('No factions selected.'); process.exit(1); }

let puppeteer;
try { puppeteer = (await import('puppeteer')).default; }
catch { puppeteer = (await import('puppeteer-core')).default; }

const launchArgs = ['--no-sandbox'];
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
if (proxy) launchArgs.push(`--proxy-server=${proxy}`);
if (process.env.MFM_IGNORE_CERT_ERRORS) launchArgs.push('--ignore-certificate-errors');

const browser = await puppeteer.launch({
  headless: true,
  executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
  args: launchArgs,
});

fs.mkdirSync(OUT, { recursive: true });

// A page counts as rendered only if it has the units' prices AND the closing DETACHMENTS section;
// the SPA finishes a moment after network idle, so retry rather than save a half-rendered dump.
const looksComplete = (t) => /\d\s*pts/.test(t) && /\bDETACHMENTS\b/.test(t);

async function dumpOne(slug) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const page = await browser.newPage();
    try {
      await page.goto(`${BASE}/${slug}`, { waitUntil: 'networkidle2', timeout: 60000 });
      await new Promise(r => setTimeout(r, 2500 * attempt));
      const text = await page.evaluate(() => document.body.innerText);
      if (looksComplete(text)) {
        fs.writeFileSync(path.join(OUT, `${slug}.txt`), text);
        return { slug, ok: true, version: /\bv\d+\.\d+\b/.exec(text)?.[0] };
      }
    } catch (e) {
      if (attempt === 3) return { slug, ok: false, why: e.message };
    } finally {
      await page.close();
    }
  }
  return { slug, ok: false, why: 'rendered text never contained prices + DETACHMENTS' };
}

const queue = [...slugs];
const results = [];
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (queue.length) {
    const r = await dumpOne(queue.shift());
    results.push(r);
    console.log(r.ok ? `ok   ${r.slug} ${r.version ?? ''}` : `FAIL ${r.slug}: ${r.why}`);
  }
}));
await browser.close();

const versions = new Set(results.filter(r => r.ok && r.version).map(r => r.version));
console.log(`\n${results.filter(r => r.ok).length}/${slugs.length} pages dumped to ${OUT}; MFM version(s): ${[...versions].join(', ') || 'not detected'}`);
if (results.some(r => !r.ok)) process.exit(1);
