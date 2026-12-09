import { factionIdFromTitle } from './names.mjs';

/**
 * @param {{h: string, txt: string}[]} cards  PDF links with their visible title
 * @param {string[]} factionIds
 * @returns {{packs: {factionId: string, title: string, url: string}[], others: {title: string, url: string}[]}}
 */
export function classifyLinks(cards, factionIds) {
  const packs = [];
  const others = [];
  const seen = new Set();
  for (const { h, txt } of cards) {
    if (seen.has(h)) continue;
    seen.add(h);
    const factionId = factionIdFromTitle(txt, factionIds);
    if (factionId) packs.push({ factionId, title: txt, url: h });
    else others.push({ title: txt, url: h });
  }
  if (!packs.length) throw new Error('no faction packs found (page layout changed or not rendered?)');
  return { packs, others };
}
