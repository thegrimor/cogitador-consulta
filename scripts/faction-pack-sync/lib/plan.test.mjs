import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { planEntry } from './plan.mjs';
import { parseErrata } from './errata.mjs';
import { FACTIONS_DIR } from './paths.mjs';

const html = e => `<b>WHEN:</b> w<br><br><b>TARGET:</b> t<br><br><b>EFFECT:</b> ${e}`;
const mk = () => ({
  detachments: [
    { id: 'tally', name: 'Tallyband Summoners', abilities: [] },
    { id: 'virulent', name: 'Virulent Vectorium', abilities: [{ id: 'worldblight', name: 'Worldblight', description: 'secured. Afflicted.' }] },
    { id: 'alpha', name: 'Alpha', abilities: [] },
    { id: 'beta', name: 'Beta', abilities: [] },
  ],
  stratagems: [
    { id: 's1', name: 'SHAMBLING WALL', detachmentId: 'alpha', description: html('old effect') },
    { id: 's2', name: 'Shambling Wall', detachmentId: 'beta', description: html('other effect') },
  ],
  enhancements: [{ id: 'bb', name: 'Beckoning Blight', detachmentId: 'tally', description: 'Death Guard model only. 8" away.' }],
  armyRules: [{ id: 'ng', name: 'Nurgle’s Gift', description: '<div>x</div>' }],
  datasheets: [{ id: 'mortarion', name: 'Mortarion', abilities: [{ id: 'ir', name: 'Inflamed Reprisal', description: 'old text', effect: { hitMod: 1 } }] }],
});
const entry = o => ({ context: '', target: '', sections: [], targetKind: 'unknown', datasheet: null, instruction: { kind: 'change-to' }, text: 'x', raw: '', ...o });

test('enhancement change-to applies, touching only description', () => {
  const f = mk();
  const p = planEntry(entry({ context: 'TALLYBAND SUMMONERS DETACHMENT', target: 'Beckoning Blight', targetKind: 'enhancement', text: 'DEATH GUARD model only. 6" away.' }), f);
  assert.equal(p.status, 'apply');
  assert.deepEqual(p.edits, [{ path: ["enhancements", 0, "description"], value: "Death Guard model only. 6\" away.", before: "Death Guard model only. 8\" away." }]);
  assert.equal(f.enhancements[0].description, 'Death Guard model only. 8" away.', 'planEntry must not mutate');
});

test('already applied is detected', () => {
  const p = planEntry(entry({ context: 'TALLYBAND SUMMONERS DETACHMENT', target: 'Beckoning Blight', targetKind: 'enhancement', text: 'DEATH GUARD model only. 8" away.' }), mk());
  assert.equal(p.status, 'already');
});

test('the detachment heading disambiguates same-named stratagems', () => {
  const p = planEntry(entry({ context: 'BETA DETACHMENT', target: 'Shambling Wall', targetKind: 'stratagem', sections: ['Effect'], text: 'new effect' }), mk());
  assert.equal(p.status, 'apply');
  assert.deepEqual(p.edits[0].path, ['stratagems', 1, 'description']);
  assert.match(p.edits[0].value, /<b>EFFECT:<\/b> new effect$/);
  const amb = planEntry(entry({ context: 'DATASHEETS', target: 'Shambling Wall', targetKind: 'stratagem', sections: ['Effect'] }), mk());
  assert.equal(amb.status, 'manual');
  assert.match(amb.reason, /ambiguous/);
});

test('effect carriers get the text but are flagged for re-check', () => {
  const p = planEntry(entry({ context: 'DATASHEETS', datasheet: 'Mortarion', target: 'Inflamed Reprisal', targetKind: 'ability', text: 'new text' }), mk());
  assert.equal(p.status, 'apply');
  assert.equal(p.effectRecheck, true);
  assert.ok(p.edits.every(e => e.path.at(-1) === 'description'));
});

test('unknown detachment is new content, not an error', () => {
  const p = planEntry(entry({ context: 'FLYBLOWN HOST DETACHMENT', target: 'X', targetKind: 'enhancement' }), mk());
  assert.equal(p.status, 'new-content');
});

