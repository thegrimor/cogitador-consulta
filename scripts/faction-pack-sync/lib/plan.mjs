// Turn one parsed erratum into a plan against a faction JSON object. Pure: never mutates `faction`.
import { normName } from './names.mjs';
import { sameText, containsText, toFieldText, applySections } from './fieldText.mjs';

/**
 * @typedef {{status: 'apply'|'already'|'manual'|'new-content', reason?: string, edits?: {path: (string|number)[], value: string}[], effectRecheck?: boolean, label: string}} Plan
 */

const BULLETS = /[▪•]/;
const manual = (label, reason) => ({ status: 'manual', reason, label });

/** Pack text sometimes opens with the rule's own name ("Agent of Discord: Once per turn…"); the JSON keeps the name apart. */
const stripNamePrefix = (text, name) => {
  const prefix = `${name}:`;
  return name && text.toLowerCase().startsWith(prefix.toLowerCase()) ? text.slice(prefix.length).trim() : text;
};

function findOne(list, pick, what) {
  const idxs = list.map((_, i) => i).filter(i => pick(list[i]));
  if (!idxs.length) return { reason: `${what} not found` };
  if (idxs.length > 1) return { reason: `ambiguous: ${idxs.length} matches for ${what}` };
  return { index: idxs[0] };
}

function locate(entry, faction, detachment) {
  const name = normName(entry.target);
  switch (entry.targetKind) {
    case 'stratagem':
    case 'enhancement': {
      const key = entry.targetKind === 'stratagem' ? 'stratagems' : 'enhancements';
      const r = findOne(faction[key], x => normName(x.name) === name && (!detachment || x.detachmentId === detachment.id), `"${entry.target}"`);
      if (r.reason) return r;
      const entity = faction[key][r.index];
      return { targets: [{ path: [key, r.index, 'description'], current: entity.description, entity }] };
    }
    case 'detachment-rule': {
      if (!detachment) return { reason: 'detachment rule without a detachment heading' };
      const di = faction.detachments.indexOf(detachment);
      const r = findOne(detachment.abilities ?? [], x => normName(x.name) === name, `"${entry.target}"`);
      if (r.reason) return r;
      const entity = detachment.abilities[r.index];
      return { targets: [{ path: ['detachments', di, 'abilities', r.index, 'description'], current: entity.description, entity }] };
    }
    case 'ability': {
      if (!entry.datasheet) return { reason: 'ability without a datasheet name' };
      const targets = [];
      for (const dsName of entry.datasheet.split(/,\s*/)) {
        const d = findOne(faction.datasheets, x => normName(x.name) === normName(dsName), `datasheet "${dsName}"`);
        if (d.reason) return d;
        const sheet = faction.datasheets[d.index];
        const a = findOne(sheet.abilities ?? [], x => normName(x.name) === name, `ability "${entry.target}" on ${dsName}`);
        if (a.reason) return a;
        const entity = sheet.abilities[a.index];
        targets.push({ path: ['datasheets', d.index, 'abilities', a.index, 'description'], current: entity.description, entity });
      }
      return { targets };
    }
    case 'army-rule':
      return { reason: 'army rule (structured HTML), edit by hand' };
    default:
      return { reason: `unsupported target (${entry.targetKind})` };
  }
}

function newValue(entry, t) {
  const ins = entry.instruction;
  const strat = entry.targetKind === 'stratagem';
  switch (ins.kind) {
    case 'replace-with':
      return { reason: '"Replace with" swaps the whole rule (name included), edit by hand' };
    case 'change-to': {
      if (BULLETS.test(entry.text ?? '')) return { reason: 'text contains a bullet list (stored lists are HTML)' };
      if (strat) {
        if (!entry.sections.length) return { reason: 'whole-stratagem replacement not supported' };
        const v = applySections(t.current, entry.sections, entry.text);
        return v == null ? { reason: 'stratagem shape or sections not supported' } : { value: v };
      }
      if (entry.sections.length) return { reason: `section "${entry.sections.join('+')}" not supported for ${entry.targetKind}` };
      if (/<div/.test(t.current)) return { reason: 'structured HTML field, edit by hand' };
      const v = toFieldText(stripNamePrefix(entry.text, t.entity.name), t.current);
      return v == null ? { reason: 'text cannot be converted safely' } : { value: v };
    }
    case 'add-inline': {
      if (strat || entry.sections.length) return { reason: 'add-inline on a section is not supported' };
      if (/<div/.test(t.current)) return { reason: 'structured HTML field, edit by hand' };
      if (containsText(t.current, entry.text)) return { value: t.current };
      const add = toFieldText(entry.text, t.current);
      return add == null ? { reason: 'text cannot be converted safely' } : { value: `${t.current} ${add}`.trim() };
    }
    case 'change-x-to-y': {
      const n = t.current.split(ins.from).length - 1;
      if (n === 0) return t.current.includes(ins.to) ? { value: t.current } : { reason: `"${ins.from}" not found in current text` };
      if (n > 1) return { reason: `"${ins.from}" occurs ${n} times, cannot tell which to change` };
      return { value: t.current.split(ins.from).join(ins.to) };
    }
    default:
      return { reason: `unsupported instruction (${ins.kind})` };
  }
}

// A pack heading that leaked into the text: "<name> Enhancement/Stratagem/Ability/Detachment Rule[, section]" + "Change to", or a bare section heading.
const CONTAMINATED = /\b(Enhancement|Stratagem|Ability|Detachment Rule)(,[^.]{0,40})?\s+(Change to|Replace with the following|Add the following)\b|\b(DATASHEETS|ARMY RULES)\b|\b[A-Z][A-Z’' -]+ DETACHMENT\b/;

/** @returns {Plan} */
export function planEntry(entry, faction) {
  const label = `${entry.context} / ${entry.datasheet ? entry.datasheet + ': ' : ''}${entry.target}${entry.sections.length ? ` [${entry.sections.join('+')}]` : ''}`;
  if (entry.tainted) return manual(label, 'follows a characteristic table (target text unreliable)');
  if (entry.unclosed) return manual(label, 'quoted text has no closing quote in the pack (end of the text unreliable)');
  if (entry.text && CONTAMINATED.test(entry.text)) return manual(label, 'extracted text contains another entry’s heading (parser cut is unreliable)');

  let detachment = null;
  const dm = /^(.*)\sDETACHMENT$/.exec(entry.context);
  if (dm) {
    detachment = faction.detachments.find(d => normName(d.name) === normName(dm[1])) ?? null;
    if (!detachment) return { status: 'new-content', reason: `detachment "${dm[1]}" is not in the JSON`, label };
  }

  const loc = locate(entry, faction, detachment);
  if (loc.reason) return manual(label, loc.reason);

  const edits = [];
  for (const t of loc.targets) {
    const v = newValue(entry, t);
    if (v.reason) return manual(label, v.reason);
    if (!sameText(t.current, v.value) && t.current !== v.value) edits.push({ path: t.path, value: v.value, before: t.current });
  }
  if (!edits.length) return { status: 'already', label };
  const effectRecheck = loc.targets.some(t => t.entity.effect || t.entity.options);
  return { status: 'apply', edits, effectRecheck, label };
}
