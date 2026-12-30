// The scheduled work, as functions over the store. The page itself (run headless) computes the daily point, the
// alerts and the reports, so their numbers are the same as in the browser.
import {withPage, applyWrites} from './headless.js';
import {sendAllowed, mailAllowed, mailAllowedFor, wrapHtml, esc} from './mail.js';
import {partnerView} from './store.js';
import {refreshQuotes} from '../shared/pxjob.js';
import {reconcileSplits} from '../shared/splits.js';
import {pressureSection} from './pressure.js';
import {healthCheck} from './health.js';
import {confirmSplits, symbolChanges} from './fmp.js';
import {tickerFor, BENCH, PROXY, isIlFund, mayaFundSeries, stooqSeries, stooqHist, nasdaqHist, MINOR} from '../shared/quotes.js';
import {ilParts} from '../shared/market.js';
import {comoveOf, comoveBigOf, longtermOf, monthlyCloses} from '../shared/comove.js';
import {defaultUniverse} from './research.js';

const UA='Mozilla/5.0 (compatible; tik-chik/1.0)';
// every call out has a time limit, so one site that hangs cannot hold up the whole night (and every job queued after it)
const fetchFor=(ms)=>(u,o={})=>globalThis.fetch(u,{...o,signal:o.signal||AbortSignal.timeout(ms)});
// the owner's documents the page needs to run headless (nothing of the partners is read)
export const OWNER_DOCS=['portfolio/main','plan/main','settings/main','history/main','history/prices','history/daily','quotes/latest','research/latest','research/candidates','research/longterm','research/comove','research/news','research/newsx','alerts/ack','alerts/state','journal/main','alerts/pulse','news/state','research/insiders','research/ecocal'];
export function ownerDocs(store){const out={}; for(const p of OWNER_DOCS){const d=store.getDoc(p); if(d.exists)out[p]=d.data} return out}
const ownerUser=store=>{const o=store.users().find(u=>u.role==='owner'); return {uid:o?o.id:'owner',email:o?o.email:'',owner:true}};

export async function pricesTask(store,{log,reason='שעתי'}={}){const r=await refreshQuotes(store,{log,reason}); try{await confirmSplits(store,{log})}catch(e){} return r}   // 8.11: a split found is checked with FMP

