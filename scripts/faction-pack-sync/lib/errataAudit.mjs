// Did the errata reach our data? Three checks that `apply.mjs` cannot make: text the pack struck out
// and we still show, new text we do not hold, and abilities replaced by another one by name.
import { allStrings, coverage, squash } from './auditText.mjs';
import { rows } from './pdfItems.mjs';

/** Struck-through runs, consecutive ones of a column joined. */
export function struckRuns(pages) {
  const runs = [];
  for (const page of pages) {
    const all = rows(page.items);
    let last = null;
    for (const side of [false, true]) {
      for (const row of all) {
        const its = row.its.filter(i => i.struck && (i.x >= page.width * 0.49) === side);
        if (!its.length) continue;
        const text = its.map(i => i.s).join(' ');
        const before = row.its.filter(i => !i.struck && i.x < its[0].x && (i.x >= page.width * 0.49) === side).map(i => i.s).join(' ');
        if (last && last.side === side && row.y - last.y < 16) { last.text += ` ${text}`; last.y = row.y; }
        else { last = { page: page.pageNumber, side, y: row.y, text, before }; runs.push(last); }
      }
    }
  }
  return runs;
}

const KEYWORD = /^\[?\s*(blast|ignores cover|lance|assault|heavy|precision|hazardous|lethal hits|devastating wounds|twin-linked|torrent)(\s*\d)?\s*[\],]*$/i;

export function auditStruck(pages, data) {
  const json = squash(allStrings(data));
  const out = [];
  for (const run of struckRuns(pages)) {
    const kw = run.text.trim().match(KEYWORD);
    if (kw) {
      // "Weapon name [KEYWORD]": the name sits on the same row, before the struck keyword.
      const name = squash(run.before.replace(/\[.*$/, ''));
      const carriers = data.datasheets.flatMap(d => d.weapons
        .filter(w => name && squash(w.name) === name && squash(w.description).includes(squash(kw[1])))
        .map(() => d.name));
      if (carriers.length) out.push(`p${run.page}: el pack tacha [${kw[1].toUpperCase()}] de «${run.before.replace(/\[.*$/, '').trim()}» y sigue en: ${carriers.join(', ')}`);
    } else if (squash(run.text).length >= 20 && json.includes(squash(run.text))) {
      out.push(`p${run.page}: texto tachado que seguimos mostrando: «${run.text.trim().slice(0, 160)}»`);
    }
  }
  return [...new Set(out)];
}

const INSTRUCTION = /(Change[^:]{0,60}to|Replace[^:]{0,30}with[^:]{0,20}|Add[^:]{0,40})\s*:/;
const END = /(Change( to| the following)?|Replace[^:]*|Add[^:]*|Remove[^:]*)\s*:?\s*$/;
const HEADER = /(Ability|Stratagem|Enhancement|Detachment Rule|Section|DETACHMENT|FAQS)\b.{0,20}$/;

/** @param lines the Rules Updates text, struck runs already left out */
export function auditNewText(lines, data) {
  const json = squash(allStrings(data));
  const out = [];
  lines.forEach((line, i) => {
    if (!INSTRUCTION.test(line)) return;
    const body = [line.slice(line.indexOf(':') + 1)];
    for (let j = i + 1; j < Math.min(i + 30, lines.length); j++) {
      const t = lines[j];
      if (END.test(t) || (HEADER.test(t) && !/[a-z]\.$/.test(t))) break;
      body.push(t);
      if (/[.:][’']\s*$/.test(t)) break;
    }
    const missing = body.join(' ').split(/(?<=[.:])\s|▪|■|▫/)
      .filter(s => (s.match(/\S+/g)?.length ?? 0) >= 7 && coverage(s, json) < 0.7);
    if (missing.length) out.push(`${lines.slice(Math.max(0, i - 2), i + 1).join(' ').slice(-90)} → no está: «${missing[0].trim().slice(0, 150)}»`);
  });
  return [...new Set(out)];
}

/** "Unit A, Unit B, X Ability / Replace with the following: 'Name (…): …'" → each unit has ability Name. */
export function auditReplacedAbilities(lines, datasheets) {
  const out = [];
  lines.forEach((line, i) => {
    if (!/Replace with the following\s*:/i.test(line)) return;
    const name = lines.slice(i, i + 3).join(' ').match(/following\s*:\s*[‘']\s*([^:(]{3,40}?)\s*(?:\([^)]*\))?\s*:/i)?.[1];
    if (!name) return;
    const head = squash(lines.slice(Math.max(0, i - 4), i).join(' ').split(/[.’']\s*(?=[A-Z])/).at(-1));
    // Longest names first, each consumed, so "Hive Tyrant" inside "Winged Hive Tyrant" is not counted twice.
    let rest = head;
    for (const d of [...datasheets].sort((a, b) => b.name.length - a.name.length)) {
      const key = squash(d.name);
      if (!rest.includes(key)) continue;
      rest = rest.replaceAll(key, ' ');
      if (!d.abilities.some(a => squash(a.name).startsWith(squash(name)))) out.push(`${d.name}: falta la habilidad «${name}» que sustituye a la antigua`);
    }
  });
  return [...new Set(out)];
}
