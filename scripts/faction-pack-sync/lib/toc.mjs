const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/**
 * Parse the contents page (page 1) of a Faction Pack.
 * @param {string[]} lines
 */
export function parseToc(lines) {
  const out = { version: '', legalFrom: '', detachments: [], datasheets: [], rulesUpdates: null, legends: null };
  let section = null;
  let inContents = false;
  for (const raw of lines) {
    const line = raw.trim();
    const v = /FACTION PACK:\s*VERSION\s*([\d.]+)/i.exec(line);
    if (v) out.version = v[1];
    const d = /Legal for matched play from\s+(\d+)\w*\s+([A-Za-z]+)\s+(\d{4})/i.exec(line);
    if (d) {
      const m = MONTHS.indexOf(d[2].toLowerCase()) + 1;
      if (m) out.legalFrom = `${d[3]}-${String(m).padStart(2, '0')}-${String(+d[1]).padStart(2, '0')}`;
    }
    if (/^CONTENTS$/i.test(line)) { inContents = true; continue; }
    if (!inContents) continue;
    // "Name ......... 7": dot leaders arrive as dots or U+FFFD.
    const m = /^(.*?)[\s.�·…]*\s(\d{1,3})$/.exec(line);
    if (!m) continue;
    const name = m[1].replace(/[.�·…\s]+$/, '').trim();
    const page = Number(m[2]);
    if (!name) continue;
    if (/^detachments$/i.test(name)) { section = 'detachments'; continue; }
    if (/^datasheets$/i.test(name)) { section = 'datasheets'; continue; }
    if (/^rules updates$/i.test(name)) { out.rulesUpdates = page; section = null; continue; }
    if (/^legends datasheets$/i.test(name)) { out.legends = page; section = null; continue; }
    if (section) out[section].push({ name, page });
  }
  return out;
}
