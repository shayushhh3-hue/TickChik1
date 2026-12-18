// The price refresh: which symbols, fetch, write quotes/latest. Shared by the hourly job and the on-demand function.
import {fetchAll, buildQuotesDoc, timedFetch, PXMEM} from './quotes.js';
import {applySplits} from './splits.js';
import {usOpen, ilOpen, anyOpen, lastSession} from './market.js';

// 29.11 (the owner: less load on Yahoo): a security whose market is closed, whose close of the last session was taken
// after the market settled (meta.fin), is asked again only once in six hours
export const KEEP_MS=6*60*60e3, SETTLE_MS=40*60e3;
export function pxKeep(old,symbols,now,map={}){const kept=new Map(), t=now.getTime(), was=new Date(t-SETTLE_MS);
  const settled={us:!usOpen(now)&&!usOpen(was),il:!ilOpen(now)&&!ilOpen(was)}, want={us:lastSession('us',now),il:lastSession('il',now)};
  for(const s of symbols){const m=((old&&old.meta)||{})[s]; if(!m||!m.fin||m.est||!m.date||!(((old.prices||{})[s])>0))continue;
    const k=m.ccy==='ILS'?'il':!m.ccy&&(m.src==='yahoo'||m.src==='finnhub'||m.src==='nasdaq')?'us':''; if(!k||!settled[k]||!want[k]||m.date<want[k])continue;
    const f=Date.parse(m.fin); if(!(t-f<KEEP_MS)||!(t-f>=0))continue; kept.set(s,k)}
  return {kept,settled}}

// 30.11: one price run at a time per store. A run that outlived its timeout (a source outage) used to run beside the next
// one, and whichever wrote last put back its own older prices and an older updatedAt; a second caller now joins the run
const RUNNING=new WeakMap();
export function refreshQuotes(fs,opts){const cur=RUNNING.get(fs); if(cur)return cur;
  const p=refreshOnce(fs,opts).finally(()=>RUNNING.delete(fs)); RUNNING.set(fs,p); return p}
async function refreshOnce(fs,{fetch:f=timedFetch,now=new Date(),log=()=>{},reason=''}={}){
  const [P,S,Q,W]=await Promise.all([fs.getDoc('portfolio/main'),fs.getDoc('settings/main'),fs.getDoc('quotes/latest'),Promise.resolve().then(()=>fs.listDocs('watch')).catch(()=>[])]);
  const positions=(P.exists&&P.data.positions)||[];
  const syms=new Set(positions.map(p=>p.sym).filter(Boolean));
  // under the cap, holdings come first (the owner's, then the partners'), then bookmarks, the rest of the watch lists, and
  // the securities of the savings goals (kept apart from the portfolio, priced all the same)
  let heldN=0; for(const k of ['held','marks','syms','pots']){for(const w of W)for(const s of ((w.data||{})[k]||[]))if(typeof s==='string'&&/^[A-Z0-9.\-^]{1,12}$/.test(s))syms.add(s); if(k==='held')heldN=syms.size}
  const map=(S.exists&&S.data.symMap)||{};
  // 18.12 (the court, T-09): the cap cuts the watch lists only; a held security is always priced (held come first in syms)
  // shortcut: past 120 held the free source's load is not measured (40 asked on 18.12, 33 held); measure before the pilot grows past 20
  const symbols=[...syms].slice(0,Math.max(120,heldN));
  log(`fetching ${symbols.length} symbols${reason?' ('+reason+')':''}; ${heldN} held, ${syms.size} wanted, cap 120 (held never cut), ${syms.size-symbols.length} cut`);   // 16.12 (the court, T-09): counts only, no names; past the cap the held ones are cut too
  // 5.11: the background (indices, futures, markets) once in a quarter of an hour; the holdings every run
  // 29.11: while no market trades the background is asked every half hour
  const old=Q.exists?Q.data:{}, ctx=!old.mktsAt||now.getTime()-Date.parse(old.mktsAt)>=(anyOpen(now)?14:29)*60e3;
  const {kept,settled}=pxKeep(old,symbols,now,map), ask=symbols.filter(s=>!kept.has(s));
  if(kept.size)log(`${kept.size} of ${symbols.length} not asked: their market is closed and the close is in hand`);
  // a fund's price of a day comes out that evening: during the day, the day before is its latest
  const wIl=lastSession('il',now), fundWant=wIl?lastSession('il',new Date(Date.parse(wIl+'T12:00:00Z')-864e5)):'';
  const fetched=await fetchAll(ask,{positions,map,fetch:f,log,ctx,mem:f===timedFetch?PXMEM:null,now:now.getTime(),fundWant});
  const doc=buildQuotesDoc({prev:Q.exists?Q.data:{},fetched,symbols,positions,now,usOpen:usOpen(now),ilOpen:ilOpen(now),kept,settled});
  if(reason)doc.lastReason=reason;
  // 6.11: a split written to the quotes while this run fetched (the catch-up check) is kept, not overwritten by the older copy
  try{const cur=await fs.getDoc('quotes/latest'); const cs=(cur&&cur.exists&&cur.data&&cur.data.splits)||{}; doc.splits={...cs,...(doc.splits||{})}}catch(e){}
  await fs.setDoc('quotes/latest',doc);
  // 6.11: a split found in this run is applied once to the units, the saved prices and the price alerts of everyone holding it
  try{const nw=Object.fromEntries(Object.entries(doc.splits||{}).filter(([k,v])=>!((old.splits||{})[k]&&old.splits[k].d===v.d)));
    if(Object.keys(nw).length){log(`split found: ${Object.entries(nw).map(([k,v])=>`${k} ${v.r} (${v.d})`).join(', ')}`); if(fs.pathsUnder||fs.getDoc)applySplits(fs,nw,{now,log})}}catch(e){log('split: '+(e&&e.message||e))}
  const got=Object.keys(fetched.quotes).length+Object.keys(fetched.index).length;
  log(`wrote quotes/latest: ${got}/${ask.length} fetched${kept.size?`, ${kept.size} kept (market closed)`:''}, ${fetched.errors.length} errors, usdIls ${doc.usdIls}, ${doc.priceLabel}`);
  return {symbols:symbols.length,fetched:got+kept.size,asked:ask.length,errors:fetched.errors,updatedAt:doc.updatedAt,usdIls:doc.usdIls,priceLabel:doc.priceLabel};
}
