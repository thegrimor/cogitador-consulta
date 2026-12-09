import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normName, factionIdFromTitle } from './names.mjs';
import { REPO_ROOT } from './paths.mjs';
import path from 'node:path';

const ids = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'public/data/catalog/factions.json'), 'utf8')).map(f => f.id);

test('normName strips accents, apostrophes and punctuation', () => {
  assert.equal(normName('Nurgle’s Gift'), 'nurglesgift');
  assert.equal(normName("T'au Empire"), 'tauempire');
});

test('factionIdFromTitle maps pack titles to faction ids', () => {
  assert.equal(factionIdFromTitle("Faction Pack: Emperor's Children", ids), 'emperors-children');
  assert.equal(factionIdFromTitle("Faction Pack: T'au Empire", ids), 'tau-empire');
  assert.equal(factionIdFromTitle('Warhammer Event Companion', ids), null);
});
