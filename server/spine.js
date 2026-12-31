// 23.12 (the three systems' plan, phase 2; approved by the owner: "מאשרים כמו ההמלצה"): the shared spine's foundations,
// in the shade. Nothing here is read by a user's screen and no figure on the site changes because of it.
//   1. one identity per security: a table from every way a security is written today (AAPL, TLV:LUMI, LUMI in shekels,
//      1159094, LUMI.TA) to one key: the symbol in the US, the exchange's number in Tel Aviv. Nobody's data is rewritten
//   2. one ledger of events: an index over the lists that exist (the news archive, the journal, the purchases and sales
//      written by hand, the plan's purchases, the alerts, the community's theses, questions and votes). Only added to
//   3. one registry of outcomes: one row per security, base close, horizon and benchmark, written once from the saved
//      closes, and compared each night with the four calculations that exist (the news archive, the pressure record, the
//      results-day range, the community's theses). A difference is kept with both figures
// The night's summary is in meta "spine". The lists of what is held are the owner's alone (ACCESS.md)
import {PROXY, isIlFund, tickerFor} from '../shared/quotes.js';
import {ilIdOf} from './ilsyms.js';
import {pathsOf} from './pulse.js';
import {communitySchema} from './community.js';
import {ARC} from './newsx.js';
import {TRACK_DOC} from './pressure.js';
import {coOwner} from './admin/core.js';

const READY=new WeakSet();
export function spineSchema(store){if(READY.has(store))return; communitySchema(store);
  store.db.exec(`create table if not exists sp_sec(id text primary key, kind text not null, num integer, ticker text, forms text not null, held integer not null default 0, series text, at text not null);
    create table if not exists sp_alias(form text primary key, id text not null);
    create table if not exists sp_ev(n integer primary key autoincrement, key text not null unique, at text not null, sec text, kind text not null, src text not null, uid text, ref text);
    create index if not exists sp_ev_sec on sp_ev(sec,at);
    create trigger if not exists sp_ev_no_update before update on sp_ev begin select raise(abort,'the event ledger is append-only'); end;
    create table if not exists sp_out(key text primary key, sec text not null, d0 text not null, h text not null, bench text, p0 real, d1 text, p1 real, ret real, bret real, src text, at text not null);
    create table if not exists sp_fwd(key text primary key, sec text not null, d0 text not null, day text not null, h text not null, at text not null, up integer, conf real, show integer not null default 0, c real, v integer, fit text, ev text, dir integer, p0 real, why text);
    create trigger if not exists sp_fwd_no_update before update on sp_fwd begin select raise(abort,'the forward log is append-only'); end;
    create trigger if not exists sp_fwd_no_delete before delete on sp_fwd begin select raise(abort,'the forward log is append-only'); end;
    create table if not exists sp_cmp(key text primary key, kind text not null, out text, theirs real, ours real, state text not null, why text, at text not null);`);
  READY.add(store)}

// ---- 1. the identity (pure) ----
const up=s=>String(s||'').trim().toUpperCase();
// a bare Latin symbol means Tel Aviv only when it is held in shekels (ICL trades in both), so the shekel is part of the form
export const formKey=(form,ccy)=>{const s=up(form); return ccy==='ILS'&&/^[A-Z]/.test(s)&&!/^(TLV|IDX):|\.TA$/.test(s)&&!PROXY[s]?s+'|ILS':s};
export function secId(form,ccy,ilId=()=>0){const s=up(form); if(!s)return null;
  if(s.startsWith('IDX:')||PROXY[s])return s;
  const ta=/^(.+)\.TA$/.exec(s), n=ilId(ta?'TLV:'+ta[1]:s,ccy); if(n)return 'TLV:'+n;
  return ta?'TLV:'+ta[1]:s.startsWith('TLV:')||ccy!=='ILS'?s:'TLV:'+s}
export const secKind=id=>id.startsWith('IDX:')?'idx':PROXY[id]?'proxy':/^TLV:5\d{6}$/.test(id)&&isIlFund(id.slice(4))?'fund':id.startsWith('TLV:')?'tlv':'us';

