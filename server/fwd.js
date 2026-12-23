// 23.12 (the three systems' plan, phase 3 "מדידה ישרה של המודל"; the owner: "תמשיך לשלב 3"): the forward log.
// The trained news model (evmodel.js dirTrain) was tested only on the past. Here every call it would make is written
// BEFORE the session it speaks about opens, once, and can never be changed: sp_fwd's triggers refuse an update or a
// delete, and a second call for the same share and session is refused and written to the audit log. The outcome is not
// computed here: the night's spine registers it (sp_out, the same row the news archive's five days use) and the summary
// reads it from there, so one event has one outcome.
// The primary measure (decision 1 of the plan): of the calls confident enough to be shown (the fit's own floor `c`,
// chosen on its calibration part before any of these rows existed), how many of 100 went the way said, against the
// market (SPY), five trading days from the close before the session. US shares; a news item or a company's release that
// names the share directly (analysis, opinion and price reports are not events). Counted only for sessions after DECL.
// The site names no direction from it: the gate on the cards stays as it was.
// A row is one share on one session, as in training: `d0` the last close before the session (the base), `day` the
// session. News inside a session belongs to the next one and its base is that session's close, so its call waits for
// that close. The features are measured on closes up to the base only.
// Unlike training in one thing: training takes a session's most important reading of the whole day; here the call is
// made from the readings known when it is written, and later ones do not change it.
// 23.12, the same day: on the live server the news fit exists at one day only (too few readings have five sessions after
// them for a walk-forward test at five), so the log would have stayed empty for weeks. The one-day call is written beside
// the five-day one, each a row of its own with its own outcome; five days stays the primary measure, as approved.
import {anchorDay, sessOf, arPath, newsFeat, dirSay, rate, BOOK_DOC, TRAIN_V} from './evmodel.js';
import {spineSchema, secId} from './spine.js';
import {ARC, SCORE_DOC} from './newsx.js';
import {audit, adminSchema} from './admin/core.js';
import {nyParts, NYSE_CLOSED, NYSE_EARLY} from '../shared/market.js';
import {nasdaqHist, tickerFor} from '../shared/quotes.js';

// written down before any row existed: do not move the day, the horizon, the count or the target after reading a result
export const DECL='2026-12-23', H=5, HS=[H,1], NEED=200, TARGET=80, MIN_SHOW=30, TOP_C=0.7;
const US=/^[A-Z]{1,5}([.\-][A-Z])?$/, add=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
const usDay=d=>{const w=new Date(d+'T12:00:00Z').getUTCDay(); return w>=1&&w<=5&&!NYSE_CLOSED.has(d)};
export const sessOn=d=>{for(let i=0;i<10;i++,d=add(d,1))if(usDay(d))return d; return null};          // the first session on or after a day
export const sessBefore=d=>{for(let i=0;i<10;i++){d=add(d,-1); if(usDay(d))return d} return null};   // the last one before it
// 09:30 in New York on that day, as a moment (the hour's distance from UTC changes twice a year), and that day's close
export const openOf=d=>{for(const h of [13,14]){const t=Date.parse(`${d}T${h}:30:00Z`); if(nyParts(new Date(t)).h===9)return t} return Date.parse(d+'T14:30:00Z')};
const closeOf=d=>openOf(d)+(NYSE_EARLY.has(d)?3.5:6.5)*36e5;
const docOf=(store,p)=>{const d=store.getDoc(p); return d.exists&&d.data?d.data:null};

