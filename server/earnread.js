// 16.12 (the owner, after the price was put to him, about $4 for a year back: "כן, להתחיל"): a pilot. Each quarterly
// report's press release of the model's companies in the last year (the 8-K's EX-99, item 2.02) is read once by Haiku, in
// Anthropic's batch (half the price), for two facts the text itself states: the outlook raised, lowered or kept, and the
// tone. Never a forecast: the model knows the past, so it is asked only what the text says, and estTest judges whether a
// fact moved the share after the report. A hard cap of requests in all. A run collects what was sent and is ready, then
// fetches and sends more; once a fact is read it is never asked again. Nothing here reaches the page until a fact passes
import {secCiks, secSubmissions, secUA} from './fundamentals.js';
import {anchorDay, estTest} from './evmodel.js';
import {HIST} from './evhist.js';
import {aiMeter} from './admin/counter.js';

export const READ_DOC=HIST+'/_earnread', READ_CAP=2400, MODEL='claude-haiku-5-5';
const TXT_MAX=30000, DAY=864e5, sleep=ms=>new Promise(r=>setTimeout(r,ms));
const API=()=>(process.env.ANTHROPIC_BASE_URL||'https://api.anthropic.com')+'/v1/messages/batches';
const H=key=>({'x-api-key':key,'anthropic-version':'2023-06-01','content-type':'application/json'});
const ASK='Below is a company\'s quarterly results press release. Answer only from what the text says, not from anything you know about the company or what happened later.\n'+
  'guidance: compared with the outlook the company gave before, did it raise, lower or keep its outlook for a coming period (revenue, earnings, margins or the like)? "raised", "lowered", "kept", "mixed" (some raised, some lowered), or "none" (no outlook, or the text allows no comparison).\n'+
  'tone: management\'s overall tone about the quarter and what comes next: "positive", "neutral" or "negative".';
const SCHEMA={type:'object',properties:{guidance:{type:'string',enum:['raised','lowered','kept','mixed','none']},tone:{type:'string',enum:['positive','neutral','negative']}},required:['guidance','tone'],additionalProperties:false};
// extraction needs no thinking; a low effort and a short answer keep a release at about its own length in tokens
const req=(id,text)=>({custom_id:id,params:{model:MODEL,max_tokens:200,thinking:{type:'disabled'},output_config:{effort:'low',format:{type:'json_schema',schema:SCHEMA}},messages:[{role:'user',content:ASK+'\n\n<release>\n'+text+'\n</release>'}]}});
// the groups and their side, set before the first answer came back
export const READ_G=[['guide_up',1,c=>c.g==='raised'],['guide_down',-1,c=>c.g==='lowered'],['tone_pos',1,c=>c.t==='positive'],['tone_neg',-1,c=>c.t==='negative']];

// the press release in a filing's index: the EX-99.1 row first, else the first EX-99
export function releaseOf(html){const R=String(html||'').match(/<tr[\s\S]*?<\/tr>/gi)||[], row=t=>R.find(r=>new RegExp('>\\s*'+t+'\\s*<','i').test(r)&&/href="[^"]+\.(htm|html|txt)"/i.test(r));
  const r=row('EX-99\\.1')||row('EX-99(\\.\\d+)?'), m=r&&r.match(/href="([^"]+\.(?:htm|html|txt))"/i); return m?m[1].replace(/^\/ix\?doc=/,''):null}
