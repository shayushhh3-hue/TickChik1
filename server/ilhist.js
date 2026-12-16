// 14.12 (the owner, on what the news model lacks: "כן, תמשיך"): the history of events of Tel Aviv. The same measure as
// server/evhist.js (a case is the share's day less its index's, evmodel.js arPath), from the companies' own reports on
// Maya (maya.tase.co.il, the exchange's reports site; free, no key):
//   - the reports of the companies of TA-125 and TA-SME60, asked by Maya's own kinds of event (its filter "אירועים"), since
//     2016: quarterly and yearly reports (the forms ת930 and, of a bank, ת031), a chief executive who came or left, a lawsuit or an indictment, a
//     tender offer, a correction of past reports, a report that is late, the company's own estimate of its profit, a
//     transfer of control, a merger;
//   - measured against TA-125 (Yahoo's daily closes, ten years), kept per company under research/impacthist/TLV_<symbol>
//     (the management's alone), and counted by modelBook as patterns of their own ("il_...": Tel Aviv's reports come out
//     in the middle of the day and its shares are smaller, so they are never mixed into the American patterns).
// A polite reader: Maya also gives the site its funds' prices, so a refusal here must never cost those. One question
// every second and a half, a hundred and twenty a run at most, the first sweep over a few nights and then once a week;
// any refusal stops the run.
// shortcut: today's members of the two indices, so a company that left them (or the exchange) is out, like evhist's 400
// shortcut: a company that reports abroad (a dual listing: 20-F, 6-K) files no ת930 and has no report cases here
// shortcut: a report at 17:25 or later belongs to the next session on every day; Friday's earlier close is not told apart
import {arPath} from './evmodel.js';
import {HIST, VER, bars, rebook} from './evhist.js';

export const IL_DOC=HIST+'/_il', MAYA='https://maya.tase.co.il/api/v1/reports/companies';
const DAY=864e5, FROM='2016-01-01', sleep=ms=>new Promise(r=>setTimeout(r,ms));
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
// the pattern, Maya's event numbers, and for the reports the form itself (the event alone also brings every file beside
// it): ת930 is a company's report, ת031 a bank's
export const IL_GROUPS=[['earn',[101,104,105,106],'ת930'],['earn',[101,104,105,106],'ת031'],['exec_change',[601,611]],['legal',[221,1404]],['deal_target',[204]],['restatement',[222,109,273]],['late_filing',[228,110]],['guide',[220]],['control',[219]],['merger',[203]]];
const IL_ITEMS=[137,147];   // Maya's groups of companies: TA-125, TA-SME60

// the sweep: each kind of event for each index, newest first, thirty a question; where a run stopped is kept, and a
// finished sweep is asked again a week later from the day it reached. `rows`: per security number, [minute, pattern]
export async function mayaSweep(store,{fetch:f,now,until,pause=1500,max=120}){
  const S=store.getDoc(IL_DOC).data||{}; S.cur=S.cur||{}; S.rows=S.rows||{}; const today=now.toISOString().slice(0,10), st={asked:0,left:0,added:0};
  try{for(const item of IL_ITEMS)for(const [pat,ev,form] of IL_GROUPS){const k=pat+(form?':'+form:'')+'|'+item, c=S.cur[k]=S.cur[k]||{from:FROM,off:0};
      if(!c.to){if(c.done&&now-Date.parse(c.done)<7*DAY)continue; c.to=today; c.off=0}
      for(;;){if(st.asked>=max||Date.now()>until){st.left++; break}
        const r=await f(MAYA,{method:'POST',headers:{'user-agent':UA,accept:'application/json','content-type':'application/json','accept-language':'he-IL',referer:'https://maya.tase.co.il/'},
          body:JSON.stringify({groupId:2,itemId:item,eventsIds:ev,...(form?{formId:form}:{}),fromDate:c.from,toDate:c.to,limit:30,offset:c.off}),signal:AbortSignal.timeout(40000)}); st.asked++;
        if(!r.ok)throw new Error('Maya HTTP '+r.status); const J=await r.json(); if(!Array.isArray(J))throw new Error('Maya: not a list');
        for(const x of J){if(!x||!x.publishDate||(pat==='earn'&&/תיקון|הצגה מחדש/.test(x.title||'')))continue;   // a report filed again is not the report's day
          for(const co of x.companies||[]){const id=+(co&&co.mainSecurityId); if(!id)continue; const L=S.rows[id]=S.rows[id]||[], t=String(x.publishDate).slice(0,16);
            if(!L.some(y=>y[0]===t&&y[1]===pat)){L.push([t,pat]); st.added++}}}
        c.off+=J.length; const tot=+(r.headers&&r.headers.get&&r.headers.get('x-total-count'))||0; await sleep(pause);
        if(J.length<30||(tot&&c.off>=tot)){c.from=c.to; delete c.to; c.off=0; c.done=now.toISOString(); break}}}}
  catch(e){st.first=e.message}
  store.setDoc(IL_DOC,S,{silent:true}); return st}