// ---- 3. the outcome (pure): from the close of d0 to the close h trading days later, or to the last close up to `to` ----
export function outcome(S,d0,{h=0,to=null}={}){if(!S||!Array.isArray(S.d)||!d0)return null;
  const i=S.d.indexOf(d0); if(i<0)return null; let j=-1; if(to){for(let k=S.d.length-1;k>i;k--)if(S.d[k]<=to){j=k;break}} else j=i+h;
  const p0=+S.c[i], p1=+S.c[j]; return j>i&&p0>0&&p1>0?{p0,d1:S.d[j],p1,ret:p1/p0-1}:null}
const lastOn=(S,day)=>{if(!S||!Array.isArray(S.d))return null; let r=null; for(const d of S.d){if(d<=day)r=d; else break} return r};
const near=(a,b,tol)=>Math.abs(a-b)<=tol;

const jget=(store,k)=>{try{return JSON.parse(store.getMeta(k)||'null')}catch(e){return null}};
const data=(store,p)=>{const d=store.getDoc(p); return d.exists&&d.data?d.data:null};

// 31.12 (task 18): "מחק את כל הנתונים שלי": the lines made from a person's own documents. The community's lines stay, as what they wrote there does
export function spineForget(store,uid){spineSchema(store); store.db.prepare("delete from sp_ev where uid=? and substr(src,1,3)<>'cm_'").run(uid)}