export const releaseText=h=>String(h||'').replace(/<(script|style)[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;|&#xa0;/gi,' ').replace(/&amp;/g,'&')
  .replace(/&#8217;|&rsquo;/g,"'").replace(/&[a-z#0-9]+;/gi,' ').replace(/\s+/g,' ').trim().slice(0,TXT_MAX);

export async function earnReadTask(store,{fetch:f=globalThis.fetch,now=new Date(),log=()=>{},budgetMs=7*60e3,cap=READ_CAP,pause=150}={}){
  const key=process.env.ANTHROPIC_API_KEY; if(!key)return {off:true};   // AI_OFF takes the key away
  const t0=Date.now(), D=store.getDoc(READ_DOC).data||{}, st={}, sec={headers:{'user-agent':secUA()}};
  const doc={since:D.since||new Date(now-365*DAY).toISOString().slice(0,10),until:D.until||now.toISOString().slice(0,10),by:D.by||{},ids:D.ids||{},done:D.done||{},batches:D.batches||[],sent:D.sent||0,err:D.err||0};
  const save=()=>store.setDoc(READ_DOC,doc,{silent:true});
  // 1. what was sent and is ready
  for(const b of doc.batches.filter(b=>!b.end)){try{
    const r=await f(API()+'/'+b.id,{headers:H(key),signal:AbortSignal.timeout(20000)}); if(!r.ok){st.first='batch HTTP '+r.status; continue}
    const j=await r.json(); if(j.processing_status!=='ended'||!j.results_url)continue;
    const R=await f(j.results_url,{headers:H(key),signal:AbortSignal.timeout(60000)}); if(!R.ok){st.first='results HTTP '+R.status; continue}
    for(const line of (await R.text()).split('\n')){if(!line.trim())continue; let x; try{x=JSON.parse(line)}catch(e){continue}
      const res=x.result||{}, m=res.message, at=doc.ids[x.custom_id];
      // shortcut: the AI screen prices these tokens at the usual rate; a batch costs half of what it shows
      if(res.type==='succeeded'&&m){aiMeter({feature:'earnread',model:m.model||MODEL,usage:m.usage,ok:true,addModel:true}); let a=null; try{a=JSON.parse(((m.content||[]).find(c=>c.type==='text')||{}).text||'')}catch(e){}
        if(at&&a&&a.guidance&&a.tone)(doc.by[at[0]]=doc.by[at[0]]||{})[at[1]]={g:a.guidance,t:a.tone}; else doc.err++}
      else{doc.err++; if(!st.why)st.why=res.type+(res.error&&res.error.error?' '+res.error.error.type+': '+String(res.error.error.message||'').slice(0,120):'')}}
    b.end=now.toISOString(); save()}catch(e){st.first=st.first||'batch: '+e.message}}
  // 2. more to send: the companies of the model's history with a report in the year, each one's 8-K reports of the year
  const syms=store.listDocs(HIST).map(r=>r.data||{}).filter(d=>d.sym&&!doc.done[d.sym]&&(d.cases||[]).some(c=>/^earn_/.test(c.p)&&c.d>=doc.since&&c.d<=doc.until)).map(d=>d.sym).sort();
  if(syms.length&&doc.sent<cap){const ciks=await secCiks(store,{fetch:f,now:now.getTime()}), Q=[], QS=[];
    for(const sym of syms){if(Date.now()-t0>budgetMs||doc.sent+Q.length>=cap)break; const cik=ciks[sym]||ciks[sym.replace(/[.\-]/g,'')]; if(!cik){doc.done[sym]=1; continue}
      try{const R=(((await secSubmissions(cik,{fetch:f}))||{}).filings||{}).recent||{}; await sleep(pause);
        for(let i=0;i<(R.form||[]).length;i++){if(R.form[i]!=='8-K'||!/2\.02/.test((R.items||[])[i]||''))continue;
          const day=anchorDay(String((R.acceptanceDateTime||[])[i]||''))||R.filingDate[i]; if(!(day>=doc.since&&day<=doc.until))continue;
          const acc=R.accessionNumber[i], base=`https://www.sec.gov/Archives/edgar/data/${+cik}/${acc.replace(/-/g,'')}/`;
          const ix=await f(base+acc+'-index.htm',{...sec,signal:AbortSignal.timeout(15000)}); await sleep(pause); if(!ix.ok){if(ix.status===403||ix.status===429)throw new Error('SEC HTTP '+ix.status); continue}
          const u=releaseOf(await ix.text()); if(!u)continue;
          const r=await f(/^https?:/.test(u)?u:'https://www.sec.gov'+u,{...sec,signal:AbortSignal.timeout(20000)}); await sleep(pause); if(!r.ok)continue;
          const t=releaseText(await r.text()); if(t.length<500)continue;
          const id='r'+(doc.sent+Q.length); doc.ids[id]=[sym,day]; Q.push(req(id,t))}
        doc.done[sym]=1; QS.push(sym)}catch(e){st.first=st.first||sym+': '+e.message; if(/403|429/.test(e.message))break}}
    if(Q.length){let why=''; try{const r=await f(API(),{method:'POST',headers:H(key),body:JSON.stringify({requests:Q}),signal:AbortSignal.timeout(120000)});
        if(r.ok){const j=await r.json(); doc.batches.push({id:j.id,n:Q.length,at:now.toISOString()}); doc.sent+=Q.length; st.sent=Q.length}else why='HTTP '+r.status+' '+(await r.text()).slice(0,200)}catch(e){why=e.message}
      if(why){st.first='batch not sent: '+why; for(const q of Q)delete doc.ids[q.custom_id]; for(const s of QS)delete doc.done[s]}}   // asked again next run
    save()}
  // 3. the test, on what is read so far: each fact joined to its report's case (the case's day within four days after it)
  const L=[], d4=d=>new Date(Date.parse(d)-4*DAY).toISOString().slice(0,10);
  for(const r of store.listDocs(HIST)){const d=r.data||{}, by=doc.by[d.sym]; if(!by)continue;
    for(const c of d.cases||[])if(/^earn_/.test(c.p)&&Array.isArray(c.ar)&&c.ar.length){const k=Object.keys(by).filter(x=>x<=c.d&&x>=d4(c.d)).sort().pop(); if(k)L.push({d:c.d,ar:c.ar,...by[k]})}}
  const read=Object.values(doc.by).reduce((a,o)=>a+Object.keys(o).length,0), open=doc.batches.filter(b=>!b.end).length, left=syms.filter(s=>!doc.done[s]).length;
  const test=estTest(L,{groups:READ_G}); doc.test={at:now.toISOString(),...test}; save();
  const he={guide_up:'outlook raised',guide_down:'outlook lowered',tone_pos:'positive tone',tone_neg:'negative tone'};
  const gs=READ_G.map(([g])=>test[g]?`${he[g]} ${test[g].n} (reaction day ${test[g].d0} of 100${['w','m'].map(h=>test[g][h]?`; ${h==='w'?5:20} days after ${test[g][h].hit} of 100, t ${test[g][h].t}${test[g][h].ok?' PASSES':''}`:'').join('')})`:null).filter(Boolean);
  log(`earnings releases read by AI (pilot, a year back): ${read} read of ${doc.sent} sent${open?', '+open+' batch(es) waiting':''}${left?', '+left+' companies still to fetch':''}${doc.err?', '+doc.err+' failed':''}${st.sent?'; '+st.sent+' sent now':''}; joined to ${L.length} reports`+
    (gs.length?'; '+gs.join('; ')+'; bar t '+test.bar:'')+(st.why?'; first failure: '+st.why:'')+(st.first?'; '+st.first:''));
  return {...st,read,sent:doc.sent,open,left,err:doc.err,n:L.length,test}}
