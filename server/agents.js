// 23.12 (the partner's command "תשתית סוכנים ושלושת סוכני הליבה", the owner: "פקודה לביצוע"): the agents' layer. It stands on
// what the site already has and adds only the glue:
//   the register   ten agents by name; three have code and run (admin, news, qa), seven are registered and off, with no
//                  code and no outside connection, until a command of their own
//   the switches   one per agent and one for all of them (meta 'agents'); an agent that is off does nothing, writes nothing
//   the log        every action goes to the management's audit log (server/admin/core.js: append-only, each row carries
//                  the hash of the one before), as agent.<id>.<what> with its source, its cost and its result
//   the approvals  an outside or irreversible action waits in agent_asks for a person; nothing here performs one without
//                  it, and a rejected one is never performed
//   the tickets    the management's own incidents (server/admin/ops.js), key agent:<id>:<what>, with the source and a
//                  link; closed by the agent when its next check no longer finds the problem
// The three agents read and report. They use no AI and no paid source, so their own cost is 0. They change no code, no
// person's data and no rule of what the site shows.
// 24.12 (Ori's command "שכבת תפעול לסוכני תיק צ׳יק", the owner: take the commands from the mail and carry them out): the layer
// of operation, on top of what was here and with nothing built a second time:
//   the level      every agent has one level of autonomy (does alone / only proposes / waits for approval) and every kind of
//                  action belongs to one of the three (ACTIONS). The three core agents do their round alone: the daily
//                  review, a ticket opened or closed, a figure checked against its source, a cost and a KPI written down.
//                  What leaves the centre (a mail, a publication, money, a person's data, a deletion, a permission) waits in
//                  "מחכים לאישור" for a manager, and is never done without a yes
//   who approves   a manager: the owner, or an admin with the system permission (Ori approves as a manager)
//   the budget     no ceiling stops anything unless a sum was set in so many words; what was really paid is kept and shown
//   the checks     every finding carries its source, the time it was checked and a link to the place; one that could not
//                  be checked again says so ("לא אומת")
import {audit, auditList, can} from './admin/core.js';
import {countersSince} from './admin/counter.js';
import {PRESS_DOC, scoreOf as pressScore, levelOf as pressLevel} from './pressure.js';
import {opsSchema, assignOwners} from './admin/ops.js';
import {runLog, alert as mcAlert} from './admin/runs.js';
import {healthCheck, pullOff} from './health.js';
import {dropAdvice} from './advice.js';
import {sendMailR, mailReady, esc} from './mail.js';
import {CONSIST_DOC, docsOf} from './consist.js';
import {ownerDocs, partnerDocs} from './tasks.js';
import {withPage} from './headless.js';

const H=36e5;
const meta=(store,k,d=null)=>{try{return JSON.parse(store.getMeta(k)||'null')??d}catch(e){return d}};
const st=store=>{const S=meta(store,'agents',{}); S.a=S.a||{}; return S};
const save=(store,S)=>store.setMeta('agents',JSON.stringify(S));
const slot=(S,id)=>S.a[id]||(S.a[id]={});
const dmy=iso=>{const s=String(iso||'').slice(0,10); return s?`${+s.slice(8)}.${+s.slice(5,7)}.${s.slice(2,4)}`:''};

// ---- the register ----
const P={read:'קריאת נתוני המערכת',ticket:'פתיחת טיקט',ask:'בקשה ל"מחכים לאישור"',gate:'בדיקת תוכן לפני אישור',page:'הרצת הדף בלי מסך'};
// 24.12: the three levels of autonomy, and which kind of action belongs to which (the command's own lists)
export const LEVEL_HE={auto:'מבצע לבד',propose:'מציע בלבד',approve:'מחכה לאישור של אורי או שי'};
export const ACTIONS={
  auto:['ביקורת יומית','פתיחה וסגירה של טיקט','בדיקת נתונים מול המקור','רישום עלויות ו-KPI','הכנת טיוטות','התראה פנימית במרכז הניהול'],
  propose:['שינוי במוצר או במסך','שינוי מחיר או חבילה','פתיחת סוכן דחוי','תוכן שיווקי או פוסט קהילה','פנייה לשיתוף פעולה עסקי'],
  approve:['דוח של מעבדת המחקר, תמיד','שליחת מייל או הודעה למשתמשים','פרסום חיצוני','הוצאה כספית או פרסום בתשלום','שינוי נתוני משתמש או תיק','מחיקה','כיבוי מערכת','שינוי הרשאות וכל פעולה בלתי הפיכה']};
export const AGENTS=[
  {id:'admin',name:'מנהל מערכת, ציות ופרטיות',role:'ביקורת יומית, שער ציות ופרטיות, ניצוח על שאר הסוכנים',perms:['read','ticket','ask','gate'],asks:['mail.owner'],level:'auto',budget:null,job:'agent-admin',every:26,run:adminRun,trig:'כל יום ב-8:20',
    plan:'ביקורת יומית: מקורות נתונים בתקלה, משימות שנכשלו או נתקעו, מיילים שלא נשלחו, חריגה מתקציב, סוכן שלא רץ במועדו',srcs:'תקינות המערכת, תקלות ואירועים, יומן ביצועים, רישום הסוכנים'},
  {id:'news',name:'חדשות ומודל',role:'בדיקת האיסוף והמקורות, מעקב אחרי ביצועי מודל החדשות',perms:['read','ticket','ask'],asks:['news.threshold'],level:'auto',budget:null,job:'agent-news',every:14,run:newsRun,trig:'כל יום ב-7:45 וב-19:45',
    plan:'בדיקת האיסוף (ידיעות בלי מקור, כפילויות) ומדידת מודל החדשות מול הספים: דיוק כיוון, כיסוי וכיול',srcs:'research/news, research/newsscore, מצב האיסוף והקריאה'},
  {id:'qa',name:'פיתוח, QA ואיכות נתוני תיק',role:'בדיקות קבלה למסכים ובקרת איכות על נתוני התיקים. מבקר ומדווח בלבד',perms:['read','ticket','page'],asks:[],level:'auto',budget:null,job:'agent-qa',every:26,run:qaRun,trig:'כל לילה ב-1:05, ופעם אחת אחרי כל גרסה חדשה של האתר',
    plan:'בדיקות קבלה ל-10 המסכים הראשיים (נייד ומחשב, יום ולילה) ובקרת נתוני התיקים: דיבידנדים, עמלות, דוחות שלא נקראו. בודק ומדווח בלבד',srcs:'הדף עצמו בלי מסך, history של כל תיק, מונה ה-AI, בדיקת העקביות הלילית'},
  ...['community:קהילה פנימית','support:תמיכה ומשוב','content:תוכן ו-SEO','social:רשתות חברתיות','growth:צמיחה ופרסום','bizdev:BizDev','release:שחרור גרסאות לאתר ול-PWA']
    // a deferred agent has no code: opening one is a proposal; the one that would write to users waits for approval
    .map(s=>{const [id,name]=s.split(':'); return {id,name,role:'רשום וכבוי. יופעל רק בפקודה נפרדת',perms:[],asks:[],level:id==='support'?'approve':'propose',budget:null,trig:'פקודה נפרדת של אורי ושי. עד אז הסוכן כבוי, וגם המנצח לא מדליק אותו'}})];
// 23.12 (the research lab, server/lab.js): a unit that is not one of the ten agents and stands above them. It adds itself here to
// use the same switch, log, approvals and tickets; the register of ten and its screen do not list it
export const EXTRA=[];
export const agentOf=id=>AGENTS.find(a=>a.id===id)||EXTRA.find(a=>a.id===id)||null;

const READY=new WeakSet();
export function ready(store){if(READY.has(store))return; opsSchema(store);
  store.db.exec(`create table if not exists agent_asks(id integer primary key autoincrement, at text not null, agent text not null, kind text not null, what text not null,
    why text, src text, payload text, status text not null default 'pending', by text, decided_at text, result text)`);
  const S=st(store); if(!S.since){S.since=new Date().toISOString(); save(store,S)} READY.add(store)}

// ---- the switches ----
export function agentOn(store,id,S=st(store)){const a=agentOf(id); return !!a&&!!a.run&&!S.off&&slot(S,id).on!==false}
export function agentSwitch(store,user,id,on,ip=''){ready(store); const S=st(store);
  if(id==='all')S.off=!on;
  else{const a=agentOf(id); if(!a)throw new Error('not_found'); if(!a.run)throw new Error('no_code'); slot(S,id).on=!!on}
  save(store,S); audit(store,{user,action:'agent.switch',target:'agent:'+id,detail:{src:'מרכז הניהול',cost:0,result:on?'הודלק':'כובה'},ip});
  return {id,on:!!on}}

