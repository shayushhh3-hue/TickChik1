// 27.12 (Ori's command "מרכז ניהול חדש לתיק צ׳יק", the owner: "תבצע את הפקודה"): the board of the management centre.
// What Ori and Shay write by hand lives in one table: a command for Claude, a matter for Shay alone, a matter for
// discussion. Each has a day (and an hour, when one was given), one of six stages that a person marks with one press, and
// a log of who marked what and when. A matter that was settled is closed with its decision and stays ("החלטות שנסגרו").
// The centre cannot know that a command was mailed or handed to Claude outside it: every stage is a person's mark.
// The two summaries are read from the same rows at the moment they are asked for, between two fixed hours of Israel's
// clock (every day at 20:00, every Friday at 12:00), so nothing has to run on the clock and nothing is stored twice.
import {audit} from './core.js';
import {ilParts} from '../../shared/market.js';
import {ready as agentsReady} from '../agents.js';

export const STAGES=['טיוטה','מחכה לאישור אורי','אושרה','אצל קלוד','בוצעה','נבדקה במערכת החיה'];
export const DEST_HE={claude:'לקלוד',shay:'רק לשי',discuss:'לדיון'};
const DONE=4, LIVE=5, DAY=/^\d{4}-\d\d-\d\d$/, S=(v,n)=>String(v==null?'':v).trim().slice(0,n), who=u=>u.name||u.email||'מנהל';
const READY=new WeakSet();
function ready(store){if(READY.has(store))return;
  store.db.exec(`create table if not exists mc_items(id integer primary key autoincrement, at text not null, by text, title text not null, body text, dest text not null,
    day text not null, hour integer, stage integer not null default 0, log text not null default '[]', decision text, closed_at text, closed_by text)`); READY.add(store)}
const get=(store,id)=>{ready(store); const r=store.db.prepare('select * from mc_items where id=?').get(+id); if(!r)throw new Error('no_item'); return r};
const out=r=>({...r,log:JSON.parse(r.log||'[]')});
const J=(store,k)=>{try{return JSON.parse(store.getMeta(k)||'{}')||{}}catch(e){return {}}};
// how many commands a day may carry before the board warns. shortcut: 3 until a manager sets another number in the queue's screen
export const loadLimit=store=>{const n=+store.getMeta('mcLoad'); return n>=1?n:3};

// shortcut: every row goes to the page (the newest 600) and the page picks the week; page it by dates when the table passes a few hundred rows
export function boardView(store,{now=new Date()}={}){ready(store); const limit=loadLimit(store), load={};
  const items=store.db.prepare('select * from mc_items order by day desc, hour is null, hour, id limit 600').all().map(out);
  for(const i of items)if(i.dest!=='discuss'&&!i.closed_at)load[i.day]=(load[i.day]||0)+1;
  return {items,limit,load,over:Object.keys(load).filter(d=>load[d]>limit).sort(),stages:STAGES,destHe:DEST_HE,today:ilParts(now).iso,at:now.toISOString()}}

export function boardSave(store,user,b={},ip=''){ready(store);
  const title=S(b.title,200), body=S(b.body,6000), dest=String(b.dest||''), day=String(b.day||''), hour=b.hour===''||b.hour==null?null:Math.round(+b.hour);
  if(title.length<2)throw new Error('title'); if(!DEST_HE[dest])throw new Error('bad_value'); if(!DAY.test(day)||isNaN(Date.parse(day)))throw new Error('bad_day');
  if(hour!=null&&!(hour>=0&&hour<=23))throw new Error('bad_value');
  let id=+b.id||0;
  if(id){if(get(store,id).closed_at)throw new Error('closed'); store.db.prepare('update mc_items set title=?, body=?, dest=?, day=?, hour=? where id=?').run(title,body,dest,day,hour,id)}
  else id=Number(store.db.prepare('insert into mc_items(at,by,title,body,dest,day,hour) values(?,?,?,?,?,?,?)').run(new Date().toISOString(),who(user),title,body,dest,day,hour).lastInsertRowid);
  audit(store,{user,action:b.id?'board.edit':'board.add',target:'board:'+id,detail:{title,dest,day,hour},ip}); return {item:out(get(store,id))}}

