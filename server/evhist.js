// 7.12 (the owner: "את התבניות שחוזרות על עצמם צריך להבין מכל האירועי העבר בשוק ההון ... אירוע לא טוב ... וגם אירוע טוב
// וכמה הוא השפיע על המניה ... לזהות המון תבניות"). The history of events, by rules alone (no AI, free official sources):
//   - the companies' own filings with the SEC (EDGAR: the latest thousand filings of each company, about ten years for a
//     large one): an 8-K's items, a tender offer for the company, an activist's stake in it, a report filed late. One case
//     per filing, its pattern the most telling item in it;
//   - the Federal Reserve's rate changes since 1982 (FRED, no key), measured on the S&P 500 itself.
// Each case is measured the event-study way (server/evmodel.js arPath: the share's day less the S&P 500's that day) and kept
// per company under research/impacthist (the management's alone: it names securities); modelBook counts them with the
// readings. Facts about the past, never a forecast.
// Every pattern from today's 400 largest US companies; the rare ones also from every smaller company that still trades
// (discover, below). Companies that no longer trade are out: no free source keeps their prices.
import {secCiks, secSubmissions, secUA} from './fundamentals.js';
import {arPath, anchorDay, modelBook, BOOK_DOC, trainTop} from './evmodel.js';
import {defaultUniverse} from './research.js';
import {SCORE_DOC} from './newsx.js';
import {fhKey, fhPastEarnings} from './finnhub.js';
import {NQ_H} from './nasdaqfig.js';

export const HIST='research/impacthist', FED_DOC=HIST+'/_fed';
export const VER=4;   // 14.12: what a company's document holds (2: the cases' run-up; 3, 16.12: the move to a year after, `lc`; 4: the stakes' links, `lk`); an older one is measured again at the job's usual pace
const DAY=864e5, sleep=ms=>new Promise(r=>setTimeout(r,ms));
// an 8-K's items, the most telling first: a quarterly report (2.02) carries what came with it, except the four that outweigh it
const ITEM_PAT=[['1.03','bankruptcy'],['4.02','restatement'],['3.01','listing'],['1.05','cyber'],['2.02','earn'],['2.06','impairment'],['1.02','deal_end'],['2.05','layoffs'],
  ['4.01','auditor_change'],['3.02','share_issue'],['5.02','board_change'],['1.01','agreement']];
// filings that are about the company but may be the company's own about another (its stake, its offer): checked on the filing
const ABOUT={'SC 13D':'activist','SCHEDULE 13D':'activist','SC TO-T':'deal_target'};
const FORM_PAT={...ABOUT,'NT 10-K':'late_filing','NT 10-Q':'late_filing'};
export function filingPat(form,items){
  if(FORM_PAT[form])return FORM_PAT[form]; if(form!=='8-K')return null;
  const S=new Set(String(items||'').split(',').map(x=>x.trim())), hit=ITEM_PAT.find(([it])=>S.has(it)); return hit?hit[1]:null}

