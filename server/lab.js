// 23.12 (the partner's command "מעבדת מחקר פנימית", the owner: "תבצע"): the research lab. An inner layer above the ten agents:
// six researchers with one charter write memos on a question, criticise each other, and the lab's only product is a one-page
// decision memo that waits for the owners. It stands on the agents' layer (server/agents.js) and builds nothing beside it:
//   the switch     the layer's own, for the lab as a whole (unit 'lab' in EXTRA); a switch per researcher is kept here
//   the log        every run, change of state, blocked reading and decision is a row of the signed audit log (agent.lab.*)
//   the approvals  a decision memo becomes a build command, and an inquiry gets more rounds, only through agent_asks
//   the tickets    a budget that is nearly used or was reached is an incident of the centre, closed when it no longer holds
//   the cost       each call is a row of lab_runs, priced by the centre's price list, counted by the AI meter
// What is enforced here and not only asked of the model: a researcher's prompt gets another's memo only through labRead,
// whose query returns nothing until the independent round was opened; a memo, a review and a run are never updated or deleted
// (triggers); a call that could pass the inquiry's or the month's ceiling is not made. The lab reads no person's documents:
// its only inputs are what a manager typed when opening the inquiry. It sends nothing out and changes no code.
// 24.12 (Ori's command "לגבי מעבדת המחקר והחוקרים", the owner: take the commands from the mail and carry them out). The six
// researchers and the lab stay as they were; three things were fitted to the command:
//   the report     when an inquiry ends, its report leaves the lab and waits in "מחכים לאישור". Its name is the word "דוח" and
//                  the question the inquiry was opened for (reportName), and it is that same name in "אושרו" once a manager
//                  approved it, with who approved and when. A rejected report does not go there. Approving a report orders
//                  nothing and builds nothing: a command for Claude is written apart, by people. The report is shown to no
//                  user and is not mailed
//   the ceiling    its gate is cancelled: a ceiling that nobody set stops no inquiry and is never shown as "$0.00". Only a
//                  sum set in so many words still stops a call that could pass it. What was really paid is kept as before
//   who approves   a manager (the owner, or an admin with the system permission): Ori approves as a manager
// 30.12 (Ori's command 3, "מעבדת מחקר", the owner: "פקודה לביצוע"): one question is one inquiry (labOpen refuses a second one, and
// merge() folds the old doubles), a stop left by the cancelled ceiling is lifted (release), and the screen says what really
// happens: running, or stuck and why (stateOf), with what each inquiry and each researcher really cost (tally)
import {audit, auditList, coOwner} from './admin/core.js';
import {EXTRA, EXEC, RULES, ruleOf, tell, LEVEL_HE, ready as agentsReady, agentAsk, agentLog, agentOf, agentOn, agentSwitch, askBody, gate, manager, tickets} from './agents.js';
import {aiMeter} from './admin/counter.js';
import {aiPrices} from './admin/metrics.js';
import {aiThinks, aiEffort} from './newsx.js';
import {dropAdvice} from './advice.js';

// ---- the charter: one text, attached to every run ----
export const CHARTER=`אתה חוקר במעבדת המחקר הפנימית של תיק צ׳יק, אתר לתיק השקעות פרטי בעברית. המעבדה חוקרת שאלות עבור בעלי האתר; היא לא פונה למשתמשים ולא בונה דבר.
האמנה המשותפת לכל החוקרים היא ירושה של צורת חקירה, לא חיקוי של אדם:
1. חשדנות כלפי המובן מאליו. הפוך את השאלה על ראשה לפני שאתה מקבל את ניסוחה.
2. חפש קשרים בין תחומי ידע רחוקים, והיה רגיש לפרדוקסים.
3. פחות עומס: תוצר קצר וחד עדיף על דיון ארוך. מזכר שלא מקדם החלטה הוא כשל, לא תוצר.
4. נתונים אמיתיים בלבד. אין נתון: כתוב "אין נתון". אל תמציא מספרים, מקורות או תוצאות. טענה עובדתית נשענת על מקור מהרשימה שקיבלת, או מסומנת כהשערה בלי מקור.
5. בלי ייעוץ ובלי המלצות השקעה, בשום ניסוח ובשום הקשר, גם לא כדוגמה. המעבדה חוקרת שאלות ולא ממליצה על ניירות, פעולות או תזמון.
6. החדשותי הוא מבחן הערך המרכזי של תיק צ׳יק; ניהול התיק חייב להוכיח שהוא הטוב ביותר מול מתחרים; הקהילה והצ׳אט חייבים להיות נגישים ופשוטים, כולל הוספת צילומי מסך, קבצים, ידיעה או קישור בצ׳אט רגיל.
7. במזכר שלך: מה ההשערה, מה הראיות, מה ההתנגדות החזקה ביותר, ומה יגרום לך לחזור בך.
8. סימולציה היא סימולציה, לא הוכחה. אל תטען דיוק, הצלחה או ביצועים שלא נמדדו.`;
export const ROLES=[
  {id:'decision',name:'פילוסוף ההחלטה',def:'חירות, שליטה, ידיעה ופעולה. מה עושה משקיע כשהוא מאפשר לעצמו לא להתערב, ומתי עצם הניסיון לא להתערב הוא התערבות נוספת.'},
  {id:'evolution',name:'חוקר אבולוציה של שווקים ומשקיעים',def:'הסתגלות לאורך זמן, מחזורי שוק, הישרדות והיעלמות של אסטרטגיות, הרגלים וקהילות כשהסביבה משתנה.'},
  {id:'systems',name:'חוקר מערכות התיק',def:'יחסי גומלין בין תיק, חדשות, קהילה, רגש, מזומן, דיבידנדים, עמלות ויעד. מחפש תופעות שנראות נפרדות והן אותה התארגנות.'},
  {id:'science',name:'פילוסוף המדע, החתרן',def:'ההנחות הסמויות מאחורי שאלות המחקר והמדדים עצמם, כולל השערות של בעלי האתר. כל ערעור חייב לכלול הגדרה חלופית ניתנת לבדיקה.'},
  {id:'measure',name:'מהנדס מדידה וניסויים',def:'הופך רעיונות למדידה: תכנון ניסוי, מערכת תצפית, קריטריון הצלחה מוגדר מראש, והרגע הקטן שבו שתי הסברות מתחרות נפרדות.'},
  {id:'method',name:'המתודולוג, שומר האמת',def:'מעגליות בהגדרות, הסברים חלופיים, התאמת־יתר והתאהבות ברעיון. דורש קריטריון ויתור לכל השערה, ומסמן סימולציה כסימולציה, לא כהוכחה.'}];
const WHO={synth:'סינתזה',memo:'מזכר החלטה'};
const nameOf=id=>(ROLES.find(r=>r.id===id)||{}).name||WHO[id]||id;
export const ST_HE={open:'נפתחה',r1:'סבב עצמאי',r2:'סבב ביקורת',r3:'סבב תיקון',synth:'סינתזה',wait:'הדוח מחכה לאישור של אורי או שי',closed:'נסגרה'};
const stHe=s=>ST_HE[s]||(/^r\d+$/.test(s)?`סבב תיקון ${+s.slice(1)-2}`:s);
export const OUT_HE={approved:'אושרה',rejected:'נדחתה',dropped:'נזנחה'};
const ROUNDS=3, NEAR=0.8, OUT_MAX=3000;

const meta=(store,k,d=null)=>{try{return JSON.parse(store.getMeta(k)||'null')??d}catch(e){return d}};
const cfg=store=>{const C=meta(store,'lab',{}); C.r=C.r||{}; C.monthCap=+C.monthCap||0; C.inqCap=+C.inqCap||0; return C};
const S=(v,n)=>String(v==null?'':v).trim().slice(0,n);
const J=t=>{const m=String(t||'').match(/\{[\s\S]*\}/); try{return m?JSON.parse(m[0]):null}catch(e){return null}};
const src=id=>'חקירה #'+id;
const usd=n=>'$'+(+n||0).toFixed(2);
const capHe=n=>n>0?usd(n):'לא נקבעה';   // 24.12: a ceiling that was not set is said so, never "$0.00"

// the lab's unit in the agents' layer: it asks for approvals and is switched like an agent, and has no run of its own
if(!EXTRA.some(a=>a.id==='lab'))EXTRA.push({id:'lab',name:'מעבדת המחקר',role:'שישה חוקרים, דוח אחד. רצה רק לפי חקירה שמנהל פתח ואישר; הדוח מחכה לאישור של אורי או שי',perms:['ask'],asks:['lab.run','lab.report','lab.build','lab.extend'],level:'approve',budget:null,
  run:async()=>({src:'',note:'המעבדה רצה רק לפי חקירה שנפתחה'})});

