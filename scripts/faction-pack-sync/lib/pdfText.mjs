import fs from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const tidy = s => s
  .replace(/‑/g, '-')
  .replace(/\s+([,.;:!?)])/g, '$1')
  .replace(/\(\s+/g, '(')
  .replace(/[ \t]+/g, ' ')
  .trim();

export function toLines(items) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  let cur = null;
  for (const it of sorted) {
    if (cur && Math.abs(it.y - cur.y) < 3) {
      const glue = cur.t.endsWith(' ') || it.s.startsWith(' ') ? '' : ' ';
      cur.t += glue + it.s;
    } else {
      cur = { y: it.y, t: it.s };
      lines.push(cur);
    }
  }
  return lines.map(l => tidy(l.t)).filter(Boolean);
}

export function toColumns(items, width) {
  const half = width * 0.49; // right columns start at ~0.4994 of the width on some packs
  return [toLines(items.filter(i => i.x < half)), toLines(items.filter(i => i.x >= half))];
}

/**
 * Per page, two arrays of lines: left half and right half of the page.
 * @returns {Promise<{pageNumber: number, columns: [string[], string[]]}[]>}
 */
export async function extractPages(pdfPath) {
  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const doc = await getDocument({ data, useSystemFonts: true, verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items
      .filter(i => i.str.trim())
      .map(i => ({ s: i.str, x: i.transform[4], y: vp.height - i.transform[5] }));
    pages.push({ pageNumber: n, columns: toColumns(items, vp.width) });
  }
  return pages;
}

/** Lines of one page in reading order for this tool: left column, then right column. */
export const pageLines = page => [...page.columns[0], ...page.columns[1]];