// 7.12 (the owner: "כן, להוסיף", to the smaller companies): the patterns that are rare among the largest companies, gathered
// from the whole market (`wide`): their quarterly reports and board changes would change what the large companies' figures say
export const RARE=new Set(['bankruptcy','restatement','delisting','cyber','impairment','layoffs','auditor_change','late_filing']);
// ---- 14.12 (the owner: "אני רוצה לשפר את המודל שכן יהיה צודק"): how much a quarterly report surprised. No free source keeps the
// analysts' estimates of ten years, so the surprise is the old measure (the seasonal random walk): the quarter's earnings
// per share against the same quarter a year before, less the company's usual such change, in units of its spread over
// the eight quarters before; beyond one spread it is 'hi' or 'lo', else 'mid'. From the company's own figures at the SEC
// (XBRL, no key), each quarter at its FIRST filed value: a later restatement was not known on the day.
// On the first run (8,953 reports, 2016-2026): a 'hi' report gained 1% more than a 'lo' one against the index over the
// twenty days after (and 1.3% on the day); after 'hi' with a rise on the day the share was up in 55 of 100
// shortcut: a fourth quarter is the year less its first three (EPS is nearly additive); a company whose year is not
// reported so has no surprise for that quarter
const dd=(a,b)=>(Date.parse(a)-Date.parse(b))/DAY;
export function epsSurprises(rows){
  const M=new Map(); for(const x of rows||[]){if(!x||!x.start||!x.end||x.val==null)continue; const k=x.start+'|'+x.end, o=M.get(k); if(!o||x.filed<o.filed)M.set(k,x)}
  const all=[...M.values()], q=all.filter(x=>{const n=dd(x.end,x.start); return n>=80&&n<=100}), E=new Map(q.map(x=>[x.end,+x.val]));
  for(const y of all){const n=dd(y.end,y.start); if(n<350||n>380||E.has(y.end))continue; const three=q.filter(x=>x.start>=y.start&&x.end<y.end); if(three.length===3)E.set(y.end,y.val-three.reduce((a,x)=>a+x.val,0))}
  const Q=[...E].map(([e,v])=>({e,v})).sort((a,b)=>a.e<b.e?-1:1), yr=i=>{for(let j=i-1;j>=0;j--){const n=dd(Q[i].e,Q[j].e); if(n>=350&&n<=380)return Q[j]; if(n>380)break} return null};
  const D=Q.map((x,i)=>{const p=yr(i); return p?x.v-p.v:null}), out=[];
  Q.forEach((x,i)=>{if(D[i]==null)return; const prev=[]; for(let j=i-1;j>=0&&prev.length<8;j--)if(D[j]!=null)prev.push(D[j]); if(prev.length<4)return;
    const m=prev.reduce((a,b)=>a+b,0)/prev.length, sd=Math.sqrt(prev.reduce((a,b)=>a+(b-m)*(b-m),0)/(prev.length-1)); if(!(sd>0))return; const z=(D[i]-m)/sd; out.push({e:x.e,s:z>=1?'hi':z<=-1?'lo':'mid'})});
  return out}
async function secEps(cik,f){
  for(const tag of ['EarningsPerShareDiluted','EarningsPerShareBasic']){const r=await f(`https://data.sec.gov/api/xbrl/companyconcept/CIK${String(cik).padStart(10,'0')}/us-gaap/${tag}.json`,{headers:{'user-agent':secUA(),accept:'application/json'},signal:AbortSignal.timeout(20000)});
    if(r.status===404)continue; if(!r.ok)throw new Error('SEC EPS HTTP '+r.status); const U=(await r.json()).units||{}; return U['USD/shares']||Object.values(U)[0]||[]}
  return []}
// the cases of one company: its filings against its closes (C) and the S&P 500's (B). A quarterly report's side is the
// market's own answer on its day (said so on the page); `skip`: filings that turned out to be about another company. A
// listing notice (3.01) of a large company is mostly a move of exchange; of a small one, a warning that it may be delisted
export function companyCases(sub,C,B,{skip=new Set(),wide=false,sur=[]}={}){
  const R=sub&&sub.filings&&sub.filings.recent; if(!R||!Array.isArray(R.form))return [];
  const out=[], seen=new Set();
  for(let i=0;i<R.form.length;i++){let p0=filingPat(R.form[i],(R.items||[])[i]); if(p0==='listing')p0=wide?'delisting':'listing_move';
    if(!p0||(wide&&!RARE.has(p0))||skip.has((R.accessionNumber||[])[i]))continue;
    const day=anchorDay(String((R.acceptanceDateTime||[])[i]||''))||String((R.filingDate||[])[i]||''); if(!/^\d{4}-\d\d-\d\d$/.test(day))continue;
    // a halt of weeks is not the event's day; a share whose usual day is beyond 15% is too thin to measure
    const P=arPath(C,B,day,{far:true}); if(!P||!(P.sd>0)||P.sd>15||!P.ar.length||Date.parse(P.day0)-Date.parse(day)>7*DAY)continue;
    const p=p0==='earn'?(P.ar[0]>=0?'earn_up':'earn_down'):p0, k=p+'|'+P.day0; if(seen.has(k))continue; seen.add(k);
    // shortcut: a day beyond 50% (a tiny share bought out) is held at 50, so one case does not carry a pattern's average
    // a report's surprise: the last quarter that ended before it, within a hundred days
    const q=p0==='earn'?sur.filter(x=>x.e<day&&dd(day,x.e)<=100).pop():null;
    out.push({p,d:P.day0,sd:P.sd,ar:P.ar.map(v=>Math.max(-50,Math.min(50,v))),...(P.ru!=null?{ru:P.ru}:{}),...(P.lc?{lc:P.lc}:{}),...(q?{s:q.s}:{})})}   // ru: the five days before (evmodel.js runOf), on a case as its company is measured again
  return out}

