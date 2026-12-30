// 30.10: the health of the data, for the owner. Every source the site lives on, with the last time it worked: the prices
// and the dollar, the companies' figures (Yahoo, Finnhub, the SEC's report dates, the dividends ahead), the news and its
// reading, X, the e-mail, the backups, and every scheduled job's last run. A source is "bad" when it has not worked for
// longer than it normally may (a day for the nightly ones, a few hours for the ones that run all day), not when one run
// failed: a single failure is "warn" until the next run. The price watch (server/pxwatch.js) mails the bad ones to the
// owner, once in 12 hours each. Facts about the site only: nothing about any portfolio.
import {pxProblems} from './pxwatch.js';
import {fullOutOk} from './backup.js';
import {lastSession} from '../shared/market.js';
import {fmpKey} from './fmp.js';
import {mailReady, mailAllowed, MAIL_KINDS, mailAllowedFor, mailFromOwnDomain, kindsOf} from './mail.js';

const H=36e5;
// 6.12 PULL_OFF (server/jobs.js): the jobs that pull from outside, and the sources they feed. Switched off by the owner,
// nothing is expected of them: "off", so no incident is opened and nobody is alerted about what was done on purpose
export const pullOff=(e=process.env)=>/^(1|on|true|yes)$/i.test(String(e.PULL_OFF||'').trim());
export const PULLS=new Set(['fwd','prices','research','etf','earnings','bench','ilsyms','ipos','pxwatch','news','newsx','world','intra','x','research-new','evhist','ilhist','newscl','community','quiet']);
const PULLED=new Set(['prices','maya','fx','rt','research','finnhub','fmp','sec','divs','news','newsx','x']);
const meta=(store,k)=>{try{return JSON.parse(store.getMeta(k)||'null')}catch(e){return null}};
const doc=(store,k)=>{try{const d=store.getDoc(k); return d.exists?d.data:null}catch(e){return null}};

