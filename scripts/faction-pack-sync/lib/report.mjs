/** Apply the edits of every 'apply' plan to `faction` (mutates and returns it). */
export function applyEdits(faction, plans) {
  for (const p of plans) {
    if (p.status !== 'apply') continue;
    for (const { path, value } of p.edits) {
      let node = faction;
      for (const key of path.slice(0, -1)) node = node[key];
      node[path.at(-1)] = value;
    }
  }
  return faction;
}

/**
 * @param {{factionId: string, version: string, plans: import('./plan.mjs').Plan[]}[]} results
 */
export function renderReport(results) {
  const by = status => results.flatMap(r => r.plans.filter(p => p.status === status).map(p => ({ r, p })));
  const applied = by('apply');
  const already = by('already');
  const manual = by('manual');
  const fresh = by('new-content');
  const recheck = applied.filter(({ p }) => p.effectRecheck);
  const list = (items, fmt) => (items.length ? items.map(fmt).join('\n') : '_none_');
  const line = ({ r, p }) => `- **${r.factionId}** (v${r.version}) ${p.label}`;
  return [
    '# Faction Pack apply report',
    '',
    `Applied: ${applied.length} · Already applied: ${already.length} · Manual: ${manual.length} · New content: ${fresh.length}`,
    '',
    '## Applied',
    list(applied, x => [line(x), ...x.p.edits.map(e => `  - \`${e.path.join('.')}\`\n    - before: ${e.before ?? ''}\n    - after:  ${e.value}`)].join('\n')),
    '',
    '## Already applied', list(already, line), '',
    '## Needs manual review', list(manual, x => `${line(x)} — ${x.p.reason}`), '',
    '## Effect needs re-check',
    'The text changed; the stored `effect`/`options` (Mathhammer) was NOT touched.',
    list(recheck, line), '',
    '## New content candidates', list(fresh, x => `${line(x)} — ${x.p.reason}`), '',
  ].join('\n');
}