// ---- 24.12: the level of autonomy, and who decides ----
// A core agent's round is done alone ("auto"); a manager may make it wait for a yes before every round ("approve", the rule
// of 23.12 kept as a choice). An agent with no code only proposes, and the lab always waits: those two are not changed here
const levelOf=(S,a)=>{const v=(S.a[a.id]||{}).level; return a.job&&(v==='auto'||v==='approve')?v:a.level||'approve'};
export function agentLevel(store,user,id,level,ip=''){ready(store); const a=agentOf(id), S=st(store); if(!a)throw new Error('not_found'); if(!a.job)throw new Error('no_code');
  if(level!=='auto'&&level!=='approve')throw new Error('bad_value'); const was=levelOf(S,a); slot(S,id).level=level; save(store,S);
  audit(store,{user,action:'agent.level',target:'agent:'+id,detail:{src:'מרכז הניהול',cost:0,result:`רמת האוטונומיה: מ"${LEVEL_HE[was]}" ל"${LEVEL_HE[level]}"`},ip}); return {id,level}}
// a manager: the owner, or an admin who has the system permission. Ori approves as a manager, not only the site's owner
export const manager=u=>!!u&&(u.role==='owner'||u.role==='admin')&&can(u,'system');

// ---- the log: one row per action, in the audit log that cannot be edited ----
export function agentLog(store,id,what,{src='',cost=0,result='',...more}={}){
  if(cost>0){const S=st(store); slot(S,id).cost=(slot(S,id).cost||0)+cost; save(store,S)}
  audit(store,{user:{id:null,email:'agent:'+id},action:`agent.${id}.${what}`,target:'agent:'+id,detail:{src,cost,result:String(result).slice(0,400),...more}})}

// ---- the compliance and privacy gate: what an agent prepared for publishing or sending is read before it may wait for approval ----
const PROMISE=/תשואה\s+(?:מובטחת|בטוחה|ודאית)|רווח\s+(?:מובטח|בטוח|ודאי)|(?:בלי|ללא|אפס)\s+סיכון|guaranteed\s+(?:returns?|profit)|risk[- ]free/i;
export function gate(store,text,{names=true}={}){const t=String(text||''), low=t.toLowerCase(), why=[];
  if(dropAdvice(t).dropped)why.push('המלצת השקעה או תחזית מחיר');
  if(PROMISE.test(t))why.push('הבטחת תשואה');
  // shortcut: a person is known here by their e-mail or their name only; a holding or a sum of theirs is not recognised. Upgrade when an agent writes about people
  if(store.users().some(u=>(u.email&&low.includes(String(u.email).toLowerCase()))||(names&&u.role!=='owner'&&String(u.name||'').trim().length>=3&&t.includes(String(u.name).trim()))))why.push('מידע פרטי של משתמש');
  return {ok:!why.length,why}}

// ---- the approvals: what each kind of action does once a person approved it ----
export const TH={maxAgeH:48,minHit:45,minCover:2};
export const TH_HE={maxAgeH:'כמה שעות מותר למדידה לעמוד בלי עדכון',minHit:'דיוק כיוון מינימלי, מכל 100 (5 ימים, מ-100 קריאות)',minCover:'כיסוי מינימלי במודל המאומן, מכל 100 אירועים'};
const thOf=S=>({...TH,...(slot(S,'news').th||{})});
export const EXEC={
  'mail.owner':async(store,p,{send=sendMailR}={})=>{const r=await send({subject:p.subject,text:p.text,html:`<div dir="rtl">${esc(p.text).replace(/\n/g,'<br>')}</div>`}); if(!r||!r.ok)throw new Error('המייל לא נשלח'+(r&&r.reason?': '+r.reason:'')); return 'המייל נשלח לבעל האתר'},
  // an approved run: one pass for the agent's next run, which goes through the scheduler like any job (its lane, its time limit, the runs' log)
  run:async(store,p,{runJob,by='אישור'}={})=>{const a=agentOf(p.agent), S=st(store); slot(S,a.id).go=true; save(store,S);
    if(runJob&&runJob(a.job,by))return 'אושר: הריצה התחילה'; return 'אושר ורץ: '+(await agentRun(store,a.id,{})).state},
  'news.threshold':(store,p)=>{const S=st(store), was=thOf(S)[p.key]; (slot(S,'news').th=slot(S,'news').th||{})[p.key]=p.value; save(store,S); return `הסף שונה מ-${was} ל-${p.value}`},
  // 27.12: the answer to "where does this kind go" enters the map; a kind that was put on the map by an answer has no code, so a person performs it
  map:(store,p)=>{const M=meta(store,'agentMap',{}); M[p.kind]='approve'; store.setMeta('agentMap',JSON.stringify(M)); return `"${p.kind}" נכנס למפת הכללים: כל בקשה כזאת מחכה לאישור`},
  manual:()=>'אושר. לסוג הזה אין ביצוע אוטומטי: הביצוע בידי אדם'};
// 27.12 (Ori's command "מרכז ניהול חדש", the conductor): the map of rules. Every kind of request that can wait for a person:
// what is at risk, what an approval does and what a rejection does, written before the request exists, so that the routing
// after a yes or a no is read from here and never guessed. `hard` marks what cannot be taken back or leaves the centre: only
// such a request alerts a phone. The lab adds its own kinds (server/lab.js)
export const RULES={
  'mail.owner':{he:'מייל לבעל האתר',hard:true,to:'סוכן המנהל שולח',risk:'מייל שנשלח אי אפשר להחזיר',ok:'המייל נשלח לבעל האתר, והשליחה נרשמת ביומן',no:'המייל לא נשלח'},
  run:{he:'ריצה של סוכן',hard:false,to:'הסוכן שביקש לרוץ',risk:'אין: הסוכן רק קורא ומדווח, בלי עלות',ok:'הסוכן רץ פעם אחת, והתוצאה נרשמת ביומן',no:'הסוכן לא רץ עד הבקשה הבאה'},
  'news.threshold':{he:'שינוי סף של סוכן החדשות',hard:false,to:'סוכן החדשות והמודל',risk:'הסף קובע מתי נפתח טיקט. אפשר להחזיר אותו בבקשה נוספת',ok:'הסף משתנה מיד',no:'הסף נשאר כמו שהוא'},
  map:{he:'סוג פעולה שעוד לא במפה',hard:false,to:'מפת הכללים',risk:'אין: התשובה רק קובעת איך ינותב הסוג הזה מעכשיו',ok:'הסוג נכנס למפה: כל בקשה כזאת תחכה לאישור, והביצוע בידי אדם',no:'הסוג נכנס למפה כחסום: בקשה כזאת לא תיפתח שוב'}};
// 28.12 (the command "אוטונומיה ואוטומציה", "גבול בלתי הפיך"): the kinds that wait for Ori or Shay whoever asks, and alert a
// phone. No code performs one: the yes is recorded with its name and hour, and a person does it
for(const [k,he] of Object.entries({'users.message':'שליחת מייל או הודעה למשתמשים','money.spend':'הוצאת כסף',publish:'פרסום חיצוני','user.data':'שינוי נתוני משתמש או תיק',delete:'מחיקה',shutdown:'כיבוי',perms:'שינוי הרשאות'}))
  RULES[k]={he,hard:true,any:true,to:'מחכים לאישור',risk:'בלתי הפיך, או יוצא מהמרכז',ok:'נרשם כמאושר, עם שם המאשר והשעה. אין קוד שמבצע פעולה כזאת: הביצוע בידי אדם',no:'לא מתבצע, והדחייה נשמרת עם הסיבה'};
// what needs no person: where each kind of event goes by itself. The screen shows this list beside the rules above
export const ROUTES=[
  {he:'תקלה: מקור נתונים, משימה, מסך או נתוני תיק',to:'הסוכן התפעולי שבדק, ו"תקלות פתוחות"',how:'נפתחת לבד עם מקור ושעה, ונסגרת לבד כשהבדיקה חוזרת לעבור. תקלה חמורה מתריעה לטלפון'},
  {he:'ביקורת יומית, בדיקת נתון מול המקור, רישום עלות ו-KPI',to:'שלושת סוכני הליבה',how:'רץ לבד לפי השעון, ונרשם ביומן'},
  {he:'חקירה שהסתיימה',to:'מעבדת המחקר, ומשם "מחכים לאישור"',how:'הדוח נכנס לתור לבד. אישור של דוח אינו פקודה'},
  {he:'פקודה מהלוח שעלתה לאתר',to:'הלוח השבועי',how:'עוברת לבד ל"בוצעה" כשעולה גרסה שמספר הפקודה כתוב בה, ול"נבדקה במערכת החיה" אחרי סבב קבלה נקי של סוכן ה-QA'},
  {he:'כל מה שלא דחוף',to:'הסיכום היומי והשבועי',how:'בלי התראה לטלפון'}];
