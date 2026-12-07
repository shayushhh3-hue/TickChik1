// 7.12 (the owner: "את התבניות שחוזרות על עצמם צריך להבין מכל האירועי העבר בשוק ההון ... אירוע לא טוב ... וגם אירוע טוב
// וכמה הוא השפיע על המניה ... לזהות המון תבניות"). The history of events, by rules alone (no AI, free official sources):
//   - the companies' own filings with the SEC (EDGAR: the latest thousand filings of each company, about ten years for a
//     large one): an 8-K's items, a tender offer for the company, an activist's stake in it, a report filed late. One case
//     per filing, its pattern the most telling item in it;
//   - the Federal Reserve's rate changes since 1982 (FRED, no key), measured on the S&P 500 itself.
// Each case is measured the event-study way (server/evmodel.js arPath: the share's day less the S&P 500's that day) and kept
// per company under research/impacthist (the management's alone: it names securities); modelBook counts them with the
// readings. Facts about the past, never a forecast.
// shortcut: today's 400 largest US companies only, so a bankruptcy or a delisting is rare here (the survivors); add
// smaller and delisted companies when those patterns need more cases.
import {secCiks, secSubmissions, secUA} from './fundamentals.js';
import {yahooBars} from '../shared/quotes.js';
import {arPath, anchorDay, modelBook, BOOK_DOC} from './evmodel.js';
import {defaultUniverse} from './research.js';
import {SCORE_DOC} from './newsx.js';

export const HIST='research/impacthist', FED_DOC=HIST+'/_fed';
const DAY=864e5, sleep=ms=>new Promise(r=>setTimeout(r,ms));
// an 8-K's items, the most telling first: a quarterly report (2.02) carries what came with it, except the four that outweigh it
const ITEM_PAT=[['1.03','bankruptcy'],['4.02','restatement'],['3.01','delisting'],['1.05','cyber'],['2.02','earn'],['2.06','impairment'],['1.02','deal_end'],['2.05','layoffs'],
  ['4.01','auditor_change'],['3.02','share_issue'],['5.02','board_change'],['1.01','agreement']];
// filings that are about the company but may be the company's own about another (its stake, its offer): checked on the filing
const ABOUT={'SC 13D':'activist','SCHEDULE 13D':'activist','SC TO-T':'deal_target'};
const FORM_PAT={...ABOUT,'NT 10-K':'late_filing','NT 10-Q':'late_filing'};
export function filingPat(form,items){
  if(FORM_PAT[form])return FORM_PAT[form]; if(form!=='8-K')return null;
  const S=new Set(String(items||'').split(',').map(x=>x.trim())), hit=ITEM_PAT.find(([it])=>S.has(it)); return hit?hit[1]:null}

// the cases of one company: its filings against its closes (C) and the S&P 500's (B). A quarterly report's side is the
// market's own answer on its day (said so on the page); `skip`: filings that turned out to be about another company
export function companyCases(sub,C,B,{skip=new Set()}={}){
  const R=sub&&sub.filings&&sub.filings.recent; if(!R||!Array.isArray(R.form))return [];
  const out=[], seen=new Set();
  for(let i=0;i<R.form.length;i++){const p0=filingPat(R.form[i],(R.items||[])[i]); if(!p0||skip.has((R.accessionNumber||[])[i]))continue;
    const day=anchorDay(String((R.acceptanceDateTime||[])[i]||''))||String((R.filingDate||[])[i]||''); if(!/^\d{4}-\d\d-\d\d$/.test(day))continue;
    const P=arPath(C,B,day); if(!P||!(P.sd>0)||!P.ar.length||Date.parse(P.day0)-Date.parse(day)>7*DAY)continue;   // a halt of weeks is not the event's day
    const p=p0==='earn'?(P.ar[0]>=0?'earn_up':'earn_down'):p0, k=p+'|'+P.day0; if(seen.has(k))continue; seen.add(k);
    out.push({p,d:P.day0,sd:P.sd,ar:P.ar})}
  return out}

// the Fed's target (FRED: DFEDTAR to 15.12.2008, then the range's top, DFEDTARU): every change is a case on the S&P 500; half
// a point or more is a pattern of its own
export function rateChanges(...csvs){
  const rows=csvs.flatMap(t=>String(t||'').split(/\r?\n/).slice(1).map(l=>l.split(',')).filter(r=>/^\d{4}-\d\d-\d\d$/.test(r[0])&&r[1]!==''&&!isNaN(+r[1])).map(r=>[r[0],+r[1]]))
    .sort((a,b)=>a[0]<b[0]?-1:1);
  const out=[]; let prev=null; for(const [d,v] of rows){if(prev!=null&&Math.abs(v-prev)>=0.01)out.push({d,p:(v>prev?'rate_hike':'rate_cut')+(Math.abs(v-prev)>=0.495?'_big':''),from:prev,to:v}); prev=v} return out}

