// 20.12 (the owner: "רשת חברתית בתוך תיק צ׳יק"): the community. Posts tied to a security, and theses that are measured: a
// thesis locks the security's price and its index's at the moment it is published, and when its time is over the server
// works out what it did against the index. The record of a person is made of those results, never of followers.
// Nobody's portfolio is in any answer: a person is shown by the nickname they chose, "holds it" is what they declared, and
// the feed of one's own securities is cut on the server for that person alone (ACCESS.md).
import {randomBytes} from 'node:crypto';
import {pathsOf} from './pulse.js';
import {tick, usable} from './research.js';
import {audit, can} from './admin/core.js';
import {pullOff} from './health.js';
import {ilDay} from '../shared/market.js';
import {BENCH, yahooChart, yahooBars, nasdaqQuote} from '../shared/quotes.js';

const DAY=864e5, ago=(now,ms)=>new Date(now-ms).toISOString();
export const KINDS=['thesis','news','question','update'], HORIZONS=[30,90,180,365], STYLES=['long','swing','value','macro'], REASONS=['spam','pump','abuse','other'];
export const MIN_CLOSED=5;    // a hit rate is shown from five measured theses on
export const MIN_OPINIONS=3;  // the mood about a security is shown from three people on
export const REPORTERS=3;     // this many different people reporting one person's writing: what they write next waits for a moderator
const IDX=new Set(['SPX','NDX','DJI','RUT','TA125','TA35','TA90']);

export function communitySchema(store){
  store.db.exec(`create table if not exists cm_profiles(uid text primary key, handle text not null, hkey text unique not null, bio text not null default '', style text not null default '', at text not null, held integer not null default 0, cleared_at text not null default '');
    create table if not exists cm_posts(id text primary key, uid text not null, kind text not null, title text not null, body text not null default '', sym text, skey text, name text, sent text, hz integer, holds integer, at text not null,
      px real, ccy text, px_day text, prev real, prev_day text, bsym text, bpx real, bprev real, bprev_day text, bpx_day text, due text, status text not null default 'live',
      t_state text, t_ret real, t_bret real, t_ex real, t_day text);
    create index if not exists cm_posts_at on cm_posts(at); create index if not exists cm_posts_uid on cm_posts(uid); create index if not exists cm_posts_key on cm_posts(skey);
    create table if not exists cm_comments(id text primary key, post text not null, parent text, uid text not null, text text not null, at text not null, status text not null default 'live');
    create index if not exists cm_comments_post on cm_comments(post);
    create table if not exists cm_marks(uid text not null, kind text not null, target text not null, at text not null, note text, primary key(uid,kind,target));
    create index if not exists cm_marks_target on cm_marks(kind,target);
    create table if not exists cm_notes(id integer primary key autoincrement, uid text not null, kind text not null, frm text, post text, at text not null, seen integer not null default 0);
    create index if not exists cm_notes_uid on cm_notes(uid);
    create table if not exists cm_px(sym text primary key, d text not null, c text not null, at text not null);`);
}

// ---- the securities ----
export const symKey=s=>String(s||'').replace(/^(TLV|IDX):/,'');
export const symOk=s=>typeof s==='string'&&(s.startsWith('IDX:')?IDX.has(s.slice(4)):usable(s));
// what a thesis is measured against: Tel Aviv's securities against TA-125, the rest against S&P 500, each in its own currency
export const benchOf=sym=>sym.startsWith('TLV:')||/^IDX:TA/.test(sym)?'IDX:TA125':'IDX:SPX';
const tickerOf=(store,sym)=>sym.startsWith('IDX:')?BENCH[sym.slice(4)].t:tick(sym,(store.getDoc('settings/main').data||{}).symMap||{});