// 23:50: the day's point (by the page), the close series of held and followed securities, the US snapshot for search
export async function nightlyTask(store,{log,maxSeries=160,pull=true}={}){
  const docs=ownerDocs(store), now=new Date();
  if(docs['portfolio/main']&&docs['quotes/latest']){
    const {writes,errs}=await withPage(docs,ownerUser(store),async pg=>{await pg.evaluate(()=>document.getElementById('tab_history').click());await pg.waitForTimeout(2500);return true});
    if(errs.length)log('page errors:',errs.slice(0,3).join(' | '));
    log(`daily point: ${await applyWrites(store,writes,p=>p==='history/daily')} write(s)`);
  }else log('no portfolio or quotes yet; the daily point waits');
  // 18.12 (the court, T-15): every other account gets its day's point too, by the same page on its own documents, so a
  // month has its days without the person signing in. Only its own daily is written; the store merges by the day's key
  {let n=0, users=0; for(const u of store.users({test:true})){if(u.role==='owner')continue;
    try{const d=partnerDocs(store,u), dp=`data/users/${u.id}/daily`; if(!d[`data/users/${u.id}/portfolio`]||!d['quotes/latest'])continue;
      const {writes}=await withPage(d,{uid:u.id,email:u.email,owner:false,u},async pg=>{await pg.evaluate(()=>document.getElementById('tab_history').click());await pg.waitForTimeout(2500);return true});
      const w=await applyWrites(store,writes,p=>p===dp); n+=w; if(w)users++}
    catch(e){log(`daily point (${u.id}) failed: ${e&&e.message||e}`)}}
    log(`daily point: ${n} write(s) for ${users} other account(s)`)}
  if(!pull){log('close series: paused (PULL_OFF)'); return}   // 6.12: the daily point is the server's own; the series are pulled
  // 25.10: everybody's holdings (the owner's and the guests'), funds and index trackers too: the control tab's "moves
  // together" and "shakes the portfolio" need a series for every one of them
  const held=((docs['portfolio/main']||{}).positions||[]).map(x=>x.sym);
  for(const p of store.pathsUnder('data/users'))if(/\/portfolio$/.test(p))for(const x of ((store.getDoc(p).data||{}).positions||[]))if(x&&x.sym)held.push(x.sym);
  // 23.12 (the three systems' plan, phase 2): a Tel Aviv security held by its bare number had no closes at all. The free
  // source does not know numbers, so it is asked only when the map says how the source calls it
  const map=((docs['settings/main']||{}).symMap)||{};
  const keys=new Set(held.filter(s=>/^[A-Z][A-Z.\-]{0,5}$/.test(s)||isIlFund(s)||PROXY[s]||/^TLV:[A-Z0-9]{1,7}$/.test(s)||(/^\d{5,9}$/.test(s)&&map[s]))), heldN=keys.size;
  for(const w of store.listDocs('watch'))for(const k of ['syms','marks','held','seen'])for(const s of ((w.data||{})[k]||[]))if(/^[A-Z][A-Z.\-]{0,5}$|^TLV:[A-Z0-9]{1,7}$/.test(s))keys.add(s);
  let ok=0, yahooOff=false, stooqOff=false, stooqBad=0; const fails=[], until=Date.now()+12*60e3; Y429=0;
  const usShare=k=>/^[A-Z]{1,5}([.\-][A-Z])?$/.test(k)&&!PROXY[k];
  // 22.12 (round 2, U-17, ARC2-03): the held first, each night from the oldest series (missing first): the time limit cut the
  // same ones every night; then the watch lists, in their order
  const age=k=>{const o=store.getDoc('quotes/c_'+k.replace(':','_')); return o.exists&&o.data&&o.data.updatedAt?Date.parse(o.data.updatedAt)||0:0};
  const order=[...[...keys].slice(0,heldN).sort((a,b)=>age(a)-age(b)),...[...keys].slice(heldN)];
  for(const key of order.slice(0,Math.max(maxSeries,heldN))){   // 18.12 (the court, T-09): the cap cuts the watch lists only
    if(Date.now()>until){fails.push('stopped after 12 minutes');break}
    const t=PROXY[key]?PROXY[key].index:key.startsWith('TLV:')?(map[key]||key.slice(4)+'.TA'):tickerFor(key,null,map);
    const old=store.getDoc('quotes/c_'+key.replace(':','_')), oldW=old.exists&&old.data&&old.data.w&&old.data.wAt&&now-Date.parse(old.data.wAt)<7*864e5?old.data.w:null;
    try{let d, w=null, src='Yahoo Finance';
      // a mutual fund: its official prices from Maya (a year of days); a share or a tracker: Yahoo, then Stooq for a US share.
      // 1.11: the weekly series is asked once a week, not every night (half the calls); after three rate limits in a row,
      // Yahoo is left alone for the rest of the run and the US shares come from Stooq
      if(isIlFund(key)){d=await mayaFundSeries(key,{pageSize:300}); src='מאיה (הבורסה)'; if(!d.d.length)throw new Error('Maya: no prices')}
      // 5.11: a US share from Stooq first (the year by day with its volumes and five years by week, in one request); Yahoo
      // only when Stooq has nothing
      else if(usShare(key)&&!stooqOff&&await (async()=>{try{const h=await stooqHist(t,{now}); d={d:h.d,c:h.c,...(h.v?{v:h.v}:{})}; w=h.w&&h.w.d.length>=3?h.w:null; src='Stooq'; return true}catch(e){if(/daily limit/.test(e.message)||(/timeout|abort|HTTP|fetch failed/i.test((e.name||'')+' '+(e.message||''))&&++stooqBad>=2)){if(!stooqOff)fails.push('Stooq: '+(e.message||e)+', the rest from Yahoo'); stooqOff=true} return false}})()){}   // 22.12 (U-17): a Stooq that does not answer cost 12 seconds a security
      else{try{if(yahooOff)throw Object.assign(new Error('Yahoo rate-limited this run'),{rate:true}); d=await series(t,'1y','1d'); if(oldW)w=oldW; else try{w=await series(t,'5y','1wk')}catch(e){if(e.rate)Y429++}}
        catch(e){if(Y429>=3&&!yahooOff){yahooOff=true; fails.push('Yahoo: rate-limited, the rest from Stooq')} if(!/^[A-Z][A-Z.\-]{0,5}$/.test(key))throw e; d=await stooqSeries(t); src='Stooq'; if(oldW)w=oldW}}
      const doc={...(old.exists?old.data:{}),key,d:d.d,c:d.c,...(d.v?{v:d.v}:{}),updatedAt:now.toISOString(),source:src}; if(w&&w.d.length>=3){doc.w=w; if(w!==oldW)doc.wAt=now.toISOString()}
      store.setDoc('quotes/c_'+key.replace(':','_'),doc); ok++}
    catch(e){fails.push(key+': '+e.message)}
    await new Promise(r=>setTimeout(r,yahooOff?150:600));
  }
  log(`close series: ${ok}/${Math.min(keys.size,Math.max(maxSeries,heldN))} (${heldN} held, ${keys.size} wanted, cap ${maxSeries})${fails.length?'; failed: '+fails.slice(0,5).join(' | '):''}`);
  // 6.11: a split the live prices did not catch, from the saved daily prices against the fresh series (shared/splits.js)
  try{reconcileSplits(store,{now,log})}catch(e){log('splits: '+(e&&e.message||e))}
  try{await confirmSplits(store,{now,log})}catch(e){}
  try{await symbolChanges(store,{now,log})}catch(e){}   // 9.11: renamed and merged tickers (FMP), once a day
  try{await usSnapshot(store,now,log)}catch(e){log('US snapshot failed:',e.message)}
  try{comoveTask(store,{log})}catch(e){log('comove failed:',e.message)}
}
// From the close series the night holds: the groups that move together (research/comove), the long-term ties
// (research/longterm) and the month-end closes (history/prices), for every security anyone holds. The Hebrew group
// names mirror the page's GROUPS; a group of mixed kinds is named by its members.
const GROUP_HE={tech:'טכנולוגיה',fin:'פיננסים',ind:'תעשייה וביטחון',health:'בריאות',cons:'צריכה ונדל״ן',space:'חלל',etf:'קרנות סל (ארה״ב ועולם)',il:'ישראל (קרנות ומדדים)'};
export function comoveTask(store,{log=console.log}={}){
  const now=new Date(), held=new Set(), names={};
  const P=store.getDoc('portfolio/main'); for(const x of ((P.exists&&P.data.positions)||[]))if(x&&x.sym){held.add(x.sym); if(x.group)names[x.sym]=x.group}
  for(const p of store.pathsUnder('data/users'))if(/\/portfolio$/.test(p))for(const x of ((store.getDoc(p).data||{}).positions||[]))if(x&&x.sym){held.add(x.sym); if(x.group&&!names[x.sym])names[x.sym]=x.group}
  const series={}; for(const k of held){const d=store.getDoc('quotes/c_'+k.replace(':','_')); series[k]=d.exists&&d.data&&d.data.d&&d.data.d.length>=10?d.data:null}
  const withData=Object.keys(series).filter(k=>series[k]);
  const cm=comoveOf(series,{names,groupNames:GROUP_HE}); store.setDoc('research/comove',{...cm,source:'Yahoo Finance',updatedAt:now.toISOString()});
  const weekly=Object.fromEntries(withData.filter(k=>series[k].w&&series[k].w.d&&series[k].w.d.length>=100).map(k=>[k,series[k].w]));
  const lt=longtermOf(weekly); store.setDoc('research/longterm',{...lt,source:'Yahoo Finance',updatedAt:now.toISOString()});
  const PX=store.getDoc('history/prices'), px=monthlyCloses(Object.fromEntries(withData.map(k=>[k,series[k]])),PX.exists?PX.data:{},{until:now.toISOString()});
  store.setDoc('history/prices',{...(PX.exists?PX.data:{}),...px,updatedAt:now.toISOString(),source:'Yahoo Finance'});
  log(`comove: ${cm.groups.length} group(s), ${cm.pairs.length} pair(s) together, ${cm.opposite.length} opposite, ${cm.solo.length} independent, ${cm.nodata.length} without data; long-term ${lt.count} pair(s); ${px.months.length} months of closes for ${Object.keys(px.px).length} securities`);
  return {cm,lt,px};
}
// the chart series of one security (daily for a year, weekly for five, monthly since listing), for the page's charts
// 1.11 (4): the monthly closes as far back as the source has them (for the time machine), merged into the stored closes
export async function longClosesFor(store,key,map={}){
  const p='quotes/c_'+key.replace(':','_'), old=store.getDoc(p), have=old.exists&&old.data&&old.data.m&&Array.isArray(old.data.m.d)?old.data.m:null;
  if(have&&have.d.length>=3&&old.data.mV===3&&old.data.mAt&&Date.now()-new Date(old.data.mAt).getTime()<30*864e5)return have;
  if(key.startsWith('IDX:')&&!BENCH[key.slice(4)])throw new Error('unknown index');
  const t=key.startsWith('IDX:')?BENCH[key.slice(4)].t:key.startsWith('TLV:')?(map[key]||key.slice(4)+'.TA'):tickerFor(key,null,map);
  // 5.11: a US share's months from Stooq first (its whole history in one request); Yahoo when Stooq has nothing
  let m=null; if(/^[A-Z]{1,5}([.\-][A-Z])?$/.test(key)&&!PROXY[key]){try{const h=await stooqHist(t); if(h.m&&h.m.d.length>=3)m=h.m}catch(e){}}
  if(!m)m=await series(t,'max','1mo'); if(m.d.length<3)throw new Error('no monthly closes');
  store.setDoc(p,{...(old.exists?old.data:{key,d:[],c:[]}),key,m,mAt:new Date().toISOString(),mV:3},{silent:true}); return m;   // 28.12: mV 3 = asked by the month, dated in its own month, with each month's high and low (series); a series kept before that is asked again, once
}
export async function closesFor(key,map={}){
  // an index: IDX:SPX, IDX:TA125 (the indices the page knows, BENCH)
  if(key.startsWith('IDX:')&&!BENCH[key.slice(4)])throw new Error('unknown index');
  // 24.11: a mutual fund (TLV:5xxxxxx) is not on Yahoo: its official prices from Maya, as the nightly run reads them
  const fid=key.replace(/^TLV:/,''); if(isIlFund(fid)&&!map[key]){const d=await mayaFundSeries(fid,{pageSize:300}); if(d.d.length<2)throw new Error('Maya: no prices'); return {key,d:d.d,c:d.c,updatedAt:new Date().toISOString(),source:'מאיה (הבורסה)'}}
  const t=key.startsWith('IDX:')?BENCH[key.slice(4)].t:key.startsWith('TLV:')?(map[key]||key.slice(4)+'.TA'):tickerFor(key,null,map);
  // 5.11: a US share from Stooq first: the year, the five years by week and the months in one request
  if(/^[A-Z]{1,5}([.\-][A-Z])?$/.test(key)&&!PROXY[key]){try{const h=await stooqHist(t); return {key,d:h.d,c:h.c,...(h.v?{v:h.v}:{}),...(h.w&&h.w.d.length>=3?{w:h.w}:{}),...(h.m&&h.m.d.length>=3?{m:h.m}:{}),updatedAt:new Date().toISOString(),source:'Stooq'}}catch(e){}}
  // 24.11: Yahoo; for a US share or ETF Nasdaq's year of days when Yahoo fails too (its error is the one kept, so a pause stays a pause)
  let d; try{d=await series(t,'1y','1d')}catch(e){if(!/^[A-Z]{1,5}([.\-][A-Z])?$/.test(key)||PROXY[key])throw e; let h; try{h=await nasdaqHist(t)}catch(e2){throw e}
    return {key,d:h.d,c:h.c,v:h.v,updatedAt:new Date().toISOString(),source:'Nasdaq'}}
  const doc={key,d:d.d,c:d.c,updatedAt:new Date().toISOString(),source:'Yahoo Finance'};
  try{const w=await series(t,'5y','1wk'); if(w.d.length>=3)doc.w=w}catch(e){}
  try{const m=await series(t,'max','1mo'); if(m.d.length>=3)doc.m=m}catch(e){}
  return doc;
}
// 1.11 (6): Yahoo rate-limits a busy address (HTTP 429): one wait of 45 seconds and one more try, then the error carries
// the flag so the run can stop asking Yahoo for a while instead of failing every security in turn
// 22.12 (the owner: "כן, להתחיל"): the trained news model had closes only for the securities people hold, so half of the
// readings that named a share with a side could not be measured (650 of 1,294 share-days, 367 shares). A year of closes for
// every share a reading named so, the most named first, each again once a week (a label needs the closes of the weeks
// after the news, not today's). A US share from Nasdaq's year of days: the first run asked Yahoo, was refused after twenty
// and Yahoo was paused for the live prices too; Stooq's daily quota stays the holdings'. Tel Aviv from Yahoo. A refusal
// or three failures in a row end the run. A symbol the source does not know is marked missing and asked again after a week
// 27.12 (the owner: "לקחת את כל המניות הגדולות ולהציג מי זז עם מי בדרך כלל, ומי מנוגד לגמרי"): the largest US companies of
// the page's list (`big`) are kept the same way, first in line, and comoveBigTask reads who moves with whom from them
export const bigKeys=(store,n=100)=>(((store.getDoc('research/universe').data||{}).keys)||defaultUniverse()).filter(k=>/^[A-Z]{1,5}([.\-][A-Z])?$/.test(k)).slice(0,n);
export function comoveBigTask(store,{log=()=>{},now=new Date(),big=bigKeys(store)}={}){
  const S={}; for(const k of big){const d=store.getDoc('quotes/c_'+k).data; if(d&&d.d&&d.c)S[k]=d}
  const cb=comoveBigOf(S); if(cb.pairs.length)store.setDoc('research/comovebig',{...cb,of:big.length,updatedAt:now.toISOString()},{silent:true});
  log(`comove big: ${cb.n} of ${big.length} largest with a year of closes, ${cb.days} common days, ${cb.pairs.length} pair(s) together, ${cb.opposite.length} opposite${cb.pairs.length?'':'; nothing written'}`); return cb}