const READY=new WeakSet();
function ready(store){if(READY.has(store))return; agentsReady(store);
  store.db.exec(`create table if not exists lab_inq(id integer primary key autoincrement, at text not null, by text not null, q text not null, background text, sources text, status text not null default 'open',
      outcome text, test integer not null default 0, max_rounds integer not null default 3, budget real not null default 0, exposed_at text, exposed_by text, exposed_why text, synth text, memo text, decision text, closed_at text, hold text);
    create table if not exists lab_memos(id integer primary key autoincrement, inq integer not null, researcher text not null, round integer not null, v integer not null, at text not null, body text not null, why text, flag integer not null default 0);
    create unique index if not exists lab_memo_one on lab_memos(inq,researcher,round);
    create table if not exists lab_reviews(id integer primary key autoincrement, inq integer not null, round integer not null, by text not null, target integer not null, kind text not null, reason text not null, at text not null);
    create table if not exists lab_runs(id integer primary key autoincrement, inq integer not null, researcher text not null, round integer not null, at text not null, ms integer, model text, input integer, output integer, cost real not null default 0, ok integer not null, note text);
    create table if not exists lab_hyp(id integer primary key autoincrement, inq integer, by text, text text not null, giveup text, check_by text, status text not null default 'open', note text, at text not null, updated_at text);
    create table if not exists lab_dropped(id integer primary key autoincrement, inq integer, by text, idea text not null, why text, back text, at text not null);
    create table if not exists lab_memory(id integer primary key autoincrement, researcher text not null, inq integer, kind text not null, text text not null, at text not null);
    create index if not exists lab_memory_r on lab_memory(researcher, id);`);
  if(!store.db.prepare('pragma table_info(lab_inq)').all().some(c=>c.name==='merged'))store.db.exec('alter table lab_inq add column merged integer');   // the inquiry this one was folded into
  // history is not overwritten: a change of mind is a new memo beside the old one
  for(const t of ['lab_memos','lab_reviews','lab_runs'])for(const op of ['update','delete'])
    store.db.exec(`create trigger if not exists ${t}_no_${op} before ${op} on ${t} begin select raise(abort,'${t} is append-only'); end`);
  READY.add(store)}
const inq=(store,id)=>store.db.prepare('select * from lab_inq where id=?').get(+id)||null;
const body=m=>({...m,...JSON.parse(m.body),body:undefined});
// an inquiry's cost holds what the doubles folded into it cost too
const OWN='inq in (select id from lab_inq where id=? or merged=?)';
const spent=(store,id)=>store.db.prepare(`select coalesce(sum(cost),0) c from lab_runs where ${OWN}`).get(id,id).c;
// what was paid, by researcher. An answer of "HTTP 4xx/5xx" is a refusal and is not billed; a call that ended with no token
// count and no such answer (a timeout) may have been billed, so it is counted as unknown and never as nil
const TALLY="count(*) calls, coalesce(sum(ok=0),0) failed, coalesce(sum(cost),0) cost, coalesce(sum(coalesce(input,0)=0 and coalesce(output,0)=0 and coalesce(note,'') not like '%HTTP%'),0) unknown";
const tally=(store,id)=>store.db.prepare(`select ${TALLY} from lab_runs where ${OWN}`).get(id,id);
// 24.12: what the lab really paid in one month ("2026-12"), for the KPI screen: its calls are kept here and nowhere else
export function labMonthCost(store,month){ready(store); return Math.round(store.db.prepare('select coalesce(sum(cost),0) c from lab_runs where at>=? and at<?').get(month+'-01',month+'-32').c*1e4)/1e4}
const monthSpent=(store,now=new Date())=>store.db.prepare('select coalesce(sum(cost),0) c from lab_runs where at>=?').get(new Date(now).toISOString().slice(0,7)+'-01').c;
// a row of the log: a person's action carries the person, the lab's own carries the unit
function note(store,user,what,{inq:id=null,result='',cost=0,...more}={}){
  if(user)audit(store,{user,action:'agent.lab.'+what,target:'agent:lab',detail:{src:id?src(id):'מעבדת המחקר',cost,result:String(result).slice(0,400),inq:id,...more}});
  else agentLog(store,'lab',what,{src:id?src(id):'מעבדת המחקר',cost,result,inq:id,...more})}
function move(store,I,to,user,why=''){store.db.prepare('update lab_inq set status=?, hold=null where id=?').run(to,I.id);
  note(store,user,'state',{inq:I.id,result:`מ"${stHe(I.status)}" ל"${stHe(to)}"${why?': '+why:''}`,from:I.status,to})}

// ---- the model and the price: what a call may cost at most, known before it is made ----
const pickModel=(env=process.env)=>{const L=String(env.ALLOWED_MODELS||'claude-haiku-5-5,claude-sonnet-5-5').split(',').map(s=>s.trim()).filter(Boolean); return env.LAB_MODEL||L.find(m=>/sonnet/.test(m))||L[0]};
const priceOf=(store,model)=>{const P=aiPrices(store), k=P[model]?model:Object.keys(P).find(k=>String(model).startsWith(k)); return k&&P[k].in!=null&&P[k].out!=null?P[k]:null};
const maxOut=model=>aiThinks(model)?16000:OUT_MAX;
// shortcut: a Hebrew prompt is counted as one token per 1.5 characters, above what was measured; upgrade to the provider's token count if a ceiling is ever missed
const worst=(p,model,chars)=>(Math.ceil(chars/1.5)*p.in+maxOut(model)*p.out)/1e6;
function hold(store,I,why){if(I.hold!==why){store.db.prepare('update lab_inq set hold=? where id=?').run(why,I.id); note(store,null,'stopped',{inq:I.id,result:why})} return false}
function afford(store,I,P,o){const env=o.env||process.env, model=pickModel(env), p=priceOf(store,model), C=cfg(store);
  if(!o.ask&&!env.ANTHROPIC_API_KEY)return hold(store,I,'אין מפתח AI בשרת (ANTHROPIC_API_KEY): המעבדה לא רצה');
  if(!p)return hold(store,I,`אין מחיר למודל ${model} במסך "מנועי AI": בלי מחיר אין רישום עלות, והמעבדה לא רצה`);
  const w=P.reduce((t,x)=>t+worst(p,model,x.system.length+x.prompt.length),0), sp=spent(store,I.id), mo=monthSpent(store,o.now);
  // 24.12: only a ceiling that was set in so many words stops a call; with none set the inquiry runs and its cost is kept
  if(I.budget>0&&sp+w>I.budget)return hold(store,I,`נעצרה בתקרת התקציב של החקירה: נרשמו ${usd(sp)}, השלב הבא עלול לעלות עד ${usd(w)}, והתקרה ${usd(I.budget)}`);
  if(C.monthCap>0&&mo+w>C.monthCap)return hold(store,I,`נעצרה בתקרה החודשית של המעבדה: נרשמו החודש ${usd(mo)}, השלב הבא עלול לעלות עד ${usd(w)}, והתקרה ${usd(C.monthCap)}`);
  return true}
// the alert before a ceiling and the stop at it, as the centre's incidents; closed by themselves once they no longer hold
function budgetTickets(store,now=new Date()){const C=cfg(store), found=[], mo=monthSpent(store,now);
  for(const I of store.db.prepare("select * from lab_inq where status!='closed' and status!='open' and status!='wait'").all()){const sp=spent(store,I.id);
    if(I.hold&&/תקרת התקציב/.test(I.hold))found.push({key:'over:'+I.id,name:`מעבדת המחקר: חקירה #${I.id} נעצרה בתקרת התקציב`,sev:'bad',note:I.hold,src:src(I.id),link:'#lab/'+I.id});
    else if(I.budget>0&&sp>=NEAR*I.budget)found.push({key:'near:'+I.id,name:`מעבדת המחקר: חקירה #${I.id} מתקרבת לתקרת התקציב`,sev:'warn',note:`נרשמו ${usd(sp)} מתוך ${usd(I.budget)}`,src:src(I.id),link:'#lab/'+I.id})}
  if(C.monthCap>0&&mo>=C.monthCap)found.push({key:'over:month',name:'מעבדת המחקר: התקרה החודשית נוצלה',sev:'bad',note:`נרשמו החודש ${usd(mo)} מתוך ${usd(C.monthCap)}. המעבדה לא תריץ עוד קריאה החודש`,src:'רישום העלות של המעבדה',link:'#lab'});
  else if(C.monthCap>0&&mo>=NEAR*C.monthCap)found.push({key:'near:month',name:'מעבדת המחקר: מתקרבת לתקרה החודשית',sev:'warn',note:`נרשמו החודש ${usd(mo)} מתוך ${usd(C.monthCap)}`,src:'רישום העלות של המעבדה',link:'#lab'});
  try{tickets(store,'lab',found,{now})}catch(e){}}