// each source: its name, how many hours it may go without working, and from the status it last wrote: when it ran, whether
// it worked, and a word on what happened. off: not set up (no key), so nothing is expected of it.
export function sources(store,{env=process.env,now=new Date()}={}){
  const Q=doc(store,'quotes/latest'), R=meta(store,'researchStatus'), N=meta(store,'newsStatus'), NX=meta(store,'newsxStatus'), X=meta(store,'xStatus');
  const B=meta(store,'lastBackup'), BM=store.getMeta('lastBackupMail'), M=doc(store,'system/mail'), J=meta(store,'jobs')||{};
  const out=[];
  {const probs=Q?pxProblems(Q,now):[];
    out.push({key:'prices',name:'מחירי המניות',max:30,ran:Q&&Q.updatedAt,ok:!!(Q&&Q.updatedAt)&&!probs.some(p=>p.key==='late'||p.key==='errors'),
      note:probs.length?probs.map(p=>p.text).join(' '):Q?`${Object.keys(Q.prices||{}).length} ניירות`:'עוד לא הגיעו מחירים'});
    // 29.11 (the owner: Maya may shut us out again, as on 22.10): the Israeli funds' prices. Bad when Maya stopped answering,
    // or when a held fund's official price is three trading days old (on 22.10 every fund stood still for a month, unnoticed)
    {const M=Q&&Q.maya, F=Object.entries((Q&&Q.meta)||{}).filter(([s,m])=>/^5\d{6}$/.test(s)&&m&&m.src==='maya'&&(!M||!Array.isArray(M.syms)||M.syms.includes(s))), back=(d,n)=>{let x=d; for(let i=0;i<n&&x;i++)x=lastSession('il',new Date(Date.parse(x+'T12:00:00Z')-864e5)); return x};
      const cut=back(lastSession('il',now),3), old=cut?F.filter(([s,m])=>m.date&&m.date<cut):[], dd=iso=>String(iso).split('-').reverse().slice(0,2).map(Number).join('.');
      out.push({key:'maya',name:'מחירי הקרנות הישראליות (מאיה)',max:24,off:!F.length&&!M,ran:M&&M.at,okAt:M&&M.okAt||undefined,ok:!!M&&(M.ok>0||M.cached>0)&&!old.length,
        note:!M?(F.length?'עוד לא נשאלה מאז העדכון':'אין קרנות נאמנות בתיקים'):[`${M.ok} קרנות נענו${M.cached?`, ${M.cached} מהשעה האחרונה`:''}${M.fail?`, ${M.fail} נכשלו${M.err?': '+M.err:''}`:''}`,old.length?`${old.length} מתוך ${F.length} קרנות עם מחיר רשמי ישן: ${old.slice(0,4).map(([s,m])=>`${s} (${dd(m.date)})`).join(', ')}`:''].filter(Boolean).join(' · ')})}
    out.push({key:'fx',name:'שער הדולר',max:30,ran:Q&&Q.updatedAt,ok:!!(Q&&+Q.usdIls>0),note:Q&&+Q.usdIls>0?`${(+Q.usdIls).toFixed(3)} ₪`:'אין שער'})}
  // 8.11: the live price stream (server/rt.js): on during the New York session, off outside it; no key, no stream
  {const RT=meta(store,'rtStatus'), off=!env.FINNHUB_API_KEY, openNow=RT&&RT.open;
    out.push({key:'rt',name:'מחירים חיים (זרם Finnhub)',max:openNow?0.1:48,off,ran:RT&&(RT.flushed||RT.at),ok:!!(RT&&(openNow?(RT.on&&RT.flushed&&(now-new Date(RT.flushed))<5*60e3):true)),okAt:RT&&!openNow?now.toISOString():undefined,
      note:off?'אין מפתח (FINNHUB_API_KEY)':!RT?'עוד לא התחיל':openNow?(RT.on?`${RT.n} ניירות, ${RT.trades} עסקאות${RT.flushed?', נכתב '+new Date(RT.flushed).toLocaleTimeString('he-IL',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit'}):''}`:`לא מחובר בזמן מסחר${RT.err?': '+RT.err:''}`):`השוק סגור${RT.flushed?'; הזרם האחרון '+new Date(RT.flushed).toLocaleString('he-IL',{timeZone:'Asia/Jerusalem',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}):''}`})}
  // the companies' figures run Tuesday to Saturday at night: up to three days between runs over the weekend
  // 5.11: Yahoo refused and Nasdaq filled the held shares' figures: working, with a note (not a fault)
  out.push({key:'research',name:'נתוני החברות (Yahoo, ובגיבוי FMP ו-Nasdaq)',max:80,ran:R&&R.at,ok:!!(R&&(R.ok>0||(R.nq&&R.nq.filled>0)||(R.fmp&&R.fmp.filled>0))),note:R?`${R.yhPause?`Yahoo חוסם את השרת, ולכן לא נשאל עד ${new Date(R.yhPause).toLocaleDateString('he-IL',{day:'numeric',month:'numeric'})}`:`Yahoo: ${R.ok} מתוך ${R.of} עודכנו${R.fail?`, ${R.fail} נכשלו`:''}${R.first&&!R.ok?' ('+R.first+')':''}`}${R.fmp&&R.fmp.filled?` · FMP: ${R.fmp.filled} מניות הושלמו`:''}${R.nq?` · Nasdaq: ${R.nq.filled} מניות הושלמו${R.nq.dates?`, ${R.nq.dates} מועדי דוח`:''}${R.nq.fail?`, ${R.nq.fail} נכשלו`:''}`:''}`:'עוד לא רץ'});
  {const fh=R&&R.fh, off=!env.FINNHUB_API_KEY;
    out.push({key:'finnhub',name:'Finnhub: דוחות, תחזיות ואנליסטים',max:80,off,ran:fh?R.at:null,ok:!!(fh&&fh.stopped!=='key'&&((fh.filled||0)+(fh.cal||0)+(fh.recs||0)>0)),
      note:off?'אין מפתח (FINNHUB_API_KEY)':fh?(fh.stopped==='key'?'המפתח נדחה':`${fh.filled||0} חברות, ${fh.cal||0} מועדי דוחות${fh.fail?`, ${fh.fail} נכשלו`:''}`):'עוד לא רץ'})}
  // 5.11: Financial Modeling Prep, with the owner's key: the company figures when Yahoo refuses the server
  {const fm=R&&R.fmp, off=!fmpKey(env);
    out.push({key:'fmp',name:'FMP: נתוני החברות (מכפילים, שוליים, חוב, אנליסטים)',max:80,off,ran:fm?R.at:null,ok:!!(fm&&fm.stopped!=='key'&&fm.filled>0),
      note:off?'אין מפתח (FMP_API_KEY)':fm?(fm.stopped==='key'?'המפתח נדחה':`${fm.filled||0} חברות מולאו, ${fm.calls||0} קריאות (${fm.today||0} היום מתוך 200)${fm.off&&fm.off.length?`, לא בתוכנית שלך: ${fm.off.join(', ')}`:''}${fm.stopped==='limit'?', הגיע למכסה היומית':''}`):'עוד לא רץ מאז שהמפתח נוסף'})}
  {const d=R&&R.dates; out.push({key:'sec',name:'מועדי הדוחות (SEC)',max:80,ran:d?R.at:null,ok:!!(d&&d.dated>0),note:d?`${d.dated} מתוך ${d.tried}${d.fail?`, ${d.fail} נכשלו`:''}${d.first&&!d.dated?': '+d.first:''}`:'עוד לא רץ'})}
  {const d=R&&R.divs; out.push({key:'divs',name:'דיבידנדים קדימה',max:80,ran:d?R.at:null,ok:!!(d&&(d.nasdaq+d.yahoo>0||(d.tried>0&&!d.fail))),note:d?`Nasdaq ${d.nasdaq}, Yahoo ${d.yahoo} מתוך ${d.tried}${d.fail?`, ${d.fail} בלי תשובה`:''}`:'עוד לא רץ'})}
  // the news runs every half hour from 07:00 to 23:00: the night is the longest gap
  out.push({key:'news',name:'איסוף הכתבות',max:10,ran:N&&N.at,ok:!!(N&&N.ok>0),note:N?`${N.ok} מתוך ${N.of}, ${N.items} כתבות${N.first&&!N.ok?': '+N.first:''}`:'עוד לא רץ'});
  // 21.12 (the audit, F01): the key is there but NEWS_AI is not on: the reading by צ׳יקו is off by the owner's setting, said so
  {const off=!env.ANTHROPIC_API_KEY, paused=!off&&!!NX&&NX.ai===false;   // as the last run found it
    out.push({key:'newsx',name:'קריאת הכתבות (צ׳יקו)',max:10,off:off||paused,ran:NX&&NX.at,ok:!!(NX&&NX.ai&&!(NX.fail>0&&!NX.read)),
      note:off?'אין מפתח (ANTHROPIC_API_KEY): הכתבות נקראות רק לפי כללים':paused?'כבויה: המשתנה NEWS_AI לא מוגדר ל-on, eco או all, ולכן הכתבות נקראות רק לפי מילים בכותרת':NX?`${NX.read||0} נקראו, ${NX.rules||0} לפי כללים, ${NX.waiting||0} ממתינות${NX.eco?` · מצב חסכוני: ${NX.eco.usedNow??NX.eco.used}/${NX.eco.cap} היום`:''}${NX.first?': '+NX.first:''}`:'עוד לא רץ'})}
  {const off=!env.X_BEARER_TOKEN;
    out.push({key:'x',name:'פוסטים מ-X',max:20,off,ran:X&&X.at,ok:!!(X&&X.ok>0&&X.stopped!=='auth'),note:off?'אין מפתח (X_BEARER_TOKEN)':X?(X.stopped==='auth'?'המפתח נדחה: קריאה מ-X דורשת תוכנית בתשלום':`${X.ok} ניירות, ${X.kept} פוסטים נשמרו`):'עוד לא רץ'})}
  out.push({key:'backup',name:'גיבוי יומי בשרת',max:30,ran:B&&B.at,ok:!!(B&&B.at&&B.docs!==null),note:B?`${B.file}, ${(B.size/1e6).toFixed(1)}MB${B.docs?`, נפתח ונבדק: ${B.docs.docs} מסמכים`:B.docs===null?', העותק לא נפתח!':''}`:'עוד לא נשמר גיבוי'});
  {const on=mailAllowed(store,'backup'), ready=mailReady(), last=M&&M.last&&M.last.backup;
    out.push({key:'backupmail',name:'גיבוי במייל, מחוץ לשרת',max:30,off:!on||!ready,ran:last&&last.at,ok:!!(last&&last.result==='sent'),
      note:!ready?'המיילים לא מוגדרים':!on?'כבוי: אפשר להפעיל בהגדרות ← מיילים':last?(last.result==='sent'?(meta(store,'lastBackupMailInfo')||{}).what||'נשלח':'השליחה נכשלה'):'עוד לא נשלח',okAt:BM||null})}
  {const at=store.getMeta('lastFullOut'), ok=fullOutOk(store,now);   // 20.12 (round 2, U-01)
    out.push({key:'fullout',name:'עותק מלא מחוץ לשרת',max:48,ran:at||null,ok,okAt:at||null,note:ok?'יצא, מוצפן':at?'העותק האחרון ישן מ-48 שעות. לבדוק את הגיבוי במייל בהגדרות':'עוד לא יצא אף עותק. להפעיל "גיבוי יומי של הנתונים שלך" בהגדרות ← מיילים'})}
  {const L=(M&&M.last)||{}, failed=Object.entries(L).filter(([k,v])=>v&&(v.result==='failed'||v.result==='domain')&&(now-new Date(v.at))/H<48).map(([k])=>k),
      dom=Object.values(L).some(v=>v&&v.result==='domain'&&(now-new Date(v.at))/H<48);   // 21.12 (audit F03): Resend's test-only refusal, named
    const sent=Object.values(L).filter(v=>v&&v.result==='sent').map(v=>v.at).sort().pop()||null, wanted=MAIL_KINDS.some(k=>mailAllowed(store,k)), good=mailReady()&&!failed.length;
    out.push({key:'mail',name:'שליחת מיילים',max:48,off:!wanted,ran:Object.values(L).map(v=>v&&v.at).filter(Boolean).sort().pop()||null,ok:good,okAt:good?now.toISOString():null,
      note:!mailReady()?(wanted?'לא מוגדר: אין RESEND_API_KEY':'לא מוגדר'):failed.length?`נכשל: ${failed.join(', ')}${dom?'. Resend שולח מהכתובת הניסיונית רק לכתובת של חשבון Resend עצמו: צריך לאמת דומיין ב-resend.com/domains ולהגדיר עליו MAIL_FROM':''}`:sent?'נשלח':'עוד לא נשלח מייל'})}
  // 30.10: partners and admins who chose e-mails (or admins who get the site's alerts), while the sender is Resend's test
  // address (it sends to the account's owner only)
  {const P=(()=>{try{return store.users().filter(u=>u.role!=='owner'&&kindsOf(u).some(k=>mailAllowedFor(store,u,k)))}catch(e){return []}})();
    // 9.11: with no mail set up at all the source above already says so; this one is then "off", not a second incident
    if(P.length)out.push({key:'mailp',name:'מיילים למנהלים ולשותפים',max:24,off:!mailReady(),ran:null,ok:mailReady()&&mailFromOwnDomain(),okAt:mailReady()&&mailFromOwnDomain()?now.toISOString():null,
      note:!mailReady()?'המיילים לא מוגדרים':!mailFromOwnDomain()?`${P.length===1?'משתמש אחד אמור לקבל':P.length+' משתמשים אמורים לקבל'} מיילים, אבל הם לא יגיעו: Resend שולח מ-onboarding@resend.dev רק לך. צריך דומיין משלך ו-MAIL_FROM (SETUP.md)`:`${P.length} משתמשים מקבלים מיילים`})}
  // a job that failed the last time it ran (its own words, the first line)
  for(const [name,j] of Object.entries(J)){if(!j||j.ok!==false)continue;
    out.push({key:'job:'+name,name:`משימה מתוזמנת: ${name}`,max:0,ran:j.at,ok:false,note:String(j.err||'נכשלה').split('\n')[0].slice(0,160),job:true})}
  // 8.11: a job that did not run when it should have (the silence)
  for(const sj of silentJobs(store,{now}))out.push({key:'silent:'+sj.name,name:`משימה שלא רצה: ${sj.name}`,max:0,ran:sj.last,ok:false,job:true,note:`אמורה לרוץ לפחות כל ${sj.hours} שעות; ${sj.last?`רצה לאחרונה לפני ${sj.age} שעות`:'לא רצה מאז שהשרת עלה'}`});
  // 8.11: the smoke test after the last deploy, and the weekly restore test of the backup copy (server/control.js)
  {const S=meta(store,'smoke'); if(S)out.push({key:'smoke',name:'בדיקת עשן אחרי הפריסה',max:24*60,ran:S.at,ok:!!S.ok,job:!S.ok,note:`גרסה ${S.version||'?'}: ${S.checks.filter(c=>c.ok).length} מתוך ${S.checks.length}${S.ok?'':' — '+S.checks.filter(c=>!c.ok).map(c=>`${c.name} (${c.note})`).join('; ')}`})}
  {const R=meta(store,'restoreTest'); out.push({key:'restore',name:'שחזור הגיבוי לבדיקה (שבועי)',max:8*24,ran:R&&R.at,ok:!!(R&&R.ok),job:!!(R&&!R.ok),note:R?(R.ok?`${R.file}: נפתח, ${R.docs} מסמכים, ${R.users} משתמשים${R.sealed===true?', העותק המוצפן נפתח':''}`:R.note||'נכשל'):'עוד לא רץ'})}
  if(pullOff(env))for(const s of out){const m=/^(job|silent):(.+)$/.exec(s.key); if(m?PULLS.has(m[2]):PULLED.has(s.key)){s.off=true; delete s.job; s.note='מושהה: משיכת הנתונים כבויה (PULL_OFF)'}}
  return out;
}

