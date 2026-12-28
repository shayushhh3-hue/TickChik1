// 1.11 TikChik Management Center, stage E: the management's intelligence.
//   TikChik Radar: detectors over what the site already keeps (the usage, the server's counters, the AI meter, the
//     tickets, the news, the prices). Each finding says what happened, since when, how wide, who or what it touches,
//     where it comes from, how serious, a possible cause (marked as such) and what to check; and whether it is a measured
//     fact or a suspicion. A finding stays open while its condition holds and closes by itself when it is gone, unless a
//     person took it.
//   Voice of Users: the tickets, read for the five main pains of the period, their trend, how many people, how serious,
//     a single complaint apart from a recurring one, the features asked for, the frustration.
//   TikChik Intelligence: an assistant for the management that answers from the figures of the management center only,
//     within the asker's permissions, with its conclusion, the supporting data, the range, the sources, how sure, and an
//     action only when justified. It has no tools: it cannot change, delete or grant anything. A number in its answer
//     that is not in the facts is flagged.
import {ilParts} from '../../shared/market.js';
import {audit, can} from './core.js';
import {countersSince, aiMeter, bump} from './counter.js';
import {executive, product, rangeOf, K_ANON, aiCost} from './metrics.js';
import {incidents, newsOps, aiOps, FEAT_HE} from './ops.js';
import {supportStats, ticketsList, TOPIC_HE, roadmapList, business} from './biz.js';
import {healthCheck, pullOff} from '../health.js';
import {aiThinks, SCORE_DOC} from '../newsx.js';
import {todayView} from '../agents.js';
import {approvalsView} from '../lab.js';
import {kpiView} from './kpi.js';
import {TARGET} from '../fwd.js';

const DAY=864e5, now=()=>new Date().toISOString(), today=()=>ilParts(new Date()).iso;
const addD=(d,n)=>ilParts(new Date(Date.parse(d+'T12:00:00Z')+n*DAY)).iso;
const sum=L=>L.reduce((a,r)=>a+(+r.n||0),0);
const meta=(store,k,d=null)=>{try{return JSON.parse(store.getMeta(k)||'null')??d}catch(e){return d}};

export function intelSchema(store){
  store.db.exec(`create table if not exists radar(id integer primary key autoincrement, key text not null, kind text not null, title text not null, sev text not null, verified integer not null default 0,
      started_at text not null, last_seen text not null, scope text, affected text, source text, cause text, action text, data text, status text not null default 'open', owner text, resolution text,
      auto integer not null default 1, closed_at text, updated_at text not null);
    create index if not exists radar_open on radar(status, key);
    create table if not exists intel_log(id integer primary key autoincrement, uid text not null, at text not null, q text not null, a text);`)}