// the price of now, with the close before it and that close's day (they tie the locked price to the series read later)
async function priceNow(store,sym,{chart=yahooChart,quote=nasdaqQuote,now=Date.now()}={}){
  const t=tickerOf(store,sym); let q;
  try{q=await chart(t)}catch(e){if(!/^[A-Z]{1,5}(-[A-Z])?$/.test(t))throw e; q=await quote(t)}
  if(!(q&&q.px>0))throw new Error('no price');
  if(q.time&&now-q.time>7*DAY)throw new Error('old price');   // nothing traded for a week: not a price to measure from
  return {px:q.px,ccy:q.ccy||(sym.startsWith('TLV:')?'ILS':'USD'),day:q.closeDate||ilDay(new Date(now)),prev:q.prev>0?q.prev:null,prevDay:q.prevDate||null,at:q.time?new Date(q.time).toISOString():null,name:q.name||''}}

// ---- the measuring (pure): one leg, from the locked price to the last close up to `upto` ----
// The series is adjusted for splits after the fact (and Tel Aviv's is in agorot), the locked price is not. Both know the
// close of the day before the post, so that close, then and now, says by how much to carry the locked price
export function legReturn({px,day,prev,prevDay},bars,upto){
  if(!(px>0)||!Array.isArray(bars)||!bars.length)return null;
  const before=prevDay?bars.find(b=>b.d===prevDay):bars.filter(b=>b.d<day).pop(), f=before&&prev>0?before.c/prev:null; if(!f)return null;
  const end=bars.filter(b=>b.d<=upto&&b.d>day).pop(); return end?{ret:end.c/(px*f)-1,day:end.d}:null}
// a thesis against its index. An index measured against itself would always come to zero: it is measured by its own move
export function measure(p,bars,bbars,upto){
  const a=legReturn({px:p.px,day:p.px_day,prev:p.prev,prevDay:p.prev_day},bars,upto); if(!a)return null;
  if(p.sym===p.bsym)return {ret:a.ret,bret:null,ex:a.ret,day:a.day};
  const b=legReturn({px:p.bpx,day:p.bpx_day,prev:p.bprev,prevDay:p.bprev_day},bbars,a.day); return b?{ret:a.ret,bret:b.ret,ex:a.ret-b.ret,day:a.day}:null}
export const isHit=(sent,ex)=>sent==='bull'?ex>0:ex<0;

// the daily run, after New York's close: the closes of the securities written about, where each open thesis stands, and the
// result of each whose time is over
export async function communityTask(store,{now=new Date(),log=()=>{},bars=yahooBars,pause=300,only=null}={}){
  communitySchema(store); const db=store.db, today=ilDay(now);
  const open=db.prepare("select * from cm_posts where t_state='open' and status<>'gone'").all();
  // shortcut: 150 securities a run, the theses' first; raise it when more are written about
  const syms=only||[...new Set([...open.flatMap(p=>[p.bsym,p.sym]),...db.prepare("select distinct sym from cm_posts where sym is not null and status='live' and at>?").all(ago(+now,60*DAY)).map(r=>r.sym)])].slice(0,150);
  const S={}; for(const s of syms){let b=[]; try{b=await bars(tickerOf(store,s),{range:'2y'})}catch(e){}
    if(b.length){S[s]=b; db.prepare('insert into cm_px(sym,d,c,at) values(?,?,?,?) on conflict(sym) do update set d=excluded.d, c=excluded.c, at=excluded.at').run(s,JSON.stringify(b.slice(-60).map(x=>x.d)),JSON.stringify(b.slice(-60).map(x=>x.c)),now.toISOString())}
    if(pause&&syms.length>1)await new Promise(r=>setTimeout(r,pause))}
  if(only)return {read:Object.keys(S).length};
  let closed=0, waiting=0;
  for(const p of open){const over=today>p.due, m=S[p.sym]&&S[p.bsym]?measure(p,S[p.sym],S[p.bsym],over?p.due:today):null;
    // the last close has to be near the end of the thesis's time; a security that stopped trading is not called a hit or a miss
    if(m&&(!over||Date.parse(p.due)-Date.parse(m.day)<=7*DAY)){const st=!over?'open':isHit(p.sent,m.ex)?'hit':'miss';
      db.prepare('update cm_posts set t_state=?, t_ret=?, t_bret=?, t_ex=?, t_day=? where id=?').run(st,m.ret,m.bret,m.ex,m.day,p.id); if(over){closed++; note(store,p.uid,'closed',null,p.id,now)}}
    else if(over&&+now-Date.parse(p.due)>30*DAY){db.prepare("update cm_posts set t_state='void' where id=?").run(p.id); note(store,p.uid,'closed',null,p.id,now)}
    else if(over)waiting++}
  log(`community: ${Object.keys(S).length} of ${syms.length} series, ${open.length} open theses, ${closed} closed${waiting?`, ${waiting} waiting for a price`:''}`);
  return {read:Object.keys(S).length,open:open.length,closed,waiting}}

