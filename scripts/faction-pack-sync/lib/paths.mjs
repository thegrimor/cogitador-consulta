import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(here, '..', '..', '..');
export const FACTIONS_DIR = path.join(REPO_ROOT, 'public', 'data', 'factions');
export const PDF_DIR = path.join(REPO_ROOT, 'public', 'data', 'pdf');
export const FP_DIR = path.join(REPO_ROOT, 'scripts', 'faction-pack-sync');
export const DUMPS_DIR = path.join(FP_DIR, 'dumps');
export const NEW_CONTENT_DIR = path.join(FP_DIR, 'new-content');
export const REPORTS_DIR = path.join(FP_DIR, 'reports');
// FP_MANIFEST lets tests point at a temp file; read at call time, not import time.
export const manifestPath = () => process.env.FP_MANIFEST || path.join(FP_DIR, 'manifest.json');