export async function newsClosesTask(store,{log=()=>{},now=new Date(),max=120,big=[],get=(t,key)=>key.startsWith('TLV:')?series(t,'1y','1d'):nasdaqHist(t,{now}),wait=600}={}){
  const N=new Map(); for(const r of store.listDocs('research/newsarc'))for(const it of ((r.data||{}).items||[])){if(!it||it.rules)continue;
    for(const z of (it.aff||[]))if(z&&z.how==='direct'&&(z.dir==='pos'||z.dir==='neg')&&/^[A-Z]{1,5}([.\-][A-Z])?$|^TLV:[A-Z0-9]{1,7}$/.test(z.sym||''))N.set(z.sym,(N.get(z.sym)||0)+1)}
  for(const k of big)N.set(k,(N.get(k)||0)+1e6);
  const map=((store.getDoc('settings/main').data||{}).symMap)||{}, p=k=>'quotes/c_'+k.replace(':','_'), old=k=>{const o=store.getDoc(p(k)); return o.exists&&o.data?o.data:null};
  const due=[...N.keys()].filter(k=>{const o=old(k); return !(o&&now-Date.parse(o.updatedAt||0)<6*864e5)}).sort((a,b)=>N.get(b)-N.get(a)), fails=[]; let ok=0, gone=0, bad=0;
  for(const key of due.slice(0,max)){const o=old(key);
    try{const d=await get(key.startsWith('TLV:')?(map[key]||key.slice(4)+'.TA'):tickerFor(key,null,map),key); if(!d||!d.d||d.d.length<12)throw new Error('no result');
      store.setDoc(p(key),{...(o&&!o.missing?o:{}),key,d:d.d,c:d.c,...(d.v?{v:d.v}:{}),updatedAt:now.toISOString(),source:key.startsWith('TLV:')?'Yahoo Finance':'Nasdaq'},{silent:true}); ok++; bad=0}
    catch(e){const why=String(e&&e.message||e).slice(0,120); if(e&&(e.rate||e.paused)){fails.push('stopped: '+why); break}
      if(/HTTP 404|no result|no rows/.test(why)){bad=0; if(!(o&&o.d)){store.setDoc(p(key),{key,missing:true,why,updatedAt:now.toISOString()},{silent:true}); gone++}}
      else{fails.push(key+': '+why); if(++bad>=3){fails.push('stopped after three failures in a row'); break}}}
    if(wait)await new Promise(r=>setTimeout(r,wait))}
  log(`news closes: ${ok} of ${Math.min(due.length,max)} fetched (${due.length} due of ${N.size} shares the readings named${big.length?' or among the largest':''}${gone?', '+gone+' unknown to the source':''})${fails.length?'; failed: '+fails.slice(0,4).join(' | '):''}`);
  return {ok,due:due.length,named:N.size,gone};
}
let Y429=0;
async function series(t,range,interval){
  // 28.12 (the owner: "כן, לתקן"): to range=max Yahoo answers a long history with a point every three months (the time machine read
  // them as months and called Microsoft "not traded then"); the whole span asked by its dates comes by the month
  const u=`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?${range==='max'?'period1=0&period2='+Math.floor(Date.now()/1000):'range='+range}&interval=${interval}&includePrePost=false`;
  // a month's bar is stamped at its own local midnight, and today's offset reads a summer month's as 23:00 of the day before
  // (April 2020 came out 2020-03-31): two hours on keep it in its month; a day's bar is stamped at the open and needs none
  const lift=interval==='1d'?0:7200;
  let r=await fetchFor(20000)(u,{headers:{'user-agent':UA}});
  if(r.status===429){await new Promise(x=>setTimeout(x,45000)); r=await fetchFor(20000)(u,{headers:{'user-agent':UA}})}
  if(r.status===429){Y429++; throw Object.assign(new Error('HTTP 429 (Yahoo rate limit)'),{rate:true})} if(r.ok)Y429=0;
  if(!r.ok)throw new Error('HTTP '+r.status);
  const j=await r.json(); const res=j&&j.chart&&j.chart.result&&j.chart.result[0]; if(!res)throw new Error('no result');
  const off=+res.meta.gmtoffset||0, k=MINOR[res.meta.currency]?0.01:1, q0=((res.indicators||{}).quote||[{}])[0], cl=q0.close||[], vo=q0.volume||[];
  // 1.11: the day's volume beside the close (daily series only), for "an unusual volume" in the anomalies
  // 28.12: a month's highest and lowest price beside its close (monthly series only), for the time machine's fall from the peak; never under / over the close
  const d=[],c=[],v=[],h=[],l=[], r4=x=>Math.round(x*k*1e4)/1e4, hi=q0.high||[], lw=q0.low||[]; let anyV=false; (res.timestamp||[]).forEach((ts,i)=>{if(cl[i]!=null&&cl[i]>0){d.push(new Date((ts+off+lift)*1000).toISOString().slice(0,10));c.push(r4(cl[i])); h.push(r4(Math.max(+hi[i]||0,cl[i]))); l.push(r4(lw[i]>0?Math.min(lw[i],cl[i]):cl[i])); v.push(vo[i]!=null?+vo[i]:null); if(vo[i]!=null)anyV=true}});
  if(!d.length)throw new Error('empty'); return anyV&&interval==='1d'?{d,c,v}:interval==='1mo'?{d,c,h,l}:{d,c};
}
// the nightly GitHub mirror of the nasdaq.com screener → quotes/all and the bucket series quotes/h_<prefix>
export async function usSnapshot(store,now,log){
  const US={}; const base='https://raw.githubusercontent.com/rreichel3/US-Stock-Symbols/main/';
  for(const ex of ['nasdaq','nyse','amex']){
    const r=await fetchFor(60000)(base+ex+'/'+ex+'_full_tickers.json'); if(!r.ok){log('mirror',ex,r.status);continue}
    for(const x of await r.json()){const s=String(x.symbol||'').trim().replace(/\//g,'.').replace(/\^/g,'-'); if(!/^[A-Z][A-Z.\-]{0,5}$/.test(s))continue;
      // a change the mirror does not give (an empty or "NA" field) stays unknown: null, shown as "—", never as 0%
      const px=parseFloat(String(x.lastsale||'').replace(/[$,]/g,'')), pc=String(x.pctchange||''); const pct=/^-?[\d.]+%?$/.test(pc.replace(/,/g,''))?parseFloat(pc.replace(/[%,]/g,'')):null;
      if(px>0)US[s]=[Math.round(px*1e4)/1e4,pct==null||!isFinite(pct)?null:Math.round(pct*100)/100]}
  }
  if(!Object.keys(US).length)return;
  let snapDate=null; const cand={};
  for(const k of ['NVDA','MSFT','AAPL','AMZN','JPM','KO','META','GOOGL']){if(!US[k])continue; const c=store.getDoc('quotes/c_'+k); if(!c.exists)continue;
    (c.data.d||[]).forEach((dt,i)=>{const v=c.data.c[i]; if(v!=null&&Math.abs(v-US[k][0])<0.011)cand[dt]=(cand[dt]||0)+1})}
  const best=Object.entries(cand).sort((a,b)=>b[1]-a[1]||(b[0]<a[0]?-1:1))[0]; if(best)snapDate=best[0];
  if(!snapDate){const t=new Date(now); t.setUTCDate(t.getUTCDate()-1); while(t.getUTCDay()===0||t.getUTCDay()===6)t.setUTCDate(t.getUTCDate()-1); snapDate=t.toISOString().slice(0,10)}
  const old=store.getDoc('quotes/all');
  store.setDoc('quotes/all',{date:snapDate,tlvDate:old.exists?old.data.tlvDate||null:null,updatedAt:now.toISOString(),us:US,tlv:old.exists?(old.data.tlv||{}):{},source:'nasdaq.com via GitHub rreichel3/US-Stock-Symbols'});
  const BK={A:14,B:10,C:13,D:5,E:6,F:6,G:7,H:5,I:6,J:2,K:4,L:5,M:8,N:7,O:5,P:9,Q:1,R:6,S:11,T:7,U:3,V:4,W:4,X:2,Y:1,Z:1};
  const prefix=k=>{const L=k[0],n=BK[L]||1,s=k[1]||'A',idx=s>='A'&&s<='Z'?s.charCodeAt(0)-65:0;return L+String(Math.floor(idx*n/26)).padStart(2,'0')};
  const by={}; for(const [k,v] of Object.entries(US))(by[prefix(k)]=by[prefix(k)]||{})[k]=v[0];
  let changed=0;
  for(const [pre,items] of Object.entries(by)){
    const name='quotes/h_'+pre, cur=store.getDoc(name), d=cur.exists?cur.data:{d:[],c:{}};
    let dates=[...(d.d||[])], ser=Object.fromEntries(Object.entries(d.c||{}).map(([k,v])=>[k,[...v]])), dirty=false;
    if(!dates.includes(snapDate)){dates.push(snapDate);dates.sort();const i=dates.indexOf(snapDate);for(const s of Object.values(ser))s.splice(i,0,null);dirty=true}
    const i=dates.indexOf(snapDate);
    for(const [k,px] of Object.entries(items)){const s=ser[k]||(ser[k]=new Array(dates.length).fill(null)); while(s.length<dates.length)s.push(null); if(s[i]!==px){s[i]=px;dirty=true}}
    if(dates.length>250){const cut=dates.length-250;dates=dates.slice(cut);for(const k in ser)ser[k]=ser[k].slice(cut);dirty=true}
    if(dirty){store.setDoc(name,{d:dates,c:ser,updatedAt:now.toISOString()},{silent:true});changed++}
  }
  log(`US snapshot ${Object.keys(US).length} symbols (date ${snapDate}), ${changed} bucket documents changed`);
}

// 07:50: the page's alert engine; only what is new (and not marked "בדקתי") goes out; alerts/state is written.
// 30.10: and every partner who switched the morning summary on gets their own, from their own portfolio: the page run on
// their documents (and the shared ones as they see them), to their own address; their state in meta astate:<id>
export function partnerDocs(store,u){
  const out={}; for(const n of ['portfolio','plan','settings','history','daily','ack','newsst','journal','pulse']){const p=`data/users/${u.id}/${n}`, d=store.getDoc(p); if(d.exists)out[p]=d.data}
  for(const p of ['quotes/latest','history/prices','research/latest','research/comove','research/longterm','research/news','research/newsx','research/insiders','research/ecocal']){const d=store.getDoc(p); if(d.exists)out[p]=partnerView(store,u,p,d.data)}
  return out}
const MSEV={crit:'חריגה',warn:'לבדיקה',info:'מידע',ok:'תקין'}, MORDER={crit:0,warn:1,info:2,ok:3}, MCOLOR={crit:'#b42318',warn:'#b7791f',info:'#2464a8',ok:'#2f9e5b'};
async function morningOne(store,{log,docs,user,state,repMail,send=sendAllowed}){
  const {out:AD,errs}=await withPage(docs,user,pg=>pg.evaluate(()=>({a:window.__model.alerts(),d:window.__model.digest?window.__model.digest():null})));
  const A=AD&&AD.a, G=AD&&AD.d;
  if(errs.length)log('page errors:',errs.slice(0,3).join(' | '));
  if(!A||!A.ready){log('the alert engine was not ready');return null}
  const seen=new Set((state&&state.keys)||[]);
  // a company's new report already went out in its own e-mail ("earnings") when that one is on, so it is not repeated here
  const items=(A.items||[]).filter(i=>i&&i.key), fresh=items.filter(i=>!seen.has(i.key)&&!i.acked&&!(repMail&&String(i.key).startsWith('rep:')));
  log(`alerts${user.owner?'':' ('+user.uid+')'}: ${items.length} now, ${fresh.length} new`);
  // 30.10: the morning summary goes out every morning (with the consent for "morning"), new alerts or not
  if(fresh.length||(G&&G.ready)){
    fresh.sort((a,b)=>(MORDER[a.sev]??9)-(MORDER[b.sev]??9));
    const S2=morningSections(G,fresh,{SEV:MSEV,color:MCOLOR});
    // 8.11: the pressure gauge's section, the owner's alone: the securities in the high levels, and on Sundays the record
    if(user.owner){try{const ps=pressureSection(store,{esc}); if(ps)S2.push(ps)}catch(e){log('pressure section: '+(e&&e.message||e))}
      // 8.11: one line of control for the owner: the night's consistency check, the sources not working, the smoke and restore tests
      try{const cs=controlSection(store,{esc}); if(cs)S2.push(cs)}catch(e){log('control section: '+(e&&e.message||e))}}
    const url=process.env.SITE_URL||''; const when=`מחירים נכון ל-${A.pricesAt?new Date(A.pricesAt).toLocaleString('he-IL',{timeZone:'Asia/Jerusalem'}):'?'}`;
    const text=`בוקר טוב.\n\n${S2.map(x=>x.t+'\n'+x.text).join('\n\n')}\n\n${when}${url?'\nלפתיחת הדף: '+url:''}\n\nעובדות מהתיק שלך ומהידיעות; לא המלצה לקנות או למכור.`;
    const html=wrapHtml('סיכום הבוקר',`<p>בוקר טוב.</p>${S2.map(x=>`<h3 style="margin:16px 0 6px;font-size:15px">${esc(x.t)}</h3>${x.html}`).join('')}<p style="color:#64748b;font-size:13px">${esc(when)}</p>${url?`<p><a href="${esc(url)}" style="color:#1e344e;font-weight:700">לפתיחת הדף ›</a></p>`:''}<p style="color:#64748b;font-size:12px">עובדות מהתיק שלך ומהידיעות; לא המלצה לקנות או למכור.</p>`);
    const head=fresh.some(i=>i.sev==='crit')?'יש חריגה חדשה':G&&G.news&&G.news.some(n=>n.level==='crit')?'ידיעה קריטית על מניה שלך':G&&G.day?`התיק ${G.day.ils>=0?'עלה':'ירד'} ${Math.abs(G.day.pct).toFixed(2)}%`:'סיכום';
    await send(store,'morning',{subject:`תיק צ׳יק – סיכום הבוקר: ${head}`,text,html},log,user.owner?undefined:user.u);
  }
  return {keys:items.map(i=>i.key),fresh:fresh.length};
}
export async function morningTask(store,{log=()=>{},send=sendAllowed}={}){
  const docs=ownerDocs(store), now=new Date(), p=ilParts(now);
  if(!docs['portfolio/main']||!docs['quotes/latest'])log('no portfolio or quotes yet');
  else{const state=docs['alerts/state']||{keys:[]}, r=await morningOne(store,{log,docs,user:ownerUser(store),state,repMail:mailAllowed(store,'earnings'),send});
    if(r)store.setDoc('alerts/state',{date:p.iso,keys:r.keys,moveDate:r.fresh?p.iso:(state.moveDate||null),sent:r.fresh,updatedAt:now.toISOString()})}
  for(const u of store.users().filter(u=>u.role!=='owner'&&mailAllowedFor(store,u,'morning'))){   // the partners and the admins, each their own
    try{const d=partnerDocs(store,u); if(!d[`data/users/${u.id}/portfolio`]||!d['quotes/latest'])continue;
      const k='astate:'+u.id; let state={keys:[]}; try{state=JSON.parse(store.getMeta(k)||'{"keys":[]}')}catch(e){}
      const r=await morningOne(store,{log,docs:d,user:{uid:u.id,email:u.email,owner:false,u},state,repMail:mailAllowedFor(store,u,'earnings'),send});
      if(r)store.setMeta(k,JSON.stringify({date:p.iso,keys:r.keys,sent:r.fresh,updatedAt:now.toISOString()}))}
    catch(e){log(`morning (${u.id}) failed: ${e&&e.message||e}`)}}
}

// 8.11: the control line of the morning e-mail (the owner's): what the night's checks found, in counts; the details are
// on the management center's health screen
export function controlSection(store,{esc=x=>String(x),now=new Date()}={}){
  const mt=k=>{try{return JSON.parse(store.getMeta(k)||'null')}catch(e){return null}};
  const C=(()=>{const d=store.getDoc('system/consist'); return d.exists?d.data:null})(), H=healthCheck(store,{now,save:false}), S=mt('smoke'), R=mt('restoreTest');   // system/consist: server/consist.js writes it
  const bad=H.items.filter(i=>i.state==='bad'), parts=[];
  parts.push(C?`בדיקת העקביות (${new Date(C.at).toLocaleDateString('he-IL',{timeZone:'Asia/Jerusalem'})}): ${C.n?`${C.n} ממצאים${C.bad?`, ${C.bad} חמורים`:''}`:'אותם מספרים בכל מקום'}`:'בדיקת העקביות עוד לא רצה');
  parts.push(bad.length?`מקורות שלא עובדים: ${bad.map(i=>i.name).slice(0,4).join(', ')}${bad.length>4?` ועוד ${bad.length-4}`:''}`:'כל המקורות עובדים');
  if(S)parts.push(`בדיקת העשן אחרי הפריסה (${String(S.version||'').slice(0,7)}): ${S.ok?'תקין':'נכשלה: '+S.checks.filter(c=>!c.ok).map(c=>c.name).join(', ')}`);
  if(R)parts.push(`שחזור הגיבוי לבדיקה: ${R.ok?'תקין':'נכשל'}${R.at?` (${new Date(R.at).toLocaleDateString('he-IL',{timeZone:'Asia/Jerusalem'})})`:''}`);
  const quiet=!!C&&!C.n&&!bad.length&&(!S||S.ok)&&(!R||R.ok);
  return {t:'בקרה',text:parts.join('\n')+(quiet?'\nשקט: הכול תקין.':''),html:`<ul style="margin:0;padding-inline-start:18px">${parts.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${quiet?'<p style="color:#2f9e5b;margin:6px 0 0">שקט: הכול תקין.</p>':''}`};
}
// the money put in, net: as the page's depNet (withdrawals saved before 13.10.2026 were not yet taken off depIlsNow)
export function depNetOf(h,fx){
  if(!h||h.depIlsNow==null)return null; let w=0;
  for(const A of h.accounts||[])for(const d of A.deposits||[])if(+d.amount<0&&!d.inDep)w+=Math.abs(+d.amount)*((d.ccy||A.ccy)==='USD'?(+fx||0):1);
  return Math.round(((+h.depIlsNow||0)-w)*100)/100;
}
// the 1st of the month: the month-end row in history/main and the month's closes in history/prices
export async function monthlyTask(store,{log,ym=null}={}){
  const now=new Date(), p=ilParts(now);
  ym=ym||(()=>{const d=new Date(Date.UTC(p.y,p.m-1,1));d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7)})();
  const [H,PX,DY,Q,P]=['history/main','history/prices','history/daily','quotes/latest','portfolio/main'].map(x=>store.getDoc(x));
  const points=(DY.exists&&DY.data.points)||{}, days=Object.keys(points).filter(k=>k.startsWith(ym)&&points[k]&&points[k].v>0).sort();
  const last=days.length?points[days[days.length-1]]:null, fx=Q.exists?(+Q.data.usdIls||null):null;
  const positions=(P.exists&&P.data.positions)||[], prices=Q.exists?(Q.data.prices||{}):{};
  let by=last&&last.by?{...last.by}:null, tot=last?last.v:null, dep=last?last.dep:null;
  if(!by){by={};tot=0;for(const x of positions){const px=prices[x.sym];if(!(px>0))continue;const v=(+x.qty||0)*px*(x.ccy==='USD'?(fx||0):1);by[x.acct]=(by[x.acct]||0)+v;tot+=v}
    for(const c of ((P.exists&&P.data.cash)||[])){const v=(+c.amount||0)*(c.ccy==='USD'?(fx||0):1);by[c.acct]=(by[c.acct]||0)+v;tot+=v}
    for(const k in by)by[k]=Math.round(by[k]*100)/100; tot=Math.round(tot*100)/100; if(H.exists)dep=depNetOf(H.data,fx)}
  const row={ym,exc:by.exc!=null?by.exc:null,blink:by.blink!=null?by.blink:null,tot,by,dep,fx,excEst:!last,at:now.toISOString()};
  const h=H.exists?H.data:{};
  store.setDoc('history/main',{...h,monthly:(h.monthly||[]).filter(r=>r.ym!==ym).concat([row]).sort((a,b)=>a.ym<b.ym?-1:1),updatedAt:now.toISOString()});
  const px=PX.exists?PX.data:{months:[],px:{}}, months=[...(px.months||[])], ser=Object.fromEntries(Object.entries(px.px||{}).map(([k,v])=>[k,[...v]]));
  const src=last&&last.px?last.px:prices;
  let idx=months.indexOf(ym); if(idx<0){months.push(ym);months.sort();idx=months.indexOf(ym);for(const s of Object.values(ser))s.splice(idx,0,null)}
  for(const s of new Set([...Object.keys(ser),...positions.map(x=>x.sym)])){const arr=ser[s]||(ser[s]=new Array(months.length).fill(null)); while(arr.length<months.length)arr.push(null); const v=src[s]; if(v>0)arr[idx]=Math.round(v*1e4)/1e4}
  store.setDoc('history/prices',{...px,months,px:ser,updatedAt:now.toISOString()});
  log(`month ${ym}: saved, ${months.length} months of closes${last?'':' (estimated from the positions)'}`);
  try{const n=usersMonths(store,ym,now); if(n.rows)log(`month ${ym}: ${n.rows} month(s) saved for ${n.users} more account(s)`)}catch(e){log('the other accounts\' months failed: '+(e&&e.message||e))}
  return row;
}
// 30.11 (the owner: "תעדכן בראשון לדצמבר את הדוח של נובמבר"): the month's end for every other account (an admin, a partner),
// in their own history, from the last day their page saved in that month: its value, its accounts, the deposits to date.
// Until now only the site's first account got it; the others' list of monthly reports stayed empty, and their quarter and
// year never had two months to stand on. The month that ended is written on every run; an earlier month only when it is
// missing and has ten saved days or more (a real month, not a stray day). Nothing is estimated: no saved day, no row
export function usersMonths(store,ym,now=new Date(),{minDays=10}={}){
  let users=0, rows=0; const Q=store.getDoc('quotes/latest'), fx=Q.exists?(+Q.data.usdIls||null):null;
  for(const u of store.users()){if(u.role==='owner')continue; const D=store.getDoc(`data/users/${u.id}/daily`); if(!D.exists)continue;
    const points=(D.data&&D.data.points)||{}, byM={};
    for(const k of Object.keys(points).sort()){const p=points[k], m=k.slice(0,7); if(!p||!(+p.v>0)||!/^\d{4}-\d\d-\d\d$/.test(k)||m>ym)continue; (byM[m]=byM[m]||[]).push(k)}
    const hp=`data/users/${u.id}/history`, H=store.getDoc(hp), h=H.exists&&H.data?H.data:{accounts:[],depIlsNow:0}, have=new Set((h.monthly||[]).map(r=>r&&r.ym)), add=[];
    for(const [m,days] of Object.entries(byM)){if(m!==ym&&(have.has(m)||days.length<minDays))continue;
      const day=days[days.length-1], last=points[day], by=last.by&&typeof last.by==='object'?{...last.by}:{};
      add.push({ym:m,exc:by.exc!=null?by.exc:null,blink:by.blink!=null?by.blink:null,tot:+last.v,by,dep:last.dep!=null?+last.dep:null,fx:m===ym?fx:null,excEst:false,day,at:now.toISOString()})}
    if(!add.length)continue; const yms=new Set(add.map(r=>r.ym));
    store.setDoc(hp,{...h,monthly:(h.monthly||[]).filter(r=>r&&!yms.has(r.ym)).concat(add).sort((a,b)=>a.ym<b.ym?-1:1),updatedAt:now.toISOString()}); users++; rows+=add.length}
  return {users,rows}}