// ---- the independent round, enforced where the data is read ----
// The one way a researcher's prompt gets what another researcher wrote. Until the independent round was opened (all six memos
// in, or a manager closed it with a reason) and the reader handed in a memo of their own, the query itself returns nothing;
// the attempt is refused and written to the log.
export function labRead(store,id,reader){ready(store); const I=inq(store,id); if(!I)throw new Error('not_found');
  const own=store.db.prepare('select 1 from lab_memos where inq=? and researcher=? and round=1').get(I.id,reader);
  if(!I.exposed_at||!own){note(store,null,'read-blocked',{inq:I.id,who:reader,result:`נחסמה קריאה מוקדמת של "${nameOf(reader)}": ${own?'הסבב העצמאי עוד לא נפתח':'עוד לא הגיש מזכר משלו'}`}); throw new Error('sealed')}
  const open=`exists(select 1 from lab_inq i where i.id=x.inq and i.exposed_at is not null) and exists(select 1 from lab_memos o where o.inq=x.inq and o.researcher=? and o.round=1)`;
  return {memos:store.db.prepare(`select x.* from lab_memos x where x.inq=? and x.researcher!=? and ${open} order by x.id`).all(I.id,reader,reader).map(body),
    reviews:store.db.prepare(`select x.*, m.researcher as of from lab_reviews x join lab_memos m on m.id=x.target where x.inq=? and ${open} order by x.id`).all(I.id,reader)}}
// a researcher's own memory: what they kept from earlier inquiries. Nobody else's prompt gets it
const memoryOf=(store,rid)=>store.db.prepare('select kind, text, at from lab_memory where researcher=? order by id desc limit 12').all(rid).reverse();
const latest=L=>{const by=new Map(); for(const m of L)by.set(m.researcher,m); return [...by.values()]};

// ---- the prompts ----
const MEM_HE={inquiry:'חקירה קודמת',insight:'הבחנה',open:'שאלה פתוחה',dropped:'רעיון שנזנח'};
const FORM_MEMO=`{"hypothesis":"ההשערה שלך","evidence":[{"claim":"טענה עובדתית","src":"מזהה מקור מהרשימה, או null כשזו השערה בלי מקור"}],"objection":"ההתנגדות החזקה ביותר להשערה שלך","giveup":"מה יגרום לך לחזור בך","insight":"הבחנה אחת לזכור לחקירות הבאות, או ריק","open":"שאלה אחת שנותרה פתוחה, או ריק","dropped":[{"idea":"רעיון ששקלת וזנחת","why":"למה","back":"מה יצטרך להשתנות כדי לחזור אליו"}]`;
const brief=I=>{const L=JSON.parse(I.sources||'[]'); return `${I.test?'זו בדיקה פנימית של המעבדה, לא נתוני משתמשים.\n':''}שאלת החקירה: ${I.q}\n\nרקע:\n${I.background||'לא ניתן רקע.'}\n\nמקורות (רק אלה מותרים כמקור לטענה עובדתית):\n${L.length?L.map(s=>`[${s.id}] ${s.text}${s.ref?' ('+s.ref+')':''}`).join('\n'):'לא ניתנו מקורות: כל טענה עובדתית מסומנת src:null.'}`};
const memoText=m=>`${nameOf(m.researcher)} (מזהה: ${m.researcher}), סבב ${m.round}:\nהשערה: ${m.hypothesis}\nראיות: ${m.evidence.length?m.evidence.map(e=>`${e.claim} [${e.src||'השערה בלי מקור'}]`).join('; '):'לא הובאו'}\nההתנגדות החזקה: ${m.objection}\nיחזור בו אם: ${m.giveup}`;
const KIND_HE={agree:'הסכמה',object:'התנגדות',withdraw:'חזרה מעמדה'};
function prep(store,I,r,n){
  const mem=memoryOf(store,r.id), system=`${CHARTER}\n\nהתפקיד הקבוע שלך: ${r.name}. ${r.def}\nענה ב-JSON בלבד, בלי טקסט לפניו או אחריו.`;
  let prompt=brief(I)+(mem.length?`\n\nהזיכרון שלך מחקירות קודמות (שלך בלבד):\n${mem.map(x=>`- ${MEM_HE[x.kind]||x.kind}: ${x.text}`).join('\n')}`:'');
  if(n===1)return {system,prompt:prompt+`\n\nסבב עצמאי. אתה כותב לפני שראית מזכר של חוקר אחר. כתוב את המזכר שלך, עד 250 מילים ועד 5 ראיות:\n${FORM_MEMO}}`};
  const R=labRead(store,I.id,r.id), mine=store.db.prepare('select * from lab_memos where inq=? and researcher=? order by id desc limit 1').get(I.id,r.id);
  prompt+=`\n\nהמזכר שלך:\n${memoText(body(mine))}\n\nהמזכרים של החוקרים האחרים:\n${latest(R.memos).map(memoText).join('\n\n')}`;
  if(n===2)return {system,prompt:prompt+`\n\nסבב ביקורת. כתוב ביקורת אחת על כל מזכר של חוקר אחר, עד 50 מילים כל אחת. agree = הסכמה מנומקת; object = התנגדות; withdraw = אחרי קריאת המזכר הזה אתה חוזר בך מעמדתך. הסכמה בלי נימוק היא כשל, ומחלוקת אמיתית לא מעגלים.\n{"reviews":[{"target":"מזהה החוקר","kind":"agree|object|withdraw","reason":"הנימוק"}]}`};
  const at=R.reviews.filter(x=>x.of===r.id);
  return {system,prompt:prompt+`\n\nהביקורות על המזכר שלך:\n${at.length?at.map(x=>`- ${nameOf(x.by)} (${KIND_HE[x.kind]}): ${x.reason}`).join('\n'):'לא נכתבו'}\n\nסבב תיקון. כתוב את המזכר שלך מחדש, עד 250 מילים. חזרה מעמדה קודמת היא פעולה לגיטימית: המזכר הקודם נשמר, וזה נוסף כגרסה חדשה. ב-why כתוב מה שינית ולמה, או למה לא שינית.\n${FORM_MEMO},"why":"מה השתנה מול המזכר הקודם ולמה"}`}}

