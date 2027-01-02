// Positioned text of every page of a pack, with struck-through items flagged. pdfText.mjs only keeps
// lines; the audit needs positions (tables) and the drawn rules (a struck text is a removed text).
import fs from 'node:fs';
import { getDocument, OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { isStruck } from './auditText.mjs';

/** Thin horizontal rules drawn on a page, in viewport coordinates. */
function horizontalRules(opList, viewport) {
  const rules = [];
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const add = (x0, y0, x1, y1) => {
    const a = viewport.convertToViewportPoint(...Util.applyTransform([x0, y0], ctm));
    const b = viewport.convertToViewportPoint(...Util.applyTransform([x1, y1], ctm));
    if (Math.abs(a[1] - b[1]) < 0.2 && Math.abs(a[0] - b[0]) > 4 && Math.abs(a[0] - b[0]) < viewport.width * 0.45) {
      rules.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y: (a[1] + b[1]) / 2 });
    }
  };
  opList.fnArray.forEach((fn, i) => {
    const args = opList.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = Util.transform(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (args[0]) ctm = Util.transform(ctm, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    // A strikethrough is a stroked hairline no wider than a column; table bars are fills and the
    // decorative rules of a datasheet cross the page.
    else if (fn === OPS.constructPath && opList.fnArray[i + 1] === OPS.stroke) {
      const [ops, coords] = args;
      let c = 0, from = null;
      for (const op of ops) {
        if (op === OPS.rectangle) {
          const [x, y, w, h] = coords.slice(c, c += 4);
          add(x, y, x + w, y + h);
        } else if (op === OPS.moveTo) from = coords.slice(c, c += 2);
        else if (op === OPS.lineTo) {
          const to = coords.slice(c, c += 2);
          if (from) add(from[0], from[1], to[0], to[1]);
          from = to;
        } else if (op === OPS.curveTo) c += 6;
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) c += 4;
      }
    }
  });
  return rules;
}

/** @returns {Promise<{pageNumber:number, width:number, items:{x:number,y:number,w:number,h:number,s:string,struck:boolean}[]}[]>} */
export async function extractItems(pdfPath) {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(pdfPath)), useSystemFonts: true, verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const raw = (await page.getTextContent()).items
      .filter(i => i.str.trim())
      .map(i => ({ x: i.transform[4], y: vp.height - i.transform[5], h: Math.abs(i.transform[3]), w: i.width, s: i.str.replace(/‑/g, '-') }));
    const rules = horizontalRules(await page.getOperatorList(), vp);
    for (const it of raw) it.struck = isStruck(it, rules);
    pages.push({ pageNumber: n, width: vp.width, items: raw });
    page.cleanup();
  }
  await doc.destroy();
  return pages;
}

/** Joins the runs a hyphen or a font change splits inside one word ("-", "2"): stat tables need it. */
export function glue(items) {
  const out = [];
  for (const it of [...items].sort((a, b) => Math.round(a.y) - Math.round(b.y) || a.x - b.x)) {
    const last = out.at(-1);
    if (last && Math.abs(last.y - it.y) < 1 && it.x - (last.x + last.w) < 1.2 && it.x >= last.x) {
      last.s += it.s;
      last.w = it.x + it.w - last.x;
    } else out.push({ ...it });
  }
  return out;
}

/** Items grouped into visual rows, top to bottom, each row left to right. */
export function rows(items) {
  const out = [];
  for (const it of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = out.find(r => Math.abs(r.y - it.y) <= 3);
    if (row) row.its.push(it); else out.push({ y: it.y, its: [it] });
  }
  for (const r of out) r.its.sort((a, b) => a.x - b.x);
  return out;
}

export const rowsText = items => rows(items).map(r => r.its.map(i => i.s).join(' ')).join(' ');
