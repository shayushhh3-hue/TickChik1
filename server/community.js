// 20.12 (the owner: "רשת חברתית בתוך תיק צ׳יק"): the community. Posts tied to a security, and theses that are measured: a
// thesis locks the security's price and its index's at the moment it is published, and when its time is over the server
// works out what it did against the index. The record of a person is made of those results, never of followers.
// Nobody's portfolio is in any answer: a person is shown by the nickname they chose, "holds it" is what they declared, and
// the feed of one's own securities is cut on the server for that person alone (ACCESS.md).
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pathsOf, pulsePrefs, inQuiet, inVac} from './pulse.js';
import {tick, usable} from './research.js';
import {audit, can} from './admin/core.js';
import {pullOff} from './health.js';
import {ilDay, ilParts, nyParts, NYSE_CLOSED, NYSE_EARLY, ilClosedDay, ilDayType, ilOpen, usOpen, lastSession} from '../shared/market.js';
import {BENCH, yahooChart, yahooBars, nasdaqQuote} from '../shared/quotes.js';

const DAY=864e5, ago=(now,ms)=>new Date(now-ms).toISOString();
export const KINDS=['thesis','news','question','update'], HORIZONS=[30,90,180,365], STYLES=['long','swing','value','macro'], REASONS=['spam','pump','abuse','other'];
export const MIN_CLOSED=5;    // a hit rate is shown from five measured theses on
export const MIN_OPINIONS=3;  // the mood about a security is shown from three people on
export const REPORTERS=3;     // this many different people reporting one person's writing: what they write next waits for a moderator
const IDX=new Set(['SPX','NDX','DJI','RUT','TA125','TA35','TA90']);
// 21.12 (the owner's mockup of the community, eight screens): the quiet defaults, a room's size, the questions' securities
export const QUIET={digest:true,mine:true,closing:true,replies:true,dm:true,general:false,week:true,month:true,proven:false};
// 21.12 (the corrected command, screen 7): the hour of the one daily digest is each person's (5:00 to 22:00, 8:00 unless chosen)
export const QUIET_N={digestH:8};
// 21.12 (the corrected command, screen 3): the rooms by investing style, as titled in the mockup; their members are real, from none
export const SYS_ROOMS=[['rs-value','ערך לטווח ארוך','קונים חברות טובות בזול ומחכים.','value','0|20:30'],['rs-dca','DCA בלי דרמה','הפקדה קבועה, אפס פאניקה.','long','1|20:30'],
  ['rs-macro','מאקרו ישראל','ריבית, שקל, תקציב, ומה זה עושה לתיק.','macro','2|20:30'],['rs-live','דוחות בלייב','קוראים דוח יחד ברגע שהוא יוצא.','','3|20:30']];
