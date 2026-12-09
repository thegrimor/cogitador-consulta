// Text helpers: compare pack text with stored text, and convert pack text to the format of the
// field it replaces (HTML with kwb spans, or plain text with Title Case keywords).

const PG = /\s*\(pg\.?\s*\d+\)/gi;
const NOT_KEYWORDS = new Set(['CP', 'BS', 'WS', 'OC', 'AP', 'FNP', 'LD', 'SV']);

const normalise = s => String(s)
  .replace(/<[^>]*>/g, '')
  .replace(PG, '')
  .replace(/[‘’`]/g, "'")
  .replace(/[“”]/g, '"')
  .replace(/\s+([,.;:!?)])/g, '$1')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

export const sameText = (a, b) => normalise(a) === normalise(b);

const isKeywordWord = w => w.length >= 2 && !NOT_KEYWORDS.has(w) && !/^D\d+$/.test(w);
const KEYWORD = /\b[A-Z][A-Z0-9’'-]*[A-Z0-9]\b/g;

/** Apply `fn` to every ALL-CAPS word outside [bracketed ability names]. */
function mapKeywords(text, fn) {
  return text
    .split(/(\[[^\]]*\])/)
    .map(part => (part.startsWith('[') ? part : part.replace(KEYWORD, w => (isKeywordWord(w) ? fn(w) : w))))
    .join('');
}

const titleCase = w => w[0] + w.slice(1).toLowerCase();

/**
 * Convert pack text to the shape of `existing`. Returns null when the text cannot be represented
 * safely (bullet lists), so the caller reports it instead of guessing.
 */
export function toFieldText(newText, existing) {
  if (/[▪•]/.test(newText)) return null;
  let t = newText.replace(PG, '').replace(/\s*\n\s*/g, ' ').trim();
  t = t.replace(/(\d)\s-\s(\d)/g, '$1-$2').replace(/(^|\s)-\s(\d)/g, '$1-$2').replace(/\s\/\s/g, '/').replace(/([A-Za-z]) - ([a-z])/g, '$1-$2').replace(/([A-Za-z])['‘]/g, '$1’').replace(/(\d)”/g, '$1"').replace(/(\d)“/g, '$1"');
  return /class="kwb"/.test(existing)
    ? mapKeywords(t, w => `<span class="kwb">${w}</span>`)
    : mapKeywords(t, titleCase);
}

const LABELS = ['when', 'target', 'effect', 'restrictions'];
const SPLIT = /^<b>WHEN:<\/b> ((?:(?!<br><br><b>)[\s\S])*)<br><br><b>TARGET:<\/b> ((?:(?!<br><br><b>)[\s\S])*)<br><br><b>EFFECT:<\/b> ((?:(?!<br><br><b>)[\s\S])*)(?:<br><br><b>RESTRICTIONS:<\/b> ((?:(?!<br><br><b>)[\s\S])*))?$/;

/** @returns {{when: string, target: string, effect: string, restrictions: string|null} | null} */
export function splitStratagem(html) {
  const m = SPLIT.exec(html);
  return m ? { when: m[1], target: m[2], effect: m[3], restrictions: m[4] ?? null } : null;
}

export function joinStratagem(p) {
  let out = `<b>WHEN:</b> ${p.when}<br><br><b>TARGET:</b> ${p.target}<br><br><b>EFFECT:</b> ${p.effect}`;
  if (p.restrictions != null) out += `<br><br><b>RESTRICTIONS:</b> ${p.restrictions}`;
  return out;
}

/**
 * Replace the named sections of a stratagem description with `newText`.
 * One section: the whole text goes there. Several: the text must carry "LABEL:" markers for exactly those sections.
 * Returns null when the description is not the standard shape or the sections do not line up.
 */
export function applySections(html, sections, newText) {
  const parts = splitStratagem(html);
  if (!parts) return null;
  const keys = sections.map(s => s.toLowerCase());
  if (!keys.length || keys.some(k => !LABELS.includes(k)) || (keys.includes('restrictions') && parts.restrictions == null)) return null;
  const values = {};
  if (keys.length === 1) {
    values[keys[0]] = newText;
  } else {
    const found = [...newText.matchAll(/(?:^|\n)(WHEN|TARGET|EFFECT|RESTRICTIONS):\s*/g)];
    if (found.map(f => f[1].toLowerCase()).join() !== keys.join()) return null;
    found.forEach((f, i) => {
      const end = i + 1 < found.length ? found[i + 1].index : newText.length;
      values[f[1].toLowerCase()] = newText.slice(f.index + f[0].length, end).trim();
    });
  }
  for (const [k, v] of Object.entries(values)) {
    const converted = toFieldText(v, html);
    if (converted == null) return null;
    parts[k] = converted;
  }
  return joinStratagem(parts);
}

/** True when `needle` (ignoring tags, quotes, case, page refs) is already part of `haystack`. */
export const containsText = (haystack, needle) => normalise(haystack).includes(normalise(needle));