// the report: each source with its state; okAt (the last time it worked) is kept between checks in meta 'health', and so is
// the first time a source was seen not working, so "how long" is known even when a source never worked
export function healthCheck(store,{env=process.env,now=new Date(),save=true}={}){
  const st=meta(store,'health')||{okAt:{},badSince:{}}; st.okAt=st.okAt||{}; st.badSince=st.badSince||{};
  const seen=new Set();
  const items=sources(store,{env,now}).map(s=>{
    if(s.ok&&(s.okAt||s.ran))st.okAt[s.key]=[st.okAt[s.key],s.okAt||s.ran].filter(Boolean).sort().pop();
    const okAt=st.okAt[s.key]||null;
    let state;
    if(s.off)state='off';
    else if(s.job)state='bad';
    else{const age=okAt?(now-new Date(okAt))/H:null;
      if(age!=null&&age<=s.max)state=s.ok?'ok':'warn';
      else{if(!st.badSince[s.key])st.badSince[s.key]=now.toISOString(); const since=okAt||st.badSince[s.key]; state=(now-new Date(since))/H>s.max?'bad':'warn'}}
    if(state==='ok'||state==='off')delete st.badSince[s.key];
    seen.add(s.key);
    return {key:s.key,name:s.name,state,okAt,ran:s.ran||null,note:s.note||''}});
  for(const k of Object.keys(st.badSince))if(!seen.has(k))delete st.badSince[k];
  if(save)try{store.setMeta('health',JSON.stringify({...st,at:now.toISOString()}))}catch(e){}
  return {at:now.toISOString(),items,bad:items.filter(i=>i.state==='bad').length,warn:items.filter(i=>i.state==='warn').length};
}