// the Fed's target (FRED: DFEDTAR to 15.12.2008, then the range's top, DFEDTARU): every change is a case on the S&P 500; half
// a point or more is a pattern of its own
export function rateChanges(...csvs){
  const rows=csvs.flatMap(t=>String(t||'').split(/\r?\n/).slice(1).map(l=>l.split(',')).filter(r=>/^\d{4}-\d\d-\d\d$/.test(r[0])&&r[1]!==''&&!isNaN(+r[1])).map(r=>[r[0],+r[1]]))
    .sort((a,b)=>a[0]<b[0]?-1:1);
  const out=[]; let prev=null; for(const [d,v] of rows){if(prev!=null&&Math.abs(v-prev)>=0.01)out.push({d,p:(v>prev?'rate_hike':'rate_cut')+(Math.abs(v-prev)>=0.495?'_big':''),from:prev,to:v}); prev=v} return out}

// a 13D or a tender offer in the company's list: is the company its subject? (the filing's index names the subject)
// 16.12: the index names both sides: the subject (the company held) and who filed it (who holds)
async function partiesOf(cik,acc,f){
  const r=await f(`https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g,'')}/${acc}-index.htm`,{headers:{'user-agent':secUA()},signal:AbortSignal.timeout(15000)});
  if(!r.ok)return null; const sub=[], by=[]; for(const m of (await r.text()).matchAll(/\((Subject|Filed by)\)[\s\S]{0,400}?CIK[^0-9]{0,200}?(\d{10})/g))(m[1]==='Subject'?sub:by).push(+m[2]);
  return {sub:sub[0]||null,by}}

// ---- 16.12 (the owner: "יש חברות שמחזיקות בחברות אחרות, אם הן ייפלו נראה לי שהחברות שהן מחזיקות בהן גם נופלות"): a stake of
// 5% or more (a 13D) between two companies that both trade. On every day one of them moved beyond two of its usual days
// against the S&P 500 (from a year before the first 13D to a year after the last), what the other did that day, the five
// days after and the twenty after, signed by the mover's day (+ is the same way). `m`: who moved, the holder ('own') or the
// held ('held'). evmodel.js linkTest sums them.
// shortcut: the stake's dates are its filings' ±1 year, not when it was really bought and sold; a 13G (passive) is not read
const r2=v=>Math.round(v*100)/100, shift=(d,n)=>new Date(Date.parse(d)+n*DAY).toISOString().slice(0,10);
const arSer=(X,bm)=>{const R=new Map(), w=[]; for(let i=1;i<X.d.length;i++){const a=+X.c[i-1], b=+X.c[i], j=bm.get(X.d[i]), p=bm.get(X.d[i-1]); if(!(a>0&&b>0&&j>0&&p>0))continue;
  const r=(b/a-j/p)*100; R.set(X.d[i],{r,i,sd:w.length>=20?Math.sqrt(w.reduce((t,v)=>t+v*v,0)/w.length):null}); w.push(r); if(w.length>60)w.shift()} return R};
export function linkCases(O,H,B,{from,to,pr,tag=''}){
  const bm=new Map(B.d.map((d,i)=>[d,+B.c[i]])), lo=shift(from,-365), hi=shift(to,365), S={own:arSer(O,bm),held:arSer(H,bm)}, X={own:O,held:H}, out=[];
  for(const [m,n] of [['own','held'],['held','own']])for(const [d,x] of S[m]){if(d<lo||d>hi||!(x.sd>0)||Math.abs(x.r)<2*x.sd)continue; const y=S[n].get(d); if(!y||!(y.sd>0)||y.sd>15)continue;
    const sum=(a,b)=>{let t=0; for(let k=a;k<b;k++){const v=S[n].get(X[n].d[y.i+k]); if(!v)return null; t+=Math.max(-50,Math.min(50,v.r))} return t}, w=sum(1,6), mo=sum(1,21), s=x.r>0?1:-1; if(mo==null)continue;
    out.push({pr,m:tag+m,d,z:r2(s*y.r/y.sd),a0:r2(s*y.r),w:r2(s*w),mo:r2(s*mo)})}
  return out}