// one press moves a command to any stage; the last one only from "בוצעה", and with a word on what was checked on the live site
export function boardStage(store,user,id,stage,note='',ip=''){const o=get(store,id), n=Math.round(+stage), w=S(note,300); if(o.closed_at)throw new Error('closed');
  if(!(n>=0&&n<STAGES.length)||n===o.stage)throw new Error('bad_value'); if(n===LIVE&&(o.stage!==DONE||w.length<3))throw new Error('verify');
  const log=[...JSON.parse(o.log||'[]'),{stage:n,by:who(user),at:new Date().toISOString(),...(w?{note:w}:{})}];
  store.db.prepare('update mc_items set stage=?, log=? where id=?').run(n,JSON.stringify(log),o.id);
  audit(store,{user,action:'board.stage',target:'board:'+o.id,detail:{title:o.title,from:STAGES[o.stage],to:STAGES[n],note:w},ip}); return {item:out(get(store,o.id))}}

export function boardClose(store,user,id,decision,ip=''){const o=get(store,id), d=S(decision,2000); if(o.closed_at)throw new Error('closed'); if(d.length<3)throw new Error('why');
  store.db.prepare('update mc_items set decision=?, closed_at=?, closed_by=? where id=?').run(d,new Date().toISOString(),who(user),o.id);
  audit(store,{user,action:'board.close',target:'board:'+o.id,detail:{title:o.title,decision:d.slice(0,300)},ip}); return {item:out(get(store,o.id))}}

// only a draft is deleted; a command that moved on is closed with a decision, so its history stays
export function boardDelete(store,user,id,ip=''){const o=get(store,id); if(o.stage!==0||o.closed_at)throw new Error('not_draft');
  store.db.prepare('delete from mc_items where id=?').run(o.id); audit(store,{user,action:'board.delete',target:'board:'+o.id,detail:{title:o.title},ip}); return {id:o.id}}

export function boardLimit(store,user,n,ip=''){const v=Math.round(+n); if(!(v>=1&&v<=50))throw new Error('bad_value'); const before=loadLimit(store);
  store.setMeta('mcLoad',String(v)); audit(store,{user,action:'settings.boardLoad',target:'board',detail:{before,after:v},ip}); return {limit:v}}

// ---- the summaries ----
// an hour of Israel's clock on a day of Israel's calendar, as a moment (Israel is two hours or three ahead of UTC)
const ilAt=(iso,h)=>{for(const off of [2,3]){const t=new Date(Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10),h-off)), p=ilParts(t); if(p.iso===iso&&p.h===h)return t}
  return new Date(Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10),h-2))};