// for the price watch's e-mail: one problem per bad source
const hmAgo=(iso,now)=>{if(!iso)return 'אף פעם'; const h=(now-new Date(iso))/H; return h<48?`לפני ${Math.round(h)} שעות`:`לפני ${Math.round(h/24)} ימים`};
export function healthProblems(store,{env=process.env,now=new Date()}={}){
  // the prices have their own, finer watch (server/pxwatch.js); here the rest
  return healthCheck(store,{env,now}).items.filter(i=>i.state==='bad'&&i.key!=='prices').map(i=>({key:'h:'+i.key,
    text:`${i.name}: לא עבד ${i.okAt?'מאז '+hmAgo(i.okAt,now):'מאז שהתחיל'}${i.note?' ('+i.note+')':''}.`}));
}

// 8.11: a job that did not run at all is the silence nobody reports: how many hours each scheduled job may go between
// runs (weekends and the night included), judged from its last run or from the server's start, whichever is later
export const EXPECT={spine:26,billing:26,fwd:2,nightly:74,morning:26,consist:26,pressure:19,backup:26,research:80,ecocal:26,etf:26,bench:26,ilsyms:26,live:2,news:10,newsx:10,earnings:7,weekly:170,pxwatch:12,
  world:2,intra:2,earnread:3,evhist:26,ilhist:26,newscl:26,community:26,'agent-admin':26};   // 23.12: the news model's six jobs and the community's nightly were not watched
export function silentJobs(store,{now=new Date(),start=null}={}){
  const J=meta(store,'jobs')||{}, ss=meta(store,'serverStart'), since=start||(ss?new Date(ss):null)||new Date(Date.now()-process.uptime()*1000), out=[];
  for(const [name,hours] of Object.entries(EXPECT)){const last=J[name]&&J[name].at?new Date(J[name].at):null, from=last&&last>since?last:since, age=(now-from)/H;
    if(age>hours)out.push({name,hours,last:last?last.toISOString():null,age:Math.round(age)})}
  return out;
}
// the scheduled jobs: the last run of each, kept in meta 'jobs' by the scheduler
export function jobNote(store,name,{ok,ms,err,now=new Date()}){
  try{const J=meta(store,'jobs')||{}; J[name]={at:now.toISOString(),ok,ms:Math.round(ms||0),...(err?{err:String(err).slice(0,300)}:{})}; store.setMeta('jobs',JSON.stringify(J))}catch(e){}
}
