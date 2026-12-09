import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyLinks } from './links.mjs';
import { REPO_ROOT } from './paths.mjs';

const ids = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'public/data/catalog/factions.json'), 'utf8')).map(f => f.id);
const cards = JSON.parse(fs.readFileSync(new URL('../__fixtures__/links.json', import.meta.url), 'utf8'));

test('classifyLinks finds the 20 faction packs and keeps the rest aside', () => {
  const { packs, others } = classifyLinks(cards, ids);
  assert.equal(packs.length, 20);
  const dg = packs.find(p => p.factionId === 'death-guard');
  assert.match(dg.url, /faction_pack_death_guard/);
  assert.ok(packs.every(p => ids.includes(p.factionId)));
  assert.ok(others.some(o => /Event Companion/.test(o.title)));
});

test('classifyLinks throws when no pack is present', () => {
  assert.throws(() => classifyLinks([], ids), /no faction packs/);
});

test('manifest round-trips through a temp file', async () => {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fp-')), 'manifest.json');
  process.env.FP_MANIFEST = tmp;
  const { loadManifest, saveManifest } = await import('./manifest.mjs?t=' + Date.now());
  assert.deepEqual(loadManifest(), {});
  const m = { 'death-guard': { version: '1.4', legalFrom: '2026-12-09', sha256: 'abc', url: 'u' } };
  saveManifest(m);
  assert.deepEqual(loadManifest(), m);
});