// ---- one call: always leaves a row of lab_runs and a row of the log, whatever happened ----
const strings=(v,out=[])=>{if(typeof v==='string')out.push(v); else if(v&&typeof v==='object')for(const x of Object.values(v))strings(x,out); return out};
const scrub=(v,c)=>typeof v==='string'?(()=>{const r=dropAdvice(v); c.n+=r.dropped; return r.text})():Array.isArray(v)?v.map(x=>scrub(x,c)):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,scrub(x,c)])):v;
async function call(store,I,who,round,P,o,take){
  const env=o.env||process.env, model=pickModel(env), p=priceOf(store,model), t0=Date.now(); let text='', usage=null, used=model, err='';
  try{
    if(o.ask){const r=await o.ask({...P,model,who,round,inq:I.id}); text=r.text; usage=r.usage||null; used=r.model||model}
    else{let r; try{r=await fetch((env.ANTHROPIC_BASE_URL||'https://api.anthropic.com')+'/v1/messages',{method:'POST',headers:{'x-api-key':env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','content-type':'application/json'},
          body:JSON.stringify({model,max_tokens:maxOut(model),...(aiEffort(model)?{output_config:{effort:'medium'}}:{}),system:P.system,messages:[{role:'user',content:P.prompt}]}),signal:AbortSignal.timeout(aiThinks(model)?240000:120000)})}
        catch(e){aiMeter({feature:'lab',model,ms:Date.now()-t0,ok:false,code:e&&e.name==='TimeoutError'?'timeout':'network',store}); throw new Error('הקריאה למודל לא הגיעה')}
      if(!r.ok){aiMeter({feature:'lab',model,ms:Date.now()-t0,ok:false,code:'HTTP '+r.status,store}); throw new Error('המודל ענה HTTP '+r.status)}
      const j=await r.json(); usage=j.usage||null; used=j.model||model; aiMeter({feature:'lab',model:used,usage,ms:Date.now()-t0,ok:true,addModel:true,store}); text=((j.content||[]).find(x=>x.type==='text')||{}).text||''}
  }catch(e){err=String(e&&e.message||e).slice(0,160)}
  const u=usage||{}, inp=(u.input_tokens||0)+(u.cache_read_input_tokens||0)+(u.cache_creation_input_tokens||0), out=u.output_tokens||0, cost=p?(inp*p.in+out*p.out)/1e6:0;
  let A=err?null:J(text), flag=0; if(!err&&!A)err='התשובה לא הייתה במבנה הנדרש';
  // advice is taken out sentence by sentence and the memo is marked for a person's review; a promised return or a person's address stops the whole answer
  if(A){const c={n:0}; A=scrub(A,c); flag=c.n; const g=gate(store,strings(A).join('.\n'),{names:false}); if(!g.ok){err='נחסם בשער הציות: '+g.why.join(', '); A=null}}
  if(A){try{err=take(A,flag)||''}catch(e){err=String(e&&e.message||e).slice(0,160)}}
  store.db.prepare('insert into lab_runs(inq,researcher,round,at,ms,model,input,output,cost,ok,note) values(?,?,?,?,?,?,?,?,?,?,?)').run(I.id,who,round,new Date().toISOString(),Date.now()-t0,String(used).slice(0,60),inp,out,cost,err?0:1,err||(flag?`${flag} משפטים הוסרו בשער הציות`:''));
  note(store,null,err?'failed':'run',{inq:I.id,who,round,cost,result:`${nameOf(who)}${round?', סבב '+round:''}: ${err||'הוגש'}`});
  if(flag||/שער הציות/.test(err))note(store,null,'blocked',{inq:I.id,who,round,result:`${nameOf(who)}: ${err||`${flag} משפטים שנשמעו כהמלצה או כתחזית מחיר הוסרו, והמזכר סומן לביקורת`}`});
  return !err}

const memoOf=(A,I)=>{const ids=new Set(JSON.parse(I.sources||'[]').map(s=>String(s.id))), sid=v=>{const k=String(v==null?'':v).replace(/[\[\]\s]/g,''); return ids.has(k)?k:null};
  return {hypothesis:S(A.hypothesis,800),evidence:(Array.isArray(A.evidence)?A.evidence:[]).slice(0,5).map(e=>({claim:S(e&&e.claim,300),src:sid(e&&e.src)})).filter(e=>e.claim),objection:S(A.objection,600),giveup:S(A.giveup,400),
    insight:S(A.insight,300),open:S(A.open,300),dropped:(Array.isArray(A.dropped)?A.dropped:[]).slice(0,3).map(d=>({idea:S(d&&d.idea,300),why:S(d&&d.why,300),back:S(d&&d.back,300)})).filter(d=>d.idea)}};
function one(store,I,r,n,P,o){return call(store,I,r.id,n,P,o,(A,flag)=>{const iso=new Date().toISOString(), db=store.db;
  if(n===2){const T=new Map(latest(labRead(store,I.id,r.id).memos.filter(m=>m.round===1)).map(m=>[m.researcher,m.id]));
    const L=(Array.isArray(A.reviews)?A.reviews:[]).map(x=>({t:T.get(String(x&&x.target||'')),kind:x&&KIND_HE[x.kind]?x.kind:null,reason:S(x&&x.reason,500)})).filter(x=>x.t&&x.kind&&x.reason);
    if(!L.length)return 'לא נכתבה אף ביקורת תקינה'; const seen=new Set();
    for(const x of L){if(seen.has(x.t))continue; seen.add(x.t); db.prepare('insert into lab_reviews(inq,round,by,target,kind,reason,at) values(?,?,?,?,?,?,?)').run(I.id,n,r.id,x.t,x.kind,x.reason,iso)} return ''}
  const m=memoOf(A,I); if(!m.hypothesis||!m.objection||!m.giveup)return 'המזכר חסר: נדרשים השערה, התנגדות ומה יגרום לחזור בו';
  const v=db.prepare('select count(*) n from lab_memos where inq=? and researcher=?').get(I.id,r.id).n+1;
  db.prepare('insert into lab_memos(inq,researcher,round,v,at,body,why,flag) values(?,?,?,?,?,?,?,?)').run(I.id,r.id,n,v,iso,JSON.stringify(m),n>2?S(A.why,500):null,flag); return ''})}

// ---- a round: the researchers who are on and have no row for it yet; true when the inquiry moved on ----
async function step(store,I,o){const db=store.db;
  if(!agentOn(store,'lab'))return hold(store,I,'המעבדה כבויה במתג');
  if(I.status==='synth')return finish(store,I,o);
  const n=+I.status.slice(1), C=cfg(store), on=r=>(C.r[r.id]||{}).on!==false, r1=()=>new Set(db.prepare('select researcher from lab_memos where inq=? and round=1').all(I.id).map(x=>x.researcher));
  const have=()=>n===2?new Set(db.prepare('select distinct by from lab_reviews where inq=? and round=2').all(I.id).map(x=>x.by)):new Set(db.prepare('select researcher from lab_memos where inq=? and round=?').all(I.id,n).map(x=>x.researcher));
  const first=r1(), part=ROLES.filter(r=>on(r)&&(n===1||first.has(r.id)));
  if(!(n===1&&I.exposed_at)){const done=have(), todo=part.filter(r=>!done.has(r.id)).map(r=>({r,P:prep(store,I,r,n)}));
    if(todo.length){if(!afford(store,I,todo.map(x=>x.P),o))return false; await Promise.all(todo.map(x=>one(store,I,x.r,n,x.P,o)))}}
  const done=have();
  if(n===1){if(!inq(store,I.id).exposed_at){
      // the memos are opened to each other only when all six are in; otherwise the round waits for another try, or for a manager to close it with a reason
      if(!ROLES.every(r=>done.has(r.id)))return hold(store,I,`הסבב העצמאי פתוח: הוגשו ${done.size} מתוך ${ROLES.length} מזכרים. אפשר להריץ שוב, או לסגור את הסבב ידנית עם נימוק`);
      db.prepare("update lab_inq set exposed_at=?, exposed_by='all', exposed_why=? where id=?").run(new Date().toISOString(),'כל ששת המזכרים הוגשו',I.id);
      note(store,null,'exposed',{inq:I.id,result:'כל ששת המזכרים העצמאיים הוגשו: המזכרים נפתחו לקריאה הדדית'})}}
  else if(!part.length||part.some(r=>!done.has(r.id)))return hold(store,I,`${stHe(I.status)}: הוגשו ${part.filter(r=>done.has(r.id)).length} מתוך ${part.length}. אפשר להריץ שוב, או לכבות חוקר שלא מגיש`);
  move(store,I,n<I.max_rounds?'r'+(n+1):'synth',null); return true}

// ---- the synthesis and the one-page decision memo; then the registers and each researcher's memory ----
async function finish(store,I,o){const db=store.db, M=latest(db.prepare('select * from lab_memos where inq=? order by id').all(I.id).map(body)), who=new Set(M.map(m=>m.researcher));
  const R=db.prepare('select x.*, m.researcher as of from lab_reviews x join lab_memos m on m.id=x.target where x.inq=?').all(I.id), obj=R.filter(x=>x.kind==='object').length;
  if(M.length<2)return hold(store,I,'אין שני מזכרים לסנתז');
  const all=`${brief(I)}\n\nהמזכרים האחרונים של החוקרים:\n${M.map(memoText).join('\n\n')}\n\nהביקורות:\n${R.length?R.map(x=>`- ${nameOf(x.by)} על ${nameOf(x.of)} (${KIND_HE[x.kind]}): ${x.reason}`).join('\n'):'לא נכתבו'}`;
  if(!I.synth){const P={system:`${CHARTER}\n\nהתפקיד שלך כאן: לסכם את החקירה בלי להכריע בה. מחלוקת שלא נפתרה נשמרת כמחלוקת, עם שני צדדים לפחות ומי בכל צד. אל תמזג מחלוקת להסכמה.\nענה ב-JSON בלבד.`,
      prompt:all+`\n\n{"agree":["נקודת הסכמה"],"disputes":[{"topic":"על מה המחלוקת","sides":[{"who":["מזהי החוקרים"],"says":"העמדה"}]}],"unknown":["מה לא ידוע"]}`};
    if(!afford(store,I,[P],o))return false;
    if(!await call(store,I,'synth',0,P,o,A=>{const L=v=>(Array.isArray(v)?v:[]).map(x=>S(x,400)).filter(Boolean).slice(0,8);
        const D=(Array.isArray(A.disputes)?A.disputes:[]).map(d=>({topic:S(d&&d.topic,300),sides:(Array.isArray(d&&d.sides)?d.sides:[]).map(s=>({who:(Array.isArray(s&&s.who)?s.who:[]).map(String).filter(x=>who.has(x)),says:S(s&&s.says,400)})).filter(s=>s.who.length&&s.says)}))
          .filter(d=>d.topic&&d.sides.length>=2&&new Set(d.sides.flatMap(s=>s.who)).size>=2).slice(0,6);
        // an objection was written in the review round and the summary holds no dispute: it is not accepted
        if(obj&&!D.length)return `הסינתזה לא שמרה אף מחלוקת, למרות ${obj} התנגדויות בסבב הביקורת: היא לא התקבלה`;
        db.prepare('update lab_inq set synth=? where id=? and synth is null').run(JSON.stringify({agree:L(A.agree),disputes:D,unknown:L(A.unknown),at:new Date().toISOString()}),I.id); return ''}))return hold(store,I,'הסינתזה לא התקבלה. אפשר להריץ שוב');
    I=inq(store,I.id)}
  if(!I.memo){const Sy=JSON.parse(I.synth), P={system:`${CHARTER}\n\nהתפקיד שלך כאן: לכתוב מזכר החלטה של עמוד אחד, עד 300 מילים, לבעלי האתר. ההחלטה שלהם, לא שלך: אל תכריע במקומם.\nענה ב-JSON בלבד.`,
      prompt:all+`\n\nהסינתזה:\nהסכמות: ${Sy.agree.join('; ')||'אין'}\nמחלוקות: ${Sy.disputes.map(d=>d.topic+' ('+d.sides.map(s=>s.who.map(nameOf).join(', ')+': '+s.says).join(' / ')+')').join('; ')||'אין'}\nלא ידוע: ${Sy.unknown.join('; ')||'אין'}\n\n{"hypothesis":"ההשערה","evidence":[{"claim":"ראיה","src":"מזהה מקור או null"}],"objection":"ההתנגדות החזקה ביותר","experiment":"הניסוי המוצע","giveup":"קריטריון ויתור","checkBy":"YYYY-MM-DD או null"}`};
    if(!afford(store,I,[P],o))return false;
    if(!await call(store,I,'memo',0,P,o,A=>{const m=memoOf(A,I), d={hypothesis:S(m.hypothesis,500),evidence:m.evidence.map(e=>({claim:S(e.claim,220),src:e.src})),objection:S(m.objection,400),experiment:S(A.experiment,500),giveup:S(m.giveup,300),checkBy:/^\d{4}-\d\d-\d\d$/.test(String(A.checkBy))?A.checkBy:null,at:new Date().toISOString()};
        if(!d.hypothesis||!d.objection||!d.experiment||!d.giveup)return 'מזכר ההחלטה חסר: נדרשים השערה, התנגדות, ניסוי מוצע וקריטריון ויתור';
        db.prepare('update lab_inq set memo=? where id=? and memo is null').run(JSON.stringify(d),I.id); return ''}))return hold(store,I,'מזכר ההחלטה לא התקבל. אפשר להריץ שוב');
    I=inq(store,I.id)}
  const iso=new Date().toISOString(), D=JSON.parse(I.memo), hyp=db.prepare('insert into lab_hyp(inq,by,text,giveup,check_by,at) values(?,?,?,?,?,?)'), mem=db.prepare('insert into lab_memory(researcher,inq,kind,text,at) values(?,?,?,?,?)');
  hyp.run(I.id,'memo',D.hypothesis,D.giveup,D.checkBy,iso);
  for(const m of M){hyp.run(I.id,m.researcher,m.hypothesis,m.giveup,null,iso);
    mem.run(m.researcher,I.id,'inquiry',`"${S(I.q,160)}": ההשערה שלי בסוף החקירה: ${S(m.hypothesis,300)}`,iso);
    if(m.insight)mem.run(m.researcher,I.id,'insight',m.insight,iso); if(m.open)mem.run(m.researcher,I.id,'open',m.open,iso)}
  for(const m of db.prepare('select * from lab_memos where inq=? order by id').all(I.id).map(body))for(const d of m.dropped||[]){
    db.prepare('insert into lab_dropped(inq,by,idea,why,back,at) values(?,?,?,?,?,?)').run(I.id,m.researcher,d.idea,d.why,d.back,iso); mem.run(m.researcher,I.id,'dropped',`${d.idea} (נזנח: ${d.why})`,iso)}
  move(store,I,'wait',null); reportAsk(store,inq(store,I.id)); return true}

// ---- 24.12: the report. Its name is the word "דוח" and the question the inquiry was opened for, in "מחכים לאישור" and, after a
// manager's yes, in "אושרו": one function gives the name to both, so it cannot differ between them ----
export const reportName=I=>`דוח ״${String(I&&I.q||'').trim()}״`;
const REPORT=['lab.report','lab.build'];   // 'lab.build' was the request's name before 24.12: one that still waits is decided the same way
const lastReportAsk=(store,id)=>store.db.prepare("select * from agent_asks where agent='lab' and kind in ('lab.report','lab.build') and src=? order by id desc limit 1").get(src(id))||null;
// the report waits for a manager from the moment the inquiry ended. It is the product of work already done, not a new action,
// so it is put in the queue also when the lab was switched off in the meantime
function reportAsk(store,I){const last=lastReportAsk(store,I.id); if(last&&last.status!=='failed'&&last.status!=='lapsed')return {id:last.id,dup:true};
  const id=Number(store.db.prepare("insert into agent_asks(at,agent,kind,what,why,src,payload) values(?,'lab','lab.report',?,?,?,?)").run(new Date().toISOString(),reportName(I).slice(0,300),'החקירה הסתיימה. הדוח מחכה לקריאה ולהחלטה של אורי או שי',src(I.id),JSON.stringify({inq:I.id})).lastInsertRowid);
  note(store,null,'report',{inq:I.id,result:`${reportName(I)}: יצא מהמעבדה ומחכה ב"מחכים לאישור"`,ask:id});
  try{tell(store,'lab.report',{title:'דוח של מעבדת המחקר מחכה לאישור',body:reportName(I),tag:'mc-lab-'+I.id,url:'/admin#wait'})}catch(e){}
  return {id}}

// 27.12: the lab's kinds on the conductor's map of rules (server/agents.js). A run spends money, so it is the one that alerts a phone
Object.assign(RULES,{
  'lab.run':{he:'ריצה של חקירה במעבדה',hard:true,to:'מעבדת המחקר: ששת החוקרים',risk:'קריאות למודל עולות כסף. מה ששולם לא חוזר',ok:'החקירה מתחילה לרוץ, והעלות בפועל נרשמת',no:'החקירה לא רצה'},
  'lab.extend':{he:'עוד סבבים לחקירה',hard:false,to:'מעבדת המחקר',risk:'כל סבב נוסף הוא עוד קריאות למודל בתשלום',ok:'מספר הסבבים של החקירה גדל',no:'מספר הסבבים נשאר כמו שהוא'},
  'lab.report':{he:'דוח של מעבדת המחקר',hard:false,to:'"אושרו"',risk:'אין: אישור של דוח אינו פקודה ולא משנה דבר באתר',ok:'הדוח עובר ל"אושרו" באותו שם, עם שם המאשר והשעה',no:'הדוח לא עובר ל"אושרו", והדחייה נרשמת עם הסיבה'}});
RULES['lab.build']=RULES['lab.report'];

// ---- the job: every inquiry that is in a round goes as far as it can ----
let BUSY=false, RUN=0;   // RUN: the inquiry that is worked on at this moment
export async function labWork(store,o={}){ready(store); if(BUSY)return {state:'כבר רץ'}; BUSY=true; let moved=0;
  // an inquiry approved while another one was running is taken in the next turn of the loop, not left behind
  try{do{const C=cfg(store), pass=new Set(C.go||[]); if(pass.size){delete C.go; store.setMeta('lab',JSON.stringify(C))}
    for(const row of store.db.prepare("select id from lab_inq where status like 'r%' or status='synth' order by id").all())if(pass.has(row.id)){RUN=row.id;
      for(let i=0;i<12;i++){const I=inq(store,row.id); if(!/^(r\d+|synth)$/.test(I.status)||!(await step(store,I,o)))break; moved++}}}while((cfg(store).go||[]).length)}
  finally{BUSY=false; RUN=0; budgetTickets(store,o.now)}
  if(o.log)o.log(`lab: ${moved} step(s)`); return {state:`${moved} שלבים הושלמו`}}

// ---- what a manager does ----
// the same question in other spacing, punctuation or vowel points is the same question
const qKey=q=>String(q||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}%]+/gu,' ').trim();
export function labOpen(store,user,b={}){ready(store); const C=cfg(store), q=S(b.q,600), bg=S(b.background,6000);
  if(q.length<10)throw new Error('short');
  const L=String(b.sources||'').split('\n').map(s=>s.trim()).filter(Boolean).slice(0,40).map((s,i)=>{const p=s.split('|').map(x=>x.trim()); return p.length>1?{id:S(p[0].replace(/[\[\]\s]/g,''),12)||'מ'+(i+1),text:S(p[1],400),ref:S(p[2],200)}:{id:'מ'+(i+1),text:S(s,400),ref:''}});
  // a person's address, advice or a promised return do not enter the lab through its question either
  const g=gate(store,[q,bg,...L.map(s=>s.text)].join('.\n'),{names:false}); if(!g.ok)throw new Error('gate:'+g.why.join(', '));
  // 30.12: a question that is being inquired into, or whose report was approved, is not opened a second time. One that was
  // rejected or dropped may be asked again
  const same=store.db.prepare("select id,q from lab_inq where status!='closed' or outcome='approved' order by id").all().find(x=>qKey(x.q)===qKey(q)); if(same)return {id:same.id,dup:true};
  // 24.12: a ceiling for this inquiry only when one was typed here or set by the owner; the owner's is the most an inquiry may get
  const rounds=Math.min(ROUNDS,Math.max(1,Math.round(+b.rounds)||ROUNDS)), want=+b.budget>0?Math.min(1000,Math.round(+b.budget*100)/100):0, budget=C.inqCap>0?Math.min(C.inqCap,want||C.inqCap):want;
  const r=store.db.prepare('insert into lab_inq(at,by,q,background,sources,test,max_rounds,budget) values(?,?,?,?,?,?,?,?)').run(new Date().toISOString(),user.email,q,bg,JSON.stringify(L),b.test?1:0,rounds,budget), id=Number(r.lastInsertRowid);
  note(store,user,'opened',{inq:id,result:`נפתחה${b.test?' כבדיקה פנימית':''}: ${S(q,120)} · ${rounds} סבבים · ${budget>0?'תקרה לחקירה '+usd(budget):'בלי תקרת תקציב'}`}); return {id}}
