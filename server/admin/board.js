// 27.12 (Ori's command "מרכז ניהול חדש לתיק צ׳יק", the owner: "תבצע את הפקודה"): the board of the management centre.
// What Ori and Shay write by hand lives in one table: a command for Claude, a matter for Shay alone, a matter for
// discussion. Each has a day (and an hour, when one was given), one of six stages that a person marks with one press, and
// a log of who marked what and when. A matter that was settled is closed with its decision and stays ("החלטות שנסגרו").
// The centre cannot know that a command was mailed or handed to Claude outside it: every stage is a person's mark.
// The two summaries are read from the same rows at the moment they are asked for, between two fixed hours of Israel's
// clock (every day at 20:00, every Friday at 12:00), so nothing has to run on the clock and nothing is stored twice.
// 28.12 (the command "אוטונומיה ואוטומציה למערכת הניהולית", the owner: "תבצע את הפקודה"): the cards move by themselves.
//   "מחכה לאישור אורי"   the mark puts the command before the conductor as one approval card; a yes there moves it to
//                         "אושרה" with the approver's name and hour, a no closes it with the reason
//   "בוצעה"               when a version goes up whose commit message names the command ("mc#12")
//   "נבדקה במערכת החיה"   when the QA agent's acceptance round ran after that and found nothing; the mark says what was checked
// "אצל קלוד" has no sign the centre can read, so no card is moved to it by itself. A person's mark stays, as a correction.
import {audit} from './core.js';
import {ilParts} from '../../shared/market.js';
import {PAST} from './past.js';
import {ready as agentsReady, EXEC, RULES, REJECT, agentLog, agentsView} from '../agents.js';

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
// ---- 28.12: what moves a card with no person's press ----
const SRC=id=>'הלוח השבועי, פקודה '+id;
function auto(store,o,n,note,by='המנצח',at=new Date().toISOString()){
  store.db.prepare('update mc_items set stage=?, log=? where id=?').run(n,JSON.stringify([...JSON.parse(o.log||'[]'),{stage:n,by,at,note,auto:1}]),o.id);
  agentLog(store,'admin','board',{src:SRC(o.id),result:`"${o.title}": מ"${STAGES[o.stage]}" ל"${STAGES[n]}". ${note}`})}
// the card at the conductor: one open request per command, with the command's own text to read
function askOk(store,o,user){agentsReady(store); const s=SRC(o.id); if(o.dest==='discuss'||store.db.prepare("select id from agent_asks where kind='board.ok' and src=? and status='pending'").get(s))return;
  const id=Number(store.db.prepare("insert into agent_asks(at,agent,kind,what,why,src,payload) values(?,'admin','board.ok',?,?,?,?)").run(new Date().toISOString(),`פקודה ${DEST_HE[o.dest]}: ${o.title}`.slice(0,300),
    `סומנה "${STAGES[1]}" בידי ${who(user)}. מתוכננת ליום ${+o.day.slice(8)}.${+o.day.slice(5,7)}`,s,JSON.stringify({item:o.id,text:o.body||''})).lastInsertRowid);
  agentLog(store,'admin','ask',{src:s,result:'פקודה מהלוח מחכה לאישור של אורי או שי',what:o.title,ask:id})}
// a card that left "מחכה לאישור" another way takes its request out of the queue, with the reason
const lapse=(store,id,why)=>{agentsReady(store); store.db.prepare("update agent_asks set status='lapsed', decided_at=?, result=? where kind='board.ok' and src=? and status='pending'").run(new Date().toISOString(),why,SRC(id))};
RULES['board.ok']={he:'פקודה מהלוח השבועי',hard:false,to:'הלוח השבועי ותור השליחה לקלוד',risk:'אין באישור עצמו: הוא רק מעביר את הפקודה ל"אושרה". מה שהפקודה תשנה באתר נבדק אחרי הביצוע',ok:'הפקודה עוברת לבד ל"אושרה", עם שם המאשר והשעה',no:'הפקודה נסגרת ב"החלטות שנסגרו" עם סיבת הדחייה'};
EXEC['board.ok']=(store,p,{by='מנהל'}={})=>{const o=get(store,p.item); if(o.closed_at||o.stage!==1)throw new Error('הפקודה כבר לא מחכה לאישור'); auto(store,o,2,'אושרה אצל המנצח',by); return `הפקודה עברה ל"${STAGES[2]}"`};
REJECT['board.ok']=(store,p,{user,reason})=>{ready(store); const o=store.db.prepare('select * from mc_items where id=?').get(+p.item), d='נדחתה אצל המנצח: '+reason; if(!o||o.closed_at)return;
  store.db.prepare('update mc_items set decision=?, closed_at=?, closed_by=? where id=?').run(d,new Date().toISOString(),who(user),o.id); audit(store,{user,action:'board.close',target:'board:'+o.id,detail:{title:o.title,decision:d}})};
