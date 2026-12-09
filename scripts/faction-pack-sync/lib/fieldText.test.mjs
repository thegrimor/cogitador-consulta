import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sameText, toFieldText, splitStratagem, joinStratagem, applySections } from './fieldText.mjs';
import { FACTIONS_DIR } from './paths.mjs';

const dg = JSON.parse(fs.readFileSync(path.join(FACTIONS_DIR, 'death-guard.json'), 'utf8'));
const shambling = dg.stratagems.find(s => s.id === 'shambling-wall').description;
const stinking = dg.stratagems.find(s => /stinking/i.test(s.name)).description;

test('sameText ignores page refs, tags, quotes, case', () => {
  assert.ok(sameText('that enemy unit is Afflicted (pg 71).', 'that enemy unit is Afflicted.'));
  assert.ok(sameText('a friendly <span class="kwb">DEATH</span> <span class="kwb">GUARD</span> unit', 'a friendly Death Guard unit'));
  assert.ok(sameText('opponent’s phase', "opponent's phase"));
  assert.ok(!sameText('within 6"', 'within 8"'));
});

test('toFieldText: plain mode title-cases keywords', () => {
  const out = toFieldText('DEATH GUARD model only. Each time a PLAGUE LEGIONS unit from your army is set up, worsen the BS by 1, D3+3 wounds.', 'Death Guard model only.');
  assert.equal(out, 'Death Guard model only. Each time a Plague Legions unit from your army is set up, worsen the BS by 1, D3+3 wounds.');
});

test('toFieldText: kwb mode wraps each keyword word, leaves brackets alone', () => {
  const out = toFieldText('a friendly DEATH GUARD unit has [LETHAL HITS]', '<span class="kwb">X</span>');
  assert.equal(out, 'a friendly <span class="kwb">DEATH</span> <span class="kwb">GUARD</span> unit has [LETHAL HITS]');
});

test('toFieldText: apostrophes and bullets', () => {
  assert.equal(toFieldText("the opponent's unit", 'x'), 'the opponent’s unit');
  assert.equal(toFieldText('Do:\n▪ one\n▪ two', 'x'), null);
});

test('stratagem split/join round-trips and covers the standard shape', () => {
  let split = 0, total = 0;
  for (const f of fs.readdirSync(FACTIONS_DIR)) {
    const d = JSON.parse(fs.readFileSync(path.join(FACTIONS_DIR, f), 'utf8'));
    for (const s of d.stratagems ?? []) {
      total++;
      const p = splitStratagem(s.description);
      if (p) { split++; assert.equal(joinStratagem(p), s.description, `${f}:${s.id}`); }
    }
  }
  assert.ok(split >= 1050, `only ${split}/${total} split`);
});

test('applySections replaces only the named part', () => {
  const out = applySections(shambling, ['Effect'], 'Plain effect with a DEATH GUARD unit.');
  const keep = shambling.slice(0, shambling.indexOf('<b>EFFECT:</b>'));
  assert.ok(out.startsWith(keep));
  assert.match(out, /<b>EFFECT:<\/b> Plain effect with a <span class="kwb">DEATH<\/span> <span class="kwb">GUARD<\/span> unit\.$/);
});

test('applySections handles labelled multi-section text and refuses mismatches', () => {
  const out = applySections(stinking, ['Target', 'Effect'], 'TARGET: One friendly DEATH GUARD VEHICLE unit.\nEFFECT: Select one enemy unit.');
  assert.ok(out.startsWith(stinking.slice(0, stinking.indexOf('<b>TARGET:</b>'))));
  assert.match(out, /<b>TARGET:<\/b> One friendly Death Guard Vehicle unit\.<br><br><b>EFFECT:<\/b> Select one enemy unit\.$/);
  assert.equal(applySections(stinking, ['Target', 'Effect'], 'no labels here'), null);
  assert.equal(applySections('not a stratagem', ['Effect'], 'x'), null);
  assert.equal(applySections(stinking, ['CP Cost'], 'x'), null);
});

test('toFieldText closes PDF spacing around minus signs and ranges', () => {
  assert.equal(toFieldText('that use is - 1 CP, on a 2 - 5', 'x'), 'that use is -1 CP, on a 2-5');
});

test('toFieldText tidies PDF spacing around slashes and hyphenated words', () => {
  assert.equal(toFieldText('the Fire Overwatch / Heroic Intervention rule, Battle - shocked', 'x'), 'the Fire Overwatch/Heroic Intervention rule, Battle-shocked');
});