const note=(store,uid,kind,frm,post,now=new Date())=>{if(uid!==frm)store.db.prepare('insert into cm_notes(uid,kind,frm,post,at) values(?,?,?,?,?)').run(uid,kind,frm,post,now.toISOString())};

// ---- text: no control characters and no marks that turn the direction of what follows ----
const clean=(s,n)=>String(s==null?'':s).normalize('NFC').replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g,' ').replace(/[ \u00A0]+/g,' ').replace(/ ?\n ?/g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,n);
const hkeyOf=h=>String(h||'').toLowerCase().replace(/_/g,'');
const RESERVED=/^(tikchik|tickchik|admin|moderator|תיקציק|ציקו|מנהל|הנהלה|צוות|מערכת|מנהלהאתר|צוותתיקציק)\d*$/;

// the securities of one person: what they hold and what they follow. Never leaves the server
export function mySyms(store,u){
  const out=new Set(), P=store.getDoc(pathsOf(u).portfolio).data, W=store.getDoc('watch/'+u.id).data||{};
  for(const p of ((P&&P.positions)||[]))if(p&&typeof p.sym==='string')out.add(symKey(p.sym));
  for(const k of ['marks','held'])for(const s of (Array.isArray(W[k])?W[k]:[]))if(typeof s==='string')out.add(symKey(s));
  return [...out].slice(0,300)}

