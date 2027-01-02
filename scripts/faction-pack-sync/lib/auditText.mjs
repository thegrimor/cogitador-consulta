// Pure helpers of the audit: text normalisation, coverage and strikethrough geometry.
export const clean = s => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&emsp;/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** Letters, digits and "+" only, accents dropped. */
export const squash = s => clean(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9+]/g, '');

const words = s => clean(s).toLowerCase().replace(/[‑-]/g, '').match(/[a-z0-9]+/g) ?? [];

/** Share (0..1) of the 5-word runs of `sentence` found in `haystack` (a squash()ed text). */
export function coverage(sentence, haystack) {
  const w = words(sentence);
  if (w.length < 5) return haystack.includes(w.join('')) ? 1 : 0;
  const grams = w.slice(0, w.length - 4).map((_, i) => w.slice(i, i + 5).join(''));
  return grams.filter(g => haystack.includes(g)).length / grams.length;
}

/** Every string of a JSON value, joined. */
export function allStrings(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return Object.values(value).map(allStrings).join(' ');
  return '';
}

/** Whether a horizontal rule crosses the middle of a text item (both with y growing downwards). */
export function isStruck(item, rules) {
  if (item.w <= 6) return false;
  const top = item.y - item.h;
  const covered = rules
    .filter(r => r.y > top + item.h * 0.4 && r.y < top + item.h * 0.85)
    .reduce((sum, r) => sum + Math.max(0, Math.min(item.x + item.w, r.x1) - Math.max(item.x, r.x0)), 0);
  return covered > item.w * 0.5;
}