// what a rejection does beyond being kept with its reason, by kind (the board adds its own: server/admin/board.js)
export const REJECT={map:(store,p)=>{const M=meta(store,'agentMap',{}); M[p.kind]='never'; store.setMeta('agentMap',JSON.stringify(M))}};
// how many requests wait for a manager: the number beside "מחכים לאישור" on every screen of the centre
export const waitCount=store=>{ready(store); return store.db.prepare("select count(*) n from agent_asks where status='pending'").get().n};
export const ruleOf=kind=>RULES[kind]||{he:kind,hard:false,risk:'סוג שנכנס למפה בתשובה של מנהל: אין לו ביצוע אוטומטי',ok:'נרשם כמאושר, והביצוע בידי אדם',no:'לא מתבצע'};
// a phone is alerted only for an approval that cannot be undone (a live fault that touches users alerts from server/admin/ops.js)
export const tell=(store,kind,m)=>{if(ruleOf(kind).hard)mcAlert(store,m)};
export function agentAsk(store,id,{kind,what,why='',src='',payload={},text=''}){ready(store); const a=agentOf(id);
  if(!a||!a.perms.includes('ask')||(RULES[kind]&&!RULES[kind].any&&(!a.asks.includes(kind)||!EXEC[kind])))throw new Error('not_allowed');
  if(!agentOn(store,id))throw new Error('off');
  // a kind that is not on the map: the managers are asked once where it goes, and nothing is done meanwhile
  if(!RULES[kind]){const M=meta(store,'agentMap',{}), s='מפה: '+String(kind).slice(0,60); if(M[kind]==='never')throw new Error('not_allowed');
    if(M[kind]!=='approve'){const dup=store.db.prepare("select id from agent_asks where kind='map' and src=? and status='pending'").get(s); if(dup)return {id:dup.id,dup:true,map:true};
      const r=store.db.prepare("insert into agent_asks(at,agent,kind,what,why,src,payload) values(?,?,'map',?,?,?,?)").run(new Date().toISOString(),id,`סוג פעולה שלא במפת הכללים: ${String(kind).slice(0,60)}`,`"${a.name}" ביקש: ${String(what).slice(0,200)}`,s,JSON.stringify({kind}));
      agentLog(store,id,'ask',{src:s,result:'סוג פעולה לא ממופה: נשאל, לא בוצע',what,ask:Number(r.lastInsertRowid)}); return {id:Number(r.lastInsertRowid),map:true}}}
  if(text){const g=gate(store,text); if(!g.ok){agentLog(store,id,'blocked',{src,result:'נחסם בשער הציות: '+g.why.join(', '),what}); return {blocked:g.why}}}
  const dup=store.db.prepare("select id from agent_asks where agent=? and kind=? and src=? and status='pending'").get(id,kind,src); if(dup)return {id:dup.id,dup:true};
  const r=store.db.prepare('insert into agent_asks(at,agent,kind,what,why,src,payload) values(?,?,?,?,?,?,?)').run(new Date().toISOString(),id,kind,String(what).slice(0,300),String(why).slice(0,300),String(src).slice(0,120),JSON.stringify(payload));
  agentLog(store,id,'ask',{src,result:'ממתין לאישור של אדם',what,ask:Number(r.lastInsertRowid)});
  // 28.12: what cannot be undone alerts a phone from here, whoever asked (until now the mail to the owner alerted nobody)
  tell(store,kind,{title:'מחכה לאישור של אורי או שי: '+ruleOf(kind).he,body:String(what).slice(0,200),tag:'mc-ask-'+r.lastInsertRowid,url:'/admin#today'});
  return {id:Number(r.lastInsertRowid)}}
export async function agentDecide(store,user,askId,ok,{ip='',send,runJob,reason=''}={}){ready(store);
  const r=store.db.prepare('select * from agent_asks where id=?').get(+askId); if(!r)throw new Error('not_found'); if(r.status!=='pending')throw new Error('decided');
  const a=agentOf(r.agent); if(!a||!manager(user))throw new Error('permission_denied');   // 24.12: every approval is a manager's (Ori or Shay)
  // 27.12: a rejection is kept with its reason (the centre's route refuses one without it)
  let status='rejected', result='נדחה: '+(String(reason||'').trim().slice(0,200)||'לא בוצע');
  if(!ok&&REJECT[r.kind])REJECT[r.kind](store,JSON.parse(r.payload||'{}'),{user,reason:String(reason||'').trim().slice(0,200)||'בלי סיבה רשומה'});
  if(ok){if(!agentOn(store,r.agent))throw new Error('off');
    // taken first, so that a second press cannot perform it twice
    if(!store.db.prepare("update agent_asks set status='running' where id=? and status='pending'").run(r.id).changes)throw new Error('decided');
    try{result=await (EXEC[r.kind]||EXEC.manual)(store,JSON.parse(r.payload||'{}'),{send,runJob,by:user.name||user.email||'מנהל',email:user.email}); status='done'}catch(e){status='failed'; result=String(e&&e.message||e).slice(0,200)}}
  store.db.prepare('update agent_asks set status=?, by=?, decided_at=?, result=? where id=?').run(status,user.email,new Date().toISOString(),result,r.id);
  audit(store,{user,action:`agent.${r.agent}.${ok?'approved':'rejected'}`,target:'agent:'+r.agent,detail:{src:r.src,cost:0,result,what:r.what,ask:r.id},ip});
  return store.db.prepare('select id,status,result from agent_asks where id=?').get(r.id)}
// a threshold of the news agent is changed only through the approvals
export function thresholdAsk(store,user,{key,value,why=''}){ready(store); const v=+value;
  if(!(key in TH)||!(v>=0&&v<=1000))throw new Error('bad_value');
  return agentAsk(store,'news',{kind:'news.threshold',what:`שינוי סף: ${TH_HE[key]}, מ-${thOf(st(store))[key]} ל-${v}`,why:String(why||'').slice(0,200)||'בקשה ממרכז הניהול',src:'סף: '+key,payload:{key,value:v}})}

// ---- the tickets: this agent's open incidents made equal to what it found now ----
// 24.12: a finding is what the agent read from the source itself in this round, so it carries the time of the check and is
// marked as checked; a ticket that this round could not look at again (keep) stays open and says that it was not checked
export function tickets(store,id,found,{now=new Date(),keep=()=>false}={}){
  const iso=now.toISOString(), pre=`agent:${id}:`, db=store.db, open=db.prepare("select * from incidents where kind='agent' and substr(key,1,?)=? and status in ('open','ack')").all(pre.length,pre), opened=[], closed=[];
  for(const f of found){const k=pre+f.key, o=open.find(x=>x.key===k), v=f.verified===false?0:1, vn=f.vnote||'';
    if(o){if(o.note!==f.note||o.sev!==f.sev)db.prepare('update incidents set sev=?, note=?, src=?, link=?, updated_at=? where id=?').run(f.sev,f.note,f.src||'',f.link||'#agents',iso,o.id);
      db.prepare('update incidents set checked_at=?, verified=?, vnote=? where id=?').run(iso,v,vn,o.id); continue}
    const r=db.prepare("insert into incidents(key,kind,name,sev,opened_at,status,note,auto,updated_at,src,link,checked_at,verified,vnote) values(?,'agent',?,?,?,'open',?,1,?,?,?,?,?,?)").run(k,f.name,f.sev,iso,f.note,iso,f.src||'',f.link||'#agents',iso,v,vn);
    opened.push({...f,id:Number(r.lastInsertRowid)});
    try{runLog(store,{kind:'incident',state:f.sev==='bad'?'failed':'late',name:k,he:f.name,note:f.note,inc:Number(r.lastInsertRowid),link:'#agents'},{now})}catch(e){}
    agentLog(store,id,'ticket',{src:f.src||'',result:'נפתח טיקט: '+f.name,sev:f.sev,link:f.link||'#agents'})}
  // checked again and not found: closed, also when a person had taken it
  for(const o of open){if(found.some(f=>pre+f.key===o.key))continue;
    if(keep(o.key.slice(pre.length))){db.prepare("update incidents set verified=0, vnote='לא נבדק שוב בסבב האחרון' where id=?").run(o.id); continue}
    db.prepare("update incidents set status='closed', closed_at=?, resolution=coalesce(resolution,'נבדק שוב ולא נמצא'), updated_at=?, checked_at=?, verified=1, vnote='' where id=?").run(iso,iso,iso,o.id); closed.push(o);
    try{runLog(store,{kind:'incident',state:'done',name:o.key,he:o.name,note:'נפתרה: נבדק שוב ולא נמצא',inc:o.id,link:'#agents'},{now})}catch(e){}
    agentLog(store,id,'ticket-closed',{src:o.src||'',result:'נסגר טיקט: '+o.name})}
  if(opened.length)assignOwners(store);
  return {opened,closed}}