// 23.12 (the owner: "שגם המעבדה תעבור בתור האישורים"): a press asks, it does not run. One open request per inquiry, with what
// will run and the most it can cost; the managers are told once. Approved: the inquiry gets one pass and the job works it until
// it ends or stops; going on after a stop is a new request. Refused or not answered: not run (also not by "run a job now").
export function labGo(store,user,id){ready(store); const I=inq(store,id); if(!I)throw new Error('not_found'); if(I.status==='closed'||I.status==='wait')throw new Error('bad_status');
  const why=`${ROLES.length} חוקרים, עד ${I.max_rounds} סבבים, סינתזה ומזכר החלטה · קריאות למודל בתשלום: ${I.budget>0?'התקרה לחקירה '+usd(I.budget):'לא נקבעה תקרה לחקירה, העלות בפועל נרשמת'}, ${spent(store,I.id)>0?'נרשמו עד עכשיו '+usd(spent(store,I.id)):'עוד לא נרשמה עלות'} · ביקש ${user.email}`;
  const q=agentAsk(store,'lab',{kind:'lab.run',what:`${I.status==='open'?'להתחיל את':'להמשיך את'} חקירה #${I.id}: ${S(I.q,160)}`,why,src:src(I.id),payload:{inq:I.id}});
  return {id:I.id,ask:q.id,dup:!!q.dup}}