// 22.12 (the owner's command, slides 8-12): the live voice room. Each browser sends its voice straight to every other one in the
// room, so a meeting is small; who stopped asking for 45 seconds has left, and a meeting nobody is in ends after two minutes
// shortcut: browser to browser with a public STUN address only, no relay: two phones on some mobile networks will not hear each other; a TURN relay (a paid service, the owner's decision) fixes that and a media server lifts the 12
export const LIVE_MAX=12, LIVE_KINDS=['talk','chart','learn'], LIVE_RNG=['1w','1m','3m','1y'], LIVE_GONE=45e3, LIVE_IDLE=120e3, LIVE_WAIT=20e3, LIVE_VOTE=180e3;
export const ROOM_MAX=30, ROOM_OPEN_MAX=200, ROOM_DAYS=['א','ב','ג','ד','ה','ו','ש'];
export const LIQ_CAP=10000;   // a share is liquid enough for a question from a market value of 10 billion (dollars, or shekels in Tel Aviv)
export const SMALL_CAP=2000, JUMP=10;   // a security under 2 billion that moved 10% in a day is marked: an unusual move in a small stock
const LIQ_ETF=new Set(['SPY','VOO','IVV','VTI','QQQ','DIA','IWM']);
// 21.12 (the owner's commands "ניחוש יומי" and "מודל פרסום ודירוג"): five daily guesses a person; the tag "משקיע מוכח" by these
export const GUESS_MAX=5, GUESS_IDX=['IDX:SPX','IDX:NDX','IDX:TA125','IDX:TA35'];
export const PROVEN={closed:10,days:90,hit:60,cal:70};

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
    create table if not exists cm_px(sym text primary key, d text not null, c text not null, at text not null);
    create table if not exists cm_prefs(uid text primary key, data text not null);
    create table if not exists cm_q(id text primary key, sym text not null, skey text not null, name text, thr real not null, ccy text, made text not null, closes text not null, state text not null default 'open', res real, res_day text, at text not null);
    create index if not exists cm_q_key on cm_q(skey,state); create unique index if not exists cm_q_one on cm_q(sym,closes);
    create table if not exists cm_votes(q text not null, uid text not null, side text not null, conf integer not null, at text not null, pts real, primary key(q,uid));
    create table if not exists cm_rooms(id text primary key, owner text not null, name text not null, about text not null default '', style text not null default '', priv integer not null default 0, slot text not null, at text not null, status text not null default 'live');
    create table if not exists cm_members(room text not null, uid text not null, role text not null, at text not null, primary key(room,uid));
    create index if not exists cm_members_uid on cm_members(uid);
    create table if not exists cm_dm(id integer primary key autoincrement, pair text not null, frm text not null, too text not null, text text not null, at text not null, seen integer not null default 0, status text not null default 'live');
    create index if not exists cm_dm_pair on cm_dm(pair,id);
    create table if not exists cm_guess(id text primary key, uid text not null, sym text not null, gday text not null, side text not null, conf integer not null, px real not null, prev real, prev_day text, ccy text, at text not null, state text not null default 'open', ret real);
    create unique index if not exists cm_guess_one on cm_guess(uid,sym,gday); create index if not exists cm_guess_day on cm_guess(gday,state);
    create table if not exists cm_clinic(id text primary key, cid text, uid text not null, text text not null, dna text, mix text, at text not null, status text not null default 'live');
    create table if not exists cm_gres(sym text not null, gday text not null, dret real, primary key(sym,gday));`);
  // columns added on 21.12 to tables that already exist: the confidence of a thesis, what its writer learned, its room; a notice's count
  const add=(t,c,d)=>{if(!store.db.prepare(`pragma table_info(${t})`).all().some(x=>x.name===c))store.db.exec(`alter table ${t} add column ${c} ${d}`)};
  add('cm_posts','conf','integer'); add('cm_posts','learned','text'); add('cm_posts','learned_at','text'); add('cm_posts','room','text'); add('cm_notes','n','integer'); add('cm_notes','m','integer'); add('cm_profiles','adv','text'); add('cm_profiles','dna','integer'); add('cm_profiles','mentor','text'); add('cm_rooms','kind','text');
  store.db.exec('create table if not exists cm_live(room text primary key, host text not null, kind text not null, topic text not null, sym text, name text, rng text, at text not null)');
  for(const [id,name,about,style,slot] of SYS_ROOMS)store.db.prepare("insert or ignore into cm_rooms(id,owner,name,about,style,priv,slot,at) values(?,'sys',?,?,?,0,?,?)").run(id,name,about,style,slot,'2026-12-21T00:00:00.000Z');
}

// ---- 21.12: the calibration: how close the confidence one gave is to how often one was right (pure) ----
// L: [{conf: 50..100, hit: 0|1}]. The score is 100 when the two meet and falls by two points for each point between them
export function calib(L,need=MIN_CLOSED){const R=(L||[]).filter(x=>x&&x.conf>=50&&x.conf<=100&&(x.hit===0||x.hit===1)); if(R.length<need)return {n:R.length,need,score:null};
  const c=R.reduce((t,x)=>t+x.conf,0)/R.length, h=R.reduce((t,x)=>t+x.hit,0)/R.length*100, gap=Math.abs(c-h);
  return {n:R.length,need,conf:Math.round(c),hit:Math.round(h),gap:Math.round(gap),score:Math.max(0,Math.round(100-2*gap)),over:c>h+0.5}}
// 22.12 (Ori's seven ideas, 7: "אתגר חודשי שבודק אם רמת הביטחון שלך בתחזיות תואמת את התוצאות בפועל"): one month's calibration:
// everything of one's own that carried a confidence and was decided in that month (a thesis by its day, a daily guess, a
// question by its closing day), from MONTH_CAL on. ym: 'YYYY-MM'
export const MONTH_CAL=5;
export function monthCal(db,uid,ym){const all=(s,...a)=>db.prepare(s).all(...a);
  return calib([...all("select conf, t_state='hit' hit from cm_posts where uid=? and kind='thesis' and status<>'gone' and t_state in ('hit','miss') and substr(due,1,7)=?",uid,ym),
    ...all("select conf, state='hit' hit from cm_guess where uid=? and state in ('hit','miss') and substr(gday,1,7)=?",uid,ym),
    ...all("select v.conf, v.side=x.state hit from cm_votes v join cm_q x on x.id=v.q where v.uid=? and x.state in ('yes','no') and substr(x.closes,1,7)=?",uid,ym)].map(x=>({conf:x.conf,hit:x.hit?1:0})),MONTH_CAL)}
// a question's points: the Brier rule, which pays for saying what one believes. 50% earns nothing; sure and right +25, sure and wrong -75
export function qPoints(side,conf,yes){if(!conf)return (side==='yes')===!!yes?10:-10; const P=side==='yes'?conf/100:1-conf/100, o=yes?1:0; return Math.round(100*(0.25-(P-o)**2))}
// the quarter of a day ('2026-12-21' → '2026-Q4') and a question's close: the Friday at least five days ahead
export const quarterOf=d=>String(d).slice(0,4)+'-Q'+(Math.floor((+String(d).slice(5,7)-1)/3)+1);
export function qClose(today){const t=new Date(today+'T12:00:00Z'); t.setUTCDate(t.getUTCDate()+5); while(t.getUTCDay()!==5)t.setUTCDate(t.getUTCDate()+1); return t.toISOString().slice(0,10)}

// the trading day a guess made now is about: today's close while the day's session has not ended, else the next session's
// (New York's calendar for the US and the US indices, Tel Aviv's for its own). Pure, by the clock it is given
export function guessDay(sym,now=new Date()){const il=sym.startsWith('TLV:')||/^IDX:TA/.test(sym);
  const trades=iso=>{const wd=new Date(iso+'T12:00:00Z').getUTCDay(); return wd>=1&&wd<=5&&!(il?ilClosedDay(iso)===true:NYSE_CLOSED.has(iso))};
  const end=iso=>{const wd=new Date(iso+'T12:00:00Z').getUTCDay(); return il?(wd===5?840:ilDayType(iso)==='M'?870:1050):NYSE_EARLY.has(iso)?780:960};
  const p=il?ilParts(now):nyParts(now); let d=p.iso; if(trades(d)&&p.h*60+p.min<end(d))return d;
  for(let i=0;i<10;i++){const t=new Date(d+'T12:00:00Z'); t.setUTCDate(t.getUTCDate()+1); d=t.toISOString().slice(0,10); if(trades(d))return d} return d}
// a guess against the close of its day: the line is the price at the moment of guessing; the close before it says by how much
// to carry that price into the daily series (adjusted for splits, agorot in Tel Aviv)
export function guessRet({px,prev,prev_day},bars,gday){const b=Array.isArray(bars)?bars:[], before=prev_day&&b.find(x=>x.d===prev_day), f=before&&prev>0?before.c/prev:null, end=b.find(x=>x.d===gday);
  return f&&end&&px>0?end.c/(px*f)-1:null}

// ---- the market value of each security, from the page's list of securities (site/lib/symdb.txt, written by the build; millions) ----
let CAPS=null;
export function capOf(sym){if(!CAPS){CAPS=new Map(); try{const f=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','site','lib','symdb.txt');
    for(const l of fs.readFileSync(f,'utf8').split('\n')){const p=l.split('\t'); if(p.length<6)continue; CAPS.set(p[3]==='TLV'?'TLV:'+p[0]:p[0],{k:p[2],cap:+p[5]||0})}}catch(e){}}
  return CAPS.get(sym)||null}
export const _setCaps=m=>{CAPS=m instanceof Map?m:new Map(Object.entries(m||{}))};
// a question is asked only on what trades a lot: the main indices, the broad index funds and the large shares
export const liquid=sym=>sym.startsWith('IDX:')?IDX.has(sym.slice(4)):LIQ_ETF.has(sym)||(capOf(sym)||{cap:0}).cap>=LIQ_CAP;
// an unusual move in a small stock: a warning on the card, not a judgement (an unknown size counts as small)
export const thin=sym=>{const c=sym&&!sym.startsWith('IDX:')&&!LIQ_ETF.has(sym)&&capOf(sym); return !!c&&c.k!=='E'&&c.cap>0&&c.cap<SMALL_CAP};   // a share known to be small (an unknown size is not judged here)
export const jumpy=(sym,chg)=>!sym.startsWith('IDX:')&&!LIQ_ETF.has(sym)&&chg!=null&&Math.abs(chg)>=JUMP&&(capOf(sym)||{cap:0}).cap<SMALL_CAP;
export function prefsOf(store,uid){const r=store.db.prepare('select data from cm_prefs where uid=?').get(uid); let d={}; try{d=r?JSON.parse(r.data):{}}catch(e){}
  return {...Object.fromEntries(Object.entries(QUIET).map(([k,v])=>[k,typeof d[k]==='boolean'?d[k]:v])),digestH:Number.isInteger(d.digestH)&&d.digestH>=5&&d.digestH<=22?d.digestH:QUIET_N.digestH}}
// a wall-clock time in Israel as an instant (the right offset in summer and in winter)
export function ilAt(day,h,m=0){const t=`${day}T${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00`; for(const o of ['+03:00','+02:00']){const d=new Date(Date.parse(t+o)); const P=ilParts(d); if(P.iso===day&&P.h===h)return d} return new Date(Date.parse(t+'+02:00'))}
// the person's quiet hours are the site's own (settings → "חדשות והתראות", one setting for the alerts and the community): a notice
// that comes in them waits for their end, and goes into the morning with the rest
export const quietOf=(store,uid)=>{const u=store.userById(uid); return u?pulsePrefs(store.getDoc(pathsOf(u).settings).data||{}):null};
// 22.12: in a vacation the wait starts at the night its last day ends (22:00 UTC: 00:00 in Israel's winter, 01:00 in summer)
export function afterQuiet(pr,at){if(!inQuiet(pr,at))return at; let t=inVac(pr,at)?Date.parse(pr.vac.to+'T22:00:00Z'):+at; for(let i=0;i<100&&inQuiet(pr,new Date(t));i++)t+=15*60e3; for(let i=0;i<15&&!inQuiet(pr,new Date(t-60e3));i++)t-=60e3; return new Date(t)}

// ---- the securities ----
export const symKey=s=>String(s||'').replace(/^(TLV|IDX):/,'');
export const symOk=s=>typeof s==='string'&&(s.startsWith('IDX:')?IDX.has(s.slice(4)):usable(s));
// what a thesis is measured against: Tel Aviv's securities against TA-125, the rest against S&P 500, each in its own currency
export const benchOf=sym=>sym.startsWith('TLV:')||/^IDX:TA/.test(sym)?'IDX:TA125':'IDX:SPX';
const tickerOf=(store,sym)=>sym.startsWith('IDX:')?BENCH[sym.slice(4)].t:tick(sym,(store.getDoc('settings/main').data||{}).symMap||{});

// the price of now, with the close before it and that close's day (they tie the locked price to the series read later)
// 22.12 (the owner: "הוא לא נועל את התחזית שלי"): the live source refused (a pause after a 429) and an index has no second
// source. While its market is closed, the last session's close the price run already holds (quotes/latest, bench) is the
// price of now, exactly. While it trades, a stored reading is minutes old and is not a line to measure from: no answer
export function heldClose(Q,sym,now=Date.now()){if(!sym.startsWith('IDX:'))return null;
  const b=((Q||{}).bench||{})[sym.slice(4)], il=/^IDX:TA/.test(sym), t=new Date(now);
  return b&&b.px>0&&b.prev>0&&b.prevDate&&!(il?ilOpen(t):usOpen(t))&&b.date===lastSession(il?'il':'us',t)?{px:b.px,ccy:il?'ILS':'USD',day:b.date,prev:b.prev,prevDay:b.prevDate,at:b.at?new Date(b.at).toISOString():null,name:''}:null}
async function priceNow(store,sym,{chart=yahooChart,quote=nasdaqQuote,now=Date.now()}={}){
  const t=tickerOf(store,sym); let q;
  try{q=await chart(t)}catch(e){const h=heldClose(store.getDoc('quotes/latest').data,sym,now); if(h)return h; if(!/^[A-Z]{1,5}(-[A-Z])?$/.test(t))throw e; q=await quote(t)}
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
  const qs=db.prepare("select * from cm_q where state='open'").all(), gs=db.prepare("select * from cm_guess where state='open' and gday<?").all(today);
  const syms=only||[...new Set([...open.flatMap(p=>[p.bsym,p.sym]),...qs.filter(x=>x.closes<today).map(x=>x.sym),...gs.map(x=>x.sym),...qs.map(x=>x.sym),...db.prepare("select distinct sym from cm_posts where sym is not null and status='live' and at>?").all(ago(+now,60*DAY)).map(r=>r.sym)])].slice(0,150);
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
  // 22.12 (Ori's seven ideas, 6: "תזכורת לחזור לתזה שפרסמת ולבדוק מה למדת"): a thesis whose result came a week ago and whose
  // writer has not written what they learned gets one reminder, never a second. One whose day passed more than 30 days ago
  // gets none (the first run does not wake old theses)
  let remind=0;
  for(const p of db.prepare("select p.id, p.uid from cm_posts p where p.kind='thesis' and p.status<>'gone' and p.t_state in ('hit','miss') and (p.learned is null or p.learned='') and p.due<=? and p.due>? and not exists (select 1 from cm_notes n where n.kind='learn' and n.post=p.id)").all(ilDay(new Date(+now-7*DAY)),ilDay(new Date(+now-30*DAY)))){note(store,p.uid,'learn',null,p.id,now); remind++}
  // 21.12: a question whose day is over gets its answer from that day's close, in the series its line was drawn from
  let answered=0; for(const x of qs.filter(x=>x.closes<today)){const e=(S[x.sym]||[]).filter(b=>b.d<=x.closes&&b.d>x.made).pop();
    if(e&&Date.parse(x.closes)-Date.parse(e.d)<=4*DAY){const yes=e.c>x.thr; db.prepare('update cm_q set state=?, res=?, res_day=? where id=?').run(yes?'yes':'no',e.c,e.d,x.id); answered++;
      for(const v of db.prepare('select * from cm_votes where q=?').all(x.id)){db.prepare('update cm_votes set pts=? where q=? and uid=?').run(qPoints(v.side,v.conf,yes),x.id,v.uid); note(store,v.uid,'qres',null,x.id,now)}}
    else if(+now-Date.parse(x.closes)>30*DAY)db.prepare("update cm_q set state='void' where id=?").run(x.id)}
  // 21.12: the daily guesses whose day is over: each against the close of its day; the day's own move is kept per security for
  // the anonymous summary. Each guesser's results wait for the morning: a notice of their own after the 8:00 digest
  const byU=new Map(); let guessed=0;
  for(const g of gs){const b=S[g.sym], r=b?guessRet(g,b,g.gday):null, e=b&&b.findIndex(x=>x.d===g.gday);
    if(r==null){if(+now-Date.parse(g.gday)>5*DAY)db.prepare("update cm_guess set state='void' where id=?").run(g.id); continue}
    const st=r===0?'void':(g.side==='up'?r>0:r<0)?'hit':'miss'; db.prepare('update cm_guess set state=?, ret=? where id=?').run(st,r,g.id); guessed++;
    if(e>0)db.prepare('insert or ignore into cm_gres(sym,gday,dret) values(?,?,?)').run(g.sym,g.gday,b[e].c/b[e-1].c-1);
    if(st!=='void'){const u=byU.get(g.uid)||{n:0,m:0}; u.m++; if(st==='hit')u.n++; byU.set(g.uid,u)}}
  for(const [uid,u] of byU)note(store,uid,'guess',null,null,ilAt(today,prefsOf(store,uid).digestH,1),u.n,u.m);
  // the quiet notices of the night: one count of the day's theses on one's securities (and on the rest, for who asked), the
  // week's summary on Friday and the goal's check on the first of the month; each only for who left it on (cm_prefs)
  const P=ilParts(now), since=ago(+now,DAY), cnt=(sql,...a)=>db.prepare(sql).get(...a).n; let told=0;
  for(const {uid} of db.prepare('select uid from cm_profiles limit 5000').all()){const pr=prefsOf(store,uid), u=store.userById?store.userById(uid):null; if(!u)continue;
    if(pr.mine){const S2=mySyms(store,u,false,true), n=S2.length?cnt(`select count(*) n from cm_posts where kind='thesis' and status='live' and room is null and uid<>? and at>? and skey in (${S2.map(()=>'?')})`,uid,since,...S2):0; if(n){note(store,uid,'digest',null,null,now,n); told++}}
    if(pr.general){const n=cnt("select count(*) n from cm_posts where kind='thesis' and status='live' and room is null and uid<>? and at>?",uid,since); if(n){note(store,uid,'hot',null,null,now,n); told++}}
    if(P.wd===5)note(store,uid,'week',null,null,now,cnt("select count(*) n from cm_posts where uid=? and kind='thesis' and t_state in ('hit','miss','void') and due>?",uid,ilDay(new Date(+now-7*DAY))));
    if(P.d===1){note(store,uid,'month',null,null,now); const c=monthCal(db,uid,ilDay(new Date(+now-DAY)).slice(0,7)); if(c.score!=null){note(store,uid,'cal',null,null,now,c.conf,c.hit); told++}}}
  log(`community: ${Object.keys(S).length} of ${syms.length} series, ${open.length} open theses, ${closed} closed${waiting?`, ${waiting} waiting for a price`:''}${answered?`, ${answered} questions answered`:''}${guessed?`, ${guessed} guesses measured`:''}${told?`, ${told} quiet notices`:''}${remind?`, ${remind} to write what was learned`:''}`);
  return {read:Object.keys(S).length,open:open.length,closed,waiting}}

// each notice under the switch that the quiet settings give it (a room's invitation has none: it waits for an answer)
const NOTE_PREF={comment:'replies',reply:'replies',closed:'closing',learn:'closing',qres:'closing',guess:'closing',dm:'dm',follow:'dm',mentor:'dm',clinic:'replies',digest:'mine',hot:'general',week:'week',month:'month',cal:'month'};
const note=(store,uid,kind,frm,post,now=new Date(),n=null,m=null)=>{if(uid===frm)return; const k=NOTE_PREF[kind]; if(k&&!prefsOf(store,uid)[k])return;
  store.db.prepare('insert into cm_notes(uid,kind,frm,post,at,n,m) values(?,?,?,?,?,?,?)').run(uid,kind,frm,post,afterQuiet(quietOf(store,uid),now).toISOString(),n,m)};

// ---- text: no control characters and no marks that turn the direction of what follows ----
const clean=(s,n)=>String(s==null?'':s).normalize('NFC').replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g,' ').replace(/[ \u00A0]+/g,' ').replace(/ ?\n ?/g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,n);
const hkeyOf=h=>String(h||'').toLowerCase().replace(/_/g,'');
const RESERVED=/^(tikchik|tickchik|admin|moderator|תיקציק|ציקו|מנהל|הנהלה|צוות|מערכת|מנהלהאתר|צוותתיקציק)\d*$/;

// the securities of one person: what they hold and what they follow. Never leaves the server
// held: only what is in the portfolio (its positions, and the copy a partner's account keeps in 'held'), not the watchlist.
// The owner of 21.12: the feed's "האחזקות שלי", the morning card and the "only my holdings" notice are by holdings only;
// the questions and the guesses still take the watchlist too
export function mySyms(store,u,full=false,held=false){
  const out=new Set(), P=store.getDoc(pathsOf(u).portfolio).data, W=store.getDoc('watch/'+u.id).data||{}, k_=full?(x=>x):symKey;
  for(const p of ((P&&P.positions)||[]))if(p&&typeof p.sym==='string')out.add(k_(p.sym));
  for(const k of held?['held']:['marks','held'])for(const s of (Array.isArray(W[k])?W[k]:[]))if(typeof s==='string')out.add(k_(s));
  return [...out].slice(0,300)}

export function communityRoutes(app,{store,needUser,log=()=>{}}){
  communitySchema(store); const db=store.db, q=(s,...a)=>db.prepare(s).all(...a), one=(s,...a)=>db.prepare(s).get(...a), run=(s,...a)=>db.prepare(s).run(...a);
  const src=()=>({chart:app.locals.cmChart||yahooChart,quote:app.locals.cmQuote||nasdaqQuote}), isMod=u=>can(u,'edit');
  const bad=(res,message,st=400,code='invalid_argument')=>res.status(st).json({error:{code,message}});
  const prof=uid=>one('select * from cm_profiles where uid=?',uid), byHandle=h=>one('select f.* from cm_profiles f join users u on u.id=f.uid where f.hkey=? and u.status<>\'suspended\'',hkeyOf(h));
  // the record: what ended, how often it hit, by how much it did against its index in the direction called (from five on),
  // and the calibration of the confidence given. A gone thesis still counts: a record that can drop its misses is not a record
  // 21.12: the guesses (the daily ones and the weekly questions) have a record of their own, from ten answered; and "משקיע מוכח"
  // is earned by measured results over time (PROVEN), never by followers, seniority or money
  const guessRec=uid=>{const G=[...q("select conf, state='hit' hit from cm_guess where uid=? and state in ('hit','miss')",uid),...q("select v.conf, v.side=x.state hit from cm_votes v join cm_q x on x.id=v.q where v.uid=? and x.state in ('yes','no')",uid)], n=G.length, h=G.filter(x=>x.hit).length;
    return {n,hit:n>=10?Math.round(h/n*100):null,need:10,cal:calib(G.map(x=>({conf:x.conf,hit:x.hit?1:0})),10)}};
  const recOf=uid=>{const L=q("select sent, t_state, t_ex, t_day, conf, due from cm_posts where uid=? and kind='thesis' and status<>'gone' and t_state in ('hit','miss','open')",uid), C=L.filter(x=>x.t_state!=='open'), n=C.length, h=C.filter(x=>x.t_state==='hit').length;
    const r={closed:n,open:L.length-n,hits:h,hit:n>=MIN_CLOSED?Math.round(h/n*100):null,ex:n>=MIN_CLOSED?C.reduce((t,x)=>t+(x.sent==='bull'?1:-1)*(x.t_ex||0),0)/n:null,need:MIN_CLOSED,cal:calib(C.map(x=>({conf:x.conf,hit:x.t_state==='hit'?1:0}))),guess:guessRec(uid)};
    const D=C.map(x=>x.t_day).filter(Boolean).sort(), span=D.length?Math.round((Date.parse(D[D.length-1])-Date.parse(D[0]))/DAY):0;
    r.proven=n>=PROVEN.closed&&span>=PROVEN.days&&r.hit>=PROVEN.hit&&r.cal.score!=null&&r.cal.score>=PROVEN.cal&&r.ex>0;
    r.toProven={closed:n,span,hit:r.hit,cal:r.cal.score,ex:r.ex};
    // the season (the owner of 21.12: "Hit Rate בעונה" on the thesis card): this quarter's closed theses by their due date, as /season counts them
    const sq=quarterOf(ilDay(new Date())), S=C.filter(x=>x.due&&quarterOf(x.due)===sq), sh=S.filter(x=>x.t_state==='hit').length;
    r.season={q:sq,closed:S.length,hits:sh,hit:S.length?Math.round(sh/S.length*100):null}; return r};
  // 22.12 (the visual spec, the profile): what was said against what happened, in three steps of confidence (55, 70, 85), from
  // everything of one's own that carried a confidence and was decided (theses, daily guesses, questions); and the last ten of
  // the 70% step, oldest first. A step with nothing decided has no percent
  const calx=uid=>{const L=[...q("select conf, t_state='hit' hit, due d from cm_posts where uid=? and kind='thesis' and status<>'gone' and t_state in ('hit','miss') and conf is not null",uid),...q("select conf, state='hit' hit, gday d from cm_guess where uid=? and state in ('hit','miss')",uid),
      ...q("select v.conf, v.side=x.state hit, x.closes d from cm_votes v join cm_q x on x.id=v.q where v.uid=? and v.conf>=50 and x.state in ('yes','no')",uid)].sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:0), step=c=>c<63?55:c<78?70:85, b={};
    for(const s of [55,70,85]){const R=L.filter(x=>step(x.conf)===s); b[s]={n:R.length,hit:R.length?Math.round(R.filter(x=>x.hit).length/R.length*100):null}}
    return {b,dots:L.filter(x=>step(x.conf)===70).slice(-10).map(x=>x.hit?1:0)}};
  const marked=(a,k,b)=>!!one('select 1 from cm_marks where uid=? and kind=? and target=?',a,k,b);
  const blocked=(a,b)=>marked(a,'block',b)||marked(b,'block',a);
  const person=(uid,me)=>{const f=prof(uid); if(!f)return null; const fo=marked(me,'follow',uid), back=marked(uid,'follow',me);
    return {handle:f.handle,style:f.style,rec:recOf(uid),mine:uid===me,following:fo,followsMe:back,mutual:fo&&back,blocked:marked(me,'block',uid),adv:!!f.adv}};
  // the DNA of a portfolio, shown only by its owner's choice: how much of it is index funds and how spread it is, in words.
  // Never which securities or sectors, never an amount; nothing under three holdings (too few to say anything anonymous)
  const dnaOf=uid=>{const u=store.userById(uid); if(!u)return null; const P=store.getDoc(pathsOf(u).portfolio).data, L=((P&&P.positions)||[]).filter(p=>p&&typeof p.sym==='string'&&!(p.qty<=0)); if(L.length<3)return null;
    const fund=L.filter(p=>/^\d+$/.test(symKey(p.sym))||(capOf(p.sym)||{}).k==='E').length/L.length;
    return [fund>=.6?'פסיבי, בעיקר קרנות מדד':fund<=.2?'בוחר מניות':'משולב: קרנות ומניות',L.length>=12?'מפוזר':L.length<=5?'ממוקד':'מאוזן'].join(' · ')};
  // the market one writes about most (three theses or more): a tag earned by writing, not chosen
  // 21.12: the expertise tag only from theses that closed and were measured
  const tagOf=uid=>{const L=q("select sym from cm_posts where uid=? and kind='thesis' and status<>'gone' and t_state in ('hit','miss')",uid); if(L.length<3)return null; const c={};
    for(const {sym} of L){const k=sym.startsWith('IDX:')?'idx':sym.startsWith('TLV:')?'tlv':'us'; c[k]=(c[k]||0)+1} const [k,n]=Object.entries(c).sort((a,b)=>b[1]-a[1])[0];
    return n/L.length>=.5?{idx:'מדדים',tlv:'תל אביב',us:'ארה״ב'}[k]:null};
  // the mood of seven days: each person's last word on the security, counted once
  const moodOf=key=>{const L=q("select uid, sent from cm_posts where skey=? and sent is not null and status='live' and at>? order by at desc",key,ago(Date.now(),7*DAY)), by=new Map(); for(const r of L)if(!by.has(r.uid))by.set(r.uid,r.sent);
    const n=by.size, bull=[...by.values()].filter(x=>x==='bull').length; return n>=MIN_OPINIONS?{n,bull:Math.round(bull/n*100)}:{n,bull:null}};
  const serOf=sym=>{const r=sym&&one('select d, c from cm_px where sym=?',sym); if(!r)return {}; const d=JSON.parse(r.d), c=JSON.parse(r.c), n=c.length; return {spark:c.slice(-30),chg:n>1?(c[n-1]/c[n-2]-1)*100:null,chgDay:d[n-1]}};
  const view=(p,me)=>{const ser=p.sym?serOf(p.sym):{}; return {id:p.id,kind:p.kind,title:p.title,body:p.body,at:p.at,status:p.status,by:person(p.uid,me),...(p.room?{room:p.room}:{}),
    ...(p.sym?{sym:p.sym,name:p.name,px:p.px,ccy:p.ccy,pxDay:p.px_day,mood:moodOf(p.skey),...ser,warn:jumpy(p.sym,ser.chg)}:{}),...(p.sent?{sent:p.sent}:{}),
    ...(p.kind==='thesis'?{hz:p.hz,holds:!!p.holds,due:p.due,conf:p.conf||null,bench:p.bsym===p.sym?null:BENCH[p.bsym.slice(4)].name,t:{state:p.t_state,ret:p.t_ret,bret:p.t_bret,ex:p.t_ex,day:p.t_day,cpx:p.t_ret==null||p.t_state==='open'?null:p.px*(1+p.t_ret)},learned:p.learned||null,learnedAt:p.learned_at||null,verdict:['hit','miss'].includes(p.t_state)?(one("select note from cm_marks where uid=? and kind='verdict' and target=?",me,p.id)||{}).note||null:null}:{}),
    likes:one("select count(*) n from cm_marks where kind='like' and target=?",p.id).n,comments:one("select count(*) n from cm_comments where post=? and status='live'",p.id).n,
    liked:!!one("select 1 from cm_marks where uid=? and kind='like' and target=?",me,p.id),saved:!!one("select 1 from cm_marks where uid=? and kind='save' and target=?",me,p.id)}};
  // what a person may see: what is published by an account that is not suspended, and their own writing that waits
  // 21.12: a room's writing is seen by its members only, and nothing of a person one blocked
  const SEE="(p.status='live' or (p.status='wait' and p.uid=:me)) and u.status<>'suspended' and (p.room is null or p.uid=:me or exists(select 1 from cm_members m where m.room=p.room and m.uid=:me and m.role<>'invited')) and not exists(select 1 from cm_marks b where b.uid=:me and b.kind='block' and b.target=p.uid)";
  const posts=(where,args,{limit=20,order='p.at desc'}={})=>db.prepare(`select p.* from cm_posts p join users u on u.id=p.uid where ${SEE} and ${where} order by ${order} limit ${limit}`).all(args);
  const getPost=(id,me)=>posts('p.id=:id',{me,id:String(id||'')},{limit:1})[0];
  const needProfile=(req,res,next)=>{req.cm=prof(req.user.id); if(!req.cm)return bad(res,'כדי לכתוב ולהגיב צריך קודם לבחור כינוי.',403,'no_profile'); next()};
  // a newcomer writes less in a day (a wave of new accounts cannot flood a security); who manages the site is not limited
  const overLimit=(req,table,fresh,old,col='uid')=>!isMod(req.user)&&one(`select count(*) n from ${table} where ${col}=? and at>?`,req.user.id,ago(Date.now(),DAY)).n>=(Date.now()-Date.parse(req.cm.at)<7*DAY?fresh:old);
  const R='/api/community';
  // 22.12 (Ori's command "30 אוואטרים"): a member's picture is the one field of their own settings, checked against the thirty ids; anything else is no picture
  // shortcut: every member's picture goes out in one answer with /me, fine for the pilot's 20; with hundreds of members, send it beside each handle instead
  const AV_RE=/^avatar_[mf]_(0[1-9]|1[0-5])$/, avOf=uid=>{const u=store.userById(uid), a=u&&(store.getDoc(pathsOf(u).settings).data||{}).avatar; return typeof a==='string'&&AV_RE.test(a)?a:''};

  // the bell: with the daily digest on, what came after this morning's 8:00 waits for tomorrow's (a message and an invitation do not)
  const digestAt=(now,H=8)=>{const P=ilParts(now), d=P.h<H?ilDay(new Date(+now-DAY)):P.iso; return ilAt(d,H).toISOString()};
  app.get(R+'/me',needUser,(req,res)=>{const me=req.user.id, f=prof(me), mod=isMod(req.user), pr=prefsOf(store,me);
    const hush=inQuiet(quietOf(store,me)), unread=hush?0:pr.digest?one("select count(*) n from cm_notes where uid=? and seen=0 and (at<=? or kind in ('dm','invite'))",me,digestAt(new Date(),pr.digestH)).n:one('select count(*) n from cm_notes where uid=? and seen=0 and at<=?',me,new Date().toISOString()).n;
    res.json({me:f?{...person(f.uid,f.uid),bio:f.bio,held:!!f.held,dna:!!f.dna,mentor:f.mentor||''}:null,avs:Object.fromEntries(q('select uid, handle from cm_profiles').map(x=>[x.handle,avOf(x.uid)]).filter(x=>x[1])),unread,quiet:hush,dms:hush?0:one('select count(*) n from cm_dm where too=? and seen=0 and status=\'live\'',me).n,mod,...(mod?{modN:modList().length}:{})})});
  app.put(R+'/me',needUser,(req,res)=>{const b=req.body||{}, f=prof(req.user.id), bio=clean(b.bio,160), style=STYLES.includes(b.style)?b.style:'';
    if(f){const mt=b.mentor===undefined?f.mentor||'':['offer','seek',''].includes(b.mentor)?b.mentor:null; if(mt===null)return bad(res,'בחירה לא מוכרת.');
      if(mt==='offer'&&f.mentor!=='offer'&&!recOf(f.uid).proven)return bad(res,'ללוות משקיע מתחיל אפשר עם התג ״משקיע מוכח״.',403,'not_proven');
      run('update cm_profiles set bio=?, style=?, dna=?, mentor=? where uid=?',b.bio===undefined?f.bio:bio,b.style===undefined?f.style:style,b.dna===true?1:typeof b.dna==='boolean'?0:f.dna||0,mt,f.uid); return res.json({ok:true})}
    const h=String(b.handle||'').normalize('NFC').trim(), k=hkeyOf(h);
    if(b.agree!==true)return bad(res,'כדי להצטרף צריך לאשר את כללי הקהילה.');
    if(!/^[\u05D0-\u05EAA-Za-z0-9_]{3,20}$/.test(h)||k.length<3)return bad(res,'כינוי של 3 עד 20 תווים: אותיות, ספרות וקו תחתון.');
    if(RESERVED.test(k)||one('select 1 from cm_profiles where hkey=?',k))return bad(res,'הכינוי הזה תפוס. אפשר לנסות אחר.');
    run('insert into cm_profiles(uid,handle,hkey,bio,style,at) values(?,?,?,?,?,?)',req.user.id,h,k,bio,style,new Date().toISOString()); res.json({ok:true})});

  app.get(R+'/feed',needUser,(req,res)=>{const me=req.user.id, Q=req.query, w=[], a={me}; const tab=['mine','following','hot','saved'].includes(Q.tab)?Q.tab:'mine';
    if(KINDS.includes(Q.kind)){w.push('p.kind=:kind'); a.kind=Q.kind} if(['bull','bear'].includes(Q.sent)){w.push('p.sent=:sent'); a.sent=Q.sent}
    if(Q.before){w.push('p.at<:before'); a.before=String(Q.before).slice(0,30)}
    w.push('p.room is null');   // a room's theses stay in the room
    // 21.12 (the owner: "in quiet mode the feed shows only proven investors"): with the switch on, only writers who hold
    // the proven tag now, and my own posts. In SQL, so the paging stays whole. Not on the saved list, which I chose myself
    const pv=tab!=='saved'&&prefsOf(store,me).proven, out=o=>res.json(pv?{...o,proven:true}:o);
    if(pv){const P=q("select distinct uid from cm_posts where kind='thesis' and t_state in ('hit','miss') and uid<>?",me).map(r=>r.uid).filter(u=>recOf(u).proven);
      w.push(`(p.uid=:me${P.length?` or p.uid in (${P.map((_,i)=>':pv'+i)})`:''})`); P.forEach((u,i)=>{a['pv'+i]=u})}
    if(tab==='hot'){// 21.12 (the mockup: "by Track Record and proven calibration, not by followers"): the writer's measured record
      // weighs first (a hit rate from five theses, the calibration from five with a confidence); then a like is one, a person
      // who commented or saved is two; the older a thesis is, the less it weighs. Followers are not counted anywhere
      // 22.12 (the visual spec: "תזות על מניות דלילות לא נכנסות לתזות החמות"): a thesis on a share known to be small is not ranked here
      const L=posts(["p.kind='thesis'",'p.at>:from',...w].join(' and '),{...a,from:ago(Date.now(),30*DAY)},{limit:300}).filter(p=>!thin(p.sym)), W=new Map();
      // the weight: 1 without a measured record; with one, the hit rate against a coin's half (0 to 2) times the calibration
      // (0.5 to 1.5). The talk around a thesis counts by its logarithm, so a crowd cannot outweigh a record
      // and the guesses: from ten answered, 0.6 at a hit rate of 0 to 1.4 at 100 (a coin's half is 1)
      const wOf=uid=>{if(!W.has(uid)){const r=recOf(uid), g=r.guess; W.set(uid,(r.hit==null?1:Math.max(.2,r.hit/50)*(r.cal.score==null?1:0.5+r.cal.score/100))*(g.hit==null?1:0.6+0.8*g.hit/100))} return W.get(uid)};
      const sc=p=>{const n=k=>one('select count(*) n from cm_marks where kind=? and target=? and uid<>?',k,p.id,p.uid).n; return wOf(p.uid)*(1+Math.log2(1+n('like')+2*n('save')+2*one("select count(distinct uid) n from cm_comments where post=? and uid<>? and status='live'",p.id,p.uid).n))/Math.pow((Date.now()-Date.parse(p.at))/36e5+12,.8)};
      return out({posts:L.map(p=>[sc(p),p]).sort((x,y)=>y[0]-x[0]||(x[1].at<y[1].at?1:-1)).slice(0,30).map(x=>view(x[1],me)),next:null})}
    if(tab==='mine'){const S=mySyms(store,req.user,false,true); if(!S.length)return out({posts:[],next:null,nosyms:true}); w.push(`p.skey in (${S.map((_,i)=>':s'+i)})`); S.forEach((s,i)=>{a['s'+i]=s})}
    // 21.12 (the owner's fix list): "במעקב שלי" is only who I follow, not my own posts too
    else{if(tab==='following'&&!one("select 1 from cm_marks where uid=? and kind='follow'",me))return out({posts:[],next:null,nofollow:true});
      w.push(tab==='saved'?"p.id in (select target from cm_marks where uid=:me and kind='save')":"p.uid in (select target from cm_marks where uid=:me and kind='follow')")}
    const L=posts(w.join(' and '),a); out({posts:L.map(p=>view(p,me)),next:L.length===20?L[19].at:null})});
  app.get(R+'/post',needUser,(req,res)=>{const me=req.user.id, p=getPost(req.query.id,me); if(!p)return bad(res,'הפוסט לא נמצא. אולי הוא הוסר.',404,'not_found');
    const C=db.prepare("select c.* from cm_comments c join users u on u.id=c.uid where c.post=:id and (c.status='live' or (c.status='wait' and c.uid=:me)) and u.status<>'suspended' order by c.at limit 500").all({id:p.id,me});
    res.json({post:view(p,me),comments:C.map(c=>({id:c.id,parent:c.parent,text:c.text,at:c.at,status:c.status,author:c.uid===p.uid,by:{handle:(prof(c.uid)||{}).handle||'',mine:c.uid===me}}))})});
  app.get(R+'/asset',needUser,(req,res)=>{const sym=String(req.query.sym||''); if(!symOk(sym))return bad(res,'נייר לא מוכר.'); const me=req.user.id, L=posts('p.skey=:k',{me,k:symKey(sym)},{limit:30});
    res.json({sym,mood:moodOf(symKey(sym)),...serOf(sym),posts:L.map(p=>view(p,me))})});
  app.get(R+'/user',needUser,(req,res)=>{const f=byHandle(req.query.h), me=req.user.id; if(!f)return bad(res,'אין משתמש בכינוי הזה.',404,'not_found');
    // 21.12 (the executive command): no number of followers, of anyone, anywhere
    res.json({user:{...person(f.uid,me),bio:f.bio,at:f.at,tag:tagOf(f.uid),dna:f.dna?dnaOf(f.uid):null,dnaOn:f.uid===me?!!f.dna:undefined,mentor:f.mentor==='offer'&&recOf(f.uid).proven?'offer':f.uid===me?f.mentor||'':'',...(f.uid===me?{month:monthCal(db,me,ilDay(new Date()).slice(0,7))}:{})},
      posts:posts('p.uid=:uid',{me,uid:f.uid},{limit:60}).map(p=>view(p,me)),calx:calx(f.uid)})});
  app.get(R+'/people',needUser,(req,res)=>{const k=hkeyOf(clean(req.query.q,20)); if(!k)return res.json({people:[]});
    res.json({people:q("select f.uid from cm_profiles f join users u on u.id=f.uid where instr(f.hkey,?)>0 and u.status<>'suspended' order by f.hkey limit 8",k).map(r=>person(r.uid,req.user.id))})});
  // the price as it will be locked, for the writer to see before publishing (the one that counts is read again on publishing)
  app.get(R+'/quote',needUser,async(req,res)=>{const sym=String(req.query.sym||''); if(!symOk(sym))return bad(res,'הנייר הזה עוד לא נתמך בקהילה: אפשר לכתוב על מניות וקרנות סל מארה״ב ומתל אביב ועל המדדים הראשיים.'); if(pullOff())return bad(res,'עדכון המחירים כבוי כרגע.',503,'upstream_error');
    try{const p=await priceNow(store,sym,src()); res.json({sym,px:p.px,ccy:p.ccy,day:p.day,at:p.at,bench:benchOf(sym)===sym?null:BENCH[benchOf(sym).slice(4)].name})}catch(e){bad(res,'אין כרגע מחיר לנייר הזה במקור המחירים.',502,'upstream_error')}});

  // 31.12 (the privacy review): a sum of 10,000 or more in shekels or dollars says how big someone's portfolio is. A security's price is under it
  // shortcut: bitcoin's price and a company's full figure are refused too (the answer says how to write them), upgrade when somebody complains
  const BIG='(?:\\d{2,3}(?:,\\d{3})+|\\d(?:,\\d{3}){2,}|\\d{5,})(?:\\.\\d+)?', SUM=new RegExp(`(?<![\\d.,])(?:${BIG}|\\d[\\d,.]*\\s*אלף)\\s*(?:₪|ש"ח|ש״ח|שקל|\\$|דולר)|[₪$]\\s*${BIG}`);
  const bigSum=(res,...t)=>SUM.test(t.join('\n'))&&(bad(res,'לא פורסם: יש בטקסט סכום של 10,000 ומעלה. בקהילה כותבים באחוזים, כדי שלא ייחשף גודל התיק. נתון של חברה אפשר לכתוב במיליונים.',400,'amount'),true);
  app.post(R+'/post',needUser,needProfile,async(req,res)=>{const b=req.body||{}, me=req.user.id, title=clean(b.title,140).replace(/\n/g,' '), body=clean(b.body,2000), sym=b.sym?String(b.sym):null, th=b.kind==='thesis';
    if(!KINDS.includes(b.kind))return bad(res,'סוג הפוסט חסר.'); if(title.length<5)return bad(res,'המשפט הראשי קצר מדי.'); if(bigSum(res,title,body))return; if(sym&&!symOk(sym))return bad(res,'הנייר הזה עוד לא נתמך בקהילה.');
    const sent=sym&&['bull','bear'].includes(b.sent)?b.sent:null, hz=+b.hz;
    const conf=Number(b.conf), room=b.room?String(b.room):null;
    if(th){if(!sym)return bad(res,'תזה צריכה נייר.'); if(!sent)return bad(res,'תזה צריכה כיוון: יעלה או יירד.'); if(!HORIZONS.includes(hz))return bad(res,'תזה צריכה אופק זמן.'); if(typeof b.holds!=='boolean')return bad(res,'צריך לסמן אם יש לך את הנייר היום.');
      if(!(Number.isInteger(conf)&&conf>=50&&conf<=100))return bad(res,'תזה צריכה רמת ביטחון, בין 50% ל-100%.')}
    if(room&&!one("select 1 from cm_members m join cm_rooms r on r.id=m.room where m.room=? and m.uid=? and m.role<>'invited' and r.status='live'",room,me))return bad(res,'אפשר לכתוב בחדר רק כחבר בו.',403,'permission_denied');
    if(overLimit(req,'cm_posts',3,10))return bad(res,'הגעת למספר הפוסטים המותר ביממה. אפשר לפרסם שוב מחר.',429,'rate_limited');
    const twin=()=>th&&one("select 1 from cm_posts where uid=? and skey=? and sent=? and t_state='open' and status<>'gone'",me,symKey(sym),sent);   // the same call twice would count twice
    if(twin())return bad(res,'כבר יש לך תזה פתוחה על הנייר הזה באותו כיוון. אפשר להוסיף לה עדכון בתגובה.');
    let p=null, bp=null, bsym=null; if(sym){if(th)bsym=benchOf(sym);
      try{if(pullOff())throw new Error('off'); [p,bp]=await Promise.all([priceNow(store,sym,src()),th&&bsym!==sym?priceNow(store,bsym,src()):null]); if(th&&(!p.prev||(bp&&!bp.prev)))throw new Error('no close before')}
      catch(e){if(th)return bad(res,'לא פורסם: אין כרגע מחיר לנעול לנייר או למדד. הטקסט נשאר כאן, אפשר לנסות שוב בעוד דקה.',502,'upstream_error'); p=null}}
    if(twin())return bad(res,'התזה כבר פורסמה.');   // a second press while the price was on its way
    if(th&&!bp)bp=p; const now=new Date(), id='p'+randomBytes(9).toString('hex'), due=th?ilDay(new Date(+now+hz*DAY)):null, status=req.cm.held?'wait':'live';
    run(`insert into cm_posts(id,uid,kind,title,body,sym,skey,name,sent,hz,holds,at,px,ccy,px_day,prev,prev_day,bsym,bpx,bprev,bprev_day,bpx_day,due,status,t_state,conf,room) values(${Array(27).fill('?')})`,
      id,me,b.kind,title,body,sym,sym&&symKey(sym),sym&&(sym.startsWith('IDX:')?BENCH[sym.slice(4)].name:clean(b.name,60)),sent,th?hz:null,th?+b.holds:null,now.toISOString(),p&&p.px,p&&p.ccy,p&&p.day,p&&p.prev,p&&p.prevDay,bsym,bp&&bp.px,bp&&bp.prev,bp&&bp.prevDay,bp&&bp.day,due,status,th?'open':null,th?conf:null,room);
    if(sym&&!pullOff()&&!one('select 1 from cm_px where sym=?',sym))communityTask(store,{only:[sym],bars:app.locals.cmBars||yahooBars}).catch(e=>log('community series:',e&&e.message||e));   // the small chart of a security written about for the first time
    res.json({ok:true,post:view(getPost(id,me),me)})});
  // a thesis is not taken back by its writer: a record that can drop its misses is not a record
  app.delete(R+'/post',needUser,(req,res)=>{const p=one('select * from cm_posts where id=?',String(req.query.id||'')); if(!p||p.uid!==req.user.id||p.status==='gone')return bad(res,'הפוסט לא נמצא.',404,'not_found');
    if(p.kind==='thesis')return bad(res,'תזה שפורסמה לא נמחקת, כדי שהתוצאות יישארו אמינות. אפשר להוסיף לה עדכון בתגובה.',403,'locked'); run("update cm_posts set status='gone' where id=?",p.id); res.json({ok:true})});
  app.post(R+'/comment',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, p=getPost(b.post,me), text=clean(b.text,800); if(!p)return bad(res,'הפוסט לא נמצא.',404,'not_found'); if(text.length<2)return bad(res,'התגובה ריקה.'); if(bigSum(res,text))return;
    if(overLimit(req,'cm_comments',15,60))return bad(res,'הגעת למספר התגובות המותר ביממה.',429,'rate_limited');
    const to=b.parent?one("select * from cm_comments where id=? and post=? and status='live'",String(b.parent),p.id):null; if(b.parent&&!to)return bad(res,'התגובה שאליה ענית הוסרה.',404,'not_found');
    const id='c'+randomBytes(9).toString('hex'), status=req.cm.held?'wait':'live'; run('insert into cm_comments(id,post,parent,uid,text,at,status) values(?,?,?,?,?,?,?)',id,p.id,to?to.parent||to.id:null,me,text,new Date().toISOString(),status);
    if(status==='live'){if(to)note(store,to.uid,'reply',me,p.id); if(!to||to.uid!==p.uid)note(store,p.uid,'comment',me,p.id)} res.json({ok:true,id,status})});
  app.delete(R+'/comment',needUser,(req,res)=>{const r=run("update cm_comments set status='gone' where id=? and uid=?",String(req.query.id||''),req.user.id); r.changes?res.json({ok:true}):bad(res,'התגובה לא נמצאה.',404,'not_found')});
  app.post(R+'/mark',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, on=b.on!==false; let t;
    if(b.kind==='follow'){const f=byHandle(b.target); if(!f||f.uid===me)return bad(res,'אין משתמש כזה.',404,'not_found'); t=f.uid; if(on&&blocked(me,t))return bad(res,'אי אפשר לעקוב: יש חסימה ביניכם.',403,'blocked')}
    else if(['like','save'].includes(b.kind)){const p=getPost(b.target,me); if(!p)return bad(res,'הפוסט לא נמצא.',404,'not_found'); t=p.id}
    // 22.12 (the visual spec): the community's verdict on a thesis that ended (not one's own), and "אני בא" to a room's next
    // meeting (members only; kept with the meeting's day, so it does not carry over to the week after)
    else if(b.kind==='verdict'||b.kind==='rsvp'){let n;
      if(b.kind==='verdict'){const p=getPost(b.target,me); if(!p||p.kind!=='thesis'||!['hit','miss'].includes(p.t_state))return bad(res,'התזה לא נמצאה.',404,'not_found'); if(p.uid===me)return bad(res,'על תזה שלך מכריעים אחרים.'); if(!['hit','miss','luck'].includes(b.note))return bad(res,'צריך לבחור: פגיעה, פספוס מכובד או מזל.'); t=p.id; n=b.note}
      else{const r=roomOf(b.target), role=r&&roleIn(r.id,me); if(!role||role==='invited')return bad(res,'רק חברי החדר נרשמים למפגש.',403,'permission_denied'); const [d,tm]=r.slot.split('|'); t=r.id; n=nextMeet(+d,tm).day}
      if(on)run('insert into cm_marks(uid,kind,target,at,note) values(?,?,?,?,?) on conflict(uid,kind,target) do update set note=excluded.note, at=excluded.at',me,b.kind,t,new Date().toISOString(),n);
      else run('delete from cm_marks where uid=? and kind=? and target=?',me,b.kind,t); return res.json({ok:true,on})}
    else return bad(res,'פעולה לא מוכרת.');
    if(on){const r=run('insert or ignore into cm_marks(uid,kind,target,at) values(?,?,?,?)',me,b.kind,t,new Date().toISOString());
      if(r.changes&&b.kind==='follow'&&!one("select 1 from cm_notes where uid=? and kind='follow' and frm=?",t,me))note(store,t,'follow',me,null)}   // told once, also when someone follows and unfollows
    else run('delete from cm_marks where uid=? and kind=? and target=?',me,b.kind,t); res.json({ok:true,on})});

  // ---- reports and the moderators (who may edit the site's content) ----
  // 21.12 (the owner's fix list, "a report button beside block"): a person reported as a whole, from the personal chat
  // ('u:' and their handle), even with no message to point at; it waits for the managers like any report
  const itemOf=id=>{id=String(id||''); if(id.startsWith('u:')){const f=byHandle(id.slice(2)); return f&&{id:'u:'+f.handle,uid:f.uid,tbl:'cm_profiles',rid:f.uid,post:null,at:f.at,status:'live',text:'דיווח על משתמש מהשיח האישי: '+f.handle+(f.bio?'\n'+f.bio:'')}}
    if(id[0]==='k'){const r=one("select * from cm_clinic where id=? and status<>'gone'",id); return r&&{...r,tbl:'cm_clinic',rid:r.id,post:null}}
    if(id[0]==='m'){const r=one("select * from cm_dm where id=? and status<>'gone'",+id.slice(1)||0); return r&&{...r,id,uid:r.frm,tbl:'cm_dm',rid:r.id,post:null}}
    const c=id[0]==='c', r=one(`select * from ${c?'cm_comments':'cm_posts'} where id=? and status<>'gone'`,id); return r&&{...r,tbl:c?'cm_comments':'cm_posts',rid:r.id,text:c?r.text:r.title+(r.body?'\n'+r.body:''),post:c?r.post:r.id}};
  app.post(R+'/report',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, it=itemOf(b.target); if(!it||it.tbl==='cm_dm'&&it.too!==me&&it.uid!==me)return bad(res,'התוכן כבר הוסר.',404,'not_found'); if(it.uid===me)return bad(res,'זה תוכן שלך.');
    if(one("select count(*) n from cm_marks where uid=? and kind='report' and at>?",me,ago(Date.now(),DAY)).n>=20)return bad(res,'הגעת למספר הדיווחים המותר ביממה.',429,'rate_limited');
    run("insert or ignore into cm_marks(uid,kind,target,at,note) values(?,'report',?,?,?)",me,it.id,new Date().toISOString(),REASONS.includes(b.reason)?b.reason:'other');
    const f=prof(it.uid), from=[ago(Date.now(),30*DAY),f.cleared_at].sort()[1], n=one("select count(distinct m.uid) n from cm_marks m where m.kind='report' and m.at>? and (m.target in (select id from cm_posts where uid=?) or m.target in (select id from cm_comments where uid=?) or m.target in (select id from cm_clinic where uid=?) or m.target in (select 'u:'||handle from cm_profiles where uid=?))",from,it.uid,it.uid,it.uid,it.uid).n;
    if(n>=REPORTERS&&!f.held){run('update cm_profiles set held=1 where uid=?',it.uid); audit(store,{action:'community.hold',target:f.handle,detail:{reporters:n}})} res.json({ok:true})});
  const modList=()=>{const ids=new Set([...q("select distinct target id from cm_marks where kind='report'"),...q("select id from cm_posts where status='wait'"),...q("select id from cm_comments where status='wait'"),...q("select id from cm_clinic where status='wait'")].map(r=>r.id));
    return [...ids].map(itemOf).filter(Boolean).map(it=>{const f=prof(it.uid)||{}, r=q("select note, count(*) n from cm_marks where kind='report' and target=? group by note",it.id); return {id:it.id,post:it.post,text:it.text,at:it.at,wait:it.status==='wait',by:it.tbl==='cm_clinic'&&!it.cid?'':f.handle||'' /* 28.12 (the security pass): a clinic question has no name for the managers either */,held:!!f.held,reports:Object.fromEntries(r.map(x=>[x.note,x.n]))}}).sort((a,b)=>a.at<b.at?1:-1).slice(0,100)};
  const needMod=(req,res,next)=>isMod(req.user)?next():bad(res,'אין הרשאה לפעולה הזו.',403,'permission_denied');
  app.get(R+'/mod',needUser,needMod,(req,res)=>res.json({items:modList(),held:q('select handle from cm_profiles where held=1').map(r=>r.handle)}));
  app.post(R+'/mod',needUser,needMod,(req,res)=>{const b=req.body||{}; let target=b.target;
    if(b.act==='advisor'){// a licensed adviser: set by who manages the site after checking the licence; never by the person
      const f=one('select * from cm_profiles where hkey=?',hkeyOf(b.target)); if(!f)return bad(res,'לא נמצא.',404,'not_found'); const lic=clean(b.license,40); if(b.on!==false&&lic.length<3)return bad(res,'צריך את מספר הרישיון שנבדק.');
      run('update cm_profiles set adv=? where uid=?',b.on===false?null:lic,f.uid); target=f.handle}
    else if(b.act==='release'){const f=one('select * from cm_profiles where hkey=?',hkeyOf(b.target)); if(!f)return bad(res,'לא נמצא.',404,'not_found'); run('update cm_profiles set held=0, cleared_at=? where uid=?',new Date().toISOString(),f.uid); target=f.handle}
    else if(['ok','remove'].includes(b.act)){const it=itemOf(b.target); if(!it)return bad(res,'כבר טופל.',404,'not_found');
      if(it.tbl==='cm_profiles'){if(b.act==='remove')run('update cm_profiles set held=1 where uid=?',it.uid)}   // a person: "remove" holds what they write for review
      else run(`update ${it.tbl} set status=? where id=?`,b.act==='ok'?'live':'gone',it.rid); run("delete from cm_marks where kind='report' and target=?",it.id);
      if(b.act==='ok'&&it.status==='wait'&&it.tbl==='cm_comments'){const p=one('select uid from cm_posts where id=?',it.post); if(p)note(store,p.uid,'comment',it.uid,it.post)}
      if(b.act==='ok'&&it.status==='wait'&&it.tbl==='cm_clinic'&&it.cid){const c=one('select uid from cm_clinic where id=?',it.cid); if(c)note(store,c.uid,'clinic',it.uid,it.cid)}}
    else return bad(res,'פעולה לא מוכרת.'); audit(store,{user:req.user,action:'community.'+b.act,target,ip:req.ip}); res.json({ok:true})});

  // ---- 21.12 (the owner's mockup of the community): closing a thesis, the season, the morning, the quiet, the questions,
  // the rooms and the personal messages ----
  // closing: the result is the server's and fixed when the target day came; the writer closes it by writing what they
  // learned, once. Until then it waits for that, and it counts in the record either way (not writing cannot hide a miss)
  app.post(R+'/close',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, p=one("select * from cm_posts where id=? and uid=? and kind='thesis' and status<>'gone'",String(b.id||''),me), t=clean(b.learned,600);
    if(!p)return bad(res,'התזה לא נמצאה.',404,'not_found'); if(!['hit','miss','void'].includes(p.t_state))return bad(res,'תזה נסגרת כשמגיע תאריך היעד שלה והתוצאה נמדדת.',409,'not_due');
    if(p.learned)return bad(res,'התזה כבר נסגרה. מה שנכתב בסגירה לא נערך.',409,'locked'); if(t.length<10)return bad(res,'כדי לסגור צריך לכתוב מה למדת (10 תווים לפחות).');
    if(bigSum(res,t))return;
    run('update cm_posts set learned=?, learned_at=? where id=?',t,new Date().toISOString(),p.id); res.json({ok:true,post:view(getPost(p.id,me),me)})});
  // the season: a quarter's theses that ended in it, by hits and then by calibration; never by followers
  app.get(R+'/season',needUser,(req,res)=>{const me=req.user.id, cur=quarterOf(ilDay(new Date())), qq=/^\d{4}-Q[1-4]$/.test(String(req.query.q||''))?String(req.query.q):cur, y=+qq.slice(0,4), k=+qq.slice(-1);
    const from=`${y}-${String(k*3-2).padStart(2,'0')}-01`, to=k===4?`${y+1}-01-01`:`${y}-${String(k*3+1).padStart(2,'0')}-01`, by=new Map();
    for(const r of q("select p.uid, p.t_state, p.conf from cm_posts p join users u on u.id=p.uid where p.kind='thesis' and p.status<>'gone' and p.t_state in ('hit','miss') and p.due>=? and p.due<? and u.status<>'suspended'",from,to)){if(!by.has(r.uid))by.set(r.uid,[]); by.get(r.uid).push(r)}
    const rows=[...by].map(([uid,L])=>{const h=L.filter(x=>x.t_state==='hit').length; return {uid,handle:(prof(uid)||{}).handle||'',closed:L.length,hits:h,hit:Math.round(h/L.length*100),cal:calib(L.map(x=>({conf:x.conf,hit:x.t_state==='hit'?1:0})),3).score}}).filter(r=>r.handle)
      .sort((a,b)=>b.hits-a.hits||(b.cal??-1)-(a.cal??-1)||a.closed-b.closed).map((r,i)=>({rank:i+1,...r}));
    const pub=r=>({rank:r.rank,handle:r.handle,closed:r.closed,hits:r.hits,hit:r.hit,cal:r.cal,mine:r.uid===me}), mine=rows.find(r=>r.uid===me);
    res.json({q:qq,cur,from,to,rows:rows.slice(0,50).map(pub),me:mine?pub(mine):null,
      // 21.12 (the corrected command, screen 5): one's own theses whose day came, newest first, and how many are still open
      my:posts("p.uid=:me and p.kind='thesis' and p.t_state in ('hit','miss','void')",{me},{limit:20,order:'p.due desc'}).map(p=>view(p,me)),open:one("select count(*) n from cm_posts where uid=? and kind='thesis' and status<>'gone' and t_state='open'",me).n,
      openList:posts("p.uid=:me and p.kind='thesis' and p.t_state='open'",{me},{limit:20,order:'p.due asc'}).map(p=>view(p,me)),
      // 22.12 (the visual spec, "רגע התוצאה של תזה"): the last thesis of the feed that ended, and "טעות החודש": what was learned from a
      // miss in the last 30 days, the newest, without its writer's name
      last:posts("p.kind='thesis' and p.room is null and p.status='live' and p.t_state in ('hit','miss')",{me},{limit:1,order:'p.due desc, p.at desc'}).map(p=>view(p,me))[0]||null,
      oops:(one("select p.learned t from cm_posts p join users u on u.id=p.uid where p.kind='thesis' and p.status='live' and p.room is null and p.t_state='miss' and p.learned is not null and p.learned_at>? and u.status<>'suspended' order by p.learned_at desc limit 1",ago(Date.now(),30*DAY))||{}).t||null})});
  // the morning card's community part: the day's theses on one's own securities and the mood on them. Counts only, of others
  app.get(R+'/morning',needUser,(req,res)=>{const me=req.user.id, S=mySyms(store,req.user,false,true), c=(sql,...a)=>one(sql,...a).n, day=n=>ilDay(new Date(Date.now()+n*DAY));
    // 22.12 (the visual spec, the morning card's chips): the theses, mine or on what I hold, whose day came since yesterday; and
    // the open questions shown to me (the two indices and my liquid securities) that end tomorrow
    const QS=[...new Set([...IDXQ,...mySyms(store,req.user,true).filter(s=>symOk(s)&&liquid(s))])].slice(0,20), qsoon=c(`select count(*) n from cm_q where state='open' and closes=? and sym in (${QS.map(()=>'?')})`,day(1),...QS);
    const closed=c(`select count(*) n from cm_posts where kind='thesis' and status='live' and room is null and t_state in ('hit','miss') and due>=? and due<=? and (uid=?${S.length?` or skey in (${S.map(()=>'?')})`:''})`,day(-1),day(0),me,...S);
    if(!S.length)return res.json({syms:0,theses:0,open:0,mood:[],closed,qsoon});
    const inS=`skey in (${S.map(()=>'?')})`, symOf=k=>(one('select sym from cm_posts where skey=? and sym is not null order by at desc limit 1',k)||{}).sym||k;
    res.json({syms:S.length,theses:c(`select count(*) n from cm_posts where kind='thesis' and status='live' and room is null and uid<>? and at>? and ${inS}`,me,ago(Date.now(),DAY),...S),
      open:c(`select count(*) n from cm_posts where kind='thesis' and status='live' and room is null and t_state='open' and ${inS}`,...S),
      mood:S.map(k=>({k,...moodOf(k)})).filter(x=>x.bull!=null).sort((a,b)=>b.n-a.n).slice(0,3).map(x=>({sym:symOf(x.k),name:(one("select name from cm_posts where skey=? and name is not null and name<>'' order by at desc limit 1",x.k)||{}).name||null,bull:x.bull,n:x.n})),closed,qsoon})});
  // the quiet settings: one switch each, quiet from the first moment (QUIET)
  app.get(R+'/prefs',needUser,(req,res)=>res.json({prefs:prefsOf(store,req.user.id),defaults:{...QUIET,...QUIET_N}}));
  app.put(R+'/prefs',needUser,(req,res)=>{const b=req.body||{}, cur=prefsOf(store,req.user.id); for(const k of Object.keys(QUIET))if(typeof b[k]==='boolean')cur[k]=b[k]; if(Number.isInteger(b.digestH)&&b.digestH>=5&&b.digestH<=22)cur.digestH=b.digestH;
    run('insert into cm_prefs(uid,data) values(?,?) on conflict(uid) do update set data=excluded.data',req.user.id,JSON.stringify(cur)); res.json({ok:true,prefs:cur})});

  // the questions: a yes-or-no question a week on each liquid security one holds or follows, and on the two main indices.
  // The line is the last close in the site's daily series, the answer the close of the question's day in the same series.
  // Points and calibration only: no money, nothing to bet
  const IDXQ=['IDX:SPX','IDX:TA125'], unitOf=sym=>sym.startsWith('IDX:')?'PTS':sym.startsWith('TLV:')?'ILA':'USD';
  const qView=(x,me)=>{const V=q('select side, conf from cm_votes where q=?',x.id), my=one('select side, conf, pts from cm_votes where q=? and uid=?',x.id,me), n=V.length;
    return {id:x.id,sym:x.sym,name:x.name,thr:x.thr,ccy:x.ccy,made:x.made,closes:x.closes,state:x.state,res:x.res,resDay:x.res_day,open:x.state==='open'&&ilDay(new Date())<x.closes,
      n,yes:n>=MIN_OPINIONS?Math.round(V.filter(v=>v.side==='yes').length/n*100):null,mine:my?{side:my.side,conf:my.conf,pts:my.pts}:null}};
  app.get(R+'/questions',needUser,(req,res)=>{const me=req.user.id, today=ilDay(new Date()), mine=mySyms(store,req.user,true).filter(s=>symOk(s)&&liquid(s)), want=[...new Set([...IDXQ,...mine])].slice(0,20), miss=[];
    for(const sym of req.user.test?[]:want){if(one("select 1 from cm_q where sym=? and state='open' and closes>?",sym,today))continue; const r=one('select d, c from cm_px where sym=?',sym), d=r?JSON.parse(r.d):[], c=r?JSON.parse(r.c):[];
      if(!c.length||Date.now()-Date.parse(d[d.length-1])>7*DAY){miss.push(sym); continue}
      run('insert or ignore into cm_q(id,sym,skey,name,thr,ccy,made,closes,at) values(?,?,?,?,?,?,?,?,?)','q'+randomBytes(9).toString('hex'),sym,symKey(sym),sym.startsWith('IDX:')?BENCH[sym.slice(4)].name:null,c[c.length-1],unitOf(sym),d[d.length-1],qClose(today),new Date().toISOString())}
    if(miss.length&&!pullOff())communityTask(store,{only:miss,bars:app.locals.cmBars||yahooBars,pause:0}).catch(e=>log('community questions series:',e&&e.message||e));   // the line comes with the series, on the next visit
    const L=q(`select * from cm_q where (state='open' and sym in (${want.map(()=>'?')})) or id in (select q from cm_votes where uid=? and at>?) order by closes, sym`,...want,me,ago(Date.now(),45*DAY));
    // 21.12 (the owner's fix list): by relevance, then time: open before decided, on what I hold before the watchlist before the
    // indices, then the nearest close first
    const held=new Set(mySyms(store,req.user,true,true)), rel=x=>(x.state==='open'?0:10)+(held.has(x.sym)?0:x.sym.startsWith('IDX:')?2:1);
    L.sort((a,b)=>rel(a)-rel(b)||(a.state==='open'?(a.closes<b.closes?-1:a.closes>b.closes?1:0):(a.closes<b.closes?1:a.closes>b.closes?-1:0))||(a.sym<b.sym?-1:1));
    const done=q("select v.side, v.conf, x.state from cm_votes v join cm_q x on x.id=v.q where v.uid=? and x.state in ('yes','no')",me);
    res.json({questions:L.map(x=>({...qView(x,me),held:held.has(x.sym)})),held:mine.length,waiting:miss.length,rep:{pts:one('select coalesce(sum(pts),0) n from cm_votes where uid=? and pts is not null',me).n,answered:done.length,cal:calib(done.map(v=>({conf:v.conf,hit:v.side===v.state?1:0})))}})});
  app.post(R+'/vote',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, x=one('select * from cm_q where id=?',String(b.q||'')), conf=0;   // the owner of 22.12: yes or no only
    if(!x)return bad(res,'השאלה לא נמצאה.',404,'not_found'); if(x.state!=='open'||ilDay(new Date())>=x.closes)return bad(res,'ההצבעה על השאלה הזאת נסגרה.',409,'closed');
    if(!['yes','no'].includes(b.side))return bad(res,'צריך לבחור כן או לא.');
    if(!run('insert or ignore into cm_votes(q,uid,side,conf,at) values(?,?,?,?,?)',x.id,me,b.side,conf,new Date().toISOString()).changes)return bad(res,'כבר הצבעת. הצבעה ננעלת ולא משתנה.',409,'locked');
    res.json({ok:true,question:qView(x,me)})});

  // ---- the daily guess (part of the questions): up to five a day, each on an index or a liquid security, up or down at the
  // close of its trading day against the price at the moment of guessing; locked with its time. The results come the next
  // morning, after the digest; the summary for everyone is anonymous and counted (from three guessers), each one's own
  // accuracy is only in their profile's record ----
  const gView=g=>({sym:g.sym,gday:g.gday,side:g.side,conf:g.conf,px:g.px,ccy:g.ccy,at:g.at,state:g.state,ret:g.ret});
  app.get(R+'/guesses',needUser,(req,res)=>{const me=req.user.id, now=new Date(), today=ilDay(now), mine=mySyms(store,req.user,true).filter(s=>symOk(s)&&liquid(s));
    const used=one('select count(*) n from cm_guess where uid=? and at>=?',me,new Date(Date.parse(today+'T00:00:00+02:00')).toISOString()).n;
    const cands=[...new Set([...GUESS_IDX,...mine])].slice(0,14).map(sym=>{const gday=guessDay(sym,now), my=one('select * from cm_guess where uid=? and sym=? and gday=?',me,sym,gday); return {sym,name:sym.startsWith('IDX:')?BENCH[sym.slice(4)].name:null,gday,mine:my?gView(my):null}});
    const last=q("select r.sym, r.gday, r.dret, count(g.id) n, sum(g.state='hit') hits from cm_gres r left join cm_guess g on g.sym=r.sym and g.gday=r.gday and g.state in ('hit','miss') where r.gday=(select max(gday) from cm_gres x where x.sym=r.sym) and r.gday>? group by r.sym, r.gday order by n desc limit 12",ilDay(new Date(+now-6*DAY)));
    res.json({left:Math.max(0,GUESS_MAX-used),max:GUESS_MAX,cands,results:last.map(r=>({sym:r.sym,name:r.sym.startsWith('IDX:')?BENCH[r.sym.slice(4)].name:null,gday:r.gday,dret:r.dret,n:r.n,right:r.n>=MIN_OPINIONS?Math.round(r.hits/r.n*100):null})),
      history:q("select * from cm_guess where uid=? and state<>'open' order by gday desc, at desc limit 20",me).map(gView),rec:guessRec(me)})});
  app.post(R+'/guess',needUser,needProfile,async(req,res)=>{const b=req.body||{}, me=req.user.id, sym=String(b.sym||''), conf=Number(b.conf), now=new Date();
    if(!symOk(sym)||!liquid(sym))return bad(res,'ניחוש יומי אפשר רק על מדד או נייר סחיר מאוד.'); if(!['up','down'].includes(b.side))return bad(res,'צריך לבחור: יעלה או יירד.');
    if(!(Number.isInteger(conf)&&conf>=50&&conf<=100))return bad(res,'צריך רמת ביטחון, בין 50% ל-100%.');
    const gday=guessDay(sym,now); if(one('select 1 from cm_guess where uid=? and sym=? and gday=?',me,sym,gday))return bad(res,'כבר ניחשת על הנייר הזה ליום הזה. ניחוש ננעל ולא משתנה.',409,'locked');
    if(one('select count(*) n from cm_guess where uid=? and at>=?',me,new Date(Date.parse(ilDay(now)+'T00:00:00+02:00')).toISOString()).n>=GUESS_MAX)return bad(res,`אפשר ${GUESS_MAX} ניחושים ביום. אפשר לנחש שוב מחר.`,429,'rate_limited');
    if(pullOff())return bad(res,'עדכון המחירים כבוי כרגע.',503,'upstream_error'); let p; try{p=await priceNow(store,sym,src())}catch(e){return bad(res,'אין כרגע מחיר לנייר הזה. אפשר לנסות שוב בעוד דקה.',502,'upstream_error')}
    const id='g'+randomBytes(9).toString('hex'); try{run('insert into cm_guess(id,uid,sym,gday,side,conf,px,prev,prev_day,ccy,at) values(?,?,?,?,?,?,?,?,?,?,?)',id,me,sym,gday,b.side,conf,p.px,p.prev,p.prevDay,sym.startsWith('IDX:')?'PTS':p.ccy,new Date().toISOString())}
    catch(e){return bad(res,'כבר ניחשת על הנייר הזה ליום הזה.',409,'locked')}
    if(!one('select 1 from cm_px where sym=?',sym)&&!pullOff())communityTask(store,{only:[sym],bars:app.locals.cmBars||yahooBars,pause:0}).catch(()=>{});
    res.json({ok:true,guess:gView(one('select * from cm_guess where id=?',id))})});

  // the rooms: open rooms by investing style, and private rooms by invitation (up to 30, with the invited). A room's theses are
  // locked and measured like any other and count in their writer's record; its writing is seen by its members only
  const roomOf=id=>one("select * from cm_rooms where id=? and status='live'",String(id||''));
  const roleIn=(room,uid)=>(one('select role from cm_members where room=? and uid=?',room,uid)||{}).role||null;
  const sizeOf=(room,all)=>one(`select count(*) n from cm_members where room=?${all?'':" and role<>'invited'"}`,room).n;
  // the weekly meeting's next date (Israel's clock; on its day until an hour after it starts). 30.12 (command 6): "active now" is only
  // people who are in the room's live meeting at this moment; the meeting's hour, or a post, marked a room with no one in it
  const nextMeet=(d,t,now=new Date())=>{const P=ilParts(now), [h,m]=t.split(':').map(Number); let a=(d-P.wd+7)%7; if(a===0&&P.h*60+P.min>=h*60+m+60)a=7; return {day:ilDay(new Date(+now+a*DAY))}};
  // ---- 22.12 (the owner's command, slides 8-12): the live voice room. The voice goes from browser to browser (WebRTC); the server
  // keeps, in memory, who is in the room and passes the short connection messages between them. Nothing said is kept anywhere: no
  // recording and no transcript. The meeting's own line (its manager, kind, topic and chart) is saved, so a deploy does not end it ----
  const LV=new Map(), LV_BOOT=Date.now(), lvRow=id=>one('select * from cm_live where room=?',id), hOf=uid=>(prof(uid)||{}).handle||'';
  const lvMem=id=>{let m=LV.get(id); if(!m){m={P:new Map(),qs:[],chat:[],cn:0,vote:null,old:new Set(),v:1,qn:0,idle:Date.now()}; LV.set(id,m)} return m};
  const lvBump=m=>{m.v++; for(const p of [...m.P.values()])if(p.wake)p.wake()};
  const lvEnd=id=>{run('delete from cm_live where room=?',id); const m=LV.get(id); LV.delete(id); if(m)for(const p of [...m.P.values()])if(p.wake)p.wake()};
  const lvOf=id=>{const L=lvRow(id); if(!L)return null; const was=LV.has(id), m=lvMem(id), t=Date.now(); if(!was)m.idle=Math.max(LV_BOOT,Date.parse(L.at)||0); let ch=false; for(const [u,p] of [...m.P])if(t-p.seen>LIVE_GONE){m.P.delete(u); ch=true}
    if(m.P.size)m.idle=t; else if(t-m.idle>LIVE_IDLE){lvEnd(id); return null} if(ch)lvBump(m); return {L,m}};
  const voiceOf=id=>{const x=lvOf(id); return x?{kind:x.L.kind,topic:x.L.topic,host:hOf(x.L.host),n:x.m.P.size,max:LIVE_MAX,at:x.L.at}:null};
  const rView=(r,me)=>{const [d,t]=r.slot.split('|'), nx=nextMeet(+d,t), voice=voiceOf(r.id); return {id:r.id,name:r.name,about:r.about,style:r.style,priv:!!r.priv,day:+d,time:t,next:nx.day,sys:r.owner==='sys',
    live:!!voice&&voice.n>0,role:roleIn(r.id,me),size:sizeOf(r.id),max:r.priv?ROOM_MAX:ROOM_OPEN_MAX,owner:(prof(r.owner)||{}).handle||'',kind:LIVE_KINDS.includes(r.kind)?r.kind:'talk',voice,going:(one("select note from cm_marks where uid=? and kind='rsvp' and target=?",me,r.id)||{}).note===nx.day}};
  app.get(R+'/rooms',needUser,(req,res)=>{const me=req.user.id, sel=role=>q(`select r.* from cm_rooms r join cm_members m on m.room=r.id where m.uid=? and m.role${role} and r.status='live' order by r.at`,me).map(r=>rView(r,me));
    res.json({fixed:SYS_ROOMS.map(x=>roomOf(x[0])).filter(Boolean).map(r=>rView(r,me)),mine:sel("<>'invited' and r.owner<>'sys'"),invites:sel("='invited'"),open:q("select * from cm_rooms where priv=0 and status='live' and owner<>'sys' and id not in (select room from cm_members where uid=?) order by at desc limit 50",me).map(r=>rView(r,me))})});
  app.get(R+'/room',needUser,(req,res)=>{const me=req.user.id, r=roomOf(req.query.id); if(!r||r.priv&&!roleIn(r.id,me))return bad(res,'החדר לא נמצא.',404,'not_found'); const v=rView(r,me), inn=!!v.role&&v.role!=='invited';
    res.json({room:v,members:inn?q("select f.handle from cm_members m join cm_profiles f on f.uid=m.uid where m.room=? and m.role<>'invited' order by m.at",r.id).map(x=>x.handle):[],posts:inn?posts('p.room=:room',{me,room:r.id},{limit:60}).map(p=>view(p,me)):[]})});
  app.post(R+'/room',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, day=Number(b.day), time=String(b.time||'');
    // 21.12 (the owner's fix list): an open room is one of the existing rooms, chosen by its name (its style and words come
    // with it); a free name is for a private room only
    const sys=b.priv?null:SYS_ROOMS.find(x=>x[1]===String(b.name||'').trim()); if(!b.priv&&!sys)return bad(res,'חדר פתוח נפתח לפי אחד החדרים הקיימים. שם חופשי אפשר לתת לחדר פרטי.',400,'not_a_room');
    const name=sys?sys[1]:clean(b.name,40).replace(/\n/g,' '), about=clean(b.about,200)||(sys?sys[2]:''); if(sys)b.style=sys[3];
    if(name.length<3)return bad(res,'לחדר צריך שם של 3 תווים לפחות.'); if(!(Number.isInteger(day)&&day>=0&&day<=6)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return bad(res,'לחדר צריך מפגש שבועי: יום ושעה.');
    if(!isMod(req.user)&&one('select count(*) n from cm_rooms where owner=? and at>?',me,ago(Date.now(),7*DAY)).n>=1)return bad(res,'אפשר לפתוח חדר אחד בשבוע.',429,'rate_limited');
    const id='r'+randomBytes(9).toString('hex'), now=new Date().toISOString(); run('insert into cm_rooms(id,owner,name,about,style,priv,slot,at,kind) values(?,?,?,?,?,?,?,?,?)',id,me,name,about,STYLES.includes(b.style)?b.style:'',b.priv?1:0,day+'|'+time,now,LIVE_KINDS.includes(b.kind)?b.kind:'talk');
    run("insert into cm_members(room,uid,role,at) values(?,?,'owner',?)",id,me,now); res.json({ok:true,room:rView(roomOf(id),me)})});
  // the room's weekly meeting: its owner changes it, in the room's management (the owner's fix list: the time is the manager's alone)
  app.post(R+'/room/slot',needUser,needProfile,(req,res)=>{const b=req.body||{}, r=roomOf(b.id), day=Number(b.day), time=String(b.time||''); if(!r||r.owner!==req.user.id)return bad(res,'רק מי שפתח את החדר משנה את המפגש.',403,'permission_denied');
    if(!(Number.isInteger(day)&&day>=0&&day<=6)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return bad(res,'לחדר צריך מפגש שבועי: יום ושעה.'); run('update cm_rooms set slot=? where id=?',day+'|'+time,r.id); res.json({ok:true,room:rView(roomOf(r.id),req.user.id)})});
  app.post(R+'/room/join',needUser,needProfile,(req,res)=>{const me=req.user.id, r=roomOf((req.body||{}).id), role=r&&roleIn(r.id,me); if(!r||r.priv&&role!=='invited')return bad(res,'החדר לא נמצא.',404,'not_found');
    if(role&&role!=='invited')return res.json({ok:true}); if(!role&&sizeOf(r.id,1)>=(r.priv?ROOM_MAX:ROOM_OPEN_MAX))return bad(res,'החדר מלא.',409,'full');
    run("insert into cm_members(room,uid,role,at) values(?,?,'member',?) on conflict(room,uid) do update set role='member', at=excluded.at",r.id,me,new Date().toISOString()); res.json({ok:true})});
  app.post(R+'/room/leave',needUser,(req,res)=>{const me=req.user.id, r=roomOf((req.body||{}).id); if(!r)return bad(res,'החדר לא נמצא.',404,'not_found'); if(r.owner===me)return bad(res,'מי שפתח את החדר סוגר אותו ולא עוזב.');
    run('delete from cm_members where room=? and uid=?',r.id,me); res.json({ok:true})});
  app.post(R+'/room/invite',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, r=roomOf(b.id), f=byHandle(b.h); if(!r||r.owner!==me)return bad(res,'רק מי שפתח את החדר מזמין אליו.',403,'permission_denied');
    if(!f||f.uid===me||blocked(me,f.uid))return bad(res,'אין משתמש כזה.',404,'not_found'); if(roleIn(r.id,f.uid))return bad(res,'כבר הוזמן או חבר בחדר.',409,'exists');
    if(sizeOf(r.id,1)>=(r.priv?ROOM_MAX:ROOM_OPEN_MAX))return bad(res,'החדר מלא.',409,'full');
    run("insert into cm_members(room,uid,role,at) values(?,?,'invited',?)",r.id,f.uid,new Date().toISOString()); note(store,f.uid,'invite',me,r.id); res.json({ok:true})});
  app.delete(R+'/room',needUser,(req,res)=>{const me=req.user.id, r=roomOf(req.query.id); if(!r||r.owner!==me&&!isMod(req.user))return bad(res,'החדר לא נמצא.',404,'not_found');
    run("update cm_rooms set status='gone' where id=?",r.id); run('delete from cm_members where room=?',r.id); lvEnd(r.id); res.json({ok:true})});
  // the live room's routes. A meeting is opened by the room's manager (in one of the site's fixed rooms, which have none: by the
  // member who opens it, who manages that meeting); only members of the room come in; a person is named by their nickname alone
  const lvView=(x,me)=>{const {L,m}=x, p=m.P.get(me), out=u=>u!==me&&blocked(me,u); return {room:L.room,kind:L.kind,topic:L.topic,sym:L.sym,name:L.name,rng:L.rng||'3m',at:L.at,v:m.v,max:LIVE_MAX,host:hOf(L.host),
    me:p?{h:p.h,sid:p.sid,host:L.host===me}:null,people:[...m.P].map(([u,q])=>({h:q.h,k:q.k,muted:q.muted,hand:q.hand,host:u===L.host,...(out(u)?{blocked:true}:{})})),qs:m.qs.filter(q=>!out(q.u)).map(q=>({id:q.id,by:q.by,text:q.text,mine:q.u===me})),
    chat:m.chat.filter(c=>!out(c.u)).slice(-50).map(c=>({id:c.id,by:c.by,text:c.text,at:c.at,mine:c.u===me})),
    vote:m.vote?{q:m.vote.q,yes:m.vote.yes.size,no:m.vote.no.size,mine:m.vote.yes.has(me)?'yes':m.vote.no.has(me)?'no':null,left:Math.max(0,m.vote.end-Date.now())}:null}};
  const lvIn=(req,res,open)=>{const b=req.method==='GET'?req.query:req.body||{}, me=req.user.id, r=roomOf(b.id), role=r&&roleIn(r.id,me); if(!r||!role||role==='invited'){bad(res,'החדר לא נמצא.',404,'not_found'); return null}
    const x=lvOf(r.id); if(!x&&!open){bad(res,'המפגש החי הסתיים.',410,'ended'); return null} return {r,x,b,me,boss:!!x&&(x.L.host===me||isMod(req.user))}};
  // the caller's own place in the meeting: lost when they came in again from another tab or device, or after 45 silent seconds
  const lvMine=(c,req,res)=>{const m=c.x.m, sid=String(c.b.sid||''), p=m.P.get(c.me); if(req.cm.held&&p){m.P.delete(c.me); lvBump(m)}
    if(!p||p.sid!==sid||req.cm.held){bad(res,'יצאת מהחדר החי.',410,m.old.has(sid)?'replaced':'gone'); return null} p.seen=Date.now(); return p};
  const lvLine=s=>clean(s,80).replace(/\n/g,' ');
  app.post(R+'/live/start',needUser,needProfile,(req,res)=>{const c=lvIn(req,res,true); if(!c)return; const {r,b,me}=c; if(c.x)return bad(res,'כבר יש מפגש חי בחדר הזה.',409,'exists');
    if(r.owner!=='sys'&&r.owner!==me&&!isMod(req.user))return bad(res,'רק מנהל החדר פותח בו מפגש חי.',403,'permission_denied'); if(req.cm.held)return bad(res,'מה שכתבת ממתין לבדיקת מנהל. עד אז אי אפשר לפתוח מפגש חי.',403,'held');
    const sym=b.sym&&symOk(String(b.sym))?String(b.sym):null;
    run('insert into cm_live(room,host,kind,topic,sym,name,rng,at) values(?,?,?,?,?,?,?,?)',r.id,me,LIVE_KINDS.includes(b.kind)?b.kind:LIVE_KINDS.includes(r.kind)?r.kind:'talk',lvLine(b.topic)||r.name,sym,sym?clean(b.name,60):null,'3m',new Date().toISOString()); res.json({ok:true})});
  app.post(R+'/live/join',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const {x,b,me}=c, m=x.m, old=m.P.get(me), sid=String(b.sid||''); if(req.cm.held)return bad(res,'מה שכתבת ממתין לבדיקת מנהל. עד אז אין כניסה לחדר חי.',403,'held');
    if(!old&&m.P.size>=LIVE_MAX)return bad(res,`החדר החי מלא: עד ${LIVE_MAX} משתתפים.`,409,'full'); const same=old&&old.sid===sid; if(old&&!same)m.old.add(old.sid);
    const p={h:req.cm.handle,k:String(b.k||'').slice(0,12),sid:same?sid:randomBytes(8).toString('hex'),muted:true,hand:false,seen:Date.now(),box:same?old.box:[],wake:null}; m.P.set(me,p); m.idle=Date.now(); if(old&&old.wake)old.wake(); lvBump(m); res.json({live:lvView(x,me)})});
  // the one waiting request of each person in the room: answered at once when something changed or a message waits, else after 20 seconds
  app.get(R+'/live/poll',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const p=lvMine(c,req,res); if(!p)return; const {x,me}=c, S=app.locals.streams, id=x.L.room; if(p.wake)p.wake(); let done=false, t=null;
    const stop=()=>{done=true; clearTimeout(t); if(p.wake===send)p.wake=null; if(S)S.delete(res)};
    const send=()=>{if(done)return; stop(); const y=lvOf(id); if(!y||y.m.P.get(me)!==p)return bad(res,'המפגש החי הסתיים.',410,!y?'ended':y.m.old.has(p.sid)?'replaced':'gone'); p.seen=Date.now(); res.json({live:lvView(y,me),sig:p.box.splice(0)})};
    if(p.box.length||x.m.v!==+req.query.v)return send(); p.wake=send; t=setTimeout(send,app.locals.lvWait||LIVE_WAIT); if(S)S.add(res); res.on('close',()=>{if(!done)stop()})});
  app.post(R+'/live/set',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const p=lvMine(c,req,res); if(!p)return; const b=c.b; if(typeof b.muted==='boolean')p.muted=b.muted; if(typeof b.hand==='boolean')p.hand=b.hand; lvBump(c.x.m); res.json({ok:true})});
  // a connection message goes to one person in the room, as it is; never between two who blocked each other
  app.post(R+'/live/signal',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const p=lvMine(c,req,res); if(!p)return; const D=Array.isArray(c.b.data)?c.b.data.slice(0,40):[], to=[...c.x.m.P].find(([,q])=>q.h===c.b.to);
    if(!to||to[0]===c.me||blocked(c.me,to[0])||JSON.stringify(D).length>120000||to[1].box.length>400)return res.json({ok:false}); for(const d of D)to[1].box.push({from:p.h,d}); if(to[1].wake)to[1].wake(); res.json({ok:true})});
  // the manager changes what the room shows while it runs: its kind, its topic, the shared chart's security and range
  app.post(R+'/live/view',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const {x,b}=c, L=x.L; if(!c.boss)return bad(res,'רק מנהל החדר משנה את התצוגה.',403,'permission_denied');
    const sym=b.sym===undefined?L.sym:b.sym&&symOk(String(b.sym))?String(b.sym):null;
    run('update cm_live set kind=?, topic=?, sym=?, name=?, rng=? where room=?',LIVE_KINDS.includes(b.kind)?b.kind:L.kind,b.topic===undefined?L.topic:lvLine(b.topic)||L.topic,sym,b.sym===undefined?L.name:sym?clean(b.name,60):null,LIVE_RNG.includes(b.rng)?b.rng:L.rng,L.room); lvBump(x.m); res.json({ok:true})});
  // a study room's questions: typed, short, shown to the room until answered; gone with the meeting (nothing spoken is written)
  app.post(R+'/live/ask',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const p=lvMine(c,req,res); if(!p)return; const m=c.x.m, text=clean(c.b.text,200).replace(/\n/g,' '); if(text.length<3)return bad(res,'השאלה קצרה מדי.');
    if(m.qs.filter(q=>q.u===c.me).length>=3||m.qs.length>=30)return bad(res,'יש כבר שאלות שמחכות לתשובה. אפשר לשאול שוב אחרי שייענו.',429,'rate_limited'); m.qs.push({id:++m.qn,u:c.me,by:p.h,text}); lvBump(m); res.json({ok:true})});
  app.post(R+'/live/answered',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const m=c.x.m, n=m.qs.length; m.qs=m.qs.filter(q=>q.id!==+c.b.q||!(c.boss||q.u===c.me)); if(m.qs.length<n)lvBump(m); res.json({ok:true})});
  // 22.12 ("תוסיף את הצ׳אט וההצבעה מהשקופיות"): the room's chat and a short yes/no vote. Both live in memory only and go with the
  // meeting (a deploy empties them too): nothing written in a live room is kept. Two who blocked each other do not see each other's lines
  app.post(R+'/live/chat',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const p=lvMine(c,req,res); if(!p)return; const m=c.x.m, text=clean(c.b.text,300).replace(/\n/g,' '), t=Date.now(); if(!text)return bad(res,'ההודעה ריקה.');
    if(t-(p.ct||0)<700)return bad(res,'לאט יותר: הודעה אחת בכל פעם.',429,'rate_limited'); p.ct=t; m.chat.push({id:++m.cn,u:c.me,by:p.h,text,at:new Date(t).toISOString()}); if(m.chat.length>100)m.chat.shift(); lvBump(m); res.json({ok:true})});
  app.post(R+'/live/vote',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const m=c.x.m; if(!c.boss)return bad(res,'רק מנהל החדר פותח וסוגר הצבעה.',403,'permission_denied');
    if(c.b.close){if(m.vote)m.vote.end=Math.min(m.vote.end,Date.now())} else{const q=lvLine(c.b.q).slice(0,120); if(q.length<3)return bad(res,'השאלה קצרה מדי.'); m.vote={q,yes:new Set(),no:new Set(),end:Date.now()+LIVE_VOTE}} lvBump(m); res.json({ok:true})});
  app.post(R+'/live/ballot',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; const p=lvMine(c,req,res); if(!p)return; const V=c.x.m.vote, a=c.b.a; if(!V||Date.now()>=V.end)return bad(res,'ההצבעה נסגרה.',409,'closed');
    if(a!=='yes'&&a!=='no')return bad(res,'בוחרים כן או לא.'); V.yes.delete(c.me); V.no.delete(c.me); V[a].add(c.me); lvBump(c.x.m); res.json({ok:true})});
  app.post(R+'/live/leave',needUser,(req,res)=>{const b=req.body||{}, x=lvOf(String(b.id||'')), p=x&&x.m.P.get(req.user.id); if(p&&p.sid===String(b.sid||'')){x.m.P.delete(req.user.id); if(p.wake)p.wake(); if(x.m.P.size)lvBump(x.m); else lvEnd(x.L.room)} res.json({ok:true})});
  app.post(R+'/live/end',needUser,needProfile,(req,res)=>{const c=lvIn(req,res); if(!c)return; if(!c.boss&&c.r.owner!==c.me)return bad(res,'רק מנהל החדר מסיים את המפגש לכולם.',403,'permission_denied'); lvEnd(c.r.id); res.json({ok:true})});

  // personal messages: only between two who follow each other. A block ends the conversation and both follows at once; each
  // message can be reported from the conversation itself. Someone whose writing waits for a moderator sends none
  const pairOf=(a,b)=>[a,b].sort().join('|');
  app.get(R+'/dms',needUser,(req,res)=>{const me=req.user.id, L=q("select pair, max(id) id from cm_dm where (frm=? or too=?) and status='live' group by pair order by id desc limit 50",me,me);
    res.json({mutual:q("select f.target uid from cm_marks f where f.uid=? and f.kind='follow' and exists(select 1 from cm_marks g where g.uid=f.target and g.kind='follow' and g.target=?)",me,me).map(r=>prof(r.uid)).filter(Boolean).map(f=>f.handle),
      pending:q("select f.uid from cm_marks f where f.kind='follow' and f.target=? and not exists(select 1 from cm_marks g where g.uid=? and g.kind='follow' and g.target=f.uid) order by f.at desc limit 50",me,me).filter(r=>!blocked(me,r.uid)).map(r=>prof(r.uid)).filter(Boolean).map(f=>f.handle),
      convs:L.map(r=>{const m=one('select * from cm_dm where id=?',r.id), other=m.frm===me?m.too:m.frm, u=person(other,me); return u&&{handle:u.handle,last:m.text.slice(0,80),at:m.at,mine:m.frm===me,mutual:u.mutual,blocked:u.blocked,
        unread:one("select count(*) n from cm_dm where pair=? and too=? and seen=0 and status='live'",r.pair,me).n}}).filter(Boolean)})});
  app.get(R+'/dm',needUser,(req,res)=>{const me=req.user.id, f=byHandle(req.query.h); if(!f||f.uid===me)return bad(res,'אין משתמש כזה.',404,'not_found'); const pair=pairOf(me,f.uid), u=person(f.uid,me);
    run('update cm_dm set seen=1 where pair=? and too=?',pair,me);
    res.json({user:u,open:u.mutual&&!blocked(me,f.uid),messages:q("select id, frm, text, at from cm_dm where pair=? and status='live' order by id desc limit 200",pair).reverse().map(m=>({id:'m'+m.id,text:m.text,at:m.at,mine:m.frm===me}))})});
  app.post(R+'/dm',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, f=byHandle(b.h), text=clean(b.text,1000); if(!f||f.uid===me)return bad(res,'אין משתמש כזה.',404,'not_found');
    if(blocked(me,f.uid)||!(marked(me,'follow',f.uid)&&marked(f.uid,'follow',me)))return bad(res,'הודעה אישית נפתחת רק כששניכם עוקבים זה אחרי זה.',403,'not_mutual');
    if(req.cm.held)return bad(res,'בזמן שמה שכתבת ממתין לאישור של מנהל, אי אפשר לשלוח הודעות אישיות.',403,'held');
    if(!text)return bad(res,'ההודעה ריקה.'); if(overLimit(req,'cm_dm',30,200,'frm'))return bad(res,'הגעת למספר ההודעות המותר ביממה.',429,'rate_limited');
    const r=run('insert into cm_dm(pair,frm,too,text,at) values(?,?,?,?,?)',pairOf(me,f.uid),me,f.uid,text,new Date().toISOString());
    if(!one("select 1 from cm_notes where uid=? and kind='dm' and frm=? and seen=0",f.uid,me))note(store,f.uid,'dm',me,null); res.json({ok:true,id:'m'+r.lastInsertRowid})});
  app.post(R+'/block',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, f=byHandle(b.h), on=b.on!==false; if(!f||f.uid===me)return bad(res,'אין משתמש כזה.',404,'not_found');
    if(on){run("insert or ignore into cm_marks(uid,kind,target,at) values(?,'block',?,?)",me,f.uid,new Date().toISOString()); run("delete from cm_marks where kind='follow' and ((uid=? and target=?) or (uid=? and target=?))",me,f.uid,f.uid,me)}
    else run("delete from cm_marks where uid=? and kind='block' and target=?",me,f.uid); for(const m of LV.values())if(m.P.has(me)&&m.P.has(f.uid))lvBump(m);   // a live room both are in hears of it at once
    res.json({ok:true,on})});

  // 21.12 (the corrected command, screen 6): mentor and mentee. Who has "משקיע מוכח" may offer a monthly accompaniment; anyone may
  // ask one. Asking follows the mentor and tells them, with the asker's portfolio DNA (the anonymous clinic: no securities, no
  // amounts); a personal conversation opens as always, once both follow each other
  app.get(R+'/mentors',needUser,(req,res)=>{const me=req.user.id; res.json({mentors:q("select uid from cm_profiles where mentor='offer' and held=0 and uid<>?",me).filter(r=>!blocked(me,r.uid)&&recOf(r.uid).proven).slice(0,20).map(r=>person(r.uid,me))})});
  app.post(R+'/mentor',needUser,needProfile,(req,res)=>{const me=req.user.id, f=byHandle((req.body||{}).h);
    if(!f||f.uid===me||blocked(me,f.uid)||f.mentor!=='offer'||!recOf(f.uid).proven)return bad(res,'המשתמש הזה לא מציע ליווי כרגע.',404,'not_found');
    if(one("select 1 from cm_notes where uid=? and kind='mentor' and frm=? and at>?",f.uid,me,ago(Date.now(),30*DAY)))return bad(res,'כבר ביקשת ליווי ממנו החודש.',409,'exists');
    if(one("select count(*) n from cm_notes where kind='mentor' and frm=? and at>?",me,ago(Date.now(),7*DAY)).n>=3)return bad(res,'אפשר לבקש ליווי משלושה מנטורים בשבוע.',429,'rate_limited');
    run("insert or ignore into cm_marks(uid,kind,target,at) values(?,'follow',?,?)",me,f.uid,new Date().toISOString()); note(store,f.uid,'mentor',me,null); res.json({ok:true})});

  // ---- the anonymous portfolio clinic (the owner of 21.12, the command's "מרפאת תיקים אנונימית בלי סכומים") ----
  // A question about one's portfolio with no name: the text, the DNA in words and, if the asker chose, the split by their own
  // groups in whole percents (the page sends it; no amounts, no securities). Investors with the proven tag answer, by name.
  // The asker is never named to anyone (not even in the answers' notice); reports and the managers' review as for comments
  const mixOf=m=>{if(!Array.isArray(m))return null; const L=m.slice(0,8).map(x=>Array.isArray(x)?[clean(x[0],30).replace(/\n/g,' '),Math.round(+x[1])]:null).filter(x=>x&&x[0]&&x[1]>=1&&x[1]<=100);
    return L.length&&L.reduce((t,x)=>t+x[1],0)<=102?L:null};
  const caseView=(c,me)=>{const A=q("select * from cm_clinic where cid=? and (status='live' or (status='wait' and uid=?)) order by at",c.id,me).filter(a=>!blocked(me,a.uid));
    let mix=null; try{mix=c.mix?JSON.parse(c.mix):null}catch(e){}
    return {id:c.id,text:c.text,dna:c.dna,mix,at:c.at,status:c.status,mine:c.uid===me,answers:A.map(a=>({id:a.id,text:a.text,at:a.at,status:a.status,by:person(a.uid,me)})),answered:A.some(a=>a.uid===me)}};
  app.get(R+'/clinic',needUser,(req,res)=>{const me=req.user.id, L=q("select * from cm_clinic where cid is null and (status='live' or (status='wait' and uid=?)) order by at desc limit 30",me);
    res.json({cases:L.map(c=>caseView(c,me)),canAnswer:!!prof(me)&&recOf(me).proven,dna:prof(me)?dnaOf(me):null})});
  app.post(R+'/clinic',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, t=clean(b.text,600);
    if(t.length<10)return bad(res,'כדאי לכתוב שאלה של משפט אחד לפחות.'); if(/\d[\d,.]{3,}\s*(₪|ש"ח|ש״ח|שקל|\$|דולר)|(₪|\$)\s*\d/.test(t))return bad(res,'המרפאה בלי סכומים: אפשר לכתוב באחוזים.',400,'amount');
    if(one("select count(*) n from cm_clinic where uid=? and cid is null and at>?",me,ago(Date.now(),7*DAY)).n>=1)return bad(res,'אפשר לשאול במרפאה פעם בשבוע.',429,'rate_limited');
    const id='k'+randomBytes(9).toString('hex'), mix=b.mix?mixOf(b.mix):null; run('insert into cm_clinic(id,cid,uid,text,dna,mix,at,status) values(?,null,?,?,?,?,?,?)',id,me,t,b.dna===true?dnaOf(me):null,mix?JSON.stringify(mix):null,new Date().toISOString(),req.cm.held?'wait':'live');
    res.json({case:caseView(one('select * from cm_clinic where id=?',id),me)})});
  app.post(R+'/clinic/answer',needUser,needProfile,(req,res)=>{const b=req.body||{}, me=req.user.id, c=one("select * from cm_clinic where id=? and cid is null and status='live'",String(b.id||'')), t=clean(b.text,1000);
    if(!c)return bad(res,'השאלה כבר לא במרפאה.',404,'not_found'); if(c.uid===me)return bad(res,'זו השאלה שלך.');   // 28.12 (the security pass): a block between the two used to answer 404 here, so blocking the members one by one named the asker; now the answer is taken and the two simply do not see each other (caseView), with no notice
    if(!recOf(me).proven)return bad(res,'במרפאה עונים משקיעים עם התג ״משקיע מוכח״.',403,'not_proven'); if(t.length<10)return bad(res,'התשובה קצרה מדי.');
    if(one('select 1 from cm_clinic where cid=? and uid=?',c.id,me))return bad(res,'כבר ענית על השאלה הזו.',409,'exists');
    if(one("select count(*) n from cm_clinic where uid=? and cid is not null and at>?",me,ago(Date.now(),DAY)).n>=10)return bad(res,'אפשר לענות על עשר שאלות ביום.',429,'rate_limited');
    const id='ka'+randomBytes(9).toString('hex'), st=req.cm.held?'wait':'live'; run('insert into cm_clinic(id,cid,uid,text,at,status) values(?,?,?,?,?,?)',id,c.id,me,t,new Date().toISOString(),st);
    if(st==='live'&&!blocked(me,c.uid))note(store,c.uid,'clinic',me,c.id); res.json({case:caseView(c,me)})});
  app.delete(R+'/clinic',needUser,(req,res)=>{const c=one("select * from cm_clinic where id=? and status<>'gone'",String(req.query.id||'')); if(!c||c.uid!==req.user.id)return bad(res,'לא נמצא.',404,'not_found');
    run("update cm_clinic set status='gone' where id=? or cid=?",c.id,c.id); res.json({ok:true})});
  app.get(R+'/notes',needUser,(req,res)=>{const nw=new Date().toISOString(), L=q('select * from cm_notes where uid=? and at<=? order by at desc, id desc limit 50',req.user.id,nw); run('update cm_notes set seen=1 where uid=? and at<=?',req.user.id,nw);
    res.json({notes:L.map(n=>{const x=n.post&&n.post[0]==='q'?one('select sym, name, state from cm_q where id=?',n.post):null, p=!x&&n.post&&n.post[0]==='p'&&one('select title, sym, t_state, t_ex, learned from cm_posts where id=?',n.post), r=n.post&&n.post[0]==='r'&&one('select name from cm_rooms where id=?',n.post);
      return {kind:n.kind,at:n.at,fresh:!n.seen,n:n.n,m:n.m,...(n.kind==='mentor'?{dna:(prof(n.frm)||{}).dna?dnaOf(n.frm):null}:{}),from:n.frm?(prof(n.frm)||{}).handle||'':null,post:n.post,title:p?p.title:r?r.name:x?x.name:null,sym:p?p.sym:x?x.sym:null,state:p?p.t_state:x?x.state:null,ex:p&&p.t_ex,learned:p?!!p.learned:null}})})});
}