// 23.12 (the owner: "לפני כל ביצוע של סוכן, תשלח הודעה מה הוא רוצה לעשות ואנחנו נבחן את הבקשה ונאשר או נעצור בהתאם"): a run is
// asked for first. One open request per agent, with what it will check, from where and at what cost; the managers are told
// once (the centre's own alert to their phones, and a mail when mail is set up). Not answered or refused: not run.
// shortcut: a request does not lapse; it waits until a manager decides, and the next scheduled time adds no second one.
// 24.12 (Ori's command): the daily review, a ticket, a check against the source and the keeping of costs are done without
// approval, so this asking is now only for an agent that a manager set to "מחכה לאישור" (agentLevel)
function runAsk(store,a,{send=sendMailR}={}){
  const dup=store.db.prepare("select id from agent_asks where agent=? and kind='run' and status='pending'").get(a.id); if(dup)return {id:dup.id,dup:true};
  const what=`להריץ את הסוכן "${a.name}"`, why=`${a.plan} · עלות: $0, בלי AI ובלי מקור בתשלום`;
  const id=Number(store.db.prepare("insert into agent_asks(at,agent,kind,what,why,src,payload) values(?,?,'run',?,?,?,?)").run(new Date().toISOString(),a.id,what,why,a.srcs,JSON.stringify({agent:a.id})).lastInsertRowid);
  agentLog(store,a.id,'ask',{src:a.srcs,result:'מבקש לרוץ: ממתין לאישור של מנהל',what,ask:id});
  tell(store,'run',{title:`סוכן מבקש לרוץ: ${a.name}`,body:why,tag:'mc-agent-'+a.id,url:'/admin#wait'});
  if(mailReady())Promise.resolve(send({subject:`תיק צ׳יק: ${what}`,text:`${what}\n\nמה ייבדק: ${a.plan}\nמקורות: ${a.srcs}\nעלות: $0, בלי AI ובלי מקור בתשלום\n\nלאישור או לעצירה: מרכז הניהול, לשונית "מחכים לאישור"${process.env.SITE_URL?' ('+String(process.env.SITE_URL).replace(/\/+$/,'')+'/admin#wait)':''}.\nבלי אישור הסוכן לא רץ.`})).catch(()=>{});
  return {id}}

// ---- a run: only when the agent is on; by itself at the level "מבצע לבד", after a manager's yes at "מחכה לאישור"; its end is one row of the log ----
export async function agentRun(store,id,o={}){ready(store); const a=agentOf(id), log=o.log||(()=>{});
  if(!a||!a.run)return {state:'אין קוד פעיל'};
  if(!agentOn(store,id)){log(`agent ${id} is off: not run`); return {state:'כבוי, לא רץ'}}
  if(!o.approved){const S0=st(store), s0=slot(S0,id);
    if(s0.go){delete s0.go; save(store,S0)}
    else if(levelOf(S0,a)!=='auto'){const q=runAsk(store,a,o); log(`agent ${id}: waits for a manager's approval (request ${q.id}${q.dup?', already open':''})`); return {state:'מחכה לאישור, לא רץ'}}
    // works alone: a request to run that was left from before is no longer needed, and leaves the queue with the reason
    else if(store.db.prepare("update agent_asks set status='lapsed', decided_at=?, result='לא נדרש עוד: הסוכן מבצע את הסבב לבד' where agent=? and kind='run' and status='pending'").run(new Date().toISOString(),id).changes)
      agentLog(store,id,'lapsed',{src:a.srcs||'',result:'בקשת ריצה ישנה יצאה מהתור: הסוכן מבצע את הסבב לבד, לפי רמת האוטונומיה שלו'})}
  const t0=Date.now(), now=o.now||new Date(); let r, ok=true;
  try{r=await a.run(store,{...o,now})}catch(e){ok=false; r={src:'',note:'הריצה נכשלה: '+String(e&&e.message||e).slice(0,160)}}
  const S=st(store), s=slot(S,id); s.runs=(s.runs||0)+1; s.last={at:now.toISOString(),ok,ms:Date.now()-t0,note:r.note,cost:+r.cost||0};
  if(r.kpi)s.kpi=r.kpi; if(r.keep)Object.assign(s,r.keep); save(store,S);
  agentLog(store,id,'run',{src:r.src,result:r.note,ms:Date.now()-t0});
  log(`agent ${id}: ${r.note}`); if(!ok)throw new Error(r.note);
  return {state:r.note.slice(0,39)}}