export async function spineTask(store,{now=new Date(),log=()=>{}}={}){
  spineSchema(store); const db=store.db, all=(s,...a)=>db.prepare(s).all(...a), iso=now.toISOString(), today=iso.slice(0,10);
  const old=jget(store,'spine')||{}, ilId=ilIdOf(data(store,'research/ilsyms')), map=(data(store,'settings/main')||{}).symMap||{};
  // ---- the identities: what is known, plus every form met tonight ----
  const SEC=new Map(all('select * from sp_sec').map(r=>[r.id,{...r,forms:new Set(JSON.parse(r.forms)),held:0}]));
  const ID=(form,ccy,held=false)=>{const id=secId(form,ccy,ilId); if(!id)return null; let s=SEC.get(id);
    if(!s)SEC.set(id,s={id,kind:secKind(id),num:/^TLV:\d+$/.test(id)?+id.slice(4):null,forms:new Set(),held:0});
    s.forms.add(formKey(form,ccy)); if(held)s.held=1; return id};
  // the saved closes of a security, under any of the ways it is written; the community's own closes when the night has none
  const SER=new Map(), closes=id=>{if(SER.has(id))return SER.get(id); let r=null; const F=[id,...((SEC.get(id)||{}).forms||[])].map(f=>f.replace(/\|ILS$/,''));
    for(const f of F){const d=data(store,'quotes/c_'+f.replace(':','_')); if(d&&Array.isArray(d.d)&&d.d.length>1){r={d:d.d,c:d.c,src:'quotes'};break}}
    if(!r)for(const f of F){const x=db.prepare('select d, c from cm_px where sym=?').get(f); if(x){r={d:JSON.parse(x.d),c:JSON.parse(x.c),src:'cm_px'};break}}
    SER.set(id,r); return r};

  // ---- 2. the ledger: every list that exists, one line an entry, a line written once ----
  const users=store.users(), E=[], ev=(key,at,sec,kind,src,uid,ref)=>{if(key&&at)E.push([key,String(at),sec||null,kind,src,uid||null,ref==null?null:String(ref)])};
  for(const u of users){const own=u.role==='owner', P=pathsOf(u), base=own?null:'data/users/'+u.id+'/';
    for(const x of ((data(store,P.portfolio)||{}).positions||[]))if(x&&x.sym)ID(x.sym,x.ccy,+x.qty>0);
    for(const a of ((data(store,own?'history/main':base+'history')||{}).accounts||[]))for(const m of (a&&a.manual)||[])
      if(m&&m.id)ev(`act|${u.id}|m|${m.id}`,m.at||m.date,ID(m.sym,m.ccy),'action','history',u.id,m.id);
    for(const p of ((data(store,own?'plan/main':base+'plan')||{}).purchases||[]))if(p&&p.id)ev(`act|${u.id}|p|${p.id}`,p.at||p.month,ID(p.sym,p.ccy),'action','plan',u.id,p.id);
    for(const j of ((data(store,P.journal)||{}).entries||[]))if(j&&j.id)ev(`jr|${u.id}|${j.id}`,j.at||j.created,j.sym?ID(j.sym,j.ccy):null,'action','journal',u.id,j.id);
    for(const a of ((data(store,P.pulse)||{}).items||[]))if(a&&a.k)ev(`al|${u.id}|${a.k}`,a.at,a.holds&&a.holds[0]&&a.holds[0].sym?ID(a.holds[0].sym):null,'alert','pulse',u.id,a.k);
    for(const k of ['syms','marks','held'])for(const s of ((data(store,'watch/'+u.id)||{})[k]||[]))if(typeof s==='string')ID(s)}
  for(const p of all("select id, uid, sym, at, t_state, t_day from cm_posts where kind='thesis' and sym is not null")){const s=ID(p.sym);
    ev('th|'+p.id,p.at,s,'thesis','cm_posts',p.uid,p.id); if(p.t_day&&(p.t_state==='hit'||p.t_state==='miss'))ev('out|th|'+p.id,p.t_day,s,'outcome','cm_posts',p.uid,p.id)}
  for(const q of all('select id, sym, at, state, res_day from cm_q')){const s=ID(q.sym); ev('q|'+q.id,q.at,s,'question','cm_q',null,q.id);
    if(q.res_day&&(q.state==='yes'||q.state==='no'))ev('out|q|'+q.id,q.res_day,s,'outcome','cm_q',null,q.id)}
  for(const v of all('select v.q, v.uid, v.at, q.sym from cm_votes v join cm_q q on q.id=v.q'))ev(`v|${v.q}|${v.uid}`,v.at,ID(v.sym),'vote','cm_votes',v.uid,v.q);
  for(const g of all('select id, uid, sym, at from cm_guess'))ev('g|'+g.id,g.at,ID(g.sym),'vote','cm_guess',g.uid,g.id);
  // the news archive: all of it the first night, the last sixty days' months after that
  const from=old.full?new Date(now.getTime()-60*864e5).toISOString().slice(0,7):'', arc=store.listDocs(ARC).filter(r=>r.id>=from), calls=[];
  for(const r of arc)for(const it of ((r.data||{}).items||[])){if(!it||!it.id||!it.at)continue; const dir=new Map((it.aff||[]).filter(a=>a&&a.sym).map(a=>[a.sym,a.dir]));
    for(const sym of new Set([...(it.syms||[]),...dir.keys()])){const s=ID(sym); ev(`news|${it.id}|${s}`,it.at,s,'news','newsarc',null,it.id);
      if(dir.get(sym)==='pos'||dir.get(sym)==='neg')ev(`pred|${it.id}|${s}`,it.at,s,'pred','newsarc',null,it.id);
      const o=it.out&&it.out[sym]; if(o&&o.d0)calls.push({id:it.id,sym,s,o})}}

  let added=0; db.exec('begin');
  try{const ins=db.prepare('insert or ignore into sp_ev(key,at,sec,kind,src,uid,ref) values(?,?,?,?,?,?,?)'); for(const e of E)added+=Number(ins.run(...e).changes)||0;
    // a person who left takes their lines with them
    db.prepare('delete from sp_ev where uid is not null and uid not in (select id from users)').run(); db.exec('commit')}catch(e){db.exec('rollback'); throw e}

  // ---- 3. the registry, and tonight's comparison with the four calculations ----
  const putOut=db.prepare('insert or ignore into sp_out(key,sec,d0,h,bench,p0,d1,p1,ret,bret,src,at) values(?,?,?,?,?,?,?,?,?,?,?,?)');
  const putCmp=db.prepare("insert into sp_cmp(key,kind,out,theirs,ours,state,why,at) values(?,?,?,?,?,?,?,?) on conflict(key) do update set out=excluded.out, theirs=excluded.theirs, ours=excluded.ours, state=excluded.state, why=excluded.why, at=excluded.at where sp_cmp.state='wait'");
  const settled=new Set(all("select key from sp_cmp where state<>'wait'").map(r=>r.key));
  // one outcome, written once: the security's own move and its benchmark's over the same days
  const reg=(sec,d0,hk,opt,bench)=>{const S=closes(sec), a=outcome(S,d0,opt); if(!a)return null; const b=bench?outcome(closes(bench),d0,{to:a.d1}):null, key=`${sec}|${d0}|${hk}|${bench||'-'}`;
    putOut.run(key,sec,d0,hk,bench||null,a.p0,a.d1,a.p1,a.ret,b&&b.d1===a.d1?b.ret:null,S.src,iso); return {...a,bret:b&&b.d1===a.d1?b.ret:null,key}};
  const cmp=(key,kind,theirs,o,ours,tol,why)=>{if(settled.has(key))return; const st=!o?'wait':near(theirs,ours,tol)?'same':'diff';
    putCmp.run(key,kind,o?o.key:null,theirs,o?ours:null,st,st==='same'?null:o?why:'אין סגירות שמורות לנייר או ליום הבסיס',iso)};
  db.exec('begin');
  try{
    // (a) the news archive: percent after 1, 5 and 20 trading days from the close before the article
    for(const {id,sym,s,o} of calls)for(const h of [1,5,20]){const t=o['r'+h]; if(t==null)continue; const r=reg(s,o.d0,h+'t',{h},ID('SPY'));
      cmp(`news|${id}|${sym}|${h}`,'news',t,r,r&&r.ret*100,0.02,'הסדרה השמורה השתנתה מאז שהארכיון חישב')}
    // (b) the pressure record: the close 5 and 20 trading days after the day of the warning (its base is the price of the moment)
    for(const it of ((data(store,TRACK_DOC)||{}).items||[])){if(!it||!it.sym)continue; const s=ID(it.sym), d0=lastOn(closes(s),it.date);
      for(const h of [5,20]){const t=it['px'+h]; if(t==null)continue; const r=d0?reg(s,d0,h+'t',{h},null):null; cmp(`press|${it.id}|${h}`,'press',t,r,r&&r.p1,Math.abs(t)*1e-6,'הסגירה שנשמרה ברישום הלחץ שונה מהסדרה של היום')}}
    // (c) the results-day range: one day against the market, on the day of the report or the one after it
    for(const [id,x] of Object.entries((data(store,'research/impactsize')||{}).items||{})){if(!x||x.r==null||!x.sym)continue; const s=ID(x.sym), S=closes(s), B=closes('IDX:SPX')?'IDX:SPX':ID('SPY'); let best=null;
      for(const day of [x.day,new Date(Date.parse(x.day)+864e5).toISOString().slice(0,10)]){const i=S?S.d.findIndex(d=>d>=day):-1; if(i<1)continue;
        const r=reg(s,S.d[i-1],'1t',{h:1},B); if(r&&r.bret!=null){const v=(r.ret-r.bret)*100; if(!best||Math.abs(v-x.r)<Math.abs(best.v-x.r))best={r,v}}}
      cmp('size|'+id,'size',x.r,best&&best.r,best&&best.v,0.02,'הסדרה או המדד השתנו מאז שהטווח נמדד')}
    // (d) the community's closed theses: theirs is from the locked price, carried here to the close before the post
    for(const p of all("select id, sym, bsym, px, prev, prev_day, t_ret, t_day from cm_posts where kind='thesis' and t_state in ('hit','miss') and t_ret is not null and prev>0 and prev_day is not null")){
      const s=ID(p.sym), r=reg(s,p.prev_day,'to:'+p.t_day,{to:p.t_day},p.bsym&&p.bsym!==p.sym?ID(p.bsym):null);
      cmp('thesis|'+p.id,'thesis',(1+p.t_ret)*p.px/p.prev-1,r&&r.d1===p.t_day?r:null,r&&r.ret,1e-4,'הסדרה של הלילה שונה מהסגירות ששמרה הקהילה')}
    // (e) phase 3, the forward log (server/fwd.js): each call made before the session gets the same registry row the
    // archive's five days use, so the model's score is read from the one outcome and never computed apart
    for(const p of all('select sec, d0, h from sp_fwd where up is not null'))reg(p.sec,p.d0,p.h,{h:parseInt(p.h)},ID('SPY'));
    // the identities, as they stand tonight
    const putSec=db.prepare('insert or replace into sp_sec(id,kind,num,ticker,forms,held,series,at) values(?,?,?,?,?,?,?,?)'), putAl=db.prepare('insert or replace into sp_alias(form,id) values(?,?)');
    for(const s of SEC.values()){const f0=[...s.forms][0]||s.id, bare=f0.replace(/\|ILS$/,''), c=closes(s.id);
      const t=s.kind==='idx'||s.kind==='proxy'?null:bare.startsWith('TLV:')?(map[bare]||bare.slice(4)+'.TA'):tickerFor(bare,/\|ILS$/.test(f0)?{ccy:'ILS'}:null,map);
      putSec.run(s.id,s.kind,s.num,t,JSON.stringify([...s.forms]),s.held,c?c.src:null,iso); for(const f of s.forms)putAl.run(f,s.id)}
    db.exec('commit')}catch(e){db.exec('rollback'); throw e}

  // ---- the night's summary ----
  const S=[...SEC.values()], by={}; for(const r of all('select kind, state, count(*) n from sp_cmp group by kind, state'))(by[r.kind]=by[r.kind]||{same:0,diff:0,wait:0})[r.state]=r.n;
  const tot=k=>Object.values(by).reduce((t,x)=>t+(x[k]||0),0), run={day:today,same:tot('same'),diff:tot('diff'),wait:tot('wait')};
  const runs=[...(old.runs||[]).filter(r=>r.day!==today),run].slice(-30); let clean=0;
  // the totals keep an old night's differences for good, so a clean night is one that added none (30.12)
  for(let i=runs.length-1;i>=0&&runs[i].same>0&&runs[i].diff<=(i?runs[i-1].diff:0);i--)clean++;
  const D={at:iso,day:today,full:true,secs:{n:S.length,held:S.filter(s=>s.held).length,twoForms:S.filter(s=>s.forms.size>1).length,
      noNum:S.filter(s=>s.kind==='tlv'&&s.num==null).map(s=>s.id).sort(),noSeries:S.filter(s=>s.held&&s.kind!=='proxy'&&!closes(s.id)).map(s=>s.id).sort()},
    ev:{n:db.prepare('select count(*) n from sp_ev').get().n,added,by:Object.fromEntries(all('select kind, count(*) n from sp_ev group by kind').map(r=>[r.kind,r.n]))},
    out:{n:db.prepare('select count(*) n from sp_out').get().n},cmp:by,clean,runs,
    diffs:all("select key, kind, theirs, ours, why from sp_cmp where state='diff' order by at desc limit 20")};
  store.setMeta('spine',JSON.stringify(D));
  log(`spine: ${D.secs.n} securities (${D.secs.noNum.length} Tel Aviv without a number, ${D.secs.noSeries.length} held without closes), ${D.ev.n} events (+${added}), ${D.out.n} outcomes, compared: ${run.same} same, ${run.diff} differ, ${run.wait} wait`);
  return D}

// the management centre's view: an admin gets the counts; the names of securities (held, or in a difference) are the owner's and a co-owner's
export function spineView(store,user){const D=jget(store,'spine'); if(!D)return {at:null};
  if(coOwner(user))return D; const {noNum,noSeries,...secs}=D.secs; return {...D,secs:{...secs,noNum:noNum.length,noSeries:noSeries.length},diffs:D.diffs.length}}