// ================= the radar =================
const usageOf=(store,u)=>{const d=store.getDoc(u.role==='owner'?'usage/main':`data/users/${u.id}/usage`); return d.exists&&d.data&&d.data.days||{}};
function activeUsers(store,from,to){return store.db.prepare('select count(distinct uid) n from active_days where day>=? and day<=?').get(from,to).n}
const DETECT=[
  // a part of the site used much less this week than in the three weeks before (needs three active people, or one
  // person's habits would show)
  {kind:'usage',run:(store,ctx)=>{const t=today(), wFrom=addD(t,-6), pFrom=addD(t,-27), pTo=addD(t,-7); if(activeUsers(store,pFrom,t)<K_ANON)return [];
    const cur={}, prev={}; for(const u of store.users()){for(const [d,D] of Object.entries(usageOf(store,u))){const T=d>=wFrom&&d<=t?cur:d>=pFrom&&d<=pTo?prev:null; if(!T)continue; for(const [k,n] of Object.entries(D||{}))T[k]=(T[k]||0)+(+n||0)}}
    const cat=ctx.cat||{tabs:{},secs:{}}; const name=k=>{const [a,b]=[k.slice(0,k.indexOf(':')),k.slice(k.indexOf(':')+1)]; return a==='tab'?(cat.tabs[b]||b):a==='s'?(cat.secs[b]||b):k};
    return Object.keys(prev).filter(k=>prev[k]/3>=10&&(cur[k]||0)<=prev[k]/3*0.5).map(k=>{const was=Math.round(prev[k]/3), is=cur[k]||0, drop=Math.round(100*(1-is/was));
      return {key:'usage:'+k,title:`ירידה חדה בשימוש: ${name(k)}`,sev:drop>=80?'bad':'warn',verified:0,scope:`${is} שימושים השבוע, מול ממוצע ${was} בשבוע בשלושת השבועות הקודמים (ירידה של ${drop}%)`,
        affected:'כל המשתמשים שמשתמשים בחלק הזה',source:'מסמכי השימוש של המשתמשים (סיכום בלי שמות)',cause:'אפשרי: שינוי בגרסה האחרונה שהזיז או הסתיר את החלק, תקלה בו, או שינוי עונתי. לא אומת.',
        action:`לפתוח את החלק באתר ולוודא שהוא עובד; לבדוק במודיעין מוצר אם המעברים אליו ירדו; לבדוק פניות בנושא`,data:{was,is,k}}})}},
  // the server's own errors today against the days before
  {kind:'errors',run:store=>{const t=today(), n=sum(countersSince(store,'rt_5xx',t,t)), base=sum(countersSince(store,'rt_5xx',addD(t,-7),addD(t,-1)))/7; if(n<10||n<3*Math.max(1,base))return [];
    const by={}; for(const r of countersSince(store,'rt_5xx',t,t))by[r.key]=(by[r.key]||0)+r.n; const top=Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,3);
    return [{key:'errors',title:'עלייה פתאומית בשגיאות שרת',sev:n>=100?'bad':'warn',verified:1,scope:`${n} בקשות נכשלו היום, מול ממוצע ${Math.round(base)} ביום בשבוע שלפני`,affected:'האזורים: '+top.map(([k,v])=>`${k} (${v})`).join(', '),
      source:'מדידת הבקשות של השרת',cause:'אפשרי: שינוי בגרסה האחרונה, ספק חיצוני שלא עונה, או עומס. לא אומת.',action:'לבדוק את יומן השרת ב-Railway סביב השעה שהתחילו השגיאות; לבדוק במסך התקינות אילו אזורים',data:{n,base:Math.round(base),top}}]}},
  // many people stuck on the same step of a new account (from what is in their accounts)
  {kind:'stuck',run:(store,ctx)=>{if(!ctx.funnel)return []; const F=Object.fromEntries(ctx.funnel.map(s=>[s.k,s]));
    const out=[]; const step=(a,b,l)=>{const A=F[a]&&F[a].n, B=F[b]&&F[b].n; if(A>=3&&(A-B)>=Math.max(3,A*0.5))out.push({key:'stuck:'+b,title:`משתמשים נתקעים: ${l}`,sev:'warn',verified:1,
      scope:`${A-B} מתוך ${A} ש${F[a].l.replace(/^[^ ]+ /,'')} לא ${l}`,affected:`${A-B} משתמשים`,source:'מה שקיים בחשבונות (אותם שלבים שמסך הבית מציע)',cause:'אפשרי: השלב לא ברור, או קשה לבצע בטלפון. לא אומת.',
      action:'לעבור על השלב כמשתמש חדש; לבדוק פניות בנושא; לשקול הסבר או ברירת מחדל טובה יותר',data:{from:A,to:B}})};
    step('acct','pf','הזינו תיק'); step('pf','cost','השלימו מחירי קנייה'); step('pf','targets','קבעו יעדי הקצאה'); return out}},
  // the AI's tokens in the last day against the week before
  {kind:'aicost',run:store=>{const t=today(), y=addD(t,-1), tok=k=>sum(countersSince(store,'ai_in',k[0],k[1]))+sum(countersSince(store,'ai_out',k[0],k[1]));
    const n=tok([t,t]), base=tok([addD(t,-7),y])/7; if(n<200000||n<2*Math.max(1,base))return [];
    const by={}; for(const k of ['ai_in','ai_out'])for(const r of countersSince(store,k,t,t)){const f=r.key.split('|')[0]; by[f]=(by[f]||0)+r.n}
    const top=Object.entries(by).sort((a,b)=>b[1]-a[1])[0]; const c=aiCost(store,t,t);
    return [{key:'aicost',title:'עלייה חדה בצריכת ה-AI',sev:n>=5*base?'bad':'warn',verified:1,scope:`${n.toLocaleString('en-US')} טוקנים היום, מול ממוצע ${Math.round(base).toLocaleString('en-US')} ביום בשבוע שלפני${c.total!=null?` · עלות היום $${c.total.toFixed(2)}`:''}`,
      affected:top?`בעיקר ${FEAT_HE[top[0]]||top[0]}`:'',source:'מונה ה-AI לפי פיצ׳ר',cause:'אפשרי: הרבה כתבות חדשות לקריאה, קובץ גדול, או ניסיונות חוזרים אחרי כשלונות. לא אומת.',
      action:'לבדוק במסך מנועי AI איזה פיצ׳ר עלה ואם יש כשלונות חוזרים; לשקול תקרה יומית',data:{n,base:Math.round(base),top}}]}},
  // the news: the reading falls behind, or most sources fail
  {kind:'news',run:store=>{const N=newsOps(store), out=[], R=N.reading;
    if(R.waiting!=null&&R.waiting>=150)out.push({key:'news:backlog',title:'צ׳יקו לא מספיק לקרוא את הכתבות',sev:R.waiting>=400?'bad':'warn',verified:1,scope:`${R.waiting} כתבות ממתינות לקריאה`,affected:'החדשות המוסברות וההתראות האישיות של כל המשתמשים',
      source:'סטטוס קריאת הכתבות',cause:R.first?`אפשרי, לפי הריצה האחרונה: ${R.first}`:'אפשרי: מכסת AI, כשל בתשובות, או גל כתבות. לא אומת.',action:'לבדוק את מנועי AI (קריאת כתבות) ואת יומן השרת; להריץ קריאה עכשיו מהתקינות',data:{waiting:R.waiting}});
    const S=N.sources[0]; if(S&&S.of>=5&&S.ok!=null&&S.ok/S.of<0.7)out.push({key:'news:source',title:'ירידה בזמינות מקור החדשות',sev:S.ok/S.of<0.4?'bad':'warn',verified:1,scope:`${S.ok} מתוך ${S.of} ניירות קיבלו כתבות בריצה האחרונה`,affected:'החדשות על הניירות בתיקים',source:'סטטוס איסוף החדשות',
      cause:S.first?`לפי הריצה האחרונה: ${S.first}`:'לא ידוע',action:'לבדוק במסך מערכת החדשות; אם חוזר, לבדוק את המפתח והמכסה של הספק',data:{ok:S.ok,of:S.of}});
    return out}},
  // the prices late while a market is open (the same check the health runs)
  {kind:'prices',run:store=>{const H=healthCheck(store,{save:false}), p=(H.items||[]).find(i=>i.key==='prices'); if(!p||p.state==='ok'||p.state==='off')return [];
    return [{key:'prices',title:'עיכוב בעדכון נתוני השוק',sev:p.state==='bad'?'bad':'warn',verified:1,scope:p.note||'המחירים לא התעדכנו בזמן',affected:'כל המסכים שמציגים מחיר ושווי',source:'בדיקת התקינות (מחירי המניות)',
      cause:'אפשרי: מקור המחירים חוסם או איטי, או שהשוק סגור והסגירה טרם פורסמה. לא אומת.',action:'לבדוק במסך התקינות; להריץ עדכון מחירים',data:{state:p.state}}]}},
  // 29.11 (the owner: "התראות במערכת ניהול שדברים לא עובדים"): every source of the health check that stopped working (the
  // prices have their own finding above); Maya's funds already when they are late (warn), the rest when they are bad
  {kind:'health',run:store=>{const H=healthCheck(store,{save:false}), ago=iso=>{if(!iso)return 'אף פעם'; const h=(Date.now()-new Date(iso))/36e5; return h<48?`לפני ${Math.round(h)} שעות`:`לפני ${Math.round(h/24)} ימים`};
    return (H.items||[]).filter(i=>i.key!=='prices'&&(i.state==='bad'||(i.key==='maya'&&i.state==='warn'))).map(i=>({key:'health:'+i.key,title:`לא עובד: ${i.name}`,sev:i.state==='bad'?'bad':'warn',verified:1,
      scope:`${i.note||'אין פרטים'} · עבד לאחרונה ${ago(i.okAt)}`,affected:i.key==='maya'?'שווי הקרנות הישראליות בכל התיקים':'המסכים שמשתמשים במקור הזה',source:'בדיקת התקינות',
      cause:i.key==='maya'?'אפשרי: מאיה חוסמת את השרת (כמו ב-22.10), או שמנהל הקרן לא פרסם מחיר. לא אומת.':'לפי ההערה שליד המקור. לא אומת.',
      action:i.key==='maya'?'לבדוק ביומן השרת את השורות fund price failed; לפתוח את עמוד הקרן במאיה בדפדפן':'לבדוק במסך התקינות וביומן השרת',data:{state:i.state,okAt:i.okAt}}))}},
  // the notifications that do not arrive
  {kind:'push',run:store=>{const t=today(), R=countersSince(store,'push',addD(t,-1),t), ok=sum(R.filter(r=>r.key==='sent')), f=sum(R.filter(r=>r.key==='fail')); if(ok+f<5||f/(ok+f)<0.3)return [];
    return [{key:'push',title:'עלייה בהתראות שנכשלו',sev:f/(ok+f)>=0.6?'bad':'warn',verified:1,scope:`${f} מתוך ${ok+f} התראות לטלפון לא הגיעו ביממה האחרונה`,affected:'משתמשים שהפעילו התראות לטלפון',source:'מונה השליחות',
      cause:'אפשרי: מכשירים שביטלו את ההרשמה, או בעיה במפתחות ההתראות. לא אומת.',action:'לבדוק את יומן השרת (push); לנסות התראת בדיקה',data:{ok,f}}]}},
  // fewer people come back: returning this week against last week
  {kind:'return',run:store=>{const t=today(), q=(a,b)=>store.db.prepare('select count(*) n from (select uid from active_days where day>=? and day<=? group by uid having count(*)>=2)').get(a,b).n;
    const cur=q(addD(t,-6),t), prev=q(addD(t,-13),addD(t,-7)); if(prev<3||cur>prev*0.7)return [];
    return [{key:'return',title:'ירידה בשיעור החזרה של משתמשים',sev:cur<=prev*0.4?'bad':'warn',verified:0,scope:`${cur} משתמשים חזרו ביותר מיום אחד השבוע, מול ${prev} בשבוע שלפני`,affected:'משתמשים חוזרים',source:'ימי הפעילות',
      cause:'אפשרי: חג או חופשה, תקלה שמונעת כניסה, או שהאתר מעניין פחות. לא אומת; עם מעט משתמשים זה יכול להיות מקרי.',action:'לבדוק אם יש תקלה בכניסה (מרכז אבטחה); לבדוק פניות; להשוות לשבוע מקביל',data:{cur,prev}}]}},
  // complaints on one topic, from several people, more than before
  {kind:'complaints',run:store=>{const t=today(), L=ticketsList(store), f7=addD(t,-6), p7=addD(t,-13), by={};
    for(const x of L){const d=x.created_at.slice(0,10), k=x.topic||'other'; const o=by[k]||(by[k]={cur:0,prev:0,people:new Set()}); if(d>=f7){o.cur++; o.people.add(x.uid)} else if(d>=p7)o.prev++}
    return Object.entries(by).filter(([,o])=>o.cur>=3&&o.people.size>=2&&o.cur>o.prev).map(([k,o])=>({key:'complaints:'+k,title:`עלייה בתלונות: ${TOPIC_HE[k]||k}`,sev:o.cur>=6?'bad':'warn',verified:1,
      scope:`${o.cur} פניות השבוע מ-${o.people.size} משתמשים, מול ${o.prev} בשבוע שלפני`,affected:`${o.people.size} משתמשים`,source:'פניות התמיכה',cause:'אפשרי: תקלה חדשה או שינוי לא ברור באזור הזה. לא אומת.',
      action:'לקרוא את הפניות בקול המשתמשים; לבדוק אם יש תקלה פתוחה באותו אזור',data:{cur:o.cur,prev:o.prev,people:o.people.size}}))}}];