// ================= agent 1: the system's manager, compliance and privacy =================
// The daily round over what the site already measures (the health of the data, the incidents, the runs' log) and over the
// agents themselves. A source that stopped already opens an incident by itself (server/admin/ops.js), so it is counted here
// and not opened twice; a ticket is opened only for what nobody is told about elsewhere and a person must decide.
async function adminRun(store,{now}){
  const HC=healthCheck(store,{now,save:false}), S=st(store), found=[], age=iso=>iso?(now-new Date(iso))/H:Infinity, L=meta(store,'runLog',[]);
  // an agent whose run waits in the approvals is not late: the request is on the screen, and the decision is a person's
  const waits=new Set(store.db.prepare("select agent from agent_asks where kind='run' and status='pending'").all().map(r=>r.agent));
  for(const a of AGENTS){const s=S.a[a.id]||{};
    if(a.run&&a.id!=='admin'&&agentOn(store,a.id,S)&&!waits.has(a.id)){const from=(s.last&&s.last.at)||S.since, h=age(from);
      if(h>a.every*1.5)found.push({key:'late:'+a.id,name:`הסוכן "${a.name}" לא רץ במועדו`,sev:'bad',note:`רץ לאחרונה לפני ${Math.round(h)} שעות; אמור לרוץ לפחות כל ${a.every}`,src:'רישום הסוכנים',link:'#agents'})}
    // 24.12: only against a sum that was set in so many words; with none set, the cost is kept and shown and stops nothing
    if(a.budget>0&&(s.cost||0)>a.budget)found.push({key:'cost:'+a.id,name:`הסוכן "${a.name}" חרג מהתקציב שנקבע`,sev:'bad',note:`עלות מצטברת $${(s.cost||0).toFixed(2)} מול תקציב $${a.budget}`,src:'רישום הסוכנים',link:'#agents'})}
  // a job that ran past its limit and never ended
  for(const x of L)if(x.kind==='job'&&x.state==='late'&&age(x.at)>1&&age(x.at)<48&&!L.some(y=>y!==x&&y.run===x.run&&(y.state==='done'||y.state==='failed'))&&!found.some(f=>f.key==='stuck:'+x.name))
    found.push({key:'stuck:'+x.name,name:`משימה תקועה: ${x.he||x.name}`,sev:'warn',note:`התחילה לפני ${Math.round(age(x.at))} שעות ולא הסתיימה`,src:'יומן ביצועים',link:'#runs'});
  // a serious incident open for more than a day that nobody took: named in "דורש טיפול של אדם" below. 30.12: not a ticket of
  // its own any more, it was a second record of the same fault
  const waitsMan=store.db.prepare("select name, note, opened_at, link from incidents where status='open' and sev='bad' and kind!='agent' and opened_at<? order by opened_at limit 10").all(new Date(now-24*H).toISOString());
  const pushOpen=!!store.db.prepare("select 1 from incidents where key='push' and status in ('open','ack')").get();   // the same failure already has its record
  // 24.12: the day's checks against the sources themselves. One that found the data wrong, or that nothing leaves, needs a
  // person: a ticket, which closes by itself once the check passes. (Mail and prices have the health monitor's own incident)
  const checks=dayChecks(store,{now});
  for(const c of checks)if(c.state==='bad'&&(c.k==='risk'||(c.k==='push'&&!pushOpen)||c.k==='news'))found.push({key:'check:'+c.k,name:`הבדיקה היומית מצאה תקלה: ${c.name}`,sev:'bad',note:c.note,src:c.src,link:c.link});
  tickets(store,'admin',found,{now});
  // the serious tickets of all the agents since the last round: a mail to the owner, which waits for approval like any sending
  const since=(S.a.admin&&S.a.admin.last&&S.a.admin.last.at)||new Date(now-26*H).toISOString();
  const fresh=store.db.prepare("select name,note from incidents where kind='agent' and sev='bad' and status='open' and opened_at>?").all(since);
  if(fresh.length&&mailReady()){const text=`הביקורת היומית של מנהל המערכת, ${dmy(now.toISOString())}.\n`+fresh.map(f=>`• ${f.name}: ${f.note||''}`).join('\n')+'\nלפרטים: מרכז הניהול, מסך הסוכנים.';
    agentAsk(store,'admin',{kind:'mail.owner',what:`מייל לבעל האתר על ${fresh.length} טיקטים חמורים חדשים`,why:'נפתחו טיקטים שדורשים החלטה של אדם',src:'הביקורת היומית',payload:{subject:`תיק צ׳יק – ביקורת יומית: ${fresh.length} ממצאים חמורים`,text},text})}
  const mail=HC.items.find(i=>i.key==='mail'), fails=L.filter(x=>x.kind==='job'&&x.state==='failed'&&age(x.at)<24).length, MS={ok:'תקינים',warn:'באזהרה',bad:'בתקלה',off:'כבויים'};
  const inc=store.db.prepare("select count(*) n from incidents where status in ('open','ack')").get().n, asks=store.db.prepare("select count(*) n from agent_asks where status='pending'").get().n;
  // 24.12: the day as the round found it: what is broken, what is stuck, which data is missing or wrong, what needs a person
  const T=iso=>iso||now.toISOString(), gone=c=>c.state==='bad'&&(c.k==='mail'||c.k==='push'), day={at:now.toISOString(),checks,
    broken:[...checks.filter(gone).map(c=>({t:`${c.name}: ${c.note}`,src:c.src,link:c.link,at:c.at,verified:c.verified})),
      ...HC.items.filter(i=>i.state==='bad').map(i=>({t:`${i.name}${i.note?': '+i.note:''}`,src:'תקינות המערכת',link:'#health',at:T(i.ran||i.okAt)})),
      ...L.filter(x=>x.kind==='job'&&x.state==='failed'&&age(x.at)<24).slice(0,8).map(x=>({t:`המשימה "${x.he||x.name}" נכשלה${x.note?': '+String(x.note).slice(0,120):''}`,src:'יומן ביצועים',link:'#runs',at:x.at}))],
    blocked:[...store.db.prepare("select agent, what, at from agent_asks where status='pending' order by id limit 20").all().map(q=>({t:`מחכה לאישור: ${q.what}`,src:'מחכים לאישור',link:'#wait',at:q.at})),
      ...found.filter(f=>f.key.startsWith('stuck:')).map(f=>({t:`${f.name}: ${f.note}`,src:f.src,link:f.link,at:now.toISOString()})),
      ...[...AGENTS.filter(a=>a.run),...EXTRA].filter(a=>!agentOn(store,a.id,S)).map(a=>({t:`"${a.name}" כבוי במתג`,src:'רישום הסוכנים',link:'#agents',at:now.toISOString()}))],
    data:[...checks.filter(c=>!gone(c)&&(c.state==='bad'||c.state==='warn'||c.state==='unknown')).map(c=>({t:`${c.name}: ${c.note}`,src:c.src,link:c.link,at:c.at,verified:c.verified})),
      ...HC.items.filter(i=>i.state==='warn').map(i=>({t:`${i.name}${i.note?': '+i.note:''}`,src:'תקינות המערכת',link:'#health',at:T(i.ran||i.okAt)}))],
    human:[...waitsMan.map(i=>({t:`פתוחה יותר מיממה ועוד לא בטיפול: ${i.name}${i.note?': '+i.note:''}`,src:'תקלות פתוחות',link:'#incidents',at:i.opened_at})),...store.db.prepare("select name, note, src, link, opened_at from incidents where kind='agent' and status in ('open','ack') order by sev='bad' desc, opened_at desc limit 20").all().map(i=>({t:`${i.name}${i.note?': '+i.note:''}`,src:i.src||'טיקט של סוכן',link:i.link||'#agents',at:i.opened_at}))]};
  return {src:'תקינות המערכת, תקלות ואירועים, יומן ביצועים, רישום הסוכנים',keep:{day},kpi:{sources:HC.items.length,bad:HC.bad,warn:HC.warn,jobFails:fails,mail:mail?mail.state:null,incidents:inc,asks,tickets:found.length},
    note:`נבדקו ${HC.items.length} מקורות (${HC.bad} בתקלה, ${HC.warn} באזהרה), ${fails} משימות נכשלו ביממה, מיילים ${mail?MS[mail.state]||mail.state:'לא ידוע'}, ${inc} תקלות פתוחות, ${found.length} טיקטים של המנהל`}}

// ---- 24.12: the day's checks. Each is read from the source itself at the time of the round and carries that source, the
// time and a link to the place. state: ok / warn / bad, "off" (switched off on purpose) or "unknown": the source had nothing to
// check against, and then the line says "לא אומת" instead of guessing ----
function dayChecks(store,{now}){const out=[], at=now.toISOString(), age=t=>t?(now-new Date(t))/H:Infinity, ago=t=>{const h=age(t); return h<1?'בשעה האחרונה':h<48?`לפני ${Math.round(h)} שעות`:`לפני ${Math.round(h/24)} ימים`};
  const add=(k,name,state,note,src,link)=>out.push({k,name,state,note,src,link,at,verified:state!=='unknown'}), from=new Date(now-7*24*H).toISOString().slice(0,10), n=(kind,key)=>{try{return countersSince(store,kind,from).filter(r=>r.key===key).reduce((t,r)=>t+r.n,0)}catch(e){return 0}};
  // 1. mails really leave: the answer the mail service gave to the last send of each kind, and the count of what left in 7 days
  {const M=(store.getDoc('system/mail').data||{}).last||{}, L=Object.entries(M).filter(([,v])=>v&&v.at), sent=L.filter(([,v])=>v.result==='sent').map(([,v])=>v.at).sort().pop()||null,
      failed=L.filter(([,v])=>(v.result==='failed'||v.result==='domain')&&age(v.at)<48).map(([k])=>k), ok=n('mail','sent'), bad=n('mail','fail'), src='system/mail ומונה השליחות', cnt=`ב-7 ימים: ${ok} יצאו${bad?`, ${bad} נכשלו`:''}`;
    if(!mailReady())add('mail','שליחת מיילים','off','שליחת המיילים לא מוגדרת בשרת',src,'#health');
    else if(failed.length)add('mail','שליחת מיילים','bad',`השליחה האחרונה נכשלה: ${failed.join(', ')} · ${cnt}`,src,'#health');
    else if(sent)add('mail','שליחת מיילים',age(sent)>7*24?'warn':'ok',`המייל האחרון יצא ${ago(sent)} · ${cnt}`,src,'#health');
    else add('mail','שליחת מיילים','unknown','עוד לא נרשמה שליחה של מייל, ולכן אין מול מה לבדוק',src,'#health')}
  // 2. alerts to the phones really leave: what the push service accepted and refused in 7 days
  {const ok=n('push','sent'), bad=n('push','fail'), src='מונה ההתראות לטלפון';
    if(!ok&&!bad)add('push','שליחת התראות לטלפון','unknown','לא יצאה התראה לטלפון ב-7 הימים האחרונים, ולכן אין מול מה לבדוק',src,'#health');
    else add('push','שליחת התראות לטלפון',bad>ok?'bad':bad?'warn':'ok',`ב-7 ימים: ${ok} התקבלו אצל שירות ההתראות${bad?`, ${bad} נדחו`:''}`,src,'#health')}
  // 3. the risk figures are not wrong: every level of the pressure gauge worked out again from its own signals
  {const D=store.getDoc(PRESS_DOC).data||null, E=D?Object.entries(D.syms||{}):[], src='research/pressure (מד הלחץ): הרמה מחושבת שוב מהאותות';
    if(!D||!E.length)add('risk','נתוני הסיכון','unknown',D?'מד הלחץ רץ בלי ניירות':'מד הלחץ עוד לא רץ, ולכן אין מול מה לבדוק',src,'#health');
    else{const wrong=E.filter(([,x])=>!Array.isArray(x.signals)||pressScore(x.signals)!==x.score||pressLevel(x.score)!==x.level).length, old=age(D.at)>40;
      add('risk','נתוני הסיכון',wrong?'bad':old?'warn':'ok',wrong?`${wrong} מתוך ${E.length} ניירות: הרמה המוצגת שונה ממה שהאותות נותנים`:`${E.length} ניירות נבדקו, הרמה של כולם תואמת לאותות · חושב ${ago(D.at)}${old?', ישן מהמותר':''}`,src,'#health')}}
  // 4. the portfolios' figures move: the prices and the dollar's rate as they were last written, and the night's check of the totals
  {const Q=store.getDoc('quotes/latest').data||null, C=store.getDoc(CONSIST_DOC).data||null, ci=C?(C.runs||[]).flatMap(r=>r.items||[]):[], stale=ci.filter(x=>x.k==='stalePrice'||x.k==='noPrice').length, gaps=ci.length-stale, src='quotes/latest ובדיקת העקביות הלילית';
    if(!Q||!Q.updatedAt)add('pf','עדכון מספרי התיק','unknown','עוד לא הגיעו מחירים, ולכן אין מול מה לבדוק',src,'#health');
    else{const h=age(Q.updatedAt); add('pf','עדכון מספרי התיק',h>72?'bad':h>30||stale||gaps?'warn':'ok',`המחירים עודכנו ${ago(Q.updatedAt)}${+Q.usdIls>0?'':' · אין שער דולר'}${C?` · בדיקת העקביות (${ago(C.at)}): ${gaps} פערים, ${stale} מחירים ישנים או חסרים`:' · בדיקת העקביות עוד לא רצה'}`,src,C&&ci.length?'#health/consist':'#health')}}
  // 5. the news shows a source and a time: every article of the gathering as it is kept
  {const I=(store.getDoc('research/news').data||{}).items||null, src='research/news: הכתבות כפי שנאספו';
    if(!I||!I.length)add('news','מקור וזמן בחדשות','unknown','אין כתבות באיסוף, ולכן אין מול מה לבדוק',src,'#news');
    else{const noSrc=I.filter(i=>!i||!i.link||!i.pub).length, noAt=I.filter(i=>!i||!i.at||isNaN(Date.parse(i.at))).length;
      add('news','מקור וזמן בחדשות',noSrc||noAt?'warn':'ok',noSrc||noAt?`מתוך ${I.length} כתבות: ${noSrc} בלי מקור או בלי שם המפרסם, ${noAt} בלי זמן`:`${I.length} כתבות, לכולן מקור וזמן`,src,'#news')}}
  return out}

