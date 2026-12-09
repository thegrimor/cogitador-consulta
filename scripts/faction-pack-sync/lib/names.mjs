// Name normalisation shared by every faction-pack-sync module.

/** Lowercase, accents stripped, apostrophes and every non-alphanumeric run removed. */
export function normName(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’‘'`]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

/** "Faction Pack: T'au Empire" -> "tau-empire" (null when the title matches no faction id). */
export function factionIdFromTitle(title, factionIds) {
  const rest = String(title).replace(/^\s*faction pack\s*:\s*/i, '');
  if (rest === title) return null;
  const n = normName(rest);
  return factionIds.find(id => normName(id) === n) ?? null;
}
