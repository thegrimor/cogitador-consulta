import fs from 'node:fs';
import crypto from 'node:crypto';
import { manifestPath } from './paths.mjs';

/** @returns {Record<string, {version: string, legalFrom: string, sha256: string, url: string}>} */
export function loadManifest() {
  if (!fs.existsSync(manifestPath())) return {};
  return JSON.parse(fs.readFileSync(manifestPath(), 'utf8'));
}

export function saveManifest(m) {
  const sorted = Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(manifestPath(), JSON.stringify(sorted, null, 2) + '\n', 'utf8');
}

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