// the only writer. Refused, and written to the audit log: a call at or after its session's open, and a second call for
// a share and session that already have one
export function fwdPut(store,r,{now=new Date()}={}){spineSchema(store); const db=store.db, h=r.h||H, key=`${r.sec}|${r.d0}|${h}t`;
  const refuse=(why,detail)=>{try{adminSchema(store); audit(store,{action:'fwd.refused',target:key,detail:{why,...detail}})}catch(e){} return {ok:false,why}};
  if(r.up!=null&&now.getTime()>=openOf(r.day))return refuse('late',{day:r.day,at:now.toISOString()});
  const old=db.prepare('select up, conf, show, at from sp_fwd where key=?').get(key);
  if(old)return refuse('written',{kept:old,tried:{up:r.up==null?null:+!!r.up,conf:r.conf??null}});
  db.prepare('insert into sp_fwd(key,sec,d0,day,h,at,up,conf,show,c,v,fit,ev,dir,p0,why) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(key,r.sec,r.d0,r.day,h+'t',now.toISOString(),r.up==null?null:+!!r.up,r.conf??null,r.show?1:0,r.c??null,r.v??null,r.fit||null,r.ev||null,r.dir??null,r.p0??null,r.why||null);
  return {ok:true,key}}

// the summary the scoreboard shows: no security is named in it
export function fwdSum(store,{now=new Date(),h=H}={}){spineSchema(store);
  const R=store.db.prepare("select f.day, f.up, f.conf, f.show, o.ret, o.bret from sp_fwd f left join sp_out o on o.key=f.key||'|SPY' where f.day>? and f.h=? order by f.day, f.key").all(DECL,h+'t');
  const C=R.filter(r=>r.up!=null), D=C.filter(r=>r.ret!=null&&r.bret!=null).map(r=>({...r,rose:r.ret-r.bret>0,ok:(r.ret-r.bret>0)===!!r.up?1:0})), st=X=>rate(X.map(r=>r.ok),X.map(r=>r.day));
  // the owners' decision 2: the target is looked at on the first 200, 400... shown calls only, in the order of their
  // sessions, never in between (a figure looked at after every call crosses any bar by chance sooner or later)
  const S=D.filter(r=>r.show), K=Math.floor(S.length/NEED)*NEED, atK=K?st(S.slice(0,K)):null, main=st(S), up=D.length?Math.round(D.filter(r=>r.rose).length/D.length*100):null;
  return {at:now.toISOString(),from:DECL,h,need:NEED,min:MIN_SHOW,...main,cover:D.length?Math.round(S.length/D.length*100):null,events:D.length,
    wait:C.length-D.length,waitShown:C.filter(r=>r.show).length-S.length,late:R.length-C.length,all:st(D),...(up!=null?{bar:Math.max(50,up,100-up)}:{}),   // bar: a coin, or one side always
    top:{c:TOP_C*100,...st(D.filter(r=>r.conf>=TOP_C))},
    cal:[[0.5,0.55],[0.55,0.6],[0.6,0.65],[0.65,1.01]].map(([a,z])=>{const X=D.filter(r=>r.conf>=a&&r.conf<z); return {said:X.length?Math.round(X.reduce((t,r)=>t+r.conf,0)/X.length*100):null,was:st(X).hit,n:X.length}}).filter(o=>o.n>=MIN_SHOW),
    checked:K,ok:!!atK&&atK.lo>=TARGET}}

const TRIED=new Map();   // a share asked from the source is not asked again for half an hour (forgotten on a restart: one more question)
export async function fwdTask(store,{now=new Date(),log=()=>{},get=t=>nasdaqHist(t,{now}),max=25,wait=400}={}){
  spineSchema(store); const db=store.db, iso=now.toISOString(), T=((docOf(store,BOOK_DOC)||{}).bt||{}).train||{}, M=Object.fromEntries(HS.map(h=>{const z=T.news&&T.news.h&&T.news.h[h]; return [h,z&&z.m&&z.m.w?z.m:null]}));
  const map=(docOf(store,'settings/main')||{}).symMap||{}, have=new Set(db.prepare('select key from sp_fwd').all().map(r=>r.key));
  // the readings since the declaration (a long weekend back at most), by share and session
  const G=new Map(), back=add(iso.slice(0,10),-6), from=DECL>back?DECL:back;
  for(const r of store.listDocs(ARC)){if(r.id<from.slice(0,7))continue; for(const it of ((r.data||{}).items||[])){
    if(!it||it.rules||!it.at||it.at<from||it.at>iso||['move','opinion','analysis'].includes(it.kind))continue;
    for(const z of (it.aff||[])){if(!z||z.how!=='direct'||!(z.dir==='pos'||z.dir==='neg')||!US.test(z.sym||''))continue;
      const ss=sessOf(it.at), a=anchorDay(it.at), day=a&&sessOn(ss==='in'?add(a,1):a), d0=day&&sessBefore(day); if(!d0)continue;
      const sec=secId(z.sym), key=sec+'|'+d0; if(HS.every(h=>have.has(`${key}|${h}t`)))continue;
      (G.get(key)||G.set(key,{sec,sym:z.sym,d0,day,L:[]}).get(key)).L.push({it,dir:z.dir==='pos'?1:-1,ss})}}}
  // closes up to the base: the saved ones when they reach it, else the source's year, kept in memory only (nobody's saved series is touched)
  const saved=k=>{const d=docOf(store,'quotes/c_'+k.replace(':','_')); return d&&Array.isArray(d.d)&&Array.isArray(d.c)?d:null};
  const upTo=(S,d0)=>{if(!S||!Array.isArray(S.d))return null; let n=S.d.length; while(n>0&&S.d[n-1]>d0)n--; return n>=12&&S.d[n-1]===d0?{d:S.d.slice(0,n),c:S.c.slice(0,n)}:null};
  const SER=new Map(), fails=[]; let wrote=0, shown=0, late=0, waits=0, asked=0;
  const closes=async(sym,d0)=>{const k=sym+'|'+d0; if(SER.has(k))return SER.get(k); let r=upTo(saved(sym),d0);
    if(!r&&asked<max&&!(now.getTime()-(TRIED.get(sym)||0)<30*6e4)){asked++; TRIED.set(sym,now.getTime());
      try{r=upTo(await get(tickerFor(sym,null,map),sym),d0)}catch(e){fails.push(sym+': '+String(e&&e.message||e).slice(0,60))} if(wait)await new Promise(q=>setTimeout(q,wait))}
    SER.set(k,r); return r};
  for(const g of G.values()){const has=h=>have.has(`${g.sec}|${g.d0}|${h}t`);
    // the session opened and nothing was said (at that horizon): kept as such, so the count of events is whole
    if(now.getTime()>=openOf(g.day)){let n=0; for(const h of HS)if(!has(h)&&fwdPut(store,{h,sec:g.sec,d0:g.d0,day:g.day,why:'late',ev:g.L[0].it.id},{now}).ok)n++; if(n)late++; continue}
    const todo=HS.filter(h=>M[h]&&!has(h)); if(!todo.length){if(!HS.some(has))waits++; continue}
    // news inside a session: its base is that session's close, which is not there yet (a source may show the day's last trade as a row)
    if(now.getTime()<closeOf(g.d0)+20*6e4){waits++; continue}
    if(!newsFeat(g.L,{sd:1}))continue;   // opposite readings of the same weight: no row, as in training (and no question to the source)
    const C=await closes(g.sym,g.d0), B=C&&(upTo(saved('IDX:SPX'),g.d0)||upTo(saved('SPY'),g.d0)||await closes('SPY',g.d0)); if(!B){waits++; continue}
    // arPath measures the days before its day; the session itself is not there yet, so it is added as a flat day
    const flat=S=>({d:[...S.d,g.day],c:[...S.c,S.c[S.c.length-1]]}), P=arPath(flat(C),flat(B),g.day), x=P&&P.sd>0?newsFeat(g.L,P):null; if(!x)continue;   // too short a history: no row, as in training
    const o=g.L.find(q=>q.dir===x.d)||g.L[0];
    for(const h of todo){const m=M[h], s=dirSay(m,x);
      if(fwdPut(store,{h,sec:g.sec,d0:g.d0,day:g.day,up:s.up,conf:Math.round(s.conf*1e4)/1e4,show:s.show,c:m.c??null,v:T.v??TRAIN_V,fit:T.at||null,ev:o.it.id,dir:x.d,p0:C.c[C.c.length-1]},{now}).ok){wrote++; if(s.show)shown++}}}
  const sum={...fwdSum(store,{now}),fit:!!M[H],d1:{...fwdSum(store,{now,h:1}),fit:!!M[1]}}; try{const S=docOf(store,SCORE_DOC); if(S)store.setDoc(SCORE_DOC,{...S,fwd:sum},{silent:true})}catch(e){}
  log(`forward log: ${wrote} written (${shown} confident enough to show), ${late} late, ${waits} wait${asked?', '+asked+' asked from the source':''}${HS.filter(h=>!M[h]).map(h=>`; no trained fit at ${h} day${h>1?'s':''} (${!T.v?'the book has no training':!T.news?'no news set':!(T.news.h&&T.news.h[h])?'no such horizon, '+(T.news.rows||0)+' rows, horizons '+Object.keys(T.news.h||{}).join(','):'the horizon has no fit'}, trained ${String(T.at||'never').slice(0,16)})`).join('')}${fails.length?'; failed: '+fails.slice(0,3).join(' | '):''}; sessions after ${DECL}, five days: ${sum.n||0} shown calls decided, ${sum.events} events decided, ${sum.wait} wait; one day: ${sum.d1.n||0}, ${sum.d1.events}, ${sum.d1.wait}`);
  return {wrote,shown,late,wait:waits,asked,sum}}