// reports by the page's own report code: archived and sent as a PDF
export async function reportTask(store,{log,kind='week'}={}){
  const now=new Date(), p=ilParts(now), specs=[];
  const prevMonth=()=>{const d=new Date(Date.UTC(p.y,p.m-1,1));d.setUTCMonth(d.getUTCMonth()-1);return d.toISOString().slice(0,7)};
  if(kind.includes(':'))specs.push(kind);
  else if(kind==='week')specs.push('week');
  else if(kind==='month')specs.push('month:'+prevMonth());
  else if(kind==='quarter'){const m=p.m, y=m===1?p.y-1:p.y, q=m===1?4:Math.floor((m-2)/3)+1; specs.push(`quarter:${y}-Q${q}`); if(m===7)specs.push(`half:${p.y}-H1`); if(m===1){specs.push(`half:${y}-H2`);specs.push(`year:${y}`)}}
  // one person's reports: built by the page on their documents, kept in their archive, mailed to them (with consent)
  const one=async(docs,user,arc)=>{
    const {out,errs}=await withPage(docs,user,async pg=>{
      await pg.waitForFunction(()=>window.__rep.ready(),null,{timeout:45000}).catch(()=>{});
      const res=[];
      for(const spec of specs){const [k,y]=spec.split(':'); const doc=await pg.evaluate(([k,y])=>window.__rep.build(k,y),[k,y||'']); if(!doc){res.push({spec,error:'no report'});continue}
        const pdf=await pg.evaluate(R=>window.__rep.pdf(R),doc.R);
        const B=doc.R.blocks||[], cards=B.find(x=>x.t==='cards'), say=B.find(x=>x.t==='say'), rc=cards&&cards.items&&cards.items.find(c=>c.res);
        const sg=n=>(n>=0?'+':'-')+'₪'+Math.abs(Math.round(n)).toLocaleString('en-US');
        res.push({spec,doc,pdf,lines:[doc.R.title+' · '+doc.R.period,rc?`${rc.k}: ${sg(rc.gain)}${rc.pct!=null?' ('+(rc.pct>=0?'+':'')+(+rc.pct).toFixed(1)+'%)':''}`:'',say?say.text:'',cards&&cards.vals?cards.vals.map(i=>i[0]+': '+i[1]).join(' | '):''].filter(Boolean)})}
      return res;
    },{fonts:true});
    if(errs.length)log('page errors:',errs.slice(0,3).join(' | '));
    for(const r of out){
      if(r.error){log(r.spec,'→',r.error);continue}
      store.setDoc(arc+'/'+r.doc.id,r.doc);
      const file=(r.doc.id.startsWith('week')?'doch-shvui':r.doc.id.startsWith('month')?'doch-hodshi':r.doc.id.startsWith('quarter')?'doch-rivoni':r.doc.id.startsWith('half')?'doch-hatzi-shnati':'doch-shnati')+'-'+p.iso+'.pdf';
      await sendAllowed(store,'reports',{subject:`תיק צ׳יק – ${r.doc.title}${r.doc.period?' · '+r.doc.period:''}`,text:r.lines.join('\n')+'\n\nהדוח המלא מצורף ושמור בארכיון בדף. עובדות ומספרים בלבד; לא המלצה לקנות או למכור.',
        html:wrapHtml(r.doc.title,`<p>${r.lines.map(esc).join('<br>')}</p><p style="color:#64748b;font-size:13px">הדוח המלא מצורף כ-PDF, וגם שמור בארכיון בדף.</p>`),attachments:[{filename:file,content:Buffer.from(r.pdf,'base64'),contentType:'application/pdf'}]},log,user.owner?undefined:user.u);
      log(`${r.spec} → ${r.doc.id} saved${user.owner?'':' ('+user.uid+')'}, ${Math.round(r.pdf.length*3/4/1024)} KB PDF`);
    }
    return out};
  let out=[];
  const docs=ownerDocs(store);
  if(!docs['portfolio/main']||!docs['quotes/latest'])log('no portfolio or quotes yet');
  else{for(const a of store.listDocs('reports/archive/items'))docs['reports/archive/items/'+a.id]=a.data; out=await one(docs,ownerUser(store),'reports/archive/items')}
  // 31.10: each admin, like the owner: their own reports, from their own portfolio, kept in their own archive and mailed to
  // them if they switched it on
  for(const u of store.users().filter(u=>u.role==='admin')){
    try{const d=partnerDocs(store,u); if(!d[`data/users/${u.id}/portfolio`]||!d['quotes/latest'])continue; const arc=`data/users/${u.id}/rep/items`;
      for(const a of store.listDocs(arc))d[arc+'/'+a.id]=a.data;
      await one(d,{uid:u.id,email:u.email,owner:false,u},arc)}
    catch(e){log(`reports (${u.id}) failed: ${e&&e.message||e}`)}}
  return out.filter(r=>!r.error).map(r=>r.doc.id);
}