test('manual cases: army-rule subpart, tainted, missing target', () => {
  assert.match(planEntry(entry({ context: 'ARMY RULES', target: 'Nurgle’s Gift', sections: ['Skullsquirm Blight'], targetKind: 'army-rule' }), mk()).reason, /army rule/i);
  assert.match(planEntry(entry({ tainted: true, target: 'Beckoning Blight', targetKind: 'enhancement' }), mk()).reason, /table/);
  assert.match(planEntry(entry({ context: 'TALLYBAND SUMMONERS DETACHMENT', target: 'Nope', targetKind: 'enhancement' }), mk()).reason, /not found/);
});

test('text that swallowed the next entry heading is never applied', () => {
  const e = entry({ context: 'TALLYBAND SUMMONERS DETACHMENT', target: 'Beckoning Blight', targetKind: 'enhancement', instruction: { kind: 'change-to' }, text: 'Death Guard model only. Soul Link Enhancement Change to: Heretic model only.' });
  const p = planEntry(e, mk());
  assert.equal(p.status, 'manual');
  assert.match(p.reason, /heading/);
});

test('add-inline appends once and is idempotent', () => {
  const e = entry({ context: 'TALLYBAND SUMMONERS DETACHMENT', target: 'Beckoning Blight', targetKind: 'enhancement', instruction: { kind: 'add-inline' }, text: 'Extra sentence.' });
  const p = planEntry(e, mk());
  assert.equal(p.status, 'apply');
  assert.equal(p.edits[0].value, 'Death Guard model only. 8" away. Extra sentence.');
  const f = mk(); f.enhancements[0].description += ' Extra sentence.';
  assert.equal(planEntry(e, f).status, 'already');
});

test('change-x-to-y replaces exactly one occurrence', () => {
  const e = entry({ context: 'TALLYBAND SUMMONERS DETACHMENT', target: 'Beckoning Blight', targetKind: 'enhancement', instruction: { kind: 'change-x-to-y', from: '8"', to: '6"' }, text: null });
  assert.equal(planEntry(e, mk()).edits[0].value, 'Death Guard model only. 6" away.');
  const f = mk(); f.enhancements[0].description = 'a 8" b 8"';
  assert.equal(planEntry(e, f).status, 'manual');
});

test('real Death Guard data', () => {
  const dg = JSON.parse(fs.readFileSync(path.join(FACTIONS_DIR, 'death-guard.json'), 'utf8'));
  const entries = parseErrata(fs.readFileSync(new URL('../__fixtures__/death-guard-rules-updates.txt', import.meta.url), 'utf8').split('\n').filter(Boolean));
  const mortarion = entries.find(e => e.datasheet === 'Mortarion' && e.target === 'Inflamed Reprisal');
  assert.equal(planEntry(mortarion, dg).status, 'already');
  const wall = entries.find(e => e.target === 'Shambling Wall');
  const p = planEntry(wall, dg);
  assert.equal(p.status, 'manual');
  assert.match(p.reason, /list|bullet/i);
});

test('replace-with is always manual: it replaces the whole ability, name included', () => {
  const p = planEntry(entry({ context: 'DATASHEETS', datasheet: 'Mortarion', target: 'Inflamed Reprisal', targetKind: 'ability', instruction: { kind: 'replace-with' }, text: 'New Name (Once per turn): text' }), mk());
  assert.equal(p.status, 'manual');
  assert.match(p.reason, /whole/);
});

test('a leading "<ability name>:" in the pack text is not copied into the description', () => {
  const p = planEntry(entry({ context: 'DATASHEETS', datasheet: 'Mortarion', target: 'Inflamed Reprisal', targetKind: 'ability', text: 'Inflamed Reprisal: Once per turn, new text.' }), mk());
  assert.equal(p.edits[0].value, 'Once per turn, new text.');
});

test('applied edits carry the previous value for the report', () => {
  const p = planEntry(entry({ context: 'TALLYBAND SUMMONERS DETACHMENT', target: 'Beckoning Blight', targetKind: 'enhancement', text: 'DEATH GUARD model only. 6" away.' }), mk());
  assert.equal(p.edits[0].before, 'Death Guard model only. 8" away.');
});