// a version that went up names the commands it carried: "mc#12" in its commit message, which Railway gives to the build.
// Asked on every start; a card is moved once per version, so a correction by hand is not undone by a restart
export function boardOnDeploy(store,{env=process.env}={}){ready(store); const note=`עלתה לאתר בגרסה ${String(env.RAILWAY_GIT_COMMIT_SHA||'').slice(0,7)||'בלי מזהה'}`, moved=[];
  for(const id of new Set([...String(env.RAILWAY_GIT_COMMIT_MESSAGE||'').matchAll(/\bmc#(\d+)/gi)].map(m=>+m[1]))){const o=store.db.prepare('select * from mc_items where id=?').get(id);
    if(!o||o.closed_at||o.dest==='discuss'||o.stage>=DONE||JSON.parse(o.log||'[]').some(l=>l.auto&&l.note===note))continue;
    lapse(store,o.id,'הפקודה כבר עלתה לאתר'); auto(store,o,DONE,note); moved.push(id)}
  return moved}
// 30.12 (the command "מרכז ניהול, היסטוריית בוצעה וכפילויות"): the commands that reached Claude outside the board were never written on
// it, so it stood empty while they were done. Each one in past.js enters once, at "בוצעה" and on its own day; a line without a
// time is the command that the version going up now carries
export function boardPast(store,{env=process.env,now=new Date(),list=PAST}={}){ready(store); const seen=new Set(JSON.parse(store.getMeta('mcPast')||'[]')), add=list.filter(p=>!seen.has(p.k)); if(!add.length)return 0;
  const by='יומן הגרסאות';
  for(const p of add){const at=new Date(p.at||now).toISOString(), ver=p.ver||String(env.RAILWAY_GIT_COMMIT_SHA||'').slice(0,7);
    const log=[{stage:DONE,by,at,note:`${ver?'עלתה בגרסה '+ver+'. ':''}נרשמה כאן מיומן הגרסאות, לא סומנה בלוח`,auto:1,past:1,...(p.ok?{ok:p.ok}:{})}];
    store.db.prepare("insert into mc_items(at,by,title,body,dest,day,stage,log) values(?,?,?,'','claude',?,?,?)").run(at,by,p.title,ilParts(new Date(at)).iso,DONE,JSON.stringify(log)); seen.add(p.k)}
  store.setMeta('mcPast',JSON.stringify([...seen])); agentLog(store,'admin','board',{src:by,result:`${add.length} פקודות שבוצעו מחוץ ללוח נרשמו בהיסטוריה`}); return add.length}
// "נבדקה במערכת החיה" by itself: a command for Claude that stands at "בוצעה", once the QA agent's acceptance round ran after that mark and
// found nothing. shortcut: asked when the board or a summary is read, and stamped with the round's own hour; a round that
// checks the command itself, not the screens in general, would need a test per command
function settle(store){for(const o of store.db.prepare("select * from mc_items where stage=1 and closed_at is null and dest<>'discuss'").all())askOk(store,o,{email:(JSON.parse(o.log||'[]').filter(l=>l.stage===1).pop()||{}).by||o.by});
  const q=agentsView(store,null).agents.find(a=>a.id==='qa')||{}, L=q.last, k=q.kpi||{}; if(!L||!L.ok||!(k.screens>0)||k.accFound!==0)return;
  for(const o of store.db.prepare("select * from mc_items where stage=? and closed_at is null and dest='claude'").all(DONE)){const m=JSON.parse(o.log||'[]').filter(l=>l.stage===DONE).pop();
    if(m&&m.at<L.at)auto(store,o,LIVE,`סבב הקבלה של סוכן ה-QA עבר על האתר החי: ${k.screens} מסכים, בלי ממצאים. בדיקה כללית של המסכים, לא של תוכן הפקודה`,'סוכן ה-QA',L.at)}}

export function boardView(store,{now=new Date()}={}){ready(store); settle(store); const limit=loadLimit(store), load={};
  const items=store.db.prepare('select * from mc_items order by day desc, hour is null, hour, id limit 600').all().map(out);
  for(const i of items)if(i.dest!=='discuss'&&!i.closed_at&&!i.log.some(l=>l.past))load[i.day]=(load[i.day]||0)+1;
  return {items,limit,load,over:Object.keys(load).filter(d=>load[d]>limit).sort(),stages:STAGES,destHe:DEST_HE,today:ilParts(now).iso,at:now.toISOString()}}

export function boardSave(store,user,b={},ip=''){ready(store);
  const title=S(b.title,200), body=S(b.body,6000), dest=String(b.dest||''), day=String(b.day||''), hour=b.hour===''||b.hour==null?null:Math.round(+b.hour);
  if(title.length<2)throw new Error('title'); if(!DEST_HE[dest])throw new Error('bad_value'); if(!DAY.test(day)||isNaN(Date.parse(day)))throw new Error('bad_day');
  if(hour!=null&&!(hour>=0&&hour<=23))throw new Error('bad_value');
  let id=+b.id||0;
  if(id){const was=get(store,id); if(was.closed_at)throw new Error('closed'); store.db.prepare('update mc_items set title=?, body=?, dest=?, day=?, hour=? where id=?').run(title,body,dest,day,hour,id);
    // a command that waits at the conductor is approved in the wording the approver sees: an edit asks again
    if(was.stage===1){lapse(store,id,'הפקודה נערכה, ומחכה מחדש בנוסח החדש'); askOk(store,get(store,id),user)}}
  else id=Number(store.db.prepare('insert into mc_items(at,by,title,body,dest,day,hour) values(?,?,?,?,?,?,?)').run(new Date().toISOString(),who(user),title,body,dest,day,hour).lastInsertRowid);
  audit(store,{user,action:b.id?'board.edit':'board.add',target:'board:'+id,detail:{title,dest,day,hour},ip}); return {item:out(get(store,id))}}

// one press moves a command to any stage; the last one only from "בוצעה", and with a word on what was checked on the live site
export function boardStage(store,user,id,stage,note='',ip=''){const o=get(store,id), n=Math.round(+stage), w=S(note,300); if(o.closed_at)throw new Error('closed');
  if(!(n>=0&&n<STAGES.length)||n===o.stage)throw new Error('bad_value'); if(n===LIVE&&(o.stage!==DONE||w.length<3))throw new Error('verify');
  const log=[...JSON.parse(o.log||'[]'),{stage:n,by:who(user),at:new Date().toISOString(),...(w?{note:w}:{})}];
  store.db.prepare('update mc_items set stage=?, log=? where id=?').run(n,JSON.stringify(log),o.id);
  if(n===1)askOk(store,o,user); else if(o.stage===1)lapse(store,o.id,`הפקודה סומנה "${STAGES[n]}" ביד, בידי ${who(user)}`);
  audit(store,{user,action:'board.stage',target:'board:'+o.id,detail:{title:o.title,from:STAGES[o.stage],to:STAGES[n],note:w},ip}); return {item:out(get(store,o.id))}}

export function boardClose(store,user,id,decision,ip=''){const o=get(store,id), d=S(decision,2000); if(o.closed_at)throw new Error('closed'); if(d.length<3)throw new Error('why');
  store.db.prepare('update mc_items set decision=?, closed_at=?, closed_by=? where id=?').run(d,new Date().toISOString(),who(user),o.id); lapse(store,o.id,'הפקודה נסגרה בהחלטה');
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
// 28.12 (the command "אוטונומיה ואוטומציה"): the same headings every time, in the command's order. Daily: what was done, what
// waits for approval, the open faults with their age, the agents' state. Weekly: what was done, what is stuck and at which
// stage, the commands by stage, the decisions that were closed, the users and the cost per user.
// shortcut: a heading that says "נכון ל" is read when the summary is opened, not at its closing hour; store it at the hour
// (a job at 20:00) when somebody needs yesterday's state as it stood
export function summaryView(store,user,{kind='day',day='',now=new Date(),kpi=null}={}){ready(store); agentsReady(store); settle(store);
  const week=kind==='week', to=week?lastCut(now,12,5):DAY.test(day)&&ilAt(day,20)<=now?ilAt(day,20):lastCut(now,20), from=week?lastCut(new Date(to-1),12,5):lastCut(new Date(to-1),20);
  const a=from.toISOString(), b=to.toISOString(), In=t=>!!t&&t>a&&t<=b, db=store.db, p2=n=>String(n).padStart(2,'0');
  const dm=t=>{const p=ilParts(new Date(t)); return `${p.d}.${p.m}`}, hm=t=>{const p=ilParts(new Date(t)); return `${p.d}.${p.m} ${p2(p.h)}:${p2(p.min)}`};
  const age=t=>{const h=(now-new Date(t))/36e5; return h<1?'פחות משעה':h<48?`${Math.round(h)} שעות`:`${Math.round(h/24)} ימים`}, st=h=>`${h}, נכון ל-${hm(now)}`;
  const items=db.prepare('select * from mc_items').all().map(out), open=items.filter(i=>!i.closed_at&&i.dest!=='discuss');
  const marks=items.flatMap(i=>i.log.filter(l=>In(l.at)).map(l=>({...l,title:i.title,dest:i.dest}))).sort((x,y)=>x.at<y.at?-1:1);
  const mark=(...ns)=>marks.filter(l=>ns.includes(l.stage)).map(l=>`${l.title} (${DEST_HE[l.dest]}): ${STAGES[l.stage]} · ${l.by}, ${hm(l.at)}${l.note?' · '+l.note:''}`);
  // a command's approval or rejection at the conductor is told by the board's own line, not twice
  const asks=db.prepare("select what,status,by,decided_at,result from agent_asks where decided_at>? and decided_at<=? and kind!='board.ok' order by decided_at").all(a,b);
  const inc=db.prepare('select name,opened_at,closed_at from incidents where (opened_at>? and opened_at<=?) or (closed_at>? and closed_at<=?) order by opened_at').all(a,b,a,b);
  const V=agentsView(store,user), units=[...V.agents.filter(x=>x.core),...V.above], nameOf=id=>([...V.agents,...V.above].find(u=>u.id===id)||{}).name||id;
  // what the agents did with no person: from the signed log. The rounds are counted per agent; a ticket and a report get a line each
  const acts=db.prepare("select at,action,detail from audit where at>? and at<=? and uid is null and action like 'agent.%' order by id").all(a,b)
    .map(r=>{const p=r.action.split('.'); let result=''; try{result=String(JSON.parse(r.detail||'{}').result||'')}catch(e){} return {at:r.at,id:p[1],what:p.slice(2).join('.'),result}});
  const rounds=[...new Set(acts.filter(x=>x.what==='run').map(x=>x.id))].map(id=>{const R=acts.filter(x=>x.id===id&&x.what==='run'); return `${nameOf(id)}: ${R.length===1?'סבב אחד':R.length+' סבבים'} לבד, האחרון ${hm(R[R.length-1].at)}`});
  const did=[...mark(DONE,LIVE),...asks.filter(q=>q.status==='done'||q.status==='failed').map(q=>`${q.what}: ${ASK_HE[q.status]} · ${q.by||''}, ${hm(q.decided_at)}`),...rounds,
    ...acts.filter(x=>['ticket','ticket-closed','report'].includes(x.what)).map(x=>`${nameOf(x.id)}: ${x.result.slice(0,200)} · ${hm(x.at)}`)];
  const moves=[...items.filter(i=>In(i.at)).map(i=>`${i.title} (${DEST_HE[i.dest]}): נכנס ללוח · ${i.by}, ${hm(i.at)}`),...mark(1,2,3)];
  const closed=[...items.filter(i=>In(i.closed_at)).map(i=>`${i.title}: ${i.decision} · ${i.closed_by}, ${hm(i.closed_at)}`),...asks.filter(q=>q.status==='rejected').map(q=>`${q.what}: ${q.result||'נדחה'} · ${q.by||''}, ${hm(q.decided_at)}`)];
  const pend={h:st('מה מחכה לאישור (הכרטיסים בלשונית מנצח)'),now:1,lines:db.prepare("select what,at from agent_asks where status='pending' order by id").all().map(q=>`${q.what} · מחכה ${age(q.at)}`)};
  let parts;
  if(week){const today=ilParts(now).iso, since=i=>(i.log[i.log.length-1]||{}).at||i.at, old=h=>new Date(now-h*36e5).toISOString();
    const kv=m=>m.value==null?'חסר':(m.unit==='usd'?'$'+(+m.value).toFixed(2):String(m.value))+(m.of!=null?' מתוך '+m.of:'');
    let K=null; try{K=kpi?kpi().metrics:null}catch(e){}
    parts=[{h:'מה נעשה',lines:[...did,...moves]},
      {h:st('מה תקוע ובאיזה שלב'),now:1,lines:[...open.filter(i=>i.stage<DONE&&i.day<today).map(i=>`${i.title} (${DEST_HE[i.dest]}): בשלב "${STAGES[i.stage]}" מאז ${dm(since(i))}. נקבעה ליום ${+i.day.slice(8)}.${+i.day.slice(5,7)}`),
        ...db.prepare("select what,at from agent_asks where status='pending' and at<? order by id").all(old(48)).map(q=>`מחכה לאישור כבר ${age(q.at)}: ${q.what}`),
        ...db.prepare("select name,opened_at from incidents where status in ('open','ack') and opened_at<? order by opened_at").all(old(168)).map(i=>`תקלה פתוחה כבר ${age(i.opened_at)}: ${i.name}`)]},
      {h:st('פקודות לפי שלב'),now:1,lines:STAGES.map((s,n)=>{const L=open.filter(i=>i.stage===n); return `${s}: ${L.length}${L.length?' ('+L.slice(0,5).map(i=>i.title).join(', ')+(L.length>5?' ועוד':'')+')':''}`})},
      {h:'החלטות שנסגרו',lines:closed},
      {h:st('משתמשים ועלות למשתמש'),now:1,lines:K?['new','mau','wau','dau','cost','perUser'].map(k=>K.find(m=>m.k===k)).filter(Boolean).map(m=>`${m.label}: ${kv(m)}`):['חסר: המדדים לא נקראו']},pend]}
  else parts=[{h:'מה בוצע',lines:did},pend,
    {h:st('תקלות פתוחות וגילן'),now:1,lines:db.prepare("select name,opened_at,(select coalesce(nullif(name,''),email) from users where id=incidents.owner) owner from incidents where status in ('open','ack') order by opened_at").all().map(i=>`${i.name} · פתוחה ${age(i.opened_at)} · ${i.owner?'אחראי: '+i.owner:'בלי אחראי'}`)},
    {h:st('מצב סוכנים'),now:1,lines:[...(V.off?['כל הסוכנים מושבתים במתג']:[]),...units.map(u=>`${u.name}: ${u.on?'פעיל':'כבוי'}${u.last?` · רץ לאחרונה ${hm(u.last.at)}${u.last.ok?'':', והריצה נכשלה'}`:''}${u.open?` · ${u.open} טיקטים פתוחים`:''}`),`${V.agents.filter(x=>!x.core).length} סוכנים רשומים וכבויים עד הטריגר שלהם`]},
    {h:'תנועה בלוח',lines:moves},{h:'החלטות שנסגרו ודחיות',lines:closed},
    {h:'תקלות שנפתחו ונסגרו',lines:inc.map(i=>`${i.name}: ${In(i.opened_at)?'נפתחה '+hm(i.opened_at):''}${In(i.opened_at)&&In(i.closed_at)?', ':''}${In(i.closed_at)?'נסגרה '+hm(i.closed_at):''}`)}];
  const title=week?`סיכום שבועי · תיק צ׳יק · ${dm(a)} עד ${dm(b)}`:`סיכום יומי · תיק צ׳יק · ${dm(b)}`, range=`מ-${hm(a)} עד ${hm(b)}`;
  const foot='המרכז לא מחובר למייל של תיק צ׳יק: מופיע כאן רק מה שנרשם במרכז הניהול עצמו. כותרת עם "נכון ל" נקראת ברגע שהסיכום נפתח, לא בשעת הסגירה שלו.';
  const text=[title,range,'',...parts.flatMap(s=>[s.h+':',...(s.lines.length?s.lines.map(l=>'- '+l):['- אין']),'']),foot].join('\n');
  return {kind:week?'week':'day',from:a,to:b,day:ilParts(to).iso,title,range,parts,foot,text,empty:!parts.some(s=>!s.now&&s.lines.length)}}

// "מסך הסיכום השבועי הגיע": from Friday 12:00 until this person opened the tab
export function weeklyBadge(store,user,{now=new Date()}={}){const at=lastCut(now,12,5).toISOString(); return {at,fresh:(J(store,'mcWeekSeen')[user.id]||'')<at}}
export function weeklySeen(store,user,{now=new Date()}={}){const M=J(store,'mcWeekSeen'); M[user.id]=lastCut(now,12,5).toISOString(); store.setMeta('mcWeekSeen',JSON.stringify(M)); return {seen:M[user.id]}}