// the companies of the whole market with a rare event since 2016: SEC's full-text search, a year and an item at a time (it
// answers at most 10,000 a question), resumed run after run and done again each month. Only a company that still trades
// (a ticker in SEC's list today) is kept.
// shortcut: a company no longer traded has no free price history (Yahoo drops it, Stooq refuses scripts), so most
// bankruptcies and delistings stay out; a keyed source of delisted prices would bring them in
export const WIDE_DOC=HIST+'/_wide';
// ---- 14.12 (the owner: "כן, תתחיל"): the analysts' estimates, kept from now on. No free source keeps years of them (the
// surprise above is the company's own past), but Finnhub's calendar gives the last four months for every company in one
// call: each report's earnings per share and revenue beside what was expected. Kept per company and report day, as first
// seen (a later correction was not known on the day); in a year this is a real surprise to test the patterns by.
// Nothing reads it yet: with one quarter kept there is nothing to test
export const EST_DOC=HIST+'/_est';
export function keepEstimates(store,past,syms,now=new Date()){
  const by={...((store.getDoc(EST_DOC).data||{}).by||{})}; let added=0;
  for(const s of syms){const S=s.toUpperCase(), rows=past[S]||past[S.replace(/-/g,'.')]||[];
    for(const x of rows){if(!x||!x.date||x.eps==null||x.est==null||(by[s]&&by[s][x.date]))continue;
      by[s]={...by[s],[x.date]:{a:x.eps,e:x.est,...(x.rev>0&&x.revE>0?{rev:x.rev,revE:x.revE}:{})}}; added++}}
  store.setDoc(EST_DOC,{...(store.getDoc(EST_DOC).data||{}),at:now.toISOString(),src:'Finnhub earnings calendar',n:Object.values(by).reduce((a,o)=>a+Object.keys(o).length,0),by},{silent:true});
  return added}
// 16.12 (the owner: "תמשיך לשלב 4"): Nasdaq keeps each company's last four reports (the day, the earnings per share and the
// analysts' consensus), free: a year back at once, so the real surprise is tested now (evmodel.js estTest), not in a year.
// Asked once a month per company (each time brings the newest quarter); kept as first seen, beside Finnhub's
export async function nqEstimates(store,syms,{fetch:f,now=new Date(),max=80,pause=700,until=Infinity}={}){
  const D=store.getDoc(EST_DOC).data||{}, by={...(D.by||{})}, nq={...(D.nq||{})}, today=now.toISOString().slice(0,10), old=new Date(now.getTime()-25*DAY).toISOString().slice(0,10); let added=0, asked=0, first=null;
  for(const s of syms){if(nq[s]&&nq[s]>old)continue; if(asked>=max||Date.now()>until)break; if(asked++)await sleep(pause);
    try{const r=await f(`https://api.nasdaq.com/api/company/${encodeURIComponent(s.replace(/-/g,'.'))}/earnings-surprise`,{headers:NQ_H,signal:AbortSignal.timeout(12000)});
      if(r.status===429||r.status===403){first='Nasdaq HTTP '+r.status; break} nq[s]=today; if(!r.ok)continue;
      for(const x of (((((await r.json())||{}).data||{}).earningsSurpriseTable||{}).rows||[])){const m=String(x&&x.dateReported||'').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/), a=+x.eps, e=parseFloat(x.consensusForecast);
        if(!m||!Number.isFinite(a)||!Number.isFinite(e))continue; const d=`${m[3]}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')}`; if(by[s]&&by[s][d])continue; by[s]={...by[s],[d]:{a,e,src:'nq'}}; added++}}
    catch(e){first=first||s+': '+e.message}}
  if(asked)store.setDoc(EST_DOC,{...D,n:Object.values(by).reduce((a,o)=>a+Object.keys(o).length,0),by,nq},{silent:true});
  return {added,asked,first}}
