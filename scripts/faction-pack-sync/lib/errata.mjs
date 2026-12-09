// Parse the "Rules Updates" pages of a Faction Pack into structured errata entries.
// Input is the line list produced by pdfText.mjs (left column then right column per page).

const HEADINGS = new Set(['ARMY RULES', 'DATASHEETS', 'FAQS', 'UPDATES']);
const isHeading = l => HEADINGS.has(l) || /^[A-Z][A-Z0-9’' &-]*\sDETACHMENT$/.test(l);
const OPEN = /^[‘'`]\s*/;
const CLOSE = /[’‘']\s*\.?\s*$/;
const STATS = /^(Strength|AP|Range|Attacks|Damage|Toughness|Save|Wounds|Leadership|OC|Move|Weapon Skill|Ballistic Skill|WS|BS)$/i;
const KIND = { enhancement: 'enhancement', stratagem: 'stratagem', 'detachment rule': 'detachment-rule', ability: 'ability' };

const unquote = s => s.trim().replace(/^[‘'`"“]\s*/, '').replace(/\s*[’'"”]?\.?$/, '').trim();
const stripPg = s => s.replace(/\s*\(pg\.?\s*\d+\)/gi, '');

function joinLines(lines, keepBreaks) {
  let out = '';
  lines.forEach((l, i) => {
    if (i === 0) out = l;
    else if (keepBreaks || /^[▪•]/.test(l) || /^(TARGET|EFFECT|WHEN|RESTRICTIONS):/.test(l)) out += '\n' + l;
    else out += ' ' + l;
  });
  return out.trim();
}

/** Read a quoted block starting at lines[i] (whose text may be overridden by `first`). */
function readQuoted(lines, i, first) {
  if (i >= lines.length || !OPEN.test(first)) return null;
  const buf = [];
  let cur = first.replace(OPEN, '');
  let idx = i;
  for (;;) {
    if (CLOSE.test(cur)) { buf.push(cur.replace(CLOSE, '').trim()); return { lines: buf.filter(Boolean), next: idx + 1 }; }
    buf.push(cur);
    idx += 1;
    if (idx >= lines.length || buf.length > 40) return null;
    cur = lines[idx].trim();
    // The pack sometimes omits the closing quote: never read into the next heading.
    if (isHeading(cur)) return { lines: buf.filter(Boolean), next: idx, unclosed: true };
    // ...or into the next entry: "<target line(s)>" followed by "Change to:" / "Add the following:".
    if (/^(Change to|Replace with the following|Add the following):?(\s|$)/i.test(cur) && buf.length > 1) {
      let cut = buf.length - 1; // buf[cut] is the target line (lines[i + cut])
      while (cut > 1 && !/[.!?"”’)]\s*$/.test(buf[cut - 1])) cut -= 1; // wrapped target: keep walking up
      return { lines: buf.slice(0, cut).filter(Boolean), next: i + cut, unclosed: true };
    }
  }
}

function parseTarget(raw, context) {
  const t = raw.replace(/\s+/g, ' ').trim();
  const none = { target: '', sections: [], targetKind: 'unknown', datasheet: null };
  if (!t) return none;
  if (context === 'DATASHEETS' && / [–—] /.test(t)) {
    const [left, right] = t.split(/ [–—] /);
    const ab = /^(.*?)\s+Ability$/i.exec(right);
    if (ab) return { target: ab[1], sections: [], targetKind: 'ability', datasheet: left };
    return { target: '', sections: [right.replace(/\s+sections?$/i, '')], targetKind: 'datasheet-section', datasheet: left };
  }
  const sec = s => s.split(/\s+and\s+|,\s*/).map(x => x.trim()).filter(Boolean);
  let m = /^(.*?)\s+(Enhancement|Stratagem|Detachment Rule|Ability)(?:,\s*(.+?)(?:\s+Sections?)?)?$/i.exec(t);
  if (m) {
    const kind = KIND[m[2].toLowerCase()];
    let name = m[1];
    let datasheet = null;
    if (kind === 'ability' && name.includes(',')) {
      const k = name.lastIndexOf(',');
      datasheet = name.slice(0, k).trim();
      name = name.slice(k + 1).trim();
    }
    return { target: name, sections: m[3] ? sec(m[3]) : [], targetKind: kind, datasheet };
  }
  m = /^(.*?),\s*(.+?)\s+Sections?$/i.exec(t);
  if (m) return { target: m[1], sections: sec(m[2]), targetKind: context === 'ARMY RULES' ? 'army-rule' : 'unknown', datasheet: null };
  if (t.includes(',')) {
    const k = t.indexOf(',');
    const left = t.slice(0, k).trim();
    const right = t.slice(k + 1).trim();
    if (context === 'ARMY RULES') return { target: left, sections: [right], targetKind: 'army-rule', datasheet: null };
    return { target: right, sections: [], targetKind: 'unknown', datasheet: left };
  }
  return { ...none, target: t, targetKind: context === 'ARMY RULES' ? 'army-rule' : 'unknown' };
}

/**
 * @typedef {{kind: 'change-to'|'replace-with'|'add-following'|'add-inline'|'change-x-to-y'|'set-stat'|'unknown', from?: string, to?: string, stat?: string, value?: string}} Instruction
 * @typedef {{context: string, target: string, sections: string[], targetKind: string, datasheet: string|null, instruction: Instruction, text: string|null, raw: string, tainted?: boolean}} ErrataEntry
 * @param {string[]} lines
 * @returns {ErrataEntry[]}
 */
export function parseErrata(lines) {
  const out = [];
  let context = '';
  let pending = [];
  let afterTable = false;

  const push = (instruction, text, extraRaw, unclosed) => {
    const entry = {
      context,
      ...parseTarget(pending.join(' '), context),
      instruction,
      text: text == null ? null : stripPg(text),
      raw: [...pending, ...extraRaw].join('\n'),
    };
    if (unclosed) entry.unclosed = true;
    if (afterTable) { entry.tainted = true; afterTable = false; }
    out.push(entry);
    pending = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || /^[.\s]*$/.test(line)) continue;
    if (isHeading(line)) {
      if (line === 'FAQS') break;
      if (line !== 'UPDATES') context = line;
      pending = [];
      continue;
    }

    const block = /^Change to:?$/i.test(line) ? 'change-to'
      : /^Replace with the following:?$/i.test(line) ? 'replace-with'
      : /^Add the following:?$/i.test(line) ? 'add-following' : null;
    if (block) {
      const r = readQuoted(lines, i + 1, (lines[i + 1] ?? '').trim());
      if (r) {
        push({ kind: block }, joinLines(r.lines, block === 'add-following'), [line, ...r.lines], r.unclosed);
        i = r.next - 1;
      } else push({ kind: 'unknown' }, null, [line]);
      continue;
    }

    const inline = /^Add\s+([‘'`].*)$/.exec(line);
    if (inline) {
      const r = readQuoted(lines, i, inline[1]);
      if (r) {
        push({ kind: 'add-inline' }, joinLines(r.lines, false).trim(), [line], r.unclosed);
        i = r.next - 1;
      } else push({ kind: 'unknown' }, null, [line]);
      continue;
    }

    const ci = /^Change to\s+([‘'`].*)$/i.exec(line);
    if (ci) {
      const r = readQuoted(lines, i, ci[1]);
      if (r) { push({ kind: 'change-to' }, joinLines(r.lines, false), [line], r.unclosed); i = r.next - 1; }
      else push({ kind: 'unknown' }, null, [line]);
      continue;
    }

    if (/^Change the following .*:$/i.test(line)) {
      push({ kind: 'unknown' }, null, [line]);
      afterTable = true;
      continue;
    }

    const cx = /^Change\s+(.+?)\s+to\s+(.+?)\.?$/.exec(line);
    if (cx && !/:$/.test(line)) {
      if (STATS.test(cx[1])) push({ kind: 'set-stat', stat: cx[1], value: unquote(cx[2]) }, null, [line]);
      else push({ kind: 'change-x-to-y', from: unquote(cx[1]), to: unquote(cx[2]) }, null, [line]);
      continue;
    }

    if (/^(Remove|Delete|Change|Replace|Add|Insert)\b/.test(line)) {
      push({ kind: 'unknown' }, null, [line]);
      continue;
    }
    pending.push(line);
  }
  return out;
}
