import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseErrata } from './errata.mjs';

const lines = fs.readFileSync(new URL('../__fixtures__/death-guard-rules-updates.txt', import.meta.url), 'utf8').split('\n').filter(Boolean);
const entries = parseErrata(lines);
const find = fn => entries.find(fn);

test('stratagem section replacement', () => {
  const e = find(x => x.target === 'Shambling Wall');
  assert.equal(e.context, 'SHAMBLEROT VECTORIUM DETACHMENT');
  assert.equal(e.targetKind, 'stratagem');
  assert.deepEqual(e.sections, ['Effect']);
  assert.equal(e.instruction.kind, 'change-to');
  assert.match(e.text, /^When an enemy unit is making attacks/);
  assert.match(e.text, /\n▪ Select one wound\./);
});

test('several sections at once', () => {
  const e = find(x => x.target === 'Stinking Mire');
  assert.deepEqual(e.sections, ['Target', 'Effect']);
  assert.match(e.text, /TARGET: One friendly unengaged DEATH GUARD VEHICLE unit\.\nEFFECT: Select one visible enemy unit/);
});

test('enhancement and detachment rule, page reference stripped', () => {
  const b = find(x => x.target === 'Beckoning Blight');
  assert.equal(b.targetKind, 'enhancement');
  assert.equal(b.context, 'TALLYBAND SUMMONERS DETACHMENT');
  assert.match(b.text, /^DEATH GUARD model only\./);
  assert.match(b.text, /instead of more than 8"\.$/);
  const w = find(x => x.target === 'Worldblight');
  assert.equal(w.targetKind, 'detachment-rule');
  assert.match(w.text, /is Afflicted\.$/);
});

test('army rule entries', () => {
  const inline = find(x => x.target === "Nurgle's Gift" && x.instruction.kind === 'add-inline');
  assert.deepEqual(inline.sections, ['Contagion Range']);
  assert.equal(inline.text, 'Contagion Range cannot be greater than 12" after modifiers.');
  const sub = find(x => x.sections[0] === 'Skullsquirm Blight');
  assert.equal(sub.targetKind, 'army-rule');
  assert.equal(sub.instruction.kind, 'change-to');
  const add = find(x => x.instruction.kind === 'add-following');
  assert.equal(add.context, 'ARMY RULES');
  assert.match(add.text, /^Strategic Commander\n/);
  assert.match(add.text, /gain 1CP\.$/);
});

test('datasheet ability, stat change and table', () => {
  const m = find(x => x.datasheet === 'Mortarion' && x.target === 'Inflamed Reprisal');
  assert.equal(m.targetKind, 'ability');
  assert.match(m.text, /^In your opponent’s Shooting phase/);
  const s = find(x => x.instruction.kind === 'set-stat');
  assert.equal(s.instruction.stat, 'Strength');
  assert.equal(s.instruction.value, '9');
  const t = find(x => /weapon characteristics/.test(x.raw));
  assert.equal(t.instruction.kind, 'unknown');
});

test('counts: ten Change to entries, FAQs ignored', () => {
  assert.equal(entries.filter(e => e.instruction.kind === 'change-to').length, 10);
  assert.ok(!entries.some(e => /Q:|FAQ/.test(e.raw + (e.text ?? ''))));
});

test('edge cases', () => {
  assert.deepEqual(parseErrata([]), []);
  const e = parseErrata(['ARMY RULES', 'Change to:', '‘New text.’']);
  assert.equal(e.length, 1);
  assert.equal(e[0].target, '');
  assert.equal(e[0].text, 'New text.');
});

test('inline Change to, section without the word Section, datasheet list with ability', () => {
  const [a] = parseErrata(['SOME DETACHMENT', 'Light of the Emperor Stratagem, CP Cost', "Change to '2CP'."]);
  assert.equal(a.target, 'Light of the Emperor');
  assert.deepEqual(a.sections, ['CP Cost']);
  assert.equal(a.instruction.kind, 'change-to');
  assert.equal(a.text, '2CP');
  const [b] = parseErrata(['DATASHEETS', 'Canoness, Canoness with Jump Pack – Sacred Command Ability', 'Replace with the following:', '‘New text.’']);
  assert.equal(b.targetKind, 'ability');
  assert.equal(b.target, 'Sacred Command');
  assert.equal(b.datasheet, 'Canoness, Canoness with Jump Pack');
});

test('a quoted block missing its closing quote stops at the next heading', () => {
  const src = [
    'DATASHEETS',
    'Tanglefoot Grenades Stratagem, Effect Section',
    'Change to:',
    '\'Select one visible enemy unit within 12" of your unit. When that enemy',
    'unit declares a charge, that enemy unit has -1 to charge rolls.',
    'SIEGE REGIMENT DETACHMENT',
    'Artillery Support Detachment Rule, Creeping Barrage',
    'Change to:',
    '‘Roll one D6 for each enemy unit.’',
  ];
  const es = parseErrata(src);
  assert.equal(es.length, 2);
  assert.equal(es[0].unclosed, true);
  assert.doesNotMatch(es[0].text, /SIEGE|Detachment Rule|Change to/);
  assert.equal(es[1].target, 'Artillery Support');
  assert.deepEqual(es[1].sections, ['Creeping Barrage']);
  assert.equal(es[1].context, 'SIEGE REGIMENT DETACHMENT');
  assert.equal(es[1].text, 'Roll one D6 for each enemy unit.');
});

test('a closing quote typed as an opening one still closes the block', () => {
  const es = parseErrata([
    'DATASHEETS',
    'Foo Stratagem, Effect Section',
    'Change to:',
    '‘Do the thing.‘',
    'Bar Stratagem, Effect Section',
    'Change to:',
    '‘Other.’',
  ]);
  assert.equal(es.length, 2);
  assert.equal(es[0].text, 'Do the thing.');
  assert.equal(es[0].unclosed, undefined);
});

test('a block missing its closing quote stops before the next "<target> / Change to:"', () => {
  const es = parseErrata([
    'DATASHEETS',
    'Termagants, Skulking Horrors Ability',
    'Change to:',
    "'In your opponent's Movement phase, this unit can make a Normal move",
    'of up to D6".',
    'Trygon, Subterranean Tunnels Ability',
    'Change to:',
    '‘ In your Movement phase, it can use a subterranean tunnel.’',
  ]);
  assert.equal(es.length, 2);
  assert.equal(es[0].unclosed, true);
  assert.doesNotMatch(es[0].text, /Trygon|Subterranean/);
  assert.match(es[0].text, /up to D6"\.$/);
  assert.equal(es[1].datasheet, 'Trygon');
  assert.equal(es[1].target, 'Subterranean Tunnels');
  assert.equal(es[1].text, 'In your Movement phase, it can use a subterranean tunnel.');
});
