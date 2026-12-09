// Which Faction Packs the downloads page listed on the last `fp-fetch`. extract/apply only touch
// these: public/data/pdf also holds older PDFs (superseded codex-era packs) that must never be applied.
import fs from 'node:fs';
import path from 'node:path';
import { PDF_DIR } from './paths.mjs';

const file = () => path.join(PDF_DIR, 'fp-current.json');

export const saveCurrent = ids => fs.writeFileSync(file(), JSON.stringify([...ids].sort(), null, 2) + '\n');

/** @returns {string[]} */
export function loadCurrent() {
  if (!fs.existsSync(file())) throw new Error('public/data/pdf/fp-current.json missing: run `npm run fp-fetch` first');
  return JSON.parse(fs.readFileSync(file(), 'utf8'));
}
