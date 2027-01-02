// The detachments a pack reprints in full against ours: stratagem list, CP and text, enhancements
// and detachment rules. Errata to codex detachments are errataAudit's job.
import { clean } from './auditText.mjs';

const n = s => clean(s).toLowerCase().normalize('NFD').replace(/\bstrength\b/g,'s').replace(/\btoughness\b/g,'t').replace(/\b(and|or|characteristic|each time|of)\b/g,'').replace(/[^a-z0-9+]/g,'')

/** @param pageText lines per page  @param toc from parseToc  @param data {detachments, stratagems, enhancements} */
export function auditDetachments(pageText, toc, data) {
  const { detachments: dets = [], stratagems: strats = [], enhancements: enh = [] } = data
  let det = 0, st = 0, en = 0, ab = 0
  const starts=toc.detachments.filter(d=>!/imperial armour/i.test(d.name))
  const res=[]
  for(const d of starts){
    const next=Math.min(...[...toc.detachments.map(x=>x.page),toc.rulesUpdates,toc.datasheets?.[0]?.page,999].filter(p=>p&&p>d.page))
    let lines=[];for(let p=d.page;p<Math.min(next,d.page+3);p++){if(pageText[p-1])lines.push(...pageText[p-1])}
    lines=lines.map(l=>l.replace(/\uFFFD/g,'').trim()).filter(l=>l&&!/^\d{1,3}$/.test(l))
    const j=dets.find(x=>n(x.name)===n(d.name))
    if(!j){res.push(`DESTACAMENTO no está en JSON: ${d.name} (p${d.page})`);continue}
    det++
    const all=n(lines.join(' '))
    const heads=lines.map((l,i)=>({i,l})).filter(x=>/\bSTRATAGEM$/.test(x.l)&&x.l===x.l.toUpperCase()).map(x=>({i:x.i,name:lines[x.i-1].replace(/\s*\d\s*CP$/,'')}))
    const ps=heads.map((h,k)=>{const end0=k+1<heads.length?heads[k+1].i-1:lines.length
      let body=lines.slice(h.i+1,end0); const pre=lines[h.i-1]
      const cpm=[pre,...body].map(l=>l.match(/(?:^|\s)(\d)\s*CP(?:$|\s)/)).find(Boolean)
      const w=body.findIndex(l=>/^WHEN:/.test(l)); let end=body.findIndex((l,i)=>i>w&&/^(ENHANCEMENTS|DETACHMENT RULES?|STRATAGEMS|UPGRADE\b)/.test(l)); if(end<0)end=body.length
      return {name:h.name,cp:cpm?+cpm[1]:null,text:body.slice(w,end).filter(l=>!/^\d\s*CP$/.test(l)).join(' ').replace(/(^|\s)\dCP(?=\s)/g,' ')}})
    const mine=strats.filter(x=>x.detachmentId===j.id)
    if(!ps.length) res.push(`${d.name}: no leo estratagemas`)
    for(const p of ps){const m=mine.find(x=>n(x.name)===n(p.name)); if(!m){res.push(`${d.name} · estratagema del pack que no tenemos: ${p.name}`);continue}
      st++
      if(p.cp!==null&&+m.cpCost!==p.cp) res.push(`${d.name} · ${p.name}: PC ${m.cpCost}, pack ${p.cp}`)
      const a=n(m.description).replace(/(when|target|effect|restrictions):?/g,''), b=n(p.text).replace(/(when|target|effect|restrictions):?/g,'')
      if(a!==b&&!b.startsWith(a)&&!b.includes(a)){let L=0;while(a[L]&&a[L]===b[L])L++; res.push(`${d.name} · ${p.name}: texto  JSON«${a.slice(Math.max(0,L-30),L+60)}» PACK«${b.slice(Math.max(0,L-30),L+60)}»`)}}
    for(const m of mine) if(ps.length&&!ps.some(p=>n(p.name)===n(m.name))) res.push(`${d.name} · estratagema nuestra que no está en el pack: ${m.name}`)
    const me=enh.filter(x=>x.detachmentId===j.id)
    for(const e of me){en++; if(!all.includes(n(e.name.replace(/\s*\(?upgrade\)?$/i,'')))) res.push(`${d.name} · mejora nuestra que no está en el pack: ${e.name}`)
      else { const t=clean(e.description).split(/(?<=[.:])\s+|▪|•/).filter(x=>n(x).length>12&&!all.includes(n(x))); if(t.length) res.push(`${d.name} · mejora ${e.name}: no está igual «${t[0].trim().slice(0,140)}»`)}}
    // pack enhancements: count "X only" clauses
    const ei=lines.findIndex(l=>/^ENHANCEMENTS/.test(l))
    if(ei>=0){const seg=lines.slice(ei+1,(heads.find(h=>h.i>ei)?.i-1||lines.length)).join(' '); const c=(seg.match(/\b(model|unit) only\b/g)??[]).length; if(c&&c!==me.length) res.push(`${d.name}: mejoras en pack ${c}, en JSON ${me.length}`)}
    for(const a of j.abilities??[]){ab++; const t=clean(a.description).split(/(?<=[.:])\s+|▪|•/).filter(x=>n(x).length>20&&!all.includes(n(x))); if(t.length) res.push(`${d.name} · regla ${a.name}: ${t.length} frases no están igual, p.ej. «${t[0].trim().slice(0,160)}»`)}
  }
  return { findings: res, checked: det }
}