const FTS=[['1.03','8-K'],['4.02','8-K'],['3.01','8-K'],['1.05','8-K'],['2.06','8-K'],['2.05','8-K'],['4.01','8-K'],[null,'NT 10-K'],[null,'NT 10-Q']];
export async function discover(store,{fetch:f,now,ciks,until}){
  const W=store.getDoc(WIDE_DOC).data||{done:{},ciks:{}}; if(W.at&&now-Date.parse(W.at)>30*DAY){W.done={}; delete W.at}
  const sym=new Map(); for(const [t,c] of Object.entries(ciks))if(!sym.has(+c))sym.set(+c,t);   // the first ticker SEC lists for the company
  let left=0;
  for(let y=2016;y<=now.getUTCFullYear();y++)for(const [item,form] of FTS){const k=(item||form)+'|'+y; if(W.done[k])continue; if(Date.now()>until){left++; continue}
    try{for(let from=0;from<10000;from+=100){
        const r=await f(`https://efts.sec.gov/LATEST/search-index?${item?'q='+encodeURIComponent(`"Item ${item}"`)+'&':''}forms=${encodeURIComponent(form)}&dateRange=custom&startdt=${y}-01-01&enddt=${y}-12-31&from=${from}`,{headers:{'user-agent':secUA()},signal:AbortSignal.timeout(20000)});
        if(!r.ok)throw new Error('HTTP '+r.status); const H=(((await r.json())||{}).hits||{}).hits||[];
        for(const h of H){const s=h._source||{}, c=+((s.ciks||[])[0]), t=sym.get(c); if(t&&(!item||(s.items||[]).includes(item)))W.ciks[t]=c}
        await sleep(150); if(H.length<100)break}
      W.done[k]=1}catch(e){left++}}
  if(!left)W.at=W.at||now.toISOString(); store.setDoc(WIDE_DOC,W,{silent:true}); return W}