// the cases of one company: its reports against its closes (C) and TA-125's (B). A report's side is the market's own
// answer on its day, as in evhist; one case a pattern a day (a lawsuit's three notices of one day are one event)
export function ilCases(rows,C,B){
  const out=[], seen=new Set();
  for(const [t,pat] of (rows||[]).slice().sort((a,b)=>a[0]<b[0]?-1:1)){let day=String(t).slice(0,10); if(!/^\d{4}-\d\d-\d\d$/.test(day))continue;
    if(String(t).slice(11,16)>='17:25')day=new Date(Date.parse(day+'T12:00:00Z')+DAY).toISOString().slice(0,10);
    const P=arPath(C,B,day,{far:true}); if(!P||!(P.sd>0)||P.sd>15||!P.ar.length||Date.parse(P.day0)-Date.parse(day)>7*DAY)continue;
    const p='il_'+(pat==='earn'?(P.ar[0]>=0?'earn_up':'earn_down'):pat), k=(pat==='earn'?'earn':p)+'|'+P.day0; if(seen.has(k))continue; seen.add(k);
    out.push({p,d:P.day0,sd:P.sd,ar:P.ar.map(v=>Math.max(-50,Math.min(50,v))),...(P.ru!=null?{ru:P.ru}:{}),...(P.lc?{lc:P.lc}:{})})}
  return out}

export async function ilhistTask(store,{fetch:f=globalThis.fetch,now=new Date(),log=()=>{},per=40,pause=600,budgetMs=6*60e3,refreshDays=30,mayaPause=1500}={}){
  const t0=Date.now(), st={companies:0,cases:0,fail:0};
  // the exchange's own list: a security's number to its symbol (research/ilsyms, with TASE_API_KEY)
  const IL=store.getDoc('research/ilsyms').data, SYM=new Map(((IL&&IL.stocks)||[]).filter(Array.isArray).map(r=>[+r[4],String(r[0])]));
  if(!SYM.size){log('israeli event history: no list of Tel Aviv shares yet (research/ilsyms)'); return st}
  const sw=await mayaSweep(store,{fetch:f,now,until:t0+budgetMs/2,pause:mayaPause}); if(sw.first)st.first=sw.first;
  const R=(store.getDoc(IL_DOC).data||{}).rows||{}, doc=id=>HIST+'/TLV_'+SYM.get(+id);
  // a company is measured again when it has reports not measured yet, and once a month for the days that were added
  const stale=id=>{const d=store.getDoc(doc(id)).data; return !d||d.v!==VER||d.n!==R[id].length||now-Date.parse(d.at)>refreshDays*DAY};
  const ids=Object.keys(R).filter(id=>SYM.has(+id)), due=ids.filter(stale).slice(0,per);
  if(due.length)try{const TA=await bars('^TA125.TA',{fetch:f,range:'10y'}); if(TA.d.length<1000)throw new Error('TA-125 history: '+TA.d.length+' days');
    for(const id of due){if(Date.now()-t0>budgetMs)break; const sym=SYM.get(+id), base={sym:'TLV:'+sym,v:VER,il:true,at:now.toISOString(),n:R[id].length};
      try{const C=await bars(sym.replace(/\./g,'-')+'.TA',{fetch:f,range:'10y'}), young=C.d.length<250, cases=young?[]:ilCases(R[id],C,TA);
        store.setDoc(doc(id),{...base,from:C.d[0]||null,cases,...(young?{why:'prices: '+C.d.length+' days'}:{})},{silent:true}); st.companies++; st.cases+=cases.length}
      catch(e){if(e.status===404){store.setDoc(doc(id),{...base,cases:[],why:'no prices'},{silent:true}); st.gone=(st.gone||0)+1}
        else{st.fail++; st.first=st.first||sym+': '+e.message; if(e.status===429||(st.fail>=5&&!st.companies))break}}
      await sleep(pause)}}
  catch(e){st.fail++; st.first=st.first||e.message}
  if(st.companies){const book=rebook(store,now); st.pats=Object.keys(book.pats).filter(k=>k.startsWith('il_')).length}
  st.left=ids.filter(stale).length;
  log(`israeli event history: Maya asked ${sw.asked} times, ${sw.added} reports new${sw.left?`, ${sw.left} sweeps not finished`:''}; ${st.companies} companies, ${st.cases} cases; ${st.left} companies left of ${ids.length}${st.pats!=null?`; ${st.pats} Tel Aviv patterns`:''}${st.fail||st.first?`; failed ${st.fail}: ${st.first}`:''}`);
  return st}