EXEC['lab.run']=(store,p,{runJob,by='אישור'}={})=>{const I=inq(store,p.inq); if(!I||I.status==='closed'||I.status==='wait')throw new Error('החקירה כבר לא מחכה לריצה');
  if(I.status==='open')move(store,I,'r1',null,'הריצה אושרה ב"מחכים לאישור" בידי '+by); else note(store,null,'again',{inq:I.id,result:`הרצה חוזרת ב"${stHe(I.status)}", אושרה ב"מחכים לאישור" בידי ${by}`});
  const C=cfg(store); C.go=[...new Set([...(C.go||[]),I.id])]; store.setMeta('lab',JSON.stringify(C));
  if(runJob)runJob('lab',by); return `אושר: חקירה #${I.id} רצה עד שתסתיים או תיעצר`};
// the independent round closed by hand, with a reason that is kept
export function labExpose(store,user,id,why){ready(store); const I=inq(store,id), w=S(why,300); if(!I)throw new Error('not_found'); if(I.status!=='r1'||I.exposed_at)throw new Error('bad_status'); if(w.length<5)throw new Error('why');
  if(store.db.prepare('select count(*) n from lab_memos where inq=? and round=1').get(I.id).n<2)throw new Error('few');
  store.db.prepare('update lab_inq set exposed_at=?, exposed_by=?, exposed_why=?, hold=null where id=?').run(new Date().toISOString(),user.email,w,I.id);
  note(store,user,'exposed',{inq:I.id,result:'הסבב העצמאי נסגר ידנית: '+w}); return {id:I.id}}
// more rounds than the default wait in the approvals; so does the report (24.12: by itself, from the moment the inquiry ended)
export function labExtend(store,user,id,{rounds,why=''}={}){ready(store); const I=inq(store,id), n=Math.round(+rounds); if(!I)throw new Error('not_found'); if(!/^r\d+$/.test(I.status))throw new Error('bad_status'); if(!(n>I.max_rounds&&n<=8))throw new Error('bad_value');
  return agentAsk(store,'lab',{kind:'lab.extend',what:`להאריך את חקירה #${I.id} מ-${I.max_rounds} ל-${n} סבבים`,why:S(why,200)||'בקשה ממסך המעבדה',src:src(I.id),payload:{inq:I.id,rounds:n}})}
// the report of an inquiry that ended, as it waits in the approvals (it is put there when the inquiry ends; this only makes sure)
export function labBuild(store,user,id){ready(store); const I=inq(store,id); if(!I)throw new Error('not_found'); if(I.status!=='wait')throw new Error('bad_status'); return reportAsk(store,I)}
EXEC['lab.extend']=(store,p)=>{const I=inq(store,p.inq); if(!I||!/^r\d+$/.test(I.status))throw new Error('אפשר להאריך רק חקירה שנמצאת בסבב'); store.db.prepare('update lab_inq set max_rounds=? where id=?').run(+p.rounds,I.id); return `מספר הסבבים של חקירה #${I.id} הוגדל ל-${+p.rounds}`};
// a manager's yes: the report moves to "אושרו" under the same name, with who approved it and when. Nothing is built or ordered by it
EXEC['lab.report']=EXEC['lab.build']=(store,p,{by='מנהל',email=''}={})=>{const I=inq(store,p.inq); if(!I||I.status!=='wait')throw new Error('הדוח כבר לא מחכה להחלטה'); const iso=new Date().toISOString();
  store.db.prepare("update lab_inq set outcome='approved', closed_at=?, decision=? where id=?").run(iso,JSON.stringify({outcome:'approved',at:iso,by:email||by,name:by,via:'מחכים לאישור'}),I.id); move(store,I,'closed',null,`הדוח אושר בידי ${by}`);
  return `הדוח אושר בידי ${by} ועבר ל"אושרו". אישור הדוח אינו פקודה: הוא לא בונה ולא משנה דבר`};
// closed without approval: rejected (a manager's word) or dropped. "Approved" has one way only, the approvals
export function labClose(store,user,id,{outcome,why='',back=''}={}){ready(store); const I=inq(store,id), w=S(why,300); if(!I)throw new Error('not_found'); if(I.status==='closed')throw new Error('bad_status');
  if(outcome==='approved'){note(store,user,'build-blocked',{inq:I.id,result:'ניסיון לאשר דוח שלא דרך "מחכים לאישור" נעצר'}); throw new Error('needs_approval')}
  if(!OUT_HE[outcome])throw new Error('bad_value'); if(outcome==='rejected'&&!manager(user))throw new Error('permission_denied'); if(w.length<5)throw new Error('why');
  const iso=new Date().toISOString();
  store.db.prepare('update lab_inq set outcome=?, closed_at=?, decision=? where id=?').run(outcome,iso,JSON.stringify({outcome,at:iso,by:user.email,name:user.name||user.email,why:w}),I.id); move(store,I,'closed',user,`${OUT_HE[outcome]}: ${w}`);
  // what this inquiry still had in the queue leaves it with the reason: nothing is left to approve by mistake
  store.db.prepare("update agent_asks set status=?, by=?, decided_at=?, result=? where agent='lab' and src=? and status='pending'").run(outcome==='rejected'?'rejected':'lapsed',user.email,iso,`${outcome==='rejected'?'נדחה':'החקירה נסגרה כנזנחה'}: ${w}`.slice(0,200),src(I.id));
  if(outcome==='dropped')store.db.prepare('insert into lab_dropped(inq,by,idea,why,back,at) values(?,?,?,?,?,?)').run(I.id,I.by,S(I.q,300),w,S(back,300),iso);
  budgetTickets(store); return {id:I.id}}
// an inquiry that ended has its report in the queue (also one that ended before 24.12); a report a manager rejected there
// closes its inquiry as rejected, and does not go to "אושרו"
// 27.12 (the owners' updated list of the agents: "רישום עלות בפועל, בלי שער תקציב חוסם"): an inquiry that the cancelled gate stopped
// when no ceiling was set is no longer held, and its ticket closes with that reason and the time
const FREED='שער התקציב בוטל: בלי תקרה שנקבעה במפורש שום חקירה לא נעצרת';
function release(store){const F=store.db.prepare(`select id from lab_inq where (budget<=0 and hold like '%תקרת התקציב של החקירה%')${cfg(store).monthCap>0?'':" or hold like '%בתקרה החודשית של המעבדה%'"}`).all(); if(!F.length)return;
  for(const {id} of F){store.db.prepare('update lab_inq set hold=null where id=?').run(id);
    store.db.prepare("update incidents set resolution=? where key=? and status in ('open','ack')").run(FREED,'agent:lab:over:'+id);
    note(store,null,'state',{inq:id,result:'העצירה בתקרת התקציב הוסרה. '+FREED})}
  budgetTickets(store)}