export function communityRoutes(app,{store,needUser,log=()=>{}}){
  communitySchema(store); const db=store.db, q=(s,...a)=>db.prepare(s).all(...a), one=(s,...a)=>db.prepare(s).get(...a), run=(s,...a)=>db.prepare(s).run(...a);
  const src=()=>({chart:app.locals.cmChart||yahooChart,quote:app.locals.cmQuote||nasdaqQuote}), isMod=u=>can(u,'edit');
  const bad=(res,message,st=400,code='invalid_argument')=>res.status(st).json({error:{code,message}});
  const prof=uid=>one('select * from cm_profiles where uid=?',uid), byHandle=h=>one('select f.* from cm_profiles f join users u on u.id=f.uid where f.hkey=? and u.status<>\'suspended\'',hkeyOf(h));
  const recOf=uid=>{const r=one("select sum(t_state='hit') h, sum(t_state='miss') m, sum(t_state='open') o from cm_posts where uid=? and kind='thesis' and status='live'",uid), n=(r.h||0)+(r.m||0);
    return {closed:n,open:r.o||0,hit:n>=MIN_CLOSED?Math.round(r.h/n*100):null,need:MIN_CLOSED}};
  const person=(uid,me)=>{const f=prof(uid); return f?{handle:f.handle,style:f.style,rec:recOf(uid),mine:uid===me,following:!!one("select 1 from cm_marks where uid=? and kind='follow' and target=?",me,uid)}:null};
  // the mood of seven days: each person's last word on the security, counted once
  const moodOf=key=>{const L=q("select uid, sent from cm_posts where skey=? and sent is not null and status='live' and at>? order by at desc",key,ago(Date.now(),7*DAY)), by=new Map(); for(const r of L)if(!by.has(r.uid))by.set(r.uid,r.sent);
    const n=by.size, bull=[...by.values()].filter(x=>x==='bull').length; return n>=MIN_OPINIONS?{n,bull:Math.round(bull/n*100)}:{n,bull:null}};
  const serOf=sym=>{const r=sym&&one('select d, c from cm_px where sym=?',sym); if(!r)return {}; const d=JSON.parse(r.d), c=JSON.parse(r.c), n=c.length; return {spark:c.slice(-30),chg:n>1?(c[n-1]/c[n-2]-1)*100:null,chgDay:d[n-1]}};
  const view=(p,me)=>({id:p.id,kind:p.kind,title:p.title,body:p.body,at:p.at,status:p.status,by:person(p.uid,me),
    ...(p.sym?{sym:p.sym,name:p.name,px:p.px,ccy:p.ccy,pxDay:p.px_day,mood:moodOf(p.skey),...serOf(p.sym)}:{}),...(p.sent?{sent:p.sent}:{}),
    ...(p.kind==='thesis'?{hz:p.hz,holds:!!p.holds,due:p.due,bench:p.bsym===p.sym?null:BENCH[p.bsym.slice(4)].name,t:{state:p.t_state,ret:p.t_ret,bret:p.t_bret,ex:p.t_ex,day:p.t_day}}:{}),
    likes:one("select count(*) n from cm_marks where kind='like' and target=?",p.id).n,comments:one("select count(*) n from cm_comments where post=? and status='live'",p.id).n,
    liked:!!one("select 1 from cm_marks where uid=? and kind='like' and target=?",me,p.id),saved:!!one("select 1 from cm_marks where uid=? and kind='save' and target=?",me,p.id)});
  // what a person may see: what is published by an account that is not suspended, and their own writing that waits
  const SEE="(p.status='live' or (p.status='wait' and p.uid=:me)) and u.status<>'suspended'";
  const posts=(where,args,{limit=20,order='p.at desc'}={})=>db.prepare(`select p.* from cm_posts p join users u on u.id=p.uid where ${SEE} and ${where} order by ${order} limit ${limit}`).all(args);
  const getPost=(id,me)=>posts('p.id=:id',{me,id:String(id||'')},{limit:1})[0];
  const needProfile=(req,res,next)=>{req.cm=prof(req.user.id); if(!req.cm)return bad(res,'כדי לכתוב ולהגיב צריך קודם לבחור כינוי.',403,'no_profile'); next()};
  // a newcomer writes less in a day (a wave of new accounts cannot flood a security); who manages the site is not limited
  const overLimit=(req,table,fresh,old)=>!isMod(req.user)&&one(`select count(*) n from ${table} where uid=? and at>?`,req.user.id,ago(Date.now(),DAY)).n>=(Date.now()-Date.parse(req.cm.at)<7*DAY?fresh:old);
  const R='/api/community';

  app.get(R+'/me',needUser,(req,res)=>{const f=prof(req.user.id), mod=isMod(req.user);
    res.json({me:f?{...person(f.uid,f.uid),bio:f.bio,held:!!f.held}:null,unread:one('select count(*) n from cm_notes where uid=? and seen=0',req.user.id).n,mod,...(mod?{modN:modList().length}:{})})});
  app.put(R+'/me',needUser,(req,res)=>{const b=req.body||{}, f=prof(req.user.id), bio=clean(b.bio,160), style=STYLES.includes(b.style)?b.style:'';
    if(f){run('update cm_profiles set bio=?, style=? where uid=?',bio,style,f.uid); return res.json({ok:true})}
    const h=String(b.handle||'').normalize('NFC').trim(), k=hkeyOf(h);
    if(b.agree!==true)return bad(res,'כדי להצטרף צריך לאשר את כללי הקהילה.');
    if(!/^[\u05D0-\u05EAA-Za-z0-9_]{3,20}$/.test(h)||k.length<3)return bad(res,'כינוי של 3 עד 20 תווים: אותיות, ספרות וקו תחתון.');
    if(RESERVED.test(k)||one('select 1 from cm_profiles where hkey=?',k))return bad(res,'הכינוי הזה תפוס. אפשר לנסות אחר.');
    run('insert into cm_profiles(uid,handle,hkey,bio,style,at) values(?,?,?,?,?,?)',req.user.id,h,k,bio,style,new Date().toISOString()); res.json({ok:true})});

  app.get(R+'/feed',needUser,(req,res)=>{const me=req.user.id, Q=req.query, w=[], a={me}; const tab=['mine','following','hot','saved'].includes(Q.tab)?Q.tab:'mine';
    if(KINDS.includes(Q.kind)){w.push('p.kind=:kind'); a.kind=Q.kind} if(['bull','bear'].includes(Q.sent)){w.push('p.sent=:sent'); a.sent=Q.sent}
    if(Q.before){w.push('p.at<:before'); a.before=String(Q.before).slice(0,30)}
    if(tab==='hot'){// a like is one, a person who commented or saved is two; the older a thesis is, the less it weighs
      const L=posts(["p.kind='thesis'",'p.at>:from',...w].join(' and '),{...a,from:ago(Date.now(),30*DAY)},{limit:300});
      const sc=p=>{const n=k=>one('select count(*) n from cm_marks where kind=? and target=? and uid<>?',k,p.id,p.uid).n; return (n('like')+2*n('save')+2*one("select count(distinct uid) n from cm_comments where post=? and uid<>? and status='live'",p.id,p.uid).n)/Math.pow((Date.now()-Date.parse(p.at))/36e5+12,.8)};
      return res.json({posts:L.map(p=>[sc(p),p]).sort((x,y)=>y[0]-x[0]||(x[1].at<y[1].at?1:-1)).slice(0,30).map(x=>view(x[1],me)),next:null})}
    if(tab==='mine'){const S=mySyms(store,req.user); if(!S.length)return res.json({posts:[],next:null,nosyms:true}); w.push(`p.skey in (${S.map((_,i)=>':s'+i)})`); S.forEach((s,i)=>{a['s'+i]=s})}
    else w.push(tab==='saved'?"p.id in (select target from cm_marks where uid=:me and kind='save')":"(p.uid=:me or p.uid in (select target from cm_marks where uid=:me and kind='follow'))");
    const L=posts(w.join(' and '),a); res.json({posts:L.map(p=>view(p,me)),next:L.length===20?L[19].at:null})});
  app.get(R+'/post',needUser,(req,res)=>{const me=req.user.id, p=getPost(req.query.id,me); if(!p)return bad(res,'הפוסט לא נמצא. אולי הוא הוסר.',404,'not_found');
    const C=db.prepare("select c.* from cm_comments c join users u on u.id=c.uid where c.post=:id and (c.status='live' or (c.status='wait' and c.uid=:me)) and u.status<>'suspended' order by c.at limit 500").all({id:p.id,me});
    res.json({post:view(p,me),comments:C.map(c=>({id:c.id,parent:c.parent,text:c.text,at:c.at,status:c.status,author:c.uid===p.uid,by:{handle:(prof(c.uid)||{}).handle||'',mine:c.uid===me}}))})});
  app.get(R+'/asset',needUser,(req,res)=>{const sym=String(req.query.sym||''); if(!symOk(sym))return bad(res,'נייר לא מוכר.'); const me=req.user.id, L=posts('p.skey=:k',{me,k:symKey(sym)},{limit:30});
    res.json({sym,mood:moodOf(symKey(sym)),...serOf(sym),posts:L.map(p=>view(p,me))})});
  app.get(R+'/user',needUser,(req,res)=>{const f=byHandle(req.query.h), me=req.user.id; if(!f)return bad(res,'אין משתמש בכינוי הזה.',404,'not_found');
    const c=(s,x)=>one(s,x).n; res.json({user:{...person(f.uid,me),bio:f.bio,at:f.at,followers:c("select count(*) n from cm_marks where kind='follow' and target=?",f.uid),follows:c("select count(*) n from cm_marks where kind='follow' and uid=?",f.uid)},
      posts:posts('p.uid=:uid',{me,uid:f.uid},{limit:60}).map(p=>view(p,me))})});
  app.get(R+'/people',needUser,(req,res)=>{const k=hkeyOf(clean(req.query.q,20)); if(!k)return res.json({people:[]});
    res.json({people:q("select f.uid from cm_profiles f join users u on u.id=f.uid where instr(f.hkey,?)>0 and u.status<>'suspended' order by f.hkey limit 8",k).map(r=>person(r.uid,req.user.id))})});
  // the price as it will be locked, for the writer to see before publishing (the one that counts is read again on publishing)
  app.get(R+'/quote',needUser,async(req,res)=>{const sym=String(req.query.sym||''); if(!symOk(sym))return bad(res,'הנייר הזה עוד לא נתמך בקהילה: אפשר לכתוב על מניות וקרנות סל מארה״ב ומתל אביב ועל המדדים הראשיים.'); if(pullOff())return bad(res,'עדכון המחירים כבוי כרגע.',503,'upstream_error');
    try{const p=await priceNow(store,sym,src()); res.json({sym,px:p.px,ccy:p.ccy,day:p.day,at:p.at,bench:benchOf(sym)===sym?null:BENCH[benchOf(sym).slice(4)].name})}catch(e){bad(res,'אין כרגע מחיר לנייר הזה במקור המחירים.',502,'upstream_error')}});

  app.post(R+'/post',needUser,needProfile,async(req,res)=>{const b=req.body||{}, me=req.user.id, title=clean(b.title,140).replace(/\n/g,' '), body=clean(b.body,2000), sym=b.sym?String(b.sym):null, th=b.kind==='thesis';
    if(!KINDS.includes(b.kind))return bad(res,'סוג הפוסט חסר.'); if(title.length<5)return bad(res,'המשפט הראשי קצר מדי.'); if(sym&&!symOk(sym))return bad(res,'הנייר הזה עוד לא נתמך בקהילה.');
    const sent=sym&&['bull','bear'].includes(b.sent)?b.sent:null, hz=+b.hz;
    if(th){if(!sym)return bad(res,'תזה צריכה נייר.'); if(!sent)return bad(res,'תזה צריכה כיוון: Bullish או Bearish.'); if(!HORIZONS.includes(hz))return bad(res,'תזה צריכה אופק זמן.'); if(typeof b.holds!=='boolean')return bad(res,'צריך לסמן אם יש לך את הנייר היום.')}
    if(overLimit(req,'cm_posts',3,10))return bad(res,'הגעת למספר הפוסטים המותר ביממה. אפשר לפרסם שוב מחר.',429,'rate_limited');
    const twin=()=>th&&one("select 1 from cm_posts where uid=? and skey=? and sent=? and t_state='open' and status<>'gone'",me,symKey(sym),sent);   // the same call twice would count twice
    if(twin())return bad(res,'כבר יש לך תזה פתוחה על הנייר הזה באותו כיוון. אפשר להוסיף לה עדכון בתגובה.');
    let p=null, bp=null, bsym=null; if(sym){if(th)bsym=benchOf(sym);
      try{if(pullOff())throw new Error('off'); [p,bp]=await Promise.all([priceNow(store,sym,src()),th&&bsym!==sym?priceNow(store,bsym,src()):null]); if(th&&(!p.prev||(bp&&!bp.prev)))throw new Error('no close before')}
      catch(e){if(th)return bad(res,'לא פורסם: אין כרגע מחיר לנעול לנייר או למדד. הטקסט נשאר כאן, אפשר לנסות שוב בעוד דקה.',502,'upstream_error'); p=null}}
    if(twin())return bad(res,'התזה כבר פורסמה.');   // a second press while the price was on its way
    if(th&&!bp)bp=p; const now=new Date(), id='p'+randomBytes(9).toString('hex'), due=th?ilDay(new Date(+now+hz*DAY)):null, status=req.cm.held?'wait':'live';
    run(`insert into cm_posts(id,uid,kind,title,body,sym,skey,name,sent,hz,holds,at,px,ccy,px_day,prev,prev_day,bsym,bpx,bprev,bprev_day,bpx_day,due,status,t_state) values(${Array(25).fill('?')})`,
      id,me,b.kind,title,body,sym,sym&&symKey(sym),sym&&(sym.startsWith('IDX:')?BENCH[sym.slice(4)].name:clean(b.name,60)),sent,th?hz:null,th?+b.holds:null,now.toISOString(),p&&p.px,p&&p.ccy,p&&p.day,p&&p.prev,p&&p.prevDay,bsym,bp&&bp.px,bp&&bp.prev,bp&&bp.prevDay,bp&&bp.day,due,status,th?'open':null);
    if(sym&&!pullOff()&&!one('select 1 from cm_px where sym=?',sym))communityTask(store,{only:[sym],bars:app.locals.cmBars||yahooBars}).catch(e=>log('community series:',e&&e.message||e));   // the small chart of a security written about for the first time
    res.json({ok:true,post:view(getPost(id,me),me)})});
  // a thesis is not taken back by its writer: a record that can drop its misses is not a record
  app.delete(R+'/post',needUser,(req,res)=>{const p=one('select * from cm_posts where id=?',String(req.query.id||'')); if(!p||p.uid!==req.user.id||p.status==='gone')return bad(res,'הפוסט לא נמצא.',404,'not_found');
    if(p.kind==='thesis')return bad(res,'תזה שפורסמה לא נמחקת, כדי שהתוצאות יישארו אמינות. אפשר להוסיף לה עדכון בתגובה.',403,'locked'); run("update cm_posts set status='gone' where id=?",p.id); res.json({ok:true})});
  app.post(R+'/comment',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, p=getPost(b.post,me), text=clean(b.text,800); if(!p)return bad(res,'הפוסט לא נמצא.',404,'not_found'); if(text.length<2)return bad(res,'התגובה ריקה.');
    if(overLimit(req,'cm_comments',15,60))return bad(res,'הגעת למספר התגובות המותר ביממה.',429,'rate_limited');
    const to=b.parent?one("select * from cm_comments where id=? and post=? and status='live'",String(b.parent),p.id):null; if(b.parent&&!to)return bad(res,'התגובה שאליה ענית הוסרה.',404,'not_found');
    const id='c'+randomBytes(9).toString('hex'), status=req.cm.held?'wait':'live'; run('insert into cm_comments(id,post,parent,uid,text,at,status) values(?,?,?,?,?,?,?)',id,p.id,to?to.parent||to.id:null,me,text,new Date().toISOString(),status);
    if(status==='live'){if(to)note(store,to.uid,'reply',me,p.id); if(!to||to.uid!==p.uid)note(store,p.uid,'comment',me,p.id)} res.json({ok:true,id,status})});
  app.delete(R+'/comment',needUser,(req,res)=>{const r=run("update cm_comments set status='gone' where id=? and uid=?",String(req.query.id||''),req.user.id); r.changes?res.json({ok:true}):bad(res,'התגובה לא נמצאה.',404,'not_found')});
  app.post(R+'/mark',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, on=b.on!==false; let t;
    if(b.kind==='follow'){const f=byHandle(b.target); if(!f||f.uid===me)return bad(res,'אין משתמש כזה.',404,'not_found'); t=f.uid}
    else if(['like','save'].includes(b.kind)){const p=getPost(b.target,me); if(!p)return bad(res,'הפוסט לא נמצא.',404,'not_found'); t=p.id}
    else return bad(res,'פעולה לא מוכרת.');
    if(on){const r=run('insert or ignore into cm_marks(uid,kind,target,at) values(?,?,?,?)',me,b.kind,t,new Date().toISOString());
      if(r.changes&&b.kind==='follow'&&!one("select 1 from cm_notes where uid=? and kind='follow' and frm=?",t,me))note(store,t,'follow',me,null)}   // told once, also when someone follows and unfollows
    else run('delete from cm_marks where uid=? and kind=? and target=?',me,b.kind,t); res.json({ok:true,on})});

  // ---- reports and the moderators (who may edit the site's content) ----
  const itemOf=id=>{const c=String(id||'')[0]==='c', r=one(`select * from ${c?'cm_comments':'cm_posts'} where id=? and status<>'gone'`,String(id||'')); return r&&{...r,tbl:c?'cm_comments':'cm_posts',text:c?r.text:r.title+(r.body?'\n'+r.body:''),post:c?r.post:r.id}};
  app.post(R+'/report',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, it=itemOf(b.target); if(!it)return bad(res,'התוכן כבר הוסר.',404,'not_found'); if(it.uid===me)return bad(res,'זה תוכן שלך.');
    if(one("select count(*) n from cm_marks where uid=? and kind='report' and at>?",me,ago(Date.now(),DAY)).n>=20)return bad(res,'הגעת למספר הדיווחים המותר ביממה.',429,'rate_limited');
    run("insert or ignore into cm_marks(uid,kind,target,at,note) values(?,'report',?,?,?)",me,it.id,new Date().toISOString(),REASONS.includes(b.reason)?b.reason:'other');
    const f=prof(it.uid), from=[ago(Date.now(),30*DAY),f.cleared_at].sort()[1], n=one("select count(distinct m.uid) n from cm_marks m where m.kind='report' and m.at>? and (m.target in (select id from cm_posts where uid=?) or m.target in (select id from cm_comments where uid=?))",from,it.uid,it.uid).n;
    if(n>=REPORTERS&&!f.held){run('update cm_profiles set held=1 where uid=?',it.uid); audit(store,{action:'community.hold',target:f.handle,detail:{reporters:n}})} res.json({ok:true})});
  const modList=()=>{const ids=new Set([...q("select distinct target id from cm_marks where kind='report'"),...q("select id from cm_posts where status='wait'"),...q("select id from cm_comments where status='wait'")].map(r=>r.id));
    return [...ids].map(itemOf).filter(Boolean).map(it=>{const f=prof(it.uid)||{}, r=q("select note, count(*) n from cm_marks where kind='report' and target=? group by note",it.id); return {id:it.id,post:it.post,text:it.text,at:it.at,wait:it.status==='wait',by:f.handle||'',held:!!f.held,reports:Object.fromEntries(r.map(x=>[x.note,x.n]))}}).sort((a,b)=>a.at<b.at?1:-1).slice(0,100)};
  const needMod=(req,res,next)=>isMod(req.user)?next():bad(res,'אין הרשאה לפעולה הזו.',403,'permission_denied');
  app.get(R+'/mod',needUser,needMod,(req,res)=>res.json({items:modList(),held:q('select handle from cm_profiles where held=1').map(r=>r.handle)}));
  app.post(R+'/mod',needUser,needMod,(req,res)=>{const b=req.body||{}; let target=b.target;
    if(b.act==='release'){const f=one('select * from cm_profiles where hkey=?',hkeyOf(b.target)); if(!f)return bad(res,'לא נמצא.',404,'not_found'); run('update cm_profiles set held=0, cleared_at=? where uid=?',new Date().toISOString(),f.uid); target=f.handle}
    else if(['ok','remove'].includes(b.act)){const it=itemOf(b.target); if(!it)return bad(res,'כבר טופל.',404,'not_found'); run(`update ${it.tbl} set status=? where id=?`,b.act==='ok'?'live':'gone',it.id); run("delete from cm_marks where kind='report' and target=?",it.id);
      if(b.act==='ok'&&it.status==='wait'&&it.tbl==='cm_comments'){const p=one('select uid from cm_posts where id=?',it.post); if(p)note(store,p.uid,'comment',it.uid,it.post)}}
    else return bad(res,'פעולה לא מוכרת.'); audit(store,{user:req.user,action:'community.'+b.act,target,ip:req.ip}); res.json({ok:true})});

  app.get(R+'/notes',needUser,(req,res)=>{const L=q('select * from cm_notes where uid=? order by id desc limit 50',req.user.id); run('update cm_notes set seen=1 where uid=?',req.user.id);
    res.json({notes:L.map(n=>{const p=n.post&&one('select title, sym, t_state, t_ex from cm_posts where id=?',n.post); return {kind:n.kind,at:n.at,fresh:!n.seen,from:n.frm?(prof(n.frm)||{}).handle||'':null,post:n.post,title:p&&p.title,sym:p&&p.sym,state:p&&p.t_state,ex:p&&p.t_ex}})})});
}