// Yahoo's daily closes; a refusal keeps its status (404: the share left trading; 429: asked too often). `from` asks by dates:
// a long range is answered in quarters, not days
export async function bars(t,{fetch:f,from=null,range='10y'}){
  const span=from?`period1=${Math.floor(Date.parse(from)/1000)}&period2=${Math.floor(Date.now()/1000)}`:'range='+range;
  const r=await f(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?${span}&interval=1d`,{headers:{'user-agent':'Mozilla/5.0 (compatible; tik-chik/1.0)'},signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Object.assign(new Error('Yahoo HTTP '+r.status),{status:r.status});
  const res=((((await r.json())||{}).chart||{}).result||[])[0]; if(!res)throw Object.assign(new Error('Yahoo: no result'),{status:404});
  const off=+(res.meta||{}).gmtoffset||0, ts=res.timestamp||[], cl=((res.indicators||{}).quote||[{}])[0].close||[], d=[], c=[];
  ts.forEach((s,i)=>{if(cl[i]>0){d.push(new Date((s+off)*1000).toISOString().slice(0,10)); c.push(cl[i])}}); return {d,c}}
// the book again, and its patterns on the open record (no securities in them); also after Tel Aviv's history (ilhist.js)
export function rebook(store,now){const book=modelBook(store,{now,train:true}); store.setDoc(BOOK_DOC,book,{silent:true}); store.setDoc(SCORE_DOC,{...(store.getDoc(SCORE_DOC).data||{}),pats:book.pats,know:book.know,bt:btOf(book)}); return book}
// 22.12 (round 2, U-29, DIF2-09): the patterns' test on the past goes beside them on the page: the hits of the week and the
// month after, and which patterns passed the bar of chance (none, on 20.12)
export const btOf=book=>{const B=book&&book.bt; if(!B||!B.tot)return null; const cut=x=>x?{n:x.n,hit:x.hit}:null;
  return {w:cut(B.tot.w),m:cut(B.tot.m),held:Object.keys(B.pats||{}).filter(k=>['w','m'].some(h=>B.pats[k][h]&&B.pats[k][h].ok))}};
export async function evhistTask(store,{fetch:f=globalThis.fetch,now=new Date(),log=()=>{},syms=null,per=80,pause=600,budgetMs=7*60e3,refreshDays=30,wideDays=90}={}){
  const t0=Date.now(), st={companies:0,cases:0,fail:0};
  // the S&P 500 by day since 1982: the benchmark of every company's case and the subject of the Fed's
  const SPX=await bars('^GSPC',{fetch:f,from:'1982-06-01'}); if(SPX.d.length<5000)throw new Error('S&P 500 history: '+SPX.d.length+' days');
  const fed=store.getDoc(FED_DOC).data;
  if(!fed||now-Date.parse(fed.at)>7*DAY||!(fed.cases||[]).some(c=>c.lc))try{
    const csv=async id=>{const r=await f('https://fred.stlouisfed.org/graph/fredgraph.csv?id='+id,{signal:AbortSignal.timeout(20000)}); if(!r.ok)throw new Error(id+' HTTP '+r.status); return r.text()};
    const cases=rateChanges(await csv('DFEDTAR'),await csv('DFEDTARU')).map(x=>{const P=arPath(SPX,null,x.d,{far:true}); return P&&P.sd>0&&P.ar.length?{p:x.p,d:P.day0,sd:P.sd,ar:P.ar,...(P.lc?{lc:P.lc}:{}),from:x.from,to:x.to}:null}).filter(Boolean);
    if(cases.length<20)throw new Error('Fed: '+cases.length+' changes'); store.setDoc(FED_DOC,{at:now.toISOString(),src:'FRED DFEDTAR, DFEDTARU',cases},{silent:true}); st.fed=cases.length}
  catch(e){st.first='Fed: '+e.message}
  const ciks=await secCiks(store,{fetch:f,now:now.getTime()});
  const W=await discover(store,{fetch:f,now,ciks,until:t0+Math.min(3*60e3,budgetMs/2)});
  // the 400 first (every pattern), then the rest of the market with a rare event (those patterns alone)
  const TK=/^[A-Z][A-Z.\-]{0,5}$/, stale=(s,days)=>{const d=store.getDoc(HIST+'/'+s).data; return !d||d.v!==VER||now-Date.parse(d.at)>days*DAY};
  const tick=new Map(); for(const [t,c] of Object.entries(ciks))if(TK.test(t)&&!tick.has(+c))tick.set(+c,t);
  const big=(syms||defaultUniverse()).filter(s=>TK.test(s)), BIG=new Set(big), wide=Object.keys(W.ciks).filter(s=>!BIG.has(s)&&TK.test(s));
  // the analysts' estimates of the reports that came out: once a day, when Finnhub's key is set
  const est=store.getDoc(EST_DOC).data; if(fhKey()&&(!est||now-Date.parse(est.at)>20*36e5))try{st.est=keepEstimates(store,await fhPastEarnings({fetch:f,now}),big,now)}catch(e){st.first='estimates: '+e.message}
  try{const q=await nqEstimates(store,big,{fetch:f,now,until:t0+budgetMs/3}); st.nq=q.added; if(q.first)st.first=st.first||'Nasdaq estimates: '+q.first}catch(e){st.first=st.first||'Nasdaq estimates: '+e.message}
  const due=[...big.filter(s=>stale(s,refreshDays)),...wide.filter(s=>stale(s,wideDays))].slice(0,per);
  for(const sym of due){if(Date.now()-t0>budgetMs)break; const isWide=!BIG.has(sym), cik=isWide?W.ciks[sym]:ciks[sym]||ciks[sym.replace(/[.\-]/g,'')];
    try{if(!cik){store.setDoc(HIST+'/'+sym,{sym,v:VER,at:now.toISOString(),cases:[],why:'no SEC number'},{silent:true}); continue}
      const sub=await secSubmissions(cik,{fetch:f}), R=(sub&&sub.filings&&sub.filings.recent)||{}, skip=new Set();
      const stakes=new Map(); let asked=0;   // 16.12: the other company of each 13D, when it trades: partner -> its role and the filings' dates
      for(let i=0;i<(R.form||[]).length;i++){const fm=R.form[i], st=/13D/.test(fm); if(isWide||!(ABOUT[fm]||(st&&asked<40)))continue; const acc=R.accessionNumber[i]; if(st)asked++;
        try{const p=await partiesOf(cik,acc,f); if(ABOUT[fm]&&!(p&&p.sub===+cik))skip.add(acc);
          if(st&&p&&p.sub)for(const o of (p.sub===+cik?p.by:[p.sub])){const t=tick.get(o), d=R.filingDate[i]; if(!t||t===sym)continue; const x=stakes.get(t); stakes.set(t,{role:p.sub===+cik?'own':'held',from:x&&x.from<d?x.from:d,to:x&&x.to>d?x.to:d})}}
        catch(e){if(ABOUT[fm])skip.add(acc)} await sleep(150)}
      // a company listed less than a year: nothing to measure yet, asked again in a month
      const C=await bars(sym.replace('.','-'),{fetch:f,range:'10y'}), young=C.d.length<250; let sur=[]; if(!isWide&&!young)try{sur=epsSurprises(await secEps(cik,f))}catch(e){}   // no surprise: the cases are kept without it
      const cases=young?[]:companyCases(sub,C,SPX,{skip,wide:isWide,sur}), lk=[];
      if(!young)for(const [t,s] of [...stakes].slice(0,5)){try{const D=await bars(t.replace('.','-'),{fetch:f,range:'10y'}), own=s.role==='own';
        lk.push(...linkCases(own?D:C,own?C:D,SPX,{from:s.from,to:s.to,pr:own?t+'>'+sym:sym+'>'+t}))}catch(e){if(e.status===429)throw e} await sleep(pause)}
      // 14.12: the company's industry by the SEC's own code (sic), for the links between companies. Found on the first run (311
      // companies, 6,932 reports): on the day a company's report moved it beyond two usual days, the others of its industry
      // moved 0.7% the same way (a gap of 1.5% between a jump and a drop), and nothing of that gap was left for the days
      // after; a 'hi' surprise was followed by 0.8-1.1% more in its industry over the next twenty days than a 'lo' one
      store.setDoc(HIST+'/'+sym,{sym,v:VER,cik,...(sub&&sub.sic?{sic:String(sub.sic)}:{}),at:now.toISOString(),from:C.d[0]||null,cases,...(lk.length?{lk}:{}),...(isWide?{wide:true}:{}),...(young?{why:'prices: '+C.d.length+' days'}:{})},{silent:true}); st.companies++; st.cases+=cases.length}
    // a share Yahoo no longer has (it left trading) waits its months like any; asked too often, the run stops asking
    catch(e){if(e.status===404){store.setDoc(HIST+'/'+sym,{sym,v:VER,cik,at:now.toISOString(),cases:[],...(isWide?{wide:true}:{}),why:'no prices'},{silent:true}); st.gone=(st.gone||0)+1}
      else{st.fail++; st.first=st.first||sym+': '+e.message; if(e.status===429||(st.fail>=5&&!st.companies))break}}
    await sleep(pause)}
  // the book again, and its patterns on the open record (no securities in them)
  // 28.12: once the whole history was in, most nights ask no company, so the book was not built and the trained model
  // stopped learning (last on 26.12). A training that is a day old is reason enough: once a night, as it was meant
  const aged=!(now-Date.parse((((store.getDoc(BOOK_DOC).data||{}).bt||{}).train||{}).at)<20*36e5);
  if(st.companies||st.fed||aged){const book=rebook(store,now); st.pats=Object.keys(book.pats).length; st.past=book.past; if(book.bt){const ok=B=>Object.fromEntries(Object.entries(B.pats).map(([k,r])=>[k,Object.fromEntries(['d0','w','m'].filter(h=>r[h]&&r[h].ok).map(h=>[h,r[h]]))]).filter(([,r])=>Object.keys(r).length));
      st.bt={...book.bt.tot,tests:book.bt.tests,bar:book.bt.bar,held:Object.keys(ok(book.bt)),sur:book.bt.sur,...(book.bt.est?{est:book.bt.est}:{}),size:book.bt.size,pre:{cases:book.bt.pre.cases,tests:book.bt.pre.tests,bar:book.bt.pre.bar,held:ok(book.bt.pre)},...(book.bt.link?{link:book.bt.link}:{}),...(book.bt.train?{top:trainTop(book.bt.train)}:{}),...(book.bt.end?{end:{bar:book.bt.end.bar,...Object.fromEntries(Object.entries(book.bt.end.pats).map(([k,e])=>[k,(e.lng?'>':'')+e.d+(e.rev?'r':'')+'/'+e.upto]))}}:{})}}}
  st.left=big.filter(s=>stale(s,refreshDays)).length+wide.filter(s=>stale(s,wideDays)).length; st.wide=wide.length; st.found=W.at?'done':Object.keys(W.done).length+' searches';
  log(`event history: ${st.companies} companies, ${st.cases} cases${st.fed?`, the Fed: ${st.fed} rate changes`:''}${st.est!=null?`, analysts' estimates kept: ${st.est} new`:''}${st.nq?`, from Nasdaq: ${st.nq} new`:''}; ${st.left} companies left (${st.wide} smaller ones with a rare event, their search ${st.found}); ${st.pats??'-'} patterns from ${st.past??'-'} past cases${st.bt?'; tested on the past: '+JSON.stringify(st.bt):''}${st.fail?`; failed ${st.fail}: ${st.first}`:''}`);
  return st}