// 30.10: the sections of the morning summary: the last trading day, the news that matter to the holdings, the new alerts,
// the coming week. Each as text and as HTML; a section with nothing in it is left out
export function morningSections(G,fresh,{SEV={},color={}}={}){
  const out=[], ils=v=>(v<0?'−':'+')+'₪'+Math.abs(Math.round(v)).toLocaleString('en-US'), pc=v=>(v<0?'−':'+')+Math.abs(v).toFixed(2)+'%';
  if(G&&G.day){const t=`התיק ${G.day.ils>=0?'עלה':'ירד'} ${pc(G.day.pct)} (${ils(G.day.ils)})`+(G.day.top.length?`, בעיקר ${G.day.top.map(x=>`${x.sym} ${pc(x.pct)}`).join(', ')}`:'')+'.';
    out.push({t:'ביום המסחר האחרון',text:t,html:`<p style="margin:0">${esc(t)}</p>`})}
  if(G&&G.news&&G.news.length){const L=G.news.map(n=>`${n.level==='crit'?'[קריטי] ':''}${n.who?n.who+': ':''}${n.he}${n.what?'. '+n.what:''}`);
    out.push({t:'ידיעות חשובות על המניות שלך',text:L.map((l,i)=>`• ${l}${G.news[i].link?'\n  '+G.news[i].link:''}`).join('\n'),
      html:`<ul style="padding-inline-start:18px;margin:0">${G.news.map((n,i)=>`<li style="margin:6px 0">${n.level==='crit'?'<b style="color:#b42318">קריטי</b> ':''}${esc(L[i].replace(/^\[קריטי\] /,''))}${n.link?` <a href="${esc(n.link)}">${esc(n.pub||'למקור')}</a>`:''}</li>`).join('')}</ul>`})}
  if(fresh&&fresh.length)out.push({t:'התראות חדשות',text:fresh.map(i=>`[${SEV[i.sev]||i.sev}] ${i.cat?i.cat+': ':''}${i.text}`).join('\n'),
    html:`<ul style="padding-inline-start:18px;margin:0">${fresh.map(i=>`<li style="margin:6px 0"><span style="color:${color[i.sev]||'#1e293b'};font-weight:700">${esc(SEV[i.sev]||i.sev)}</span> ${i.cat?'<b>'+esc(i.cat)+':</b> ':''}${esc(i.text)}</li>`).join('')}</ul>`});
  if(G&&G.soon&&G.soon.length){const L=G.soon.map(x=>`${x.d.slice(8,10)}.${x.d.slice(5,7)}: ${x.items.join(' · ')}`);
    out.push({t:'השבוע בתיק',text:L.join('\n'),html:`<ul style="padding-inline-start:18px;margin:0">${L.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`})}
  if(G&&G.divYear)out.push({t:'דיבידנדים',text:`התיק מייצר כ-₪${G.divYear.toLocaleString('en-US')} בשנה מדיבידנדים, לפני מס.`,html:`<p style="margin:0">התיק מייצר כ-₪${G.divYear.toLocaleString('en-US')} בשנה מדיבידנדים, לפני מס.</p>`});
  return out;
}