export function radarScan(store,{cat=null,log=()=>{},push=null}={}){
  intelSchema(store); const iso=now(), seen=new Set(), opened=[];
  let funnel=null; try{const P=product(store,{range:'30'},{viewer:store.users().find(u=>u.role==='owner')||store.users()[0]||{id:''},pageFile:null}); funnel=P.funnel; cat=cat||null}catch(e){}
  for(const D of DETECT){let F=[]; try{F=D.run(store,{cat,funnel})||[]}catch(e){log('radar '+D.kind+': '+e.message)}
    for(const f of F){seen.add(f.key); const o=store.db.prepare("select * from radar where key=? and status not in ('resolved','dismissed') order by id desc limit 1").get(f.key);
      if(o){store.db.prepare('update radar set title=?, sev=?, verified=?, last_seen=?, scope=?, affected=?, source=?, cause=?, action=?, data=?, updated_at=? where id=?')
        .run(f.title,o.sev==='bad'?'bad':f.sev,f.verified,iso,f.scope,f.affected,f.source,f.cause,f.action,JSON.stringify(f.data||{}),iso,o.id); continue}
      const r=store.db.prepare('insert into radar(key,kind,title,sev,verified,started_at,last_seen,scope,affected,source,cause,action,data,updated_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(f.key,D.kind,f.title,f.sev,f.verified,iso,iso,f.scope,f.affected,f.source,f.cause,f.action,JSON.stringify(f.data||{}),iso); opened.push({id:r.lastInsertRowid,...f})}}
  // gone: closed by itself, unless a person has it
  for(const o of store.db.prepare("select * from radar where status not in ('resolved','dismissed')").all())if(!seen.has(o.key)&&o.auto)
    store.db.prepare("update radar set status='resolved', closed_at=?, resolution=coalesce(resolution,'חזר לטווח הרגיל'), updated_at=? where id=?").run(iso,iso,o.id);
  store.setMeta('radarAt',JSON.stringify(iso));
  if(opened.length&&push){const bad=opened.filter(x=>x.sev==='bad'); if(bad.length)for(const u of store.users().map(x=>store.userById(x.id)).filter(u=>can(u,'view')))push(store,u.id,{title:'Radar: '+(bad.length===1?bad[0].title:`${bad.length} ממצאים חדשים`),body:bad.map(x=>x.scope).join(' · ').slice(0,280),url:'/admin#radar',tag:'mc-radar'},{log}).catch(()=>{})}
  return opened;
}
export function radarList(store,{days=30}={}){intelSchema(store); const from=new Date(Date.now()-days*DAY).toISOString(), U=Object.fromEntries(store.users().map(u=>[u.id,u.email]));
  return store.db.prepare("select * from radar where status not in ('resolved','dismissed') or updated_at>=? order by (status in ('resolved','dismissed')), case sev when 'bad' then 0 else 1 end, last_seen desc limit 200").all(from)
    .map(r=>({...r,data:r.data?JSON.parse(r.data):null,ownerEmail:r.owner?U[r.owner]||null:null}))}
export function radarUpdate(store,user,id,b,ip){intelSchema(store); const o=store.db.prepare('select * from radar where id=?').get(+id); if(!o)throw new Error('not_found');
  const status=['open','watch','ack','resolved','dismissed'].includes(b.status)?b.status:o.status, owner=b.owner===undefined?o.owner:(b.owner||null);
  if(owner&&!store.userById(owner))throw new Error('not_found'); const resolution=b.resolution===undefined?o.resolution:String(b.resolution).slice(0,500), iso=now();
  store.db.prepare('update radar set status=?, owner=?, resolution=?, auto=0, closed_at=?, updated_at=? where id=?').run(status,owner,resolution,['resolved','dismissed'].includes(status)?(o.closed_at||iso):null,iso,o.id);
  audit(store,{user,action:'radar.update',target:'radar:'+o.id,detail:{title:o.title,before:{status:o.status,owner:o.owner},after:{status,owner},resolution:resolution||undefined},ip});
  return store.db.prepare('select * from radar where id=?').get(o.id)}

// ================= voice of users =================
const FRUST=/מתסכל|מעצבן|שוב ושוב|עדיין לא|כבר פעם|לא עובד|לא מצליח|נתקע|באג|!!|גרוע|מאוכזב|ויתרתי|אין מענה/;
const IMPROVE={login:'לפשט את הכניסה והשחזור; לבדוק את זרימת האימות הדו-שלבי בטלפון',statement:'לבדוק את סוגי הקבצים שנכשלים; הודעת שגיאה שאומרת מה לעשות',prices:'לבדוק את מקור המחירים ואת התצוגה של "מעודכן ל..."',chiko:'לבדוק תשובות שנשאלו עליהן; לשפר את ההסבר מה צ׳יקו יודע ומה לא',
  news:'לבדוק את רלוונטיות ההתראות ואת ההגדרות שלהן',plan:'הסבר טוב יותר לתוכנית וליעדים',portfolio:'לבדוק את הזנת התיק ואת עריכת ההחזקות',speed:'למדוד את זמני הטעינה במסך התקינות; לבדוק איזה מסך כבד',other:'לקרוא את הפניות ולסווג מחדש'};
export function voice(store,{from,to}){
  const L=ticketsList(store), inR=x=>x.created_at.slice(0,10)>=from&&x.created_at.slice(0,10)<=to, len=Math.round((Date.parse(to)-Date.parse(from))/DAY)+1, pFrom=addD(from,-len), pTo=addD(from,-1);
  const P=L.filter(inR), prev=L.filter(x=>x.created_at.slice(0,10)>=pFrom&&x.created_at.slice(0,10)<=pTo), body=id=>{const m=store.db.prepare("select body from ticket_msgs where ticket_id=? and role='user' order by id").all(id); return m.map(x=>x.body).join(' ')};
  const weeks=[]; for(let d=from;d<=to;d=addD(d,7))weeks.push(d);
  const by={}; for(const t of P){const k=t.topic||'other'; const o=by[k]||(by[k]={k,name:TOPIC_HE[k]||k,n:0,people:new Set(),bugs:0,urgent:0,frust:0,open:0,examples:[],weeks:weeks.map(()=>0)}); o.n++; o.people.add(t.uid);
    if(t.type==='bug')o.bugs++; if(t.priority==='urgent'||t.priority==='high')o.urgent++; if(!['resolved','closed'].includes(t.status))o.open++; if(FRUST.test(t.subject+' '+body(t.id)))o.frust++; if(o.examples.length<3)o.examples.push({id:t.id,subject:t.subject});
    const w=Math.min(weeks.length-1,Math.floor((Date.parse(t.created_at.slice(0,10))-Date.parse(from))/(7*DAY))); if(w>=0)o.weeks[w]++}
  const pv={}; for(const t of prev){const k=t.topic||'other'; pv[k]=(pv[k]||0)+1}
  const T=Object.values(by).map(o=>{const people=o.people.size, sevScore=o.bugs*2+o.urgent*2+o.frust+o.open; return {k:o.k,name:o.name,n:o.n,people,prev:pv[o.k]||0,bugs:o.bugs,urgent:o.urgent,frust:o.frust,open:o.open,examples:o.examples,weeks:o.weeks,
    recurring:people>=2,sev:o.bugs+o.urgent>=Math.max(1,o.n/2)?'high':o.frust||o.open?'mid':'low',score:people*3+o.n+sevScore,improve:IMPROVE[o.k]||IMPROVE.other}}).sort((a,b)=>b.score-a.score);
  const asks=P.filter(t=>t.type==='idea'||t.type==='request').map(t=>({id:t.id,subject:t.subject,topic:TOPIC_HE[t.topic]||t.topic,roadmap:t.roadmap_id||null}));
  const frustration=P.filter(t=>FRUST.test(t.subject+' '+body(t.id))).slice(0,10).map(t=>({id:t.id,subject:t.subject,topic:TOPIC_HE[t.topic]||t.topic}));
  return {range:{from,to,len},n:P.length,people:new Set(P.map(t=>t.uid)).size,prevN:prev.length,top5:T.slice(0,5),topics:T,asks,frustration,weeks,
    how:'הדירוג: כמה משתמשים שונים (פי 3), כמה פניות, וחומרה (תקלות ופניות בעדיפות גבוהה פי 2, תסכול ופניות פתוחות). "חוזר" = אצל שני משתמשים או יותר; "בודד" = משתמש אחד.',
    sources:'פניות התמיכה בלבד: אין עדיין מקור משוב אחר באתר (סקר או דירוג).'}}

// ================= TikChik Intelligence =================
// the facts the assistant may use: the figures of the management center, filtered by the asker's permissions. No
// e-mail, no name, no portfolio content, no sign-in log; a person is a count
export function factsFor(store,user,q={}){
  const R=rangeOf(q), F={range:{from:R.from,to:R.to,days:R.len,prev:{from:R.prevFrom,to:R.prevTo}},generatedAt:now()};
  try{const E=executive(store,q); F.executive=E.metrics.map(m=>({k:m.k,label:m.label,value:m.value,of:m.of??undefined,prev:m.prev??undefined,unit:m.unit||undefined,note:m.note||undefined,source:m.src}));
    F.activePerDay=Object.fromEntries(E.series.days.map((d,i)=>[d,E.series.active[i]])); F.aiCallsPerDay=Object.fromEntries(E.series.days.map((d,i)=>[d,E.series.ai[i]]))}catch(e){F.executive=null}
  try{const P=product(store,q,{viewer:user,pageFile:q.pageFile||null}); F.product=P.own?{hidden:`fewer than ${K_ANON} active users in the range: no summary of everybody`}:{top:P.rows.slice(0,25).map(r=>({name:r.name,kind:r.kind,uses:r.n,prevUses:r.prev,users:r.people,repeatUsers:r.repeat})),neverUsed:P.never.slice(0,40).map(r=>r.name),dropped:P.rows.filter(r=>r.kind==='screen'&&r.prev>=5&&r.n<r.prev).sort((a,b)=>a.n/a.prev-b.n/b.prev).slice(0,5).map(r=>({name:r.name,uses:r.n,prevUses:r.prev})),funnel:P.funnel,timeOnScreens:P.time.slice(0,10)}}catch(e){F.product=null}
  try{const S=supportStats(store,R); F.support={...S,topics:S.topics}}catch(e){}
  try{const V=voice(store,R); F.voiceTop5=V.top5.map(t=>({topic:t.name,tickets:t.n,users:t.people,prevPeriod:t.prev,bugs:t.bugs,recurring:t.recurring,severity:t.sev,examples:t.examples.map(x=>x.subject)}))}catch(e){}
  try{F.radarOpen=radarList(store).filter(r=>!['resolved','dismissed'].includes(r.status)).map(r=>({title:r.title,severity:r.sev,verified:!!r.verified,since:r.started_at,scope:r.scope,cause:r.cause,check:r.action,status:r.status}))}catch(e){}
  try{F.incidents=incidents(store,{days:R.len}).map(i=>({name:i.name,severity:i.sev,status:i.status,opened:i.opened_at,closed:i.closed_at,note:i.note,resolution:i.resolution,...(i.verified===0?{verified:false}:{})}))}catch(e){}
  try{const H=healthCheck(store,{save:false}); F.health=(H.items||[]).map(i=>({key:i.key,source:i.name,state:i.state,lastOk:i.okAt,lastRun:i.ran||null,note:i.note}))}catch(e){}
  // 28.12 (the paper "צ׳אט ניהולי לתיק צ׳יק", the owner: "תבצע"): the layer of operation, as its own screens read it: the agents and
  // the manager agent's daily round, what waits for approval, the month's cost and the cost per user, the news model's record
  try{const T=todayView(store,user), row=x=>({what:x.t,source:x.src,at:x.at,...(x.verified===false?{verified:false}:{})});
    F.ops={allOff:T.off,roundAt:T.day&&T.day.at||null,roundLate:T.late,deferredAgents:T.agents.filter(a=>!a.core).length,
      agents:T.agents.filter(a=>a.core).map(a=>({id:a.id,name:a.name,on:a.on,level:T.levelHe[a.level]||a.level,lastRun:a.last&&a.last.at||null,lastOk:a.last?!!a.last.ok:null,lastNote:a.last&&a.last.note||null,openTickets:a.open})),
      round:T.day?{broken:T.day.broken.map(row),stuck:T.day.blocked.map(row),dataGaps:T.day.data.map(row),needsPerson:T.day.human.map(row),
        checks:(T.day.checks||[]).map(c=>({k:c.k,name:c.name,state:c.state,note:c.note,source:c.src,at:c.at,verified:c.verified!==false}))}:null,
      tickets:T.tickets.map(t=>({name:t.name,severity:t.sev,opened:t.opened_at,note:t.note,source:t.src,verified:t.verified!==0}))}}catch(e){}
  try{F.approvals={waiting:approvalsView(store,user).wait.map(w=>({what:w.what,from:w.agentName,since:w.at,kind:w.rule&&w.rule.he||w.kind,report:!!w.report}))}}catch(e){}
  try{F.kpi=kpiView(store,{fx:q.fx||null,q,labCost:q.labCost||null}).metrics.filter(m=>['cost','perUser','revenue','profit'].includes(m.k)).map(m=>({k:m.k,label:m.label,value:m.value,unit:m.unit,note:m.note||undefined,source:m.src,at:m.at}))}catch(e){}
  try{const SC=store.getDoc(SCORE_DOC).data||null, NX=meta(store,'newsxStatus'), past=h=>{const x=SC.h&&SC.h[h]||{}; return {calls:x.n||0,rightOf100:x.hitRel??x.hit??null}},
      fw=f=>f?{calls:f.n||0,rightOf100:(f.n||0)>=(f.min||30)?f.hit:null,shownFrom:f.min||30,waiting:f.wait||0,targetOf100:TARGET,targetCheckedAt:f.need,targetReached:(f.n||0)>=f.need?!!f.ok:null,enoughNews:f.fit!==false||!!f.events||!!f.wait}:null;
    F.newsModel=SC?{measuredAt:SC.at||null,readingOff:pullOff()||(!!NX&&NX.ai===false),calls:SC.calls||0,past:{day1:past(1),days5:past(5),days20:past(20)},
      forward:SC.fwd&&SC.fwd.from?{since:SC.fwd.from,at:SC.fwd.at||null,days5:fw(SC.fwd),day1:fw(SC.fwd.d1)}:null}:null}catch(e){}
  try{const A=aiOps(store,R); F.ai={features:A.features.map(f=>({feature:f.name,calls:f.calls,avgMs:f.avg,failPct:f.errPct,inputTokens:f.input,outputTokens:f.output,costUsd:f.cost})),models:A.models,errors:A.errors}}catch(e){}
  try{const N=newsOps(store); F.news={articles:N.articles.total,duplicates:N.articles.dup,noSource:N.articles.noSrc,reading:N.reading,impact:N.impact,personalAlerts:N.personal}}catch(e){}
  try{const B=business(store,{months:6,fx:(store.getDoc('quotes/latest').data||{}).usdIls||null}); F.money={months:B.months.map(m=>({month:m.month,costUsd:m.cost,enteredUsd:m.entered,aiUsd:m.ai,revenueUsd:m.revenue,activeUsers:m.active,costPerUser:m.perUser})),forecast:B.forecast,aiByFeature:B.featCost,notes:B.notes}}catch(e){}
  try{F.roadmap=roadmapList(store).map(r=>({title:r.title,status:r.status,priority:r.priority,due:r.due,late:r.late,launched:r.launched_at,tickets:r.tickets}))}catch(e){}
  F.permissions={sensitive:can(user,'sensitive'),note:'no names, e-mails, sign-ins, sessions or portfolio contents are in these facts'};
  return F;
}
// ================= the standing questions, answered from the facts with no model =================
// 28.12 (the paper "צ׳אט ניהולי לתיק צ׳יק": "כל מספר בתשובה נלקח מהמערכת ומוצג עם מקור וזמן עדכון... לא נותנים לו מקום להמציא"): a
// question the managers ask every day is recognised by its words and answered from the same facts, each sentence built from
// the figures themselves. No model words it, so nothing can be made up, it costs nothing, and it answers when the model's key
// is missing or refused. Every row carries its source, the screen it is read on and when it was updated; a figure the system
// does not have is said to be missing, and one its source could not check is marked "לא אומת". Any other question goes to the
// model, as before.
// shortcut: a question is matched by words, not understood; one that uses none of these words goes to the model.
// A topic names the screen its figures are read on (src, go); a row may name another. miss: the system does not have the figure
// (the sentence says so itself), and the answer's certainty is then low.
const row=(fact,value,at,unverified,src)=>({fact:String(fact).slice(0,200),value:String(value??'').slice(0,80),at:at||null,...(unverified?{unverified:true}:{}),...(src?{source:src[0],go:src[1]}:{})});
const usd=v=>'$'+(+v).toFixed(2), dm=iso=>String(iso||'').slice(0,10).split('-').reverse().slice(0,2).map(Number).join('.'), nd=s=>String(s||'').replace(/[.\s]+$/,'');
const ST_HE={ok:'תקין',warn:'אזהרה',bad:'תקלה',off:'כבוי',unknown:'לא ידוע'};
const TOPICS=[
  {k:'users',src:['משתמשים','users'],re:/משתמשים חדשים|נרשמו|הצטרפו|חזרו|חוזרים|שימור/,run:F=>{const E=F.executive; if(!E)return {say:'אין נתון על המשתמשים: לוח המצב לא נקרא.',miss:true};
    const m=k=>E.find(x=>x.k===k)||{}, n=m('new'), r=m('returning'), k=m('retention'), at=F.generatedAt;
    return {say:`${n.value} משתמשים חדשים ב-${F.range.days} הימים האחרונים${n.prev!=null?` (${n.prev} בתקופה הקודמת)`:''}. ${r.value} מתוך ${r.of} הפעילים חזרו ביותר מיום אחד.${r.of<10?' המספרים קטנים, ומגמה עלולה להיות מקרית.':''}`,
      data:[row(n.label,n.value,at),row(r.label,`${r.value} מתוך ${r.of}`,at),...(k.value!=null?[row(k.label,`${k.value} מתוך ${k.of}`,at)]:[])]}}},
  {k:'agents',src:['מצב סוכנים','agents'],re:/סוכן|סוכנים/,run:F=>{const O=F.ops; if(!O)return {say:'אין נתון על הסוכנים: רישום הסוכנים לא נקרא.',miss:true};
    const st=a=>!a.on?'כבוי':a.lastOk===false?'נכשל בריצה האחרונה':!a.lastRun?'עוד לא רץ':'תקין', bad=O.agents.filter(a=>st(a)!=='תקין'), late=O.tickets.filter(t=>/לא רץ במועדו|תקועה/.test(t.name));
    return {say:[O.allOff?'כל הסוכנים כבויים במתג הראשי.':bad.length?bad.map(a=>`"${a.name}": ${a.lastOk===false&&a.on&&a.lastNote?nd(a.lastNote):st(a)}.`).join(' '):`${O.agents.length} הסוכנים הפעילים רצו בהצלחה בריצה האחרונה שלהם.`,
        late.length?late.map(t=>`${t.name}: ${nd(t.note)}.`).join(' '):bad.length||O.allOff?'':'אין סוכן תקוע.',O.roundLate?`הביקורת היומית של מנהל המערכת לא רצה במועדה${O.roundAt?` (האחרונה: ${dm(O.roundAt)})`:''}.`:''].filter(Boolean).join(' '),
      data:[...O.agents.map(a=>row(a.name,st(a),a.lastRun)),...late.map(t=>row(t.name,nd(t.note),F.generatedAt,!t.verified))]}}},
  {k:'cost',src:['עלות ומשתמשים','kpi'],re:/עלות|עלתה|עלה לנו|עולה לנו|הוצא|כסף/,run:F=>{const m=k=>(F.kpi||[]).find(x=>x.k===k), c=m('cost'), p=m('perUser'); if(!c||!p)return {say:'אין נתון על העלות: מסך העלות לא נקרא.',miss:true};
    const v=x=>x.value==null?'חסר':usd(x.value), part=x=>`${x.label}: ${x.value==null?'אין נתון':usd(x.value)}${x.note?` (${nd(x.note)})`:''}.`;
    return {say:part(c)+' '+part(p),miss:c.value==null||/לא הוזנה|חסר/.test(c.note||''),data:[row(c.label,v(c),c.at),row(p.label,v(p),p.at)]}}},
  {k:'faults',src:['תקלות פתוחות','incidents'],re:/תקלות|תקלה/,run:F=>{const I=F.incidents; if(!I)return {say:'אין נתון על התקלות: יומן התקלות לא נקרא.',miss:true};
    const by={}; for(const i of I)(by[i.name]=by[i.name]||[]).push(i); const rep=Object.entries(by).filter(([,L])=>L.length>=2).sort((a,b)=>b[1].length-a[1].length).slice(0,5), open=I.filter(i=>i.status!=='closed'), at=F.generatedAt;
    return {say:`${rep.length?`תקלות שחזרו ב-${F.range.days} הימים האחרונים: ${rep.map(([n,L])=>`${n} (${L.length} פעמים)`).join(', ')}.`:`אף תקלה לא נפתחה יותר מפעם אחת ב-${F.range.days} הימים האחרונים.`} ${open.length?`פתוחות עכשיו: ${open.length}.`:'אין תקלה פתוחה עכשיו.'}`,
      data:[...rep.map(([n,L])=>row(n,`${L.length} פעמים, האחרונה ב-${dm(L[0].opened)}`,at)),...open.slice(0,6).map(i=>row(i.name,`${i.severity==='bad'?'חמורה, ':''}פתוחה מאז ${dm(i.opened)}`,at,i.verified===false))]}}},
  // the biggest: the serious one that has been open the longest
  {k:'problem',src:['תקלות פתוחות','incidents'],re:/הבעיה הכי|הכי דחוף|מה דחוף|דורש טיפול|מה שבור|מה לא עובד/,run:F=>{if(!F.incidents)return {say:'אין נתון על התקלות: יומן התקלות לא נקרא.',miss:true};
    const I=F.incidents.filter(i=>i.status!=='closed'), bad=I.filter(i=>i.severity==='bad').sort((a,b)=>a.opened<b.opened?-1:1), top=bad[0];
    return {say:top?`הבעיה הכי גדולה עכשיו: ${top.name}${top.note?` (${nd(top.note).slice(0,160)})`:''}, פתוחה מאז ${dm(top.opened)}.${bad.length>1?` עוד ${bad.length-1} תקלות חמורות פתוחות.`:''}`:I.length?`אין תקלה חמורה פתוחה. תקלות קלות פתוחות: ${I.length}, הראשונה: ${I[0].name}.`:'אין תקלה פתוחה עכשיו.',
      data:(bad.length?bad:I).slice(0,5).map(i=>row(i.name,`${i.severity==='bad'?'חמורה':'קלה'}, פתוחה מאז ${dm(i.opened)}`,F.generatedAt,i.verified===false))}}},
  {k:'wait',src:['מחכים לאישור','wait'],re:/מחכה|מחכים|ממתין|לאישור/,run:F=>{const W=F.approvals&&F.approvals.waiting; if(!W)return {say:'אין נתון על "מחכים לאישור": התור לא נקרא.',miss:true};
    return {say:W.length?`${W.length===1?'דבר אחד מחכה לאישור':`מחכים לאישור ${W.length} דברים`}: ${W.slice(0,4).map(w=>w.what).join('; ')}${W.length>4?` ועוד ${W.length-4}`:''}. שום דבר מזה לא בוצע: הכול מחכה לאישור של אורי או של שי.`:'שום דבר לא מחכה לאישור כרגע.',
      data:W.slice(0,8).map(w=>row(w.what,`${w.from}, מאז ${dm(w.since)}`,F.generatedAt))}}},
  {k:'mail',src:['תקינות המערכת','health'],re:/מייל/,run:F=>{const h=k=>(F.health||[]).find(x=>x.key===k), m=h('mail'), p=h('mailp'), c=F.ops&&F.ops.round&&F.ops.round.checks.find(x=>x.k==='mail'); if(!m)return {say:'אין נתון על שליחת המיילים: בדיקת התקינות לא נקראה.',miss:true};
    const S={ok:m.note==='נשלח'?'המיילים נשלחים':'שליחת המיילים מוגדרת',warn:'שליחה של מייל נכשלה',bad:'המיילים לא נשלחים',off:'שליחת המיילים כבויה'}, at=F.generatedAt;
    return {say:`${S[m.state]||m.state}${m.note&&m.note!=='נשלח'?` (${nd(m.note)})`:''}.${p&&p.state!=='ok'&&p.state!=='off'?` ${p.source}: ${nd(p.note)}.`:''}${c?` בביקורת היומית: ${nd(c.note)}.`:''}`,
      data:[row(m.source,ST_HE[m.state]||m.state,at),...(p?[row(p.source,ST_HE[p.state]||p.state,at)]:[]),...(c?[row('הביקורת היומית: '+c.name,ST_HE[c.state]||c.state,c.at,!c.verified,['מנצח','today'])]:[])]}}},
  {k:'model',src:['מערכת החדשות','news'],re:/מודל|ציון|דיוק/,run:F=>{const M=F.newsModel; if(!M)return {say:'אין נתון על מודל החדשות: אין מסמך ציון.',miss:true};
    const W=M.forward, p5=M.past.days5, val=f=>f.rightOf100==null?`עוד אין מספר (${f.calls} קריאות)`:`${f.rightOf100} מכל 100 (${f.calls} קריאות)`,
      part=(f,name)=>!f?'':!f.enoughNews?`${name}: למודל עוד אין מספיק ידיעות כדי לומר כיוון.`:f.rightOf100==null?`${name}: עוד אין מספר (${f.calls} קריאות נבדקו, והמספר יוצג מ-${f.shownFrom}).`
        :`${name}: צדק ב-${f.rightOf100} מכל 100, על ${f.calls} קריאות (היעד ${f.targetOf100}, ${f.targetReached==null?`ייבדק ב-${f.targetCheckedAt} קריאות`:f.targetReached?'הושג':'לא הושג'}).`;
    return {say:[M.readingOff?'הקריאה האוטומטית של הכתבות כבויה, ולכן המדידה עומדת.':'המדידה רצה.',W?`כיוון שנרשם מראש, מאז ${dm(W.since)}. ${part(W.days5,'לפי 5 ימי מסחר')} ${part(W.day1,'לפי יום מסחר אחד')}`.trim():'הרישום מראש עוד לא התחיל.',
        `הקריאות שנמדדו עד היום, 5 ימים: ${p5.rightOf100==null?'אין נתון':`${p5.rightOf100} מכל 100 על ${p5.calls} קריאות`}.`].join(' '),
      data:[...(W?[['5 ימי מסחר, נרשם מראש',W.days5],['יום מסחר אחד, נרשם מראש',W.day1]].filter(x=>x[1]).map(([n,f])=>row(n,val(f),W.at||M.measuredAt)):[]),row('הקריאות שנמדדו עד היום, 5 ימים',val(p5),M.measuredAt)]}}},
  // the site does not record where people leave from; the nearest measured thing is a screen used less than before
  {k:'screens',src:['מודיעין מוצר','product'],re:/נוטשים|נטישה|עוזבים|איזה מסך|אילו מסכים/,run:F=>{const P=F.product; if(!P||P.hidden)return {say:`אין נתון על נטישת מסכים: סיכום של כל המשתמשים מוצג רק כשיש לפחות ${K_ANON} פעילים בטווח, וכרגע אין.`,miss:true};
    const D=(P.dropped||[]).slice(0,3);
    return {say:`${D.length?`המסכים שהשימוש בהם ירד הכי הרבה מול התקופה הקודמת: ${D.map(r=>`${r.name} (מ-${r.prevUses} ל-${r.uses})`).join(', ')}.`:'אף מסך לא ירד בשימוש מול התקופה הקודמת.'} האתר לא מודד מאיזה מסך עוזבים, ולכן זו ירידה בשימוש ולא נטישה שנמדדה.`,
      miss:true,data:D.map(r=>row(r.name,`מ-${r.prevUses} ל-${r.uses} שימושים`,F.generatedAt,true))}}}];
function direct(Q,F){const hit=TOPICS.filter(t=>t.re.test(Q)); if(!hit.length)return null;
  const P=hit.map(t=>{let p; try{p=t.run(F)}catch(e){p={say:'חלק מהנתונים לא נקרא.',miss:true}} return {...p,data:(p.data||[]).map(r=>({source:t.src[0],go:t.src[1],...r}))}}), data=P.flatMap(p=>p.data).slice(0,16), miss=P.some(p=>p.miss), unv=data.some(d=>d.unverified);
  const links=Object.fromEntries([...hit.map(t=>t.src),...data.map(d=>[d.source,d.go])]);
  return {direct:true,conclusion:P.map(p=>p.say).join(' '),data,range:`${F.range.from} – ${F.range.to}`,sources:Object.keys(links),links,
    certainty:miss?'low':unv?'medium':'high',certaintyWhy:miss?'חלק מהנתונים חסרים במערכת':unv?'חלק מהנתונים לא אומתו מול המקור':'כל המספרים נקראו ישירות מהמערכת',action:null,missing:'',
    check:{ok:true,note:'התשובה הורכבה ישירות מהנתונים, בלי מודל שפה.'},model:'',at:now()}}
const SYS=`אתה TikChik Intelligence, העוזר הפנימי של הנהלת TikChik (אתר לניהול תיקי השקעות). אתה עונה רק מתוך FACTS: נתוני מרכז הניהול של האתר, בטווח שבו. אין לך מידע אחר על האתר, ואסור לך להשלים מהדמיון.
כללים:
1. עברית ברורה ותמציתית, בלי Markdown ובלי אימוג׳י.
2. מספרים: רק מספרים שמופיעים ב-FACTS, כפי שהם. מותר לחשב הפרש או אחוז פשוט משני מספרים שבהם, ואז לכתוב ממה חושב.
3. אם אין ב-FACTS מספיק כדי לענות, אמור זאת במפורש ב-conclusion, הורד את certainty ל-low, וכתוב ב-missing מה חסר. אל תנחש.
4. הבחן בין מה שנמדד לבין השערה. סיבה אפשרית מסומנת כ"אפשרי". נתון שמסומן ב-FACTS כ-verified:false נכתב בתשובה כ"לא אומת".
5. action: המלצה רק כשהנתונים מצדיקים אותה, כצעד לבדיקה או לטיפול שמנהל יבצע; אחרת null. אתה לא מבצע שום פעולה, לא משנה הרשאות ולא מוחק.
6. עם מעט משתמשים (פחות מ-10), אמור שהמספרים קטנים ושמגמה עלולה להיות מקרית.
7. sources: שמות החלקים ב-FACTS שעליהם נשענת התשובה (למשל executive, support, radarOpen, ai, money, ops, approvals, kpi, newsModel).
החזר JSON בלבד: {"conclusion":"","data":[{"fact":"","value":"","source":""}],"range":"","sources":[""],"certainty":"high|medium|low","certaintyWhy":"","action":null,"missing":""}`;
const nums=s=>(String(s||'').match(/\d[\d,.]*\d|\d/g)||[]).map(x=>x.replace(/[.,]$/,'').replace(/,/g,''));
export async function intelAsk(store,user,question,{ask=null,q={},log=()=>{},env=process.env}={}){
  intelSchema(store); const Q=String(question||'').trim().slice(0,600); if(Q.length<3)throw new Error('short');
  const keep=out=>{store.db.prepare('insert into intel_log(uid,at,q,a) values(?,?,?,?)').run(user.id,out.at,Q,JSON.stringify(out));
    audit(store,{user,action:'intel.ask',target:'intel',detail:{q:Q.slice(0,200),certainty:out.certainty,...(out.direct?{direct:true}:{})},ip:''}); return out};
  // a standing question is answered from the facts themselves ("השבוע" is the last seven days, whatever range the screen is on)
  const F=factsFor(store,user,TOPICS.some(t=>t.re.test(Q))&&/שבוע/.test(Q)?{...q,range:'7'}:q), D=direct(Q,F); if(D)return keep(D);
  const n=store.db.prepare("select count(*) n from intel_log where uid=? and at>? and a not like '{\"direct\":true%'").get(user.id,new Date(Date.now()-36e5).toISOString()).n; if(n>=20)throw new Error('rate');
  const facts=JSON.stringify(F);
  if(!ask&&!env.ANTHROPIC_API_KEY)return {unavailable:'שאלה חופשית עוברת דרך מודל השפה, והוא לא מחובר: חסר ANTHROPIC_API_KEY ב-Railway. השאלות הקבועות נענות בלי המודל.',range:F.range};
  const L=String(env.ALLOWED_MODELS||'claude-haiku-5-5,claude-sonnet-5-5').split(',').map(s=>s.trim()).filter(Boolean), model=env.INTEL_MODEL||L.find(m=>/sonnet/.test(m))||L[0];
  const prompt=`FACTS:\n${facts}\n\nשאלת ההנהלה: ${Q}`;
  let text='', t0=Date.now();
  if(ask)text=await ask({system:SYS,prompt,model});
  else{let r; try{r=await fetch((env.ANTHROPIC_BASE_URL||'https://api.anthropic.com')+'/v1/messages',{method:'POST',headers:{'x-api-key':env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','content-type':'application/json'},
        body:JSON.stringify({model,max_tokens:aiThinks(model)?16000:2500,system:SYS,messages:[{role:'user',content:prompt}]}),signal:AbortSignal.timeout(aiThinks(model)?240000:120000)})}
      catch(e){aiMeter({feature:'intel',model,ms:Date.now()-t0,ok:false,code:e&&e.name==='TimeoutError'?'timeout':'network'}); throw new Error('upstream')}
    if(!r.ok){aiMeter({feature:'intel',model,ms:Date.now()-t0,ok:false,code:'HTTP '+r.status}); log('intel failed: HTTP '+r.status); throw new Error('upstream')}
    const j=await r.json(); aiMeter({feature:'intel',model:j.model||model,usage:j.usage,ms:Date.now()-t0,ok:true,addModel:true}); text=((j.content||[]).find(x=>x.type==='text')||{}).text||''}
  const m=text.match(/\{[\s\S]*\}/); let A=null; try{A=m?JSON.parse(m[0]):null}catch(e){A=null}
  if(!A||typeof A.conclusion!=='string')throw new Error('no_answer');
  const out={conclusion:String(A.conclusion).slice(0,1500),data:(Array.isArray(A.data)?A.data:[]).slice(0,12).map(d=>({fact:String(d&&d.fact||'').slice(0,200),value:String(d&&d.value||'').slice(0,80),source:String(d&&d.source||'').slice(0,40)})),
    range:String(A.range||`${F.range.from} – ${F.range.to}`).slice(0,80),sources:(Array.isArray(A.sources)?A.sources:[]).map(s=>String(s).slice(0,40)).slice(0,10),
    certainty:['high','medium','low'].includes(A.certainty)?A.certainty:'low',certaintyWhy:String(A.certaintyWhy||'').slice(0,300),action:A.action?String(A.action).slice(0,600):null,missing:String(A.missing||'').slice(0,500)};
  // every number it wrote, checked against the facts it was given
  const have=new Set(nums(facts)), said=[out.conclusion,out.action||'',...out.data.map(d=>d.value+' '+d.fact)].join(' ');
  const unknown=[...new Set(nums(said))].filter(x=>!have.has(x)&&!have.has(x.replace(/\.0+$/,''))&&!(+x<=31&&/^\d{1,2}$/.test(x)));
  out.check=unknown.length?{ok:false,unknown:unknown.slice(0,8),note:'מספרים שלא מופיעים כפי שהם בנתונים: ייתכן שחושבו מהם, וייתכן שלא. כדאי לבדוק במסך המתאים.'}:{ok:true,note:'כל המספרים בתשובה מופיעים בנתונים.'};
  out.model=model; out.at=now();
  return keep(out);
}
export function intelHistory(store,uid){intelSchema(store); return store.db.prepare('select id,at,q,a from intel_log where uid=? order by id desc limit 30').all(uid).map(r=>({id:r.id,at:r.at,q:r.q,a:r.a?JSON.parse(r.a):null}))}
// every half hour (and a minute after the server starts)
export function startRadar(store,{log=()=>{},push=null,cat=null,everyMs=30*60e3}={}){
  const go=()=>{try{const o=radarScan(store,{cat:cat&&cat(),log,push}); if(o.length)log(`radar: ${o.length} new finding(s): ${o.map(x=>x.key).join(', ')}`)}catch(e){log('radar failed: '+e.message)}};
  const t=setInterval(go,everyMs); t.unref&&t.unref(); setTimeout(go,60e3).unref(); return ()=>clearInterval(t)}