// the last time Israel's clock showed that hour (on that weekday, when one is given), at or before now
export function lastCut(now,h,wd=null){for(let i=0;i<9;i++){const t=ilAt(ilParts(new Date(now-i*864e5)).iso,h); if(t<=now&&(wd==null||ilParts(t).wd===wd))return t} return new Date(now)}
const ASK_HE={done:'אושר ובוצע',failed:'אושר, והביצוע נכשל',rejected:'נדחה',lapsed:'יצא מהתור'};
export function summaryView(store,user,{kind='day',day='',now=new Date()}={}){ready(store); agentsReady(store);
  const week=kind==='week', to=week?lastCut(now,12,5):DAY.test(day)&&ilAt(day,20)<=now?ilAt(day,20):lastCut(now,20), from=week?lastCut(new Date(to-1),12,5):lastCut(new Date(to-1),20);
  const a=from.toISOString(), b=to.toISOString(), In=t=>!!t&&t>a&&t<=b, db=store.db, p2=n=>String(n).padStart(2,'0');
  const dm=t=>{const p=ilParts(new Date(t)); return `${p.d}.${p.m}`}, hm=t=>{const p=ilParts(new Date(t)); return `${p.d}.${p.m} ${p2(p.h)}:${p2(p.min)}`};
  const items=db.prepare('select * from mc_items').all().map(out), marks=items.flatMap(i=>i.log.filter(l=>In(l.at)).map(l=>({...l,title:i.title,dest:i.dest}))).sort((x,y)=>x.at<y.at?-1:1);
  const mark=n=>marks.filter(l=>l.stage===n).map(l=>`${l.title} (${DEST_HE[l.dest]}) · ${l.by}, ${hm(l.at)}${l.note?' · '+l.note:''}`);
  const asks=db.prepare('select what,status,by,decided_at,result from agent_asks where decided_at>? and decided_at<=? order by decided_at').all(a,b);
  const inc=db.prepare('select name,opened_at,closed_at from incidents where (opened_at>? and opened_at<=?) or (closed_at>? and closed_at<=?) order by opened_at').all(a,b,a,b);
  const parts=[
    {h:'נשלח לשי (סומן "אושרה")',lines:mark(2)},{h:'ניתן לקלוד (סומן "אצל קלוד")',lines:mark(3)},{h:'בוצע',lines:mark(DONE)},{h:'נבדק במערכת החיה',lines:mark(LIVE)},
    {h:'נכנס לתור',lines:items.filter(i=>In(i.at)).map(i=>`${i.title} (${DEST_HE[i.dest]}) · ${i.by}, ${hm(i.at)}`)},{h:'מחכה לאישור אורי',lines:mark(1)},
    {h:'החלטות שנסגרו',lines:items.filter(i=>In(i.closed_at)).map(i=>`${i.title}: ${i.decision} · ${i.closed_by}, ${hm(i.closed_at)}`)},
    {h:'אישורים ודחיות ב"מחכים לאישור"',lines:asks.map(q=>`${q.what}: ${ASK_HE[q.status]||q.status}${q.status==='rejected'&&q.result?' ('+q.result+')':''} · ${q.by||''}, ${hm(q.decided_at)}`)},
    {h:'תקלות',lines:[...inc.map(i=>`${i.name}: ${In(i.opened_at)?'נפתחה '+hm(i.opened_at):''}${In(i.opened_at)&&In(i.closed_at)?', ':''}${In(i.closed_at)?'נסגרה '+hm(i.closed_at):''}`),
      `פתוחות עכשיו: ${db.prepare("select count(*) n from incidents where status!='closed'").get().n}`]}];
  const title=week?`סיכום שבועי · תיק צ׳יק · ${dm(a)} עד ${dm(b)}`:`סיכום יומי · תיק צ׳יק · ${dm(b)}`, range=`מ-${hm(a)} עד ${hm(b)}`;
  const foot='המרכז לא מחובר למייל של תיק צ׳יק: מופיע כאן רק מה שסומן במרכז הניהול עצמו.';
  const text=[title,range,'',...parts.flatMap(s=>[s.h+':',...(s.lines.length?s.lines.map(l=>'- '+l):['- אין']),'']),foot].join('\n');
  return {kind:week?'week':'day',from:a,to:b,day:ilParts(to).iso,title,range,parts,foot,text,empty:!parts.slice(0,8).some(s=>s.lines.length)}}

// "מסך הסיכום השבועי הגיע": from Friday 12:00 until this person opened the tab
export function weeklyBadge(store,user,{now=new Date()}={}){const at=lastCut(now,12,5).toISOString(); return {at,fresh:(J(store,'mcWeekSeen')[user.id]||'')<at}}
export function weeklySeen(store,user,{now=new Date()}={}){const M=J(store,'mcWeekSeen'); M[user.id]=lastCut(now,12,5).toISOString(); store.setMeta('mcWeekSeen',JSON.stringify(M)); return {seen:M[user.id]}}