// a 13D or a tender offer in the company's list: is the company its subject? (the filing's index names the subject)
async function aboutIt(cik,acc,f){
  const r=await f(`https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g,'')}/${acc}-index.htm`,{headers:{'user-agent':secUA()},signal:AbortSignal.timeout(15000)});
  if(!r.ok)return false; const m=/\(Subject\)[\s\S]{0,400}?CIK[^0-9]{0,200}?(\d{10})/.exec(await r.text()); return !!m&&+m[1]===+cik}

const bars=async(t,o)=>{const L=await yahooBars(t,o); return {d:L.map(b=>b.d),c:L.map(b=>b.c)}};
export async function evhistTask(store,{fetch:f=globalThis.fetch,now=new Date(),log=()=>{},syms=null,per=60,pause=600,budgetMs=7*60e3,refreshDays=30}={}){
  const t0=Date.now(), st={companies:0,cases:0,fail:0};
  // the S&P 500 by day since 1982: the benchmark of every company's case and the subject of the Fed's
  const SPX=await bars('^GSPC',{fetch:f,from:'1982-06-01'}); if(SPX.d.length<5000)throw new Error('S&P 500 history: '+SPX.d.length+' days');
  const fed=store.getDoc(FED_DOC).data;
  if(!fed||now-Date.parse(fed.at)>7*DAY)try{
    const csv=async id=>{const r=await f('https://fred.stlouisfed.org/graph/fredgraph.csv?id='+id,{signal:AbortSignal.timeout(20000)}); if(!r.ok)throw new Error(id+' HTTP '+r.status); return r.text()};
    const cases=rateChanges(await csv('DFEDTAR'),await csv('DFEDTARU')).map(x=>{const P=arPath(SPX,null,x.d); return P&&P.sd>0&&P.ar.length?{p:x.p,d:P.day0,sd:P.sd,ar:P.ar,from:x.from,to:x.to}:null}).filter(Boolean);
    if(cases.length<20)throw new Error('Fed: '+cases.length+' changes'); store.setDoc(FED_DOC,{at:now.toISOString(),src:'FRED DFEDTAR, DFEDTARU',cases},{silent:true}); st.fed=cases.length}
  catch(e){st.first='Fed: '+e.message}
  const ciks=await secCiks(store,{fetch:f,now:now.getTime()});
  const due=(syms||defaultUniverse()).filter(s=>/^[A-Z][A-Z.\-]{0,5}$/.test(s)).filter(s=>{const d=store.getDoc(HIST+'/'+s).data; return !d||now-Date.parse(d.at)>refreshDays*DAY}).slice(0,per);
  for(const sym of due){if(Date.now()-t0>budgetMs)break; const cik=ciks[sym]||ciks[sym.replace(/[.\-]/g,'')];
    try{if(!cik){store.setDoc(HIST+'/'+sym,{sym,at:now.toISOString(),cases:[],why:'no SEC number'},{silent:true}); continue}
      const sub=await secSubmissions(cik,{fetch:f}), R=(sub&&sub.filings&&sub.filings.recent)||{}, skip=new Set();
      for(let i=0;i<(R.form||[]).length;i++)if(ABOUT[R.form[i]]){const acc=R.accessionNumber[i]; try{if(!await aboutIt(cik,acc,f))skip.add(acc)}catch(e){skip.add(acc)} await sleep(150)}
      // a company listed less than a year: nothing to measure yet, asked again in a month
      const C=await bars(sym.replace('.','-'),{fetch:f,range:'10y'}), young=C.d.length<250, cases=young?[]:companyCases(sub,C,SPX,{skip});
      store.setDoc(HIST+'/'+sym,{sym,cik,at:now.toISOString(),from:C.d[0]||null,cases,...(young?{why:'prices: '+C.d.length+' days'}:{})},{silent:true}); st.companies++; st.cases+=cases.length}
    catch(e){st.fail++; st.first=st.first||sym+': '+e.message; if(st.fail>=5&&!st.companies)break}
    await sleep(pause)}
  // the book again, and its patterns on the open record (no securities in them)
  if(st.companies||st.fed){const book=modelBook(store,{now}); store.setDoc(BOOK_DOC,book,{silent:true}); store.setDoc(SCORE_DOC,{...(store.getDoc(SCORE_DOC).data||{}),pats:book.pats}); st.pats=Object.keys(book.pats).length; st.past=book.past}
  st.left=(syms||defaultUniverse()).filter(s=>{const d=store.getDoc(HIST+'/'+s).data; return !d||now-Date.parse(d.at)>refreshDays*DAY}).length;
  log(`event history: ${st.companies} companies, ${st.cases} cases${st.fed?`, the Fed: ${st.fed} rate changes`:''}; ${st.left} companies left; ${st.pats??'-'} patterns from ${st.past??'-'} past cases${st.fail?`; failed ${st.fail}: ${st.first}`:''}`);
  return st}