// ================= agent 2: the news and the model =================
// The gathering, the removal of doubles and the readings are the site's own jobs (news, newsx, world); this agent checks what
// they left and follows the model's record. It never changes what the site shows: since 29.12 the page names the
// side of every reading as a hypothesis with its record beside it (the owner's decision).
const SET_HE={hist:'דיווחי חברות',news:'ידיעות',rep:'דוחות כספיים'};
async function newsRun(store,{now}){
  const S=st(store), th=thOf(S), found=[], age=iso=>iso?(now-new Date(iso))/H:Infinity;
  const N=meta(store,'newsStatus'), NX=meta(store,'newsxStatus'), D=store.getDoc('research/news').data||{}, SC=store.getDoc('research/newsscore').data||null, items=D.items||[];
  // an article enters the gathering by its link (server/newsfeed.js); one without a link has no source that can be named
  const noLink=items.filter(i=>!i||!i.link).length, noPub=items.filter(i=>i&&!i.pub).length, seen=new Set(); let dups=0;
  for(const i of items){const k=String(i&&i.title||'').replace(/\s+/g,' ').trim().toLowerCase()+'|'+(i&&i.pub||''); if(seen.has(k))dups++; else seen.add(k)}
  if(noLink)found.push({key:'nosrc',name:'ידיעות בלי מקור מזוהה באיסוף',sev:'bad',note:`${noLink} מתוך ${items.length} ידיעות בלי קישור למקור`,src:'research/news',link:'#news'});
  // the measuring: the score is rewritten after every reading run, the trained model once a night. Switched off by the owner is not a fault
  const paused=pullOff()||(!!NX&&NX.ai===false), T=SC&&SC.know&&SC.know.train||null;
  if(!paused){if(!SC||age(SC.at)>th.maxAgeH)found.push({key:'stopped',name:'מדידת מודל החדשות נעצרה',sev:'bad',note:SC?`הציון עודכן לאחרונה לפני ${Math.round(age(SC.at))} שעות; מותר ${th.maxAgeH}`:'אין מסמך ציון',src:'research/newsscore',link:'#news'});
    else if(T&&T.at&&age(T.at)>th.maxAgeH+24)found.push({key:'train',name:'אימון מודל הכיוון לא רץ',sev:'warn',note:`אומן לאחרונה לפני ${Math.round(age(T.at))} שעות`,src:'research/newsscore › know.train',link:'#news'})}
  const live={}; for(const h of [1,5,20]){const x=SC&&SC.h&&SC.h[h]||{}; live[h]={n:x.n||0,hit:x.hitRel??x.hit??null}}
  if(live[5].n>=100&&live[5].hit!=null&&live[5].hit<th.minHit)found.push({key:'acc',name:'דיוק הכיוון של מודל החדשות מתחת לסף',sev:'bad',note:`${live[5].hit} מכל 100 על ${live[5].n} קריאות (5 ימים); הסף ${th.minHit}`,src:'research/newsscore › h.5',link:'#news'});
  // the trained model, per set and per horizon: one that once passed its own bar and no longer does, or whose coverage fell
  const passed={...(slot(S,'news').passed||{})}, train={};
  for(const set of Object.keys(SET_HE)){const t=T&&T[set]; if(!t||!t.h)continue; train[set]={};
    for(const [h,x] of Object.entries(t.h)){const sh=x.shown||{}, cal=(x.cal||[]).filter(c=>c.said!=null&&c.was!=null), k=set+':'+h;
      const c=train[set][h]={all:x.all?x.all.hit:null,hit:sh.hit??null,lo:sh.lo??null,n:sh.n||0,cover:sh.cover??null,bar:x.bar??null,pass:!!x.pass,calGap:cal.length?Math.max(...cal.map(q=>Math.abs(q.said-q.was))):null};
      if(c.pass)passed[k]=true;
      else if(passed[k])found.push({key:'pass:'+k,name:'מודל מאומן שעבר את הרף כבר לא עובר',sev:'warn',note:`${SET_HE[set]}, ${h} ימים: ${c.hit??'אין'} מכל 100 על ${c.n} קריאות, מול רף ${c.bar}`,src:`research/newsscore › know.train.${set}.h.${h}`,link:'#news'});
      if(c.pass&&c.cover!=null&&c.cover<th.minCover)found.push({key:'cover:'+k,name:'הכיסוי של המודל המאומן ירד מתחת לסף',sev:'warn',note:`${SET_HE[set]}, ${h} ימים: כיוון ב-${c.cover} מכל 100 אירועים; הסף ${th.minCover}`,src:`research/newsscore › know.train.${set}.h.${h}`,link:'#news'})}}
  tickets(store,'news',found,{now});
  const size=SC&&SC.know&&SC.know.size||{};
  return {src:'research/news, research/newsscore, מצב האיסוף והקריאה',keep:{passed},
    kpi:{items:items.length,noLink,noPub,dups,gathered:N&&N.at||null,read:NX?{at:NX.at||null,read:NX.read||0,rules:NX.rules||0,ai:NX.ai!==false}:null,paused,scoreAt:SC&&SC.at||null,calls:SC&&SC.calls||0,live,shown:SC&&SC.spoke?SC.spoke.share:null,train,trainAt:T&&T.at||null,size},
    note:`${items.length} ידיעות באיסוף (${noLink} בלי מקור, ${noPub} בלי שם מפרסם, ${dups} כפולות לפי כותרת); ${SC&&SC.calls||0} קריאות במדידה, דיוק 5 ימים ${live[5].hit??'אין נתון'} מכל 100${paused?'; הקריאה כבויה בהגדרת הבעלים':''}; ${found.length} ממצאים`}}