// 30.12: the doubles that were opened before labOpen refused them. Only an inquiry with no memo is folded, so nothing that a
// researcher wrote is closed; it stays with its own page and log, and its calls count in the one that goes on
function merge(store){const db=store.db, go=new Set(cfg(store).go||[]), by=new Map();
  for(const I of db.prepare("select i.*, (select count(*) from lab_memos m where m.inq=i.id) memos from lab_inq i where status!='closed' or outcome='approved'").all()){const k=qKey(I.q); by.set(k,[...(by.get(k)||[]),I])}
  for(const L of by.values()){if(L.length<2)continue; const n=I=>JSON.parse(I.sources||'[]').length; L.sort((a,b)=>b.memos-a.memos||a.test-b.test||n(b)-n(a)||a.id-b.id); const K=L[0];
    for(const I of L.slice(1)){if(I.memos||I.status==='wait'||I.status==='closed'||I.id===RUN||go.has(I.id))continue; const iso=new Date().toISOString(), why=`אותה שאלה כמו חקירה #${K.id}: מוזגה אליה`;
      db.prepare("update lab_inq set outcome='merged', merged=?, closed_at=?, decision=? where id=?").run(K.id,iso,JSON.stringify({outcome:'merged',at:iso,name:'המעבדה',why}),I.id);
      db.prepare('update lab_inq set merged=? where merged=?').run(K.id,I.id); move(store,I,'closed',null,why);
      db.prepare("update agent_asks set status='lapsed', decided_at=?, result=? where agent='lab' and src=? and status='pending'").run(iso,why,src(I.id));
      note(store,null,'merged',{inq:K.id,result:`חקירה #${I.id} על אותה שאלה מוזגה לכאן`})}}}
// ---- 30.12: what really happens with an inquiry now: running, waiting for a word, or stuck and why ----
const failHe=n=>/HTTP 40[13]/.test(n)?`המודל דחה את מפתח ה-AI של האתר (${/HTTP \d+/.exec(n)[0]})`:n;
function stateOf(store,I){const s=(k,he,why='')=>({k,he,why}); if(I.status==='closed'||I.status==='wait')return s(I.status,stHe(I.status));
  if(RUN===I.id)return s('run','רצה עכשיו: '+stHe(I.status)); if((cfg(store).go||[]).includes(I.id))return s('queue','אושרה, מחכה לתורה');
  const ask=store.db.prepare("select 1 from agent_asks where agent='lab' and kind='lab.run' and src=? and status='pending'").get(src(I.id));
  // a double folded into an inquiry that never ran may have run and failed itself
  if(I.status==='open'){const f=store.db.prepare(`select note from lab_runs where ok=0 and ${OWN} order by at desc limit 1`).get(I.id,I.id), y=f?`ניסתה לרוץ ונכשלה. סיבת הכישלון: ${failHe(f.note||'לא נרשמה')}`:'';
    return ask?s('ask','מחכה לאישור ריצה',y):f?s('stuck','תקועה, הריצה נכשלה',y):s('open','נפתחה, עוד לא רצה')}
  // the last failure of each researcher who has not answered yet in this round
  const rd=+I.status.slice(1)||0, F=store.db.prepare(`select note, max(at) at from lab_runs a where inq=? and round=? and ok=0 and not exists(select 1 from lab_runs b where b.inq=a.inq and b.round=a.round and b.researcher=a.researcher and b.ok=1) group by researcher`).all(I.id,rd);
  const why=[I.hold||'לא רצה עכשיו. כדי להמשיך מבקשים אישור לריצה',F.length?`סיבת הכישלון: ${[...new Set(F.map(f=>failHe(f.note||'לא נרשמה')))].slice(0,3).join('; ')}`:''].filter(Boolean).join('. ');
  return ask?s('ask','תקועה, מחכה לאישור להמשיך',why):s('stuck','תקועה ב'+stHe(I.status),why)}
function settle(store){release(store); merge(store); for(const I of store.db.prepare("select * from lab_inq where status='wait'").all()){
  const a=lastReportAsk(store,I.id); if(!a||a.status==='failed'||a.status==='lapsed'){reportAsk(store,I); continue} if(a.status!=='rejected')continue;
  store.db.prepare('update lab_inq set outcome=?, closed_at=?, decision=? where id=?').run('rejected',a.decided_at,JSON.stringify({outcome:'rejected',at:a.decided_at,by:a.by,name:(store.users().find(u=>u.email===a.by)||{}).name||a.by,via:'מחכים לאישור',why:String(a.result||'').replace(/^נדחה: /,'')}),I.id); move(store,I,'closed',null,'הדוח נדחה ב"מחכים לאישור"')}}
export function labSwitch(store,user,id,on,ip=''){ready(store); if(id==='lab')return agentSwitch(store,user,'lab',on,ip);
  if(!ROLES.some(r=>r.id===id))throw new Error('not_found'); const C=cfg(store); (C.r[id]=C.r[id]||{}).on=!!on; store.setMeta('lab',JSON.stringify(C));
  note(store,user,'switch',{result:`${nameOf(id)}: ${on?'הודלק':'כובה'}`,who:id}); return {id,on:!!on}}
// the ceilings are the owner's alone. 24.12: 0 means that none is set, and then nothing is stopped
export function labConfig(store,user,b={}){ready(store); if(!coOwner(user))throw new Error('permission_denied'); const C=cfg(store), v=x=>{const n=+x; if(!(n>=0&&n<=1000))throw new Error('bad_value'); return Math.round(n*100)/100};
  if(b.monthCap!=null)C.monthCap=v(b.monthCap); if(b.inqCap!=null)C.inqCap=v(b.inqCap); store.setMeta('lab',JSON.stringify(C));
  note(store,user,'config',{result:`תקרה חודשית: ${capHe(C.monthCap)}, תקרה לחקירה: ${capHe(C.inqCap)}`}); budgetTickets(store); return {monthCap:C.monthCap,inqCap:C.inqCap}}
const HYP_HE={open:'פתוחה',confirmed:'אוששה',refuted:'הופרכה',dropped:'נזנחה'};
export function labHyp(store,user,id,{status,note:n='',back=''}={}){ready(store); const h=store.db.prepare('select * from lab_hyp where id=?').get(+id); if(!h)throw new Error('not_found'); if(!HYP_HE[status])throw new Error('bad_value');
  const iso=new Date().toISOString(); store.db.prepare('update lab_hyp set status=?, note=?, updated_at=? where id=?').run(status,S(n,300),iso,h.id);
  if(status==='dropped'&&h.status!=='dropped')store.db.prepare('insert into lab_dropped(inq,by,idea,why,back,at) values(?,?,?,?,?,?)').run(h.inq,h.by,h.text,S(n,300),S(back,300),iso);
  note(store,user,'hypothesis',{inq:h.inq,result:`השערה #${h.id}: ${HYP_HE[h.status]} ← ${HYP_HE[status]}${n?': '+S(n,200):''}`}); return {id:h.id,status}}

