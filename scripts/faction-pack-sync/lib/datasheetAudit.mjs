// Every datasheet a pack prints against the same datasheet of our JSON: profile, invulnerable save,
// weapons, keywords, abilities and wargear options. Layout-dependent: a finding means "look at the page".
import { squash as n } from './auditText.mjs';
import { glue, rows as text } from './pdfItems.mjs';

const str = rs => rs.map(r => r.its.map(i => i.s).join(' ')).join(' ')

/** @param extracted from extractItems  @param ownSheets datasheets the faction can field */
export function auditDatasheets(extracted, sheets) {
  const res={checked:0,missing:[],unparsed:[],diffs:{}}
  const pages=extracted.map(pg=>glue(pg.items.filter(i=>!i.struck)).map(i=>({...i,w:pg.width,len:i.w})))
  for(let p=0;p<pages.length;p++){
    const it=pages[p]
    if(!it.some(i=>/^(RANGED|MELEE) WEAPONS$/.test(i.s))||!it.some(i=>i.s==='OC')) continue
    const k=it[0].w/538.583
    const q=it.map(i=>({...i,x:i.x/k,y:i.y/k,h:i.h/k}))
    const title=str(text(q.filter(i=>i.y<52&&i.h>=8&&i.x<340))).trim()
    const legends=it.some(i=>/L E G E N D S|LEGENDS/.test(i.s)&&i.y<it[0].w/538.583*40)
    if(legends) continue // Legends datasheets are out of scope
    const ds=sheets.find(d=>n(d.name)===n(title))
    if(!ds){res.missing.push(title);continue}
    res.checked++
    const d=[]
    const left=q.filter(i=>i.x<335), right=q.filter(i=>i.x>=335)
    const back=pages[p+1]?.some(i=>/UNIT COMPOSITION/.test(i.s))?pages[p+1].map(i=>({...i,x:i.x/k,y:i.y/k,h:i.h/k})):[]
    // stats
    const oc=left.find(i=>i.s==='OC')
    const profs=text(left.filter(i=>i.h>=11&&i.y>oc.y&&i.y<115&&i.x<=oc.x+15)).map(r=>r.its.map(i=>i.s.replace(/\s/g,''))).filter(r=>r.length===6)
    const mine=ds.models.map(m=>[m.M,m.T,m.Sv,m.W,m.Ld,m.OC].map(String))
    if(!profs.length) res.unparsed.push(title+': stats')
    for(const pr of profs) if(!mine.some(m=>m.map(n).join('|')===pr.map(n).join('|'))) d.push(`stats PDF M/T/Sv/W/Ld/OC ${pr.join(' ')} · JSON ${mine.map(m=>m.join(' ')).join(' / ')}`)
    // invuln
    const inv=q.find(i=>/INVULNERABLE SAVE/.test(i.s)&&i.h>=8)
    const iv=inv&&q.filter(i=>/^\d\+\*?$/.test(i.s.trim())&&Math.abs(i.y-inv.y)<9).sort((a,b)=>Math.abs(a.x-inv.x)-Math.abs(b.x-inv.x))[0]
    const mi=[...new Set(ds.models.map(m=>String(m.invSv||'').replace(/[+*-]/g,'')))].filter(Boolean)
    const pi=iv?iv.s.replace(/[+*]/g,''):''
    if((pi||'')!==(mi[0]||'')) d.push(`invulnerable PDF ${pi||'—'} · JSON ${mi.join('/')||'—'}`)
    const ranged=left.some(i=>/Against ranged attacks only/i.test(i.s))
    if(ranged&&!ds.models.some(m=>m.invSvRangedOnly)) d.push('invulnerable solo contra disparos (sin marcar)')
    // weapons
    const heads=left.filter(i=>/^(RANGED|MELEE) WEAPONS$/.test(i.s)).sort((a,b)=>a.y-b.y)
    const kw=left.find(i=>/^KEYWORDS/.test(i.s))
    const seen=new Set()
    heads.forEach((h,hi)=>{
      const end=heads[hi+1]?.y-4||kw?.y-4||340
      const sec=left.filter(i=>i.y>h.y+4&&i.y<end)
      const nums=text(sec.filter(i=>i.x>=178&&i.h>=5.5)).filter(r=>r.its.length>=6&&/^(\d+"|Melee|N\/A)$/.test(r.its[0].s.trim()))
      const lines=text(sec).map(r=>({y:r.y,its:r.its.filter(i=>i.x<178)})).filter(r=>r.its.length)
      const prose=new Set(text(sec).filter(r=>r.its.some(i=>i.x<178&&/^:/.test(i.s.trim())||i.x<178&&/:$/.test(i.s.trim()))).map(r=>r.y))
      const W=nums.map(r=>({r,name:[],tags:[]}))
      for(const l of lines){ if([...prose].some(y=>l.y>=y-2)&&!nums.some(r=>Math.abs(r.y-l.y)<=6)) continue
        const best=W.map(w=>[Math.abs(w.r.y-l.y),w]).sort((a,b)=>a[0]-b[0])[0]; if(!best||best[0]>12) continue
        const small=l.its.every(i=>i.h<6.4), s=l.its.map(i=>i.s).join('')
        ;(small||/^\[/.test(s.trim())?best[1].tags:best[1].name).push(l.its.map(i=>i.s).join(l.its.length>1?' ':'')) }
      for(const w of W){
        let name=w.name.join(' '), tags=w.tags.join(' ')
        const m=name.match(/\[.*$/); if(m){tags=m[0]+tags;name=name.slice(0,m.index)}
        const [range,A,bs,s,ap,D]=w.r.its.map(i=>i.s.trim())
        if(!name.trim()){res.unparsed.push(title+': arma sin nombre');continue}
        const melee=/MELEE/.test(h.s)
        const cand=ds.weapons.filter(x=>'A'in x&&n(x.name)===n(name))
        const x=cand.find(x=>(x.type==='Melee')===melee)
        if(!x){d.push(`arma en PDF y no en JSON: ${name.trim()} (${range} A${A} ${bs} F${s} AP${ap} D${D} ${tags})`);continue}
        seen.add(x)
        const tg=t=>String(t).replace(/[\[\]]/g,'').split(',').map(n).filter(Boolean).sort().join(',')
        const ch=[]
        const cmp=(f,a,b)=>{if(n(String(a).replace('-','m'))!==n(String(b).replace('-','m')))ch.push(`${f} ${b}→${a}`)}
        cmp('alcance',range.replace('"',''),String(x.range).replace('"',''));cmp('A',A,x.A);cmp('HP',bs.replace('+',''),String(x.bsWs).replace('+',''));cmp('F',s,x.S);cmp('AP',ap,x.AP);cmp('D',D,x.D)
        if(tg(tags)!==tg(x.description)) ch.push(`reglas [${x.description}]→${tags||'[]'}`)
        if(ch.length) d.push(`${x.name}: ${ch.join(', ')} (JSON→PDF)`)
      }
    })
    for(const x of ds.weapons) if('A'in x&&!seen.has(x)) d.push(`arma en JSON y no en PDF: ${x.name}`)
    // keywords
    const kwl=str(text(left.filter(i=>kw&&i.y>=kw.y-3&&i.y<kw.y+30))).replace(/^.*?KEYWORDS[^:]*:/,'').replace(/‑/g,'-')
    const pk=kwl.replace(/ - /g,'-').split(/,|\|/).map(s=>s.replace(/^.*:/,'')).map(n).filter(Boolean)
    const jk=ds.keywords.map(n)
    const km=pk.filter(x=>!jk.includes(x)), ke=jk.filter(x=>!pk.includes(x))
    if(/ALL MODELS|:/.test(kwl)) res.unparsed.push(title+': keywords por modelo')
    else if(km.length||ke.length) d.push(`keywords: faltan [${km}] sobran [${ke}]`)
    // abilities
    const rt=n(str(text(right))), all=n(str(text(q))+' '+str(text(back.filter(i=>i.x<270)))+' '+str(text(back.filter(i=>i.x>=270))))
    const names=text(right).map(r=>r.its[0]).filter(i=>i.x<345&&i.h<9).map(i=>i.s.match(/^([^:]{3,60}):/)?.[1]).filter(s=>s&&!/^(CORE|FACTION|\d)/.test(s))
    const jn=ds.abilities.map(a=>n(a.name))
    for(const a of names) if(!jn.some(j=>j.startsWith(n(a))||n(a).startsWith(j))) d.push(`habilidad en PDF y no en JSON: ${a}`)
    for(const a of ds.abilities){ if(a.type==='Core'||a.type==='Faction'||/code chivalric|strategic commander/i.test(a.name)) continue
      if(!all.includes(n(a.name.replace(/\(.*\)/,'')))) {d.push(`habilidad en JSON y no en PDF: ${a.name}`);continue}
      const t=n(a.description); if(t&&!all.includes(t)&&!rt.includes(t)){ let L=0; const i=all.indexOf(t.slice(0,25)); if(i>=0) while(t[L]===all[i+L]&&L<t.length)L++
        d.push(`texto distinto en "${a.name}"${i>=0?` · desde: …JSON«${t.slice(Math.max(0,L-20),L+40)}» PDF«${all.slice(i+Math.max(0,L-20),i+L+40)}»`:' · no localizado'}`) } }
    // loadout + options
    if(back.length){ const bl=n(str(text(back.filter(i=>i.x<270)))), br=n(str(text(back.filter(i=>i.x>=270))))
      for(const o of ds.options??[]) for(const piece of String(o.description).split(/<\/?(?:ul|li)[^>]*>|<br\s*\/?>/)){const t=n(piece.replace(/^\*+/,'')); if(t.length>8&&!bl.includes(t)&&!br.includes(t)&&!/^none$/.test(t)) d.push(`opción no está igual en PDF: ${piece.replace(/<[^>]*>/g,'').slice(0,120)}`)} }
    if(d.length) res.diffs[ds.name]=d
  }
  return res
}