// ================= agent 3: development, QA and the quality of the portfolios' data =================
// It inspects and reports. It changes no code, repairs nobody's data and deletes nothing.
// ---- the acceptance round: the site's own page, without a screen, on the owner's documents ----
// the main screens on a phone and on a computer, by day and by night: a script error, an empty screen, a screen wider than
// the phone (the pane's own width: the page hides what overflows the document), colours that did not follow the theme; the same long text on two screens; a search target that leads nowhere.
// Links out of the site are not followed: the agents ask no outside address.
export async function acceptWalk(pg){
  const errs=[], F=[], add=(k,sev,where,t)=>{const f=F.find(x=>x.k===k)||(F.push({k,sev,at:[],t}),F[F.length-1]); if(!f.at.includes(where))f.at.push(where)};
  pg.on('pageerror',e=>errs.push(String(e&&e.message||e)));
  const Q=await pg.evaluate(()=>window.__ux&&window.__ux.qa?window.__ux.qa.info():null); if(!Q)return {n:0,F:[{k:'hook',sev:'warn',at:[],t:'הדף לא נתן את רשימת המסכים לבדיקה'}]};
  const texts=new Map(); let n=0;
  for(const [vw,W,Hh] of [['נייד',390,844],['מחשב',1280,900]]){await pg.setViewportSize({width:W,height:Hh});
    for(const mode of ['light','dark']){await pg.evaluate(m=>{document.documentElement.dataset.theme=m},mode);
      for(const tab of Q.main){const e0=errs.length, he=Q.he[tab]||tab, where=`${he} (${vw}, ${mode==='dark'?'לילה':'יום'})`;
        const s=await pg.evaluate(async tab=>{window.__ux.qa.open(tab); await new Promise(r=>setTimeout(r,250));
          const p=document.querySelector(`[data-pane="${tab}"]`), m=/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/.exec(getComputedStyle(document.body).backgroundColor)||[];
          return {shown:!!p&&!p.hidden&&p.offsetParent!==null,len:p?p.innerText.trim().length:0,over:p?p.scrollWidth-p.clientWidth:0,lum:m[4]==='0'||!m[1]?null:(0.2126*m[1]+0.7152*m[2]+0.0722*m[3])/255,
            txt:[...(p?p.querySelectorAll('p,li'):[])].filter(x=>x.offsetParent!==null).map(x=>x.innerText.replace(/\s+/g,' ').trim()).filter(x=>x.length>=80)}},tab);
        n++;
        if(errs.length>e0)add('err','bad',where,'שגיאת סקריפט: '+errs[e0].slice(0,120));
        if(!s.shown||s.len<20)add('empty','bad',where,'מסך ריק או שלא נפתח');
        if(W<500&&s.over>4)add('wide','warn',where,'המסך רחב מהטלפון וגולש הצידה');
        if(s.lum!=null&&(mode==='dark'?s.lum>0.5:s.lum<0.5))add('theme','warn',where,'הרקע לא התחלף עם מצב היום או הלילה');
        if(W>500&&mode==='light')for(const x of s.txt){const k=x.replace(/\d+(?:[.,]\d+)*/g,'#'), was=texts.get(k); if(was&&was!==he)add('dup','warn',`${was} + ${he}: "${k.slice(0,60)}…"`,'אותו טקסט בשני מסכים')   /* 28.12 (the security pass): the text without its figures: the finding is seen by every manager, and the page it is read from is the owner's */; else texts.set(k,he)}}}}
  const dead=await pg.evaluate(async L=>{const out=[]; for(const d of L){window.__ux.qa.open(d.tab); await new Promise(r=>setTimeout(r,80));
    if(!document.querySelector(`[data-pane="${d.tab}"]`)||(d.el&&!document.getElementById(d.el)))out.push(d.l)} return out},Q.links);
  for(const l of dead)add('link','warn',l,'יעד בחיפוש המסכים שלא מוביל לשום מקום');
  return {n,links:Q.links.length,F}}
const ACC_HE={err:'שגיאת סקריפט במסך',empty:'מסך ריק',wide:'מסך שגולש לרוחב בנייד',theme:'מסך שלא עבר למצב לילה או יום',dup:'אותו טקסט בשני מסכים',link:'קישור פנימי שבור',hook:'בדיקות הקבלה לא רצו'};

// ---- the portfolios' data: one person's documents, read as they are ----
const KIND_HE={divDup:'דיבידנד שרשום פעמיים',divMiss:'דיבידנד שהפסיק להגיע',fee:'עמלה חריגה לגודל העסקה',read:'דוח ברוקר שלא נקרא'};
export function dataFindings(docs,{now=new Date()}={}){
  const at=n=>{const k=Object.keys(docs).find(p=>p===n||p.endsWith('/'+n)); return k?docs[k]:null}, HI=at('history/main')||at('history'), {P}=docsOf(docs), out=[], day=s=>Date.parse(String(s).slice(0,10)+'T12:00:00Z')/864e5;
  for(const A of (HI&&HI.accounts)||[]){const T=(A.trades||[]).filter(t=>t&&t.date), ref=x=>`history › ${A.acct} › ${x}`, bag=new Map(), by={};
    for(const t of T.filter(t=>t.div&&t.sym)){const d=String(t.date).slice(0,10), k=`${t.sym}|${d}|${t.total??''}`; bag.set(k,(bag.get(k)||0)+1); (by[t.sym]=by[t.sym]||new Set()).add(d)}
    for(const [k,n] of bag)if(n>1){const [sym,d]=k.split('|'); out.push({k:'divDup',sev:'warn',t:`דיבידנד של ${sym} מ-${dmy(d)} רשום ${n} פעמים בחשבון ${A.acct}`,ref:ref(`${sym} ${d}`)})}
    // a security still held that paid at least three times: the statement goes on well past its usual gap and no payment came
    for(const [sym,set] of Object.entries(by)){const D=[...set].sort(); if(D.length<3||!A.through||!((P&&P.positions)||[]).some(p=>p&&p.sym===sym&&(p.acct||null)===(A.acct||null)&&+p.qty>0))continue;
      const gaps=D.slice(1).map((d,i)=>day(d)-day(D[i])).sort((a,b)=>a-b), g=gaps[Math.floor(gaps.length/2)], last=D[D.length-1];
      if(day(A.through)-day(last)>2*g+30)out.push({k:'divMiss',sev:'warn',t:`${sym} בחשבון ${A.acct}: הדיבידנד האחרון מ-${dmy(last)}, והדוח מגיע עד ${dmy(A.through)} (בדרך כלל כל ${Math.round(g)} ימים)`,ref:ref(`${sym} ${last}`)})}
    // shortcut: the fee and the price are taken to be in one currency; a fee over 2% of the trade (and at least 5) is unusual.
    // 23.12, the first live run gave 59 in one portfolio: a broker's minimum fee on small monthly buys is that account's
    // usual, so from five fee'd trades on a fee is unusual only when it is also three times the account's own median share
    const FE=T.filter(t=>!t.div&&+t.fee>0&&+t.qty&&+t.px>0).map(t=>({t,v:Math.abs(t.qty*t.px)})).map(x=>({...x,pc:x.t.fee/x.v*100})), med=FE.map(x=>x.pc).sort((a,b)=>a-b)[Math.floor(FE.length/2)];
    for(const {t,v,pc} of FE){
      if(pc>2&&+t.fee>=5&&(FE.length<5||pc>3*med))out.push({k:'fee',sev:'warn',t:`עמלה של ${(+t.fee).toFixed(2)} על עסקה של ${Math.round(v).toLocaleString('en-US')} (${pc.toFixed(1)}%) ב-${t.sym||'?'}, ${dmy(t.date)}, חשבון ${A.acct}`,ref:ref(`${t.sym||'?'} ${String(t.date).slice(0,10)}`)})}}
  return out}