// ---- the management's view ----
// a report's request carries the report's name wherever it is listed (also one that was asked for under the old wording)
const asksOf=(store,where='',...a)=>store.db.prepare(`select id,at,kind,what,why,src,status,by,decided_at,result from agent_asks where agent='lab' ${where} order by (status='pending') desc, id desc limit 40`).all(...a)
  .map(q=>{const I=REPORT.includes(q.kind)?inq(store,+(/#(\d+)/.exec(q.src||'')||[])[1]||0):null; return I?{...q,what:reportName(I),report:true}:q});
const SAMPLE_Q='מה פירוש 80% הצלחה בניבוי חדשות (כיוון, טווח, כיול ביטחון או תועלת להחלטה), ואיך מודדים זאת בלי דליפת מידע מהעתיד ובלי לרמות?';
function sample(store){const D=store.getDoc('research/newsscore').data||{}, L=[], add=(t,ref)=>L.push(`נ${L.length+1} | ${t} | ${ref}`), SET={hist:'דיווחי חברות',news:'ידיעות',rep:'דוחות כספיים'};
  for(const h of [1,5,20]){const x=D.h&&D.h[h]; if(x&&x.n)add(`כיוון בפועל, ${h} ימים: ${x.hitRel??x.hit} מכל 100 על ${x.n} קריאות`,'research/newsscore › h.'+h)}
  for(const [k,t] of Object.entries(D.know&&D.know.train||{}))if(t&&t.h)for(const [h,x] of Object.entries(t.h)){const s=x.shown||{}; if(s.n)add(`מודל מאומן, ${SET[k]||k}, ${h} ימים: ${s.hit} מכל 100 כשמוצג כיוון (${s.n} קריאות, כיסוי ${s.cover??'אין נתון'} מכל 100), רף ${x.bar??'אין נתון'}, ${x.pass?'עובר':'לא עובר'}`,`research/newsscore › know.train.${k}.h.${h}`)}
  for(const [k,x] of Object.entries(D.know&&D.know.size||{}))if(x&&x.n)add(`טווח התנועה ביום דוח, ${k==='il_earn'?'תל אביב':'ארה״ב'}: ${x.cover} מכל 100 על ${x.n} דוחות`,'research/newsscore › know.size.'+k);
  return {q:SAMPLE_Q,background:'חקירת דוגמה של המעבדה. המקורות הם המדידות של האתר עצמו על מודל החדשות, כפי שהן רשומות עכשיו. אין כאן נתוני משתמשים.',sources:L.join('\n')}}
export function labView(store,user,{env=process.env,now=new Date()}={}){ready(store); settle(store); const C=cfg(store), db=store.db, model=pickModel(env), p=priceOf(store,model), mo=monthSpent(store,now);
  const cost=Object.fromEntries(db.prepare(`select researcher, ${TALLY} from lab_runs group by researcher`).all().map(r=>[r.researcher,r])), memN=Object.fromEntries(db.prepare('select researcher, count(*) n from lab_memory group by researcher').all().map(r=>[r.researcher,r.n]));
  return {on:agentOn(store,'lab'),keyOff:!env.ANTHROPIC_API_KEY,model,price:p?{in:p.in,out:p.out,def:!!p.def}:null,owner:coOwner(user),can:manager(user),tabs:tabsOf(store),
    // the dearest a call can be, and so a whole default inquiry (six memos, six reviews, six rewrites, the synthesis and the decision memo)
    worst:p?{call:worst(p,model,9000),inquiry:(ROLES.length*ROUNDS+2)*worst(p,model,9000)}:null,
    caps:{month:C.monthCap,inq:C.inqCap},month:{spent:mo,near:C.monthCap>0&&mo>=NEAR*C.monthCap,over:C.monthCap>0&&mo>=C.monthCap},charter:CHARTER,sample:sample(store),stHe:ST_HE,outHe:OUT_HE,hypHe:HYP_HE,kindHe:KIND_HE,
    researchers:ROLES.map(r=>({...r,on:(C.r[r.id]||{}).on!==false,...{calls:0,failed:0,cost:0,unknown:0,...cost[r.id]},runs:(cost[r.id]||{}).calls||0,memory:memN[r.id]||0})),
    inquiries:db.prepare('select i.id,i.at,i.by,i.q,i.status,i.outcome,i.test,i.max_rounds,i.budget,i.hold,(select count(*) from lab_memos m where m.inq=i.id) memos,(select group_concat(id) from lab_inq x where x.merged=i.id) merged from lab_inq i where i.merged is null order by i.id desc limit 100').all().map(i=>({...i,...tally(store,i.id),statusHe:stHe(i.status),state:stateOf(store,i)})),
    asks:asksOf(store),hyps:db.prepare('select * from lab_hyp order by id desc limit 100').all(),dropped:db.prepare('select * from lab_dropped order by id desc limit 100').all(),
    total:db.prepare(`select coalesce(sum(cost),0) c, count(*) n, ${TALLY} from lab_runs`).get()}}
// ---- 24.12: the two tabs under the lab. "מחכים לאישור": everything that waits for a manager's yes or no, the reports first,
// each report with its one-page memo; "אושרו": the reports that were approved, under the very same name, with who approved
// each and when. Nothing here is shown to a user of the site ----
const tabsOf=store=>({wait:store.db.prepare("select count(*) n from agent_asks where status='pending'").get().n,approved:store.db.prepare("select count(*) n from lab_inq where status='closed' and outcome='approved'").get().n
  +new Set(store.db.prepare("select id,agent,kind,src,status from agent_asks where status in ('done','failed') and kind not in ('lab.report','lab.build')").all().map(q=>runKey(store,q)||q.id)).size});
// what makes two approved runs the same line: the agent, or (30.12, Ori's command 3) the lab's inquiry, with the doubles that were folded into it
const runKey=(store,q)=>{if(q.kind==='run')return q.agent+'|'+q.status; if(q.kind!=='lab.run')return null; const id=+(/#(\d+)/.exec(q.src||'')||[])[1]||0; return 'lab#'+((inq(store,id)||{}).merged||id)+'|'+q.status};
// 30.12: every approved run of an agent is a request of its own, so "אושרו" filled with the same line. One row per agent and outcome: the newest, with the count and every run's approver and hour
const mergeRuns=(store,L)=>{const M=new Map(); return L.filter(q=>{const k=q.status==='rejected'?null:runKey(store,q); if(!k)return true; const r={approver:q.approver,at:q.decided_at,result:q.result}, m=M.get(k); if(m){m.runs.push(r); return false} q.runs=[r]; M.set(k,q); return true})};
export function approvalsView(store,user){ready(store); settle(store); const db=store.db, P=v=>{try{return v?JSON.parse(v):null}catch(e){return null}};
  const rep=I=>({inq:I.id,name:reportName(I),q:I.q,test:!!I.test,opener:I.by,opened:I.at,memo:P(I.memo),cost:spent(store,I.id)});
  const wait=db.prepare("select * from agent_asks where status='pending' order by id").all().map(({payload,...q})=>{const p=P(payload)||{}, I=q.agent==='lab'&&REPORT.includes(q.kind)?inq(store,p.inq):null, a=agentOf(q.agent);
    return {...q,agentName:a?a.name:q.agent,body:askBody({payload}),rule:ruleOf(q.kind),report:I?rep(I):null,what:I?reportName(I):q.what,inq:q.agent==='lab'?p.inq||null:null}});
  // 27.12: what was decided and is not a report: an approval keeps the name it waited with, who approved and when; a rejection keeps its reason
  const names=Object.fromEntries(store.users().map(u=>[u.email,u.name||u.email]));
  const decided=mergeRuns(store,db.prepare("select id,at,agent,kind,what,why,src,status,by,decided_at,result from agent_asks where status in ('done','failed','rejected') and not (kind in ('lab.report','lab.build') and status!='rejected') order by decided_at desc, id desc limit 1000").all().map(q=>({...q,agentName:(agentOf(q.agent)||{}).name||q.agent,approver:names[q.by]||q.by||'לא נרשם',rule:ruleOf(q.kind)})));
  const approved=db.prepare("select * from lab_inq where status='closed' and outcome='approved' order by closed_at desc, id desc limit 200").all().map(I=>{const d=P(I.decision)||{}, a=d.by?null:lastReportAsk(store,I.id);
    return {...rep(I),at:d.at||I.closed_at,approver:d.name||d.by||(a&&a.by)||'לא נרשם',email:d.by||(a&&a.by)||null}});
  return {can:manager(user),wait:[...wait.filter(q=>q.report),...wait.filter(q=>!q.report)],approved,done:decided.filter(q=>q.status!=='rejected'),rejected:decided.filter(q=>q.status==='rejected'),
    rules:RULES,map:(()=>{try{return JSON.parse(store.getMeta('agentMap')||'{}')}catch(e){return {}}})(),tabs:tabsOf(store),levelHe:LEVEL_HE}}
export function labInquiry(store,id){ready(store); settle(store); const I=inq(store,id); if(!I)throw new Error('not_found'); const db=store.db, P=v=>{try{return v?JSON.parse(v):null}catch(e){return null}};
  return {inq:{...I,statusHe:stHe(I.status),report:I.memo?reportName(I):null,sources:P(I.sources)||[],synth:P(I.synth),memo:P(I.memo),decision:P(I.decision),...tally(store,I.id),state:stateOf(store,I),doubles:db.prepare('select id from lab_inq where merged=?').all(I.id).map(x=>x.id)},
    roles:ROLES.map(r=>({id:r.id,name:r.name})),names:{...Object.fromEntries(ROLES.map(r=>[r.id,r.name])),...WHO},
    memos:db.prepare('select * from lab_memos where inq=? order by round, id').all(I.id).map(body),
    reviews:db.prepare('select x.*, m.researcher as of from lab_reviews x join lab_memos m on m.id=x.target where x.inq=? order by x.id').all(I.id),
    runs:db.prepare(`select * from lab_runs where ${OWN} order by id`).all(I.id,I.id),
    who:db.prepare(`select researcher, ${TALLY} from lab_runs where ${OWN} group by researcher order by min(id)`).all(I.id,I.id),
    costBy:db.prepare('select researcher, round, count(*) calls, sum(input) input, sum(output) output, sum(cost) cost, sum(ok=0) failed from lab_runs where '+OWN+' group by researcher, round order by round=0, round, researcher').all(I.id,I.id),
    asks:asksOf(store,'and src=?',src(I.id)),log:auditList(store,{action:'agent.lab.',limit:1000}).filter(r=>r.detail&&r.detail.inq===I.id)}}