async function qaRun(store,{now,page=null,walk=null}){
  const found=[], src=[], owner=store.users().find(u=>u.role==='owner');
  // 1. the acceptance round
  let acc=null, accErr=null; const docs=ownerDocs(store);
  if(docs['portfolio/main']&&docs['quotes/latest']){
    try{acc=walk?await walk():(await (page||withPage)(docs,{uid:owner?owner.id:'owner',email:owner?owner.email:'',owner:true},acceptWalk,{timeout:60000})).out}catch(e){accErr=String(e&&e.message||e).slice(0,160)}
    src.push('הדף עצמו, בלי מסך')}
  for(const f of (acc&&acc.F)||[])found.push({key:'acc:'+f.k,name:'בדיקות קבלה: '+(ACC_HE[f.k]||f.k),sev:f.sev,note:`${f.t}. איפה: ${f.at.slice(0,6).join('; ')}${f.at.length>6?` ועוד ${f.at.length-6}`:''}`,src:'בדיקות הקבלה על הדף',link:'#agents'});
  if(accErr)found.push({key:'acc:run',name:'בדיקות הקבלה לא רצו',sev:'warn',note:accErr,src:'הדף עצמו, בלי מסך',link:'#agents'});
  // 2. the data. The owner's findings are kept in full for the owner's eyes; a partner's as a kind and a count, never the contents
  const rows=[]; let mine=[];
  try{mine=dataFindings(docs,{now}); for(const f of mine)rows.push({k:f.k,own:true})}catch(e){}
  for(const u of store.users().filter(u=>u.role!=='owner'))try{for(const f of dataFindings(partnerDocs(store,u),{now}))rows.push({k:f.k,own:false})}catch(e){}
  src.push('history של כל תיק');
  for(const k of ['divDup','divMiss','fee']){const R=rows.filter(r=>r.k===k); if(!R.length)continue; const o=R.filter(r=>r.own).length;
    found.push({key:'data:'+k,name:'נתוני תיק: '+KIND_HE[k],sev:'warn',note:[o?`${o} בתיק של בעל האתר`:'',R.length-o?`${R.length-o} בתיקי שותפים`:''].filter(Boolean).join(', ')+'. הפירוט של התיק שלך במסך הסוכנים',src:'history של התיק',link:'#agents'})}
  // a statement the reading failed on, in the last week (the AI meter's own list of failures)
  const fails=meta(store,'aiFails',[]).filter(f=>/^files/.test(f.feature||'')&&(now-new Date(f.at))/H<7*24); src.push('מונה ה-AI');
  if(fails.length)found.push({key:'data:read',name:'נתוני תיק: '+KIND_HE.read,sev:'warn',note:`${fails.length} קריאות של דוחות נכשלו ב-7 הימים האחרונים (האחרונה: ${fails[0].code})`,src:'מונה ה-AI: כישלונות קריאה',link:'#ai'});
  // stale prices and figures that contradict each other are the nightly consistency check's (it opens its own incident): counted here
  const C=store.getDoc(CONSIST_DOC).data||null, ci=C?(C.runs||[]).flatMap(r=>r.items||[]):[], stale=ci.filter(x=>x.k==='stalePrice'||x.k==='noPrice').length; src.push('בדיקת העקביות הלילית');
  tickets(store,'qa',found,{now,keep:k=>(!acc&&k.startsWith('acc:')&&k!=='acc:run')});
  const accN=found.filter(f=>f.key.startsWith('acc:')).length;
  return {src:src.join(', '),keep:{detail:mine.slice(0,60)},
    kpi:{screens:acc?acc.n:null,links:acc?acc.links:null,accFound:acc?accN:null,data:rows.length,dataOwn:mine.length,readFails:fails.length,consistAt:C&&C.at||null,consist:ci.length,consistBad:C?C.bad:null,stale},
    note:`${acc?`בדיקות קבלה: ${acc.n} מסכים ו-${acc.links} יעדים פנימיים, ${accN} ממצאים`:accErr?'בדיקות הקבלה לא רצו':'בדיקות קבלה: אין תיק לבדוק עליו'}; נתוני תיק: ${rows.length} ממצאים, ${fails.length} דוחות שלא נקראו; בדיקת העקביות: ${C?`${ci.length} ממצאים (${stale} מחירים ישנים או חסרים)`:'עוד לא רצה'}`}}

// after a new version went up: the acceptance round once per build, two and a half minutes in (after the smoke test)
export function qaOnStart(store,{run,version='',delay=150e3}={}){
  if(!version||typeof run!=='function'||meta(store,'agentQaVer')===version)return null;
  const t=setTimeout(()=>{try{store.setMeta('agentQaVer',JSON.stringify(version)); run('agent-qa')}catch(e){}},delay); if(t.unref)t.unref(); return t}

// ---- the management's view ----
// what an ask carries beside its title: the text that would be sent, or the value that would change
export const askBody=r=>{try{const p=JSON.parse(r.payload||'{}'); return p.text||(p.key?`${TH_HE[p.key]||p.key}: ${p.value}`:'')}catch(e){return ''}};
const ACT_HE={merged:'איחוד חקירות על אותה שאלה',board:'כרטיס שעבר שלב בלוח',run:'סבב בדיקה',failed:'ריצה שנכשלה',ticket:'פתיחת טיקט','ticket-closed':'סגירת טיקט',ask:'בקשה לאישור',blocked:'נעצר בשער הציות',lapsed:'בקשה שיצאה מהתור',state:'שינוי מצב של חקירה',stopped:'עצירה',exposed:'פתיחת המזכרים',again:'הרצה חוזרת','read-blocked':'קריאה שנחסמה',report:'דוח שמחכה לאישור'};
// one unit's row: the name, the role, on or off, the level, the last thing it did by itself and what that cost, its open tickets
function rowOf(store,S,a,own){const s=S.a[a.id]||{}, t='agent:'+a.id, db=store.db, cost=d=>{try{return +JSON.parse(d||'{}').cost||0}catch(e){return 0}};
  const la=db.prepare('select at, action, detail from audit where target=? and uid is null order by id desc limit 1').get(t), lr=db.prepare("select at, detail from audit where target=? and uid is null and action in (?,?) order by id desc limit 1").get(t,`agent.${a.id}.run`,`agent.${a.id}.failed`);
  return {id:a.id,name:a.name,role:a.role,trig:a.trig||null,core:!!a.run,on:agentOn(store,a.id,S),sw:!!a.run&&s.on!==false,perms:a.perms.map(p=>P[p]||p),level:levelOf(S,a),canLevel:!!a.job,budget:a.budget>0?a.budget:null,cost:s.cost||0,runs:s.runs||0,last:s.last||null,
    lastAct:la?{at:la.at,what:ACT_HE[la.action.split('.').pop()]||la.action.split('.').pop(),note:(()=>{try{return String(JSON.parse(la.detail||'{}').result||'').slice(0,160)}catch(e){return ''}})()}:null,lastCost:lr?{at:lr.at,cost:cost(lr.detail)}:null,
    open:db.prepare("select count(*) n from incidents where kind='agent' and status in ('open','ack') and substr(key,1,?)=?").get(t.length+1,t+':').n,
    kpi:s.kpi||null,job:a.job||null,every:a.every||null,...(a.id==='qa'&&own?{detail:s.detail||[]}:{})}}
// 30.12: the one count of who is on and who is off. It counts the rows of the list (the lab and the ten agents), and the heads,
// the tiles and the conductor all read it from here
const unitsN=L=>{const on=L.filter(a=>a.on).length; return {all:L.length,on,off:L.length-on,text:`${L.length} ברשימה, מעבדת המחקר ו-${AGENTS.length} סוכנים: ${on} פעילים ו-${L.length-on} כבויים`}};
export function agentsView(store,viewer){ready(store); const S=st(store), own=!!viewer&&viewer.role==='owner', agents=AGENTS.map(a=>rowOf(store,S,a,own)), above=EXTRA.map(a=>rowOf(store,S,a,own));
  return {n:unitsN([...above,...agents]),off:!!S.off,since:S.since||null,th:thOf(S),thHe:TH_HE,kinds:KIND_HE,can:manager(viewer),levelHe:LEVEL_HE,actions:ACTIONS,
    agents,above,
    tickets:store.db.prepare("select id,key,name,sev,status,opened_at,closed_at,note,src,link,resolution,checked_at,verified,vnote,(select coalesce(nullif(name,''),email) from users where id=incidents.owner) ownerName from incidents where kind='agent' and (status!='closed' or closed_at>?) order by (status='closed'), sev='bad' desc, opened_at desc limit 60").all(new Date(Date.now()-14*864e5).toISOString()),
    asks:store.db.prepare("select * from agent_asks order by (status='pending') desc, id desc limit 40").all().map(({payload,...r})=>({...r,body:askBody({payload}),rule:ruleOf(r.kind)})),
    rules:RULES,map:meta(store,'agentMap',{}),
    log:auditList(store,{action:'agent.',limit:120})}}
// 24.12 "מצב היום": the manager agent's last daily round as it wrote it (what is broken, what is stuck, which data is missing
// or wrong, what needs a person, and the day's checks with their source and time), beside what is read now: the open tickets,
// the switch, the units. The KPI, the costs and the approvals are put beside it by the route (server/admin/routes.js)
export function todayView(store,viewer,{now=new Date()}={}){const V=agentsView(store,viewer), S=st(store), a=agentOf('admin'), day=(S.a.admin||{}).day||null, since=new Date(now-24*H).toISOString();
  return {at:now.toISOString(),n:V.n,off:V.off,can:V.can,day,every:a.every,late:!day||(now-new Date(day.at))/H>a.every*1.5,adminOn:agentOn(store,'admin',S),levelHe:LEVEL_HE,actions:ACTIONS,routes:ROUTES,agents:V.agents,above:V.above,
    tickets:V.tickets.filter(t=>t.status!=='closed'),closed:V.tickets.filter(t=>t.status==='closed'&&t.closed_at>=since),
    cost:{agents:[...V.agents,...V.above].reduce((t,x)=>t+x.cost,0)}}}
