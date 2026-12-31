// 1.11 TikChik Management Center: the API (/api/admin/*) and the page (/admin). Every call checks a permission on the
// server; every change is written to the audit log before the answer goes out. Nothing here returns a password, a session,
// a two-step secret, a backup code, a push subscription or the contents of a partner's portfolio.
import fs from 'node:fs';
import zlib from 'node:zlib';
import {PERMS,PERM_HE,permsOf,can,need,setPerms,resetPerms,audit,auditList,auditVerify,authSince,setStatus,PORTFOLIO_ACCESS} from './core.js';
import {executive,usersList,product,aiCost,aiPrices,aiPricesOwn,rangeOf,K_ANON} from './metrics.js';
import {bump} from './counter.js';
import {sendMailR, esc as mesc} from '../mail.js';
import {healthCheck} from '../health.js';
import {createHash} from 'node:crypto';
import {newsOps,aiOps,aiQuality,systemOps,incidentCards,incidentUpdate,security,checkIncidents,opsSchema,FEAT_HE} from './ops.js';
import {consistView} from '../consist.js';
import {spineView} from '../spine.js';
import {backupStatus} from '../backup.js';
import {intelSchema,radarScan,radarList,radarUpdate,voice,intelAsk,intelHistory} from './intel.js';
import {catalog} from './metrics.js';
import {worldModel,worldBrief} from './world.js';
import {impactWorld,impactFix,impactTask,impactRelRun,impactQuality,impactAudit} from '../impact.js';
import {trainRows} from '../evmodel.js';
import {yahooStatus,marketData, splitsAdmin} from './yahoo.js';
import {keysList,keyTest} from './keys.js';
import {runsView} from './runs.js';
import {SCHEDULE} from '../jobs.js';
import {waitCount,agentsView,agentSwitch,agentDecide,agentLevel,thresholdAsk,todayView} from '../agents.js';
import {labView,labInquiry,labOpen,labGo,labExpose,labExtend,labBuild,labClose,labSwitch,labConfig,labHyp,labWork,approvalsView,labMonthCost} from '../lab.js';
import {kpiView} from './kpi.js';
import {testMake,testDrop} from './testuser.js';
import {NOT_TEST} from '../store.js';
import {billingAdmin} from '../billing.js';
import {boardView,boardSave,boardStage,boardClose,boardDelete,boardLimit,summaryView,weeklyBadge,weeklySeen} from './board.js';
import {bizSchema,ticketCreate,ticketsOfUser,ticketUserView,ticketUserReply,ticketStaff,ticketGet,ticketsList,supportStats,TOPIC_HE,roadmapSave,roadmapList,roadmapDelete,launchImpact,
  contentSave,contentStatus,contentList,contentFor,ledgerAdd,ledgerDelete,business,CAT_HE} from './biz.js';

const ERR={not_found:'המשתמש לא נמצא.',test_user:'זה משתמש הבדיקה הפיקטיבי: אין לו תפקיד או הרשאות.',owner:'אי אפשר לשנות את בעל המערכת.',self:'אי אפשר לשנות את עצמך.',owner_only:'רק בעל המערכת יכול לתת או לקחת את ההרשאה הזאת.',
  permission_denied:'אין הרשאה.',no_code:'לסוכן הזה אין קוד פעיל. הוא יופעל רק בפקודה נפרדת, ורמת האוטונומיה שלו לא משתנה כאן.',decided:'הבקשה כבר הוכרעה.',off:'הסוכן כבוי. מדליקים אותו לפני שמאשרים או מבקשים פעולה שלו.',bad_value:'ערך לא תקין.',short:'השאלה קצרה מדי.',why:'צריך נימוק של כמה מילים.',few:'אי אפשר לסגור את הסבב העצמאי לפני שהוגשו שני מזכרים.',needs_approval:'דוח מאושר רק בלשונית "מחכים לאישור".',not_allowed:'הסוכן לא רשאי לבקש את הפעולה הזאת.',bad_status:'מצב לא מוכר.',bad_role:'תפקיד לא מוכר.',
  title:'צריך כותרת של כמה מילים.',bad_day:'תאריך לא תקין.',verify:'את "נבדקה במערכת החיה" מסמנים רק אחרי "בוצעה", ועם כמה מילים על מה שנבדק באתר החי.',not_draft:'מוחקים רק טיוטה. פקודה שהתקדמה סוגרים עם החלטה.',closed:'הפריט כבר נסגר.',no_item:'הפריט לא נמצא.',need_reason:'כדי לסגור תקלה צריך לכתוב מה נעשה או למה היא נסגרת.'};
const fail=(res,e,st=400)=>res.status(e.message==='permission_denied'?403:st).json({error:{code:e.message,message:ERR[e.message]||e.message}});

// 1.12 (the security review): mayTouch/coOwner are the owner-only rules of /api/users (server/index.js); without them only an owner may act
export function adminRoutes(app,{store,pageFile,adminFile,setRole,mayTouch=(a)=>!!a&&a.role==='owner',coOwner=(a)=>!!a&&a.role==='owner',dataDir='/data',dbFile='',persist=true,push=null,log=()=>{}}){
  const denied=res=>fail(res,new Error('permission_denied'));
  // 28.12 (the owner: "כן, להסתיר"): the owner's own sign-ins, open sessions and use of the AI are shown to the owner alone.
  // Every other manager, the co-owner too, gets the rest, and the page says that the owner's are not there
  const veil=req=>{if(req.user.role==='owner')return null; const O=store.users().filter(u=>u.role==='owner'); return {ids:new Set(O.map(u=>u.id)),mails:new Set(O.map(u=>String(u.email||'').toLowerCase()))}};
  const veilRow=(V,u)=>V&&u&&u.role==='owner'?{...u,lastLogin:null,ai30:null}:u;
  opsSchema(store); bizSchema(store); intelSchema(store);
  const me=u=>({id:u.id,email:u.email,name:u.name||'',role:u.role,co:coOwner(u),perms:[...permsOf(u)],permNames:PERM_HE});
  app.get('/api/admin/me',need('view'),(req,res)=>res.json({me:me(req.user),perms:PERMS,k:K_ANON,portfolioAccess:PORTFOLIO_ACCESS,weekly:weeklyBadge(store,req.user),wait:waitCount(store)}));

  // ---- stage B: the dashboard, the users, the product ----
  app.get('/api/admin/exec',need('view'),(req,res)=>{const E=executive(store,req.query);
    // 1.11 stage E: the radar's open findings beside the company's figures
    try{const L=radarList(store).filter(r=>!['resolved','dismissed'].includes(r.status)), bad=L.filter(r=>r.sev==='bad').length; E.metrics.push({k:'radar',label:'ממצאים פתוחים ב-Radar',value:L.length,src:'TikChik Radar',how:'גלאים שרצים כל חצי שעה על השימוש, השגיאות, ה-AI, החדשות, המחירים והפניות',at:(()=>{try{return JSON.parse(store.getMeta('radarAt')||'null')}catch(e){return null}})(),go:'radar',state:bad?'bad':L.length?'warn':null,note:L.slice(0,2).map(r=>r.title).join(' · ')||null})}catch(e){}
    res.json(E)});
  app.get('/api/admin/users',need('view'),(req,res)=>{const V=veil(req), L=usersList(store).map(u=>veilRow(V,u)), sens=can(req.user,'sensitive');
    res.json({users:L.map(u=>({...u,perms:u.perms,effective:[...permsOf(store.userById(u.id))]})),sensitive:sens,at:new Date().toISOString()})});
  app.get('/api/admin/users/:id',need('view'),(req,res)=>{const u=store.userById(req.params.id); if(!u)return res.status(404).json({error:{code:'not_found',message:ERR.not_found}});
    const V=veil(req), vo=!!V&&u.role==='owner', row=veilRow(V,usersList(store).find(x=>x.id===u.id)), sens=can(req.user,'sensitive');
    const history=auditList(store,{target:u.id,limit:100});
    const days=store.db.prepare('select day, hits, src from active_days where uid=? order by day desc limit 90').all(u.id);
    const ai=vo?[]:store.db.prepare('select day, calls, quick, input, output from ai_usage where uid=? order by day desc limit 60').all(u.id);
    let logins=null; if(sens&&!vo){logins=store.db.prepare('select at, ok, reason, ip, ua from auth_events where uid=? or email=? order by id desc limit 50').all(u.id,u.email);
      audit(store,{user:req.user,action:'sensitive.view',target:u.id,detail:{what:'sign-in log'},ip:req.ip})}
    res.json({user:{...row,effective:[...permsOf(u)]},history,days,ai,logins,sensitive:sens,veiled:vo,
      usage:'לא מוצג: פירוט המסכים של אדם מסוים נשמר באזור הפרטי שלו. במסך "מודיעין מוצר" מוצג רק סיכום של כולם, בלי שמות.',
      portfolioNote:PORTFOLIO_ACCESS?null:'תוכן התיק לא מוצג: האתר מבטיח למשתמשים שאיש, גם לא בעל האתר, לא רואה את התיק שלהם. מוצג רק אם קיים ומתי עודכן.'})});
  // 30.12: the fictional test user: opened, reset (a new one in its place) and deleted; no other account is touched. The password is in this answer alone
  app.post('/api/admin/test-user',need('users'),(req,res)=>{try{const had=!!store.testUser(), {user,password}=testMake(store); audit(store,{user:req.user,action:had?'user.test_reset':'user.test_add',target:user.id,ip:req.ip}); res.json({ok:true,email:user.email,password})}catch(e){fail(res,e)}});
  app.delete('/api/admin/test-user',need('users'),(req,res)=>{const u=testDrop(store); if(u)audit(store,{user:req.user,action:'user.test_remove',target:u.id,ip:req.ip}); res.json({ok:true})});
  // suspend / restore, the role, the permissions: "users", never the owner, never oneself; audited
  app.post('/api/admin/users/:id/status',need('users'),(req,res)=>{{const t=store.userById(req.params.id); if(t&&t.role!=='owner'&&t.id!==req.user.id&&!mayTouch(req.user,t))return denied(res)} try{const {status,note}=req.body||{}; const r=setStatus(store,req.user,req.params.id,status,note);
    audit(store,{user:req.user,action:status==='suspended'?'user.suspend':'user.restore',target:req.params.id,detail:{...r,note:String(note||'').slice(0,200)},ip:req.ip}); res.json({ok:true,...r})}catch(e){fail(res,e)}});
  app.post('/api/admin/users/:id/role',need('users'),(req,res)=>{const t=store.userById(req.params.id); if(t&&t.id===req.user.id)return fail(res,new Error('self'));
    if(t&&(!mayTouch(req.user,t)||((req.body||{}).role==='admin'&&!coOwner(req.user))))return denied(res);   // an admin is made by an owner, as in /api/users
    try{const before=t&&t.role, u=setRole(req.params.id,(req.body||{}).role); audit(store,{user:req.user,action:'user.role',target:u.id,detail:{before,after:u.role},ip:req.ip}); res.json({ok:true,role:u.role})}catch(e){fail(res,e)}});
  app.post('/api/admin/users/:id/perms',need('users'),(req,res)=>{{const t=store.userById(req.params.id); if(t&&t.role!=='owner'&&t.id!==req.user.id&&!mayTouch(req.user,t))return denied(res)}   /* 28.12 (the security pass): as the status and the role beside it: an admin's permissions are changed by an owner, so a plain admin cannot lock the co-owner out */ try{const b=req.body||{}; let r;
      if(b.reset){const t=store.userById(req.params.id); if(!t)throw new Error('not_found'); if(t.role==='owner')throw new Error('owner'); if(t.id===req.user.id)throw new Error('self');
        if(req.user.role!=='owner')throw new Error('owner_only'); const before=[...permsOf(t)]; resetPerms(store,t.id); r={before,after:[...permsOf(store.userById(t.id))],reset:true}}
      else r=setPerms(store,req.user,req.params.id,b.perms);
      audit(store,{user:req.user,action:'user.perms',target:req.params.id,detail:r,ip:req.ip}); res.json({ok:true,...r})}catch(e){fail(res,e)}});

  app.get('/api/admin/product',need('view'),(req,res)=>res.json(product(store,req.query,{viewer:req.user,pageFile})));

  // ---- AI: use and cost; the prices are set here ("edit") ----
  app.get('/api/admin/ai',need('view'),(req,res)=>{const R=rangeOf(req.query); res.json({range:R,cost:aiCost(store,R.from,R.to),prices:aiPrices(store),
    byDay:store.db.prepare(`select day, sum(calls) calls, sum(quick) quick, sum(input) input, sum(output) output from ai_usage where day>=? and day<=? and ${NOT_TEST} group by day order by day`).all(R.from,R.to)})});
  app.post('/api/admin/ai/prices',need('edit'),(req,res)=>{const P={}, b=(req.body||{}).prices||{};
    for(const [m,v] of Object.entries(b)){if(!/^[a-z0-9.\-]{2,60}$/.test(m)||!v)continue; const i=+v.in, o=+v.out; if(!(i>=0&&o>=0&&i<1e4&&o<1e4))continue; P[m]={in:i,out:o}}
    const before=aiPricesOwn(store); store.setMeta('aiPrices',JSON.stringify(P)); audit(store,{user:req.user,action:'settings.aiPrices',target:'ai',detail:{before,after:P},ip:req.ip}); res.json({ok:true,prices:P})});

  // ---- the health (the same check the site already runs) and running a job ("system") ----
  // 9.11 "יומן ביצועים": what ran, what failed, what is running and what never ran today; the alerts' switches
  app.get('/api/admin/runs',need('view'),(req,res)=>res.json(runsView(store,SCHEDULE,{jobs:app.locals.jobs})));
  app.post('/api/admin/runs/alerts',need('system'),(req,res)=>{const b=req.body||{}, A={deploy:b.deploy!==false,fail:b.fail!==false,done:!!b.done};
    store.setMeta('runAlerts',JSON.stringify(A)); audit(store,{user:req.user,action:'settings.runAlerts',target:'runs',detail:A,ip:req.ip}); res.json({ok:true,alerts:A})});
  app.get('/api/admin/health',need('view'),(req,res)=>res.json({...healthCheck(store),jobs:!!app.locals.jobs}));
  // 8.11: the nightly consistency check's last result (the owner's own gaps in full only to the owner)
  app.get('/api/admin/consist',need('view'),(req,res)=>res.json(consistView(store,req.user)));
  app.get('/api/admin/spine',need('view'),(req,res)=>res.json(spineView(store,req.user)));   // 23.12: the shared spine's nightly summary (server/spine.js)
  app.post('/api/admin/jobs/:name',need('system'),(req,res)=>{const j=app.locals.jobs; if(!j)return res.status(503).json({error:{code:'upstream_error',message:'המשימות המתוזמנות כבויות בשרת הזה.'}});
    if(!/^[a-z\-]{2,20}$/.test(req.params.name)||!j.run(req.params.name,req.user.name||req.user.email||'מנהל'))return res.status(404).json({error:{code:'not_found',message:'אין משימה כזאת.'}});
    audit(store,{user:req.user,action:'system.job',target:req.params.name,ip:req.ip}); res.json({ok:true})});

  // nothing here runs the lab: "go" puts a request in the approvals, and the approval (the agents' route below) starts the job.
  // The work is the scheduler's job "lab"; on a server without jobs it runs here, and the answer does not wait for it
  const labKick=by=>{const j=app.locals.jobs; if(j&&!app.locals.labAsk)return j.run('lab',by); labWork(store,{log,ask:app.locals.labAsk}).catch(e=>log('lab: '+(e&&e.message||e))); return true};
  // ---- 23.12: the agents: the register and its switches, the approvals, a threshold's change (server/agents.js). A run by hand
  // is the ordinary "run a job now" above (agent-admin, agent-news, agent-qa) ----
  app.get('/api/admin/agents',need('view'),(req,res)=>res.json(agentsView(store,req.user)));
  app.post('/api/admin/agents/switch',need('system'),(req,res)=>{try{res.json({ok:true,...agentSwitch(store,req.user,String((req.body||{}).id||''),!!(req.body||{}).on,req.ip)})}catch(e){fail(res,e)}});
  app.post('/api/admin/agents/asks/:id',need('system'),async(req,res)=>{try{const b=req.body||{}, reason=String(b.reason||'').trim(); if(!b.ok&&reason.length<3)throw new Error('why');   // 27.12: a rejection is kept with its reason
      res.json({ok:true,ask:await agentDecide(store,req.user,req.params.id,!!b.ok,{ip:req.ip,reason,runJob:(n,by)=>n==='lab'?labKick(by):!!app.locals.jobs&&app.locals.jobs.run(n,by)})})}catch(e){fail(res,e,e.message==='not_found'?404:400)}});
  app.post('/api/admin/agents/threshold',need('system'),(req,res)=>{try{res.json({ok:true,...thresholdAsk(store,req.user,req.body||{})})}catch(e){fail(res,e)}});
  // ---- 24.12 (Ori's command, the layer of operation): an agent's level of autonomy; "מחכים לאישור" and "אושרו" (the two tabs under
  // the lab); the KPI and profitability screen; and "מצב היום", the screen at the top of the centre: the manager agent's daily
  // round, the open tickets, what waits for approval, the KPI, the costs that were really paid, and the switch ----
  const labCost=m=>{try{return labMonthCost(store,m)}catch(e){return 0}};
  const fxOf=()=>{const q=store.getDoc('quotes/latest').data; return q&&+q.usdIls>0?+q.usdIls:null};
  app.post('/api/admin/agents/level',need('system'),(req,res)=>{try{res.json({ok:true,...agentLevel(store,req.user,String((req.body||{}).id||''),String((req.body||{}).level||''),req.ip)})}catch(e){fail(res,e)}});
  app.get('/api/admin/approvals',need('view'),(req,res)=>res.json(approvalsView(store,req.user)));
  app.get('/api/admin/kpi',need('view'),(req,res)=>res.json(kpiView(store,{fx:fxOf(),q:req.query,labCost})));
  app.get('/api/admin/today',need('view'),(req,res)=>{const T=todayView(store,req.user), A=approvalsView(store,req.user), K=kpiView(store,{fx:fxOf(),labCost}), L=(()=>{try{return labView(store,req.user)}catch(e){return null}})();
    const m=k=>K.metrics.find(x=>x.k===k)||null, cur=new Date().toISOString().slice(0,7), ai=aiCost(store,cur+'-01',cur+'-31');
    res.json({...T,wait:A.wait.map(({report,...q})=>({...q,report:!!report})),rules:A.rules,map:A.map,approvedN:A.tabs.approved,
      kpi:['new','mau','activation','retention','perUser','revenue','profit'].map(m).filter(Boolean),
      // the costs as they were really written down: the AI of the month from its tokens and prices, the lab's own calls, the agents' own
      costs:{month:cur,ai:ai.total,aiNone:!ai.by.length,aiNote:ai.note,lab:L?L.month.spent:null,labAll:L?L.total.c:null,agents:T.cost.agents,all:m('cost')}})});

  // ---- 23.12: the research lab (server/lab.js). Seeing it needs "view", acting in it "system"; the ceilings are the owner's.
  // An approval or a rejection of its requests is the agents' own route above ----
  {const run=f=>(req,res)=>{try{res.json({ok:true,...f(req)})}catch(e){const m=String(e.message); m.startsWith('gate:')?res.status(400).json({error:{code:'gate',message:'הטקסט נעצר בשער הציות: '+m.slice(5)}}):fail(res,e,m==='not_found'?404:400)}};
    app.get('/api/admin/lab',need('view'),(req,res)=>res.json(labView(store,req.user)));
    app.get('/api/admin/lab/inq/:id',need('view'),(req,res)=>{try{res.json(labInquiry(store,req.params.id))}catch(e){fail(res,e,404)}});
    app.post('/api/admin/lab/inq',need('system'),run(req=>labOpen(store,req.user,req.body||{})));
    app.post('/api/admin/lab/inq/:id/go',need('system'),run(req=>labGo(store,req.user,req.params.id)));
    app.post('/api/admin/lab/inq/:id/expose',need('system'),run(req=>labExpose(store,req.user,req.params.id,(req.body||{}).why)));
    app.post('/api/admin/lab/inq/:id/extend',need('system'),run(req=>labExtend(store,req.user,req.params.id,req.body||{})));
    app.post('/api/admin/lab/inq/:id/build',need('system'),run(req=>labBuild(store,req.user,req.params.id,(req.body||{}).why)));
    app.post('/api/admin/lab/inq/:id/close',need('system'),run(req=>labClose(store,req.user,req.params.id,req.body||{})));
    app.post('/api/admin/lab/switch',need('system'),run(req=>labSwitch(store,req.user,String((req.body||{}).id||''),!!(req.body||{}).on,req.ip)));
    app.post('/api/admin/lab/config',need('system'),run(req=>labConfig(store,req.user,req.body||{})));
    app.post('/api/admin/lab/hyp/:id',need('system'),run(req=>labHyp(store,req.user,req.params.id,req.body||{})))}

  // ---- 27.12 (Ori's command "מרכז ניהול חדש"): the board (server/admin/board.js): the commands for Claude by day, with their six
  // stages; the matters for discussion; the decisions that were closed; the daily and the weekly summary. Seeing needs "view",
  // writing "edit"; every change is in the audit log ----
  {const run=f=>(req,res)=>{try{res.json({ok:true,...f(req)})}catch(e){fail(res,e,e.message==='no_item'?404:400)}};
    app.get('/api/admin/board',need('view'),(req,res)=>res.json(boardView(store)));
    app.post('/api/admin/board',need('edit'),run(req=>boardSave(store,req.user,req.body||{},req.ip)));
    app.post('/api/admin/board/limit',need('edit'),run(req=>boardLimit(store,req.user,(req.body||{}).limit,req.ip)));
    app.post('/api/admin/board/:id/stage',need('edit'),run(req=>boardStage(store,req.user,req.params.id,(req.body||{}).stage,(req.body||{}).note,req.ip)));
    app.post('/api/admin/board/:id/close',need('edit'),run(req=>boardClose(store,req.user,req.params.id,(req.body||{}).decision,req.ip)));
    app.post('/api/admin/board/:id/delete',need('edit'),run(req=>boardDelete(store,req.user,req.params.id,req.ip)));
    app.get('/api/admin/summary',need('view'),(req,res)=>res.json({...summaryView(store,req.user,{kind:req.query.kind==='week'?'week':'day',day:String(req.query.day||''),kpi:()=>kpiView(store,{fx:fxOf(),labCost})}),weekly:weeklyBadge(store,req.user)}));
    app.post('/api/admin/summary/seen',need('view'),run(req=>weeklySeen(store,req.user)))}

  // ---- the logs: management actions ("view"), sign-ins ("sensitive") ----
  app.get('/api/admin/audit',need('view'),(req,res)=>res.json({items:auditList(store,{limit:req.query.limit,before:req.query.before,target:req.query.target||null,action:req.query.action||null}),verify:auditVerify(store)}));
  app.get('/api/admin/logins',need('sensitive'),(req,res)=>{const from=new Date(Date.now()-30*864e5).toISOString(), V=veil(req), L=authSince(store,from).filter(e=>!V||(!V.ids.has(e.uid)&&!V.mails.has(String(e.email||'').toLowerCase())));
    audit(store,{user:req.user,action:'sensitive.view',target:'logins',detail:{what:'sign-in log, 30 days'},ip:req.ip});
    // unusual: an address that failed five times or more, an e-mail that is not a user, a success after many failures
    const byIp={}; for(const e of L){const k=e.ip||'?'; const o=byIp[k]||(byIp[k]={ip:k,fail:0,ok:0,emails:new Set()}); e.ok?o.ok++:o.fail++; if(e.email)o.emails.add(e.email)}
    const known=new Set(store.users().map(u=>u.email)), odd=[];
    for(const o of Object.values(byIp))if(o.fail>=5)odd.push({kind:'many_fail',ip:o.ip,fail:o.fail,ok:o.ok,emails:o.emails.size});
    for(const e of L)if(!e.ok&&e.email&&!known.has(e.email))odd.push({kind:'unknown_email',ip:e.ip,at:e.at});
    res.json({items:L.slice(0,500),odd:odd.slice(0,50),veiled:!!V})});

  // ---- stage C: the operations ----
  // 9.11: the personal alerts in the news system's screen: the owner's own list (title, level, the holding, when, read);
  // for everyone else's, the counts only (a partner's alerts would tell their holdings)
  app.get('/api/admin/news',need('view'),(req,res)=>{const out=newsOps(store), since=new Date(Date.now()-7*864e5).toISOString(), lvl=a=>a&&(a.lv==='crit'||a.lv==='imp');
    const items=d=>((d&&d.items)||[]).filter(a=>lvl(a)&&String(a.up||a.at||'')>=since);
    if(req.user.role==='owner'){const P=store.getDoc('alerts/pulse').data;
      out.myAlerts=items(P).sort((a,b)=>String(b.up||b.at)<String(a.up||a.at)?-1:1).slice(0,40).map(a=>({k:a.k,lv:a.lv,title:String(a.title||'').slice(0,200),sym:((a.holds||[]).find(h=>h.link==='direct')||(a.holds||[])[0]||{}).sym||null,at:a.up||a.at||null,kind:a.kind||null}))}
    let n=0, crit=0, people=0; const tu=store.testUser(); for(const p of store.pathsUnder('data/users'))if(/\/pulse$/.test(p)&&!(tu&&p.startsWith(`data/users/${tu.id}/`))){const L=items(store.getDoc(p).data); if(L.length)people++; n+=L.length; crit+=L.filter(a=>a.lv==='crit').length}
    out.partnerAlerts={n,crit,people}; res.json(out)});
  app.get('/api/admin/aiops',need('view'),(req,res)=>{const R=rangeOf(req.query); res.json({range:R,...aiOps(store,R),quality:aiQuality(store),featHe:FEAT_HE})});
  app.get('/api/admin/system',need('view'),(req,res)=>{const R=rangeOf(req.query); res.json({...systemOps(store,{from:R.from,to:R.to,dataDir,dbFile}),range:R})});
  app.get('/api/admin/incidents',need('view'),(req,res)=>{const L=incidentCards(store,{days:+req.query.days||30}), U=Object.fromEntries(store.users().map(u=>[u.id,u.email]));
    res.json({items:L.map(i=>({...i,ownerEmail:i.owner?U[i.owner]||null:null})),managers:store.users().map(u=>store.userById(u.id)).filter(u=>can(u,'view')).map(u=>({id:u.id,email:u.email,name:u.name||''})),
      cfg:(()=>{try{return JSON.parse(store.getMeta('mcAlerts')||'null')||{push:true,mail:false}}catch(e){return {push:true,mail:false}}})()})});
  app.post('/api/admin/incidents/check',need('system'),(req,res)=>{const n=checkIncidents(store,{}); audit(store,{user:req.user,action:'incident.check',target:'incidents',detail:{opened:n.length},ip:req.ip}); res.json({ok:true,opened:n.length})});
  app.post('/api/admin/incidents/:id',need('system'),(req,res)=>{try{res.json({ok:true,item:incidentUpdate(store,req.user,req.params.id,req.body||{},req.ip)})}catch(e){fail(res,e,e.message==='not_found'?404:400)}});
  app.post('/api/admin/alerts-cfg',need('system'),(req,res)=>{const b=req.body||{}, before=(()=>{try{return JSON.parse(store.getMeta('mcAlerts')||'null')}catch(e){return null}})(), next={push:!!b.push,mail:!!b.mail};
    store.setMeta('mcAlerts',JSON.stringify(next)); audit(store,{user:req.user,action:'settings.alerts',target:'alerts',detail:{before,after:next},ip:req.ip}); res.json({ok:true,cfg:next})});
  app.get('/api/admin/security',need('view'),(req,res)=>{const S=security(store,{persist,dataDir,backup:backupStatus(store,{dataDir})}); if(!can(req.user,'sensitive'))delete S.sessions; res.json(S)});
  // the open sessions: who is signed in, from what device. A session is named by a hash of its id, never by the id
  const hid=sid=>createHash('sha256').update(String(sid)).digest('hex').slice(0,16);
  app.get('/api/admin/sessions',need('sensitive'),(req,res)=>{const U=Object.fromEntries(store.users().map(u=>[u.id,u]));
    const L=store.db.prepare('select sid, uid, created_at, expires_at, ua from sessions where expires_at>? order by created_at desc').all(new Date().toISOString());
    audit(store,{user:req.user,action:'sensitive.view',target:'sessions',detail:{what:'open sessions'},ip:req.ip});
    const V=veil(req); res.json({items:L.filter(s=>!V||!V.ids.has(s.uid)).map(s=>({h:hid(s.sid),uid:s.uid,email:(U[s.uid]||{}).email||'?',role:(U[s.uid]||{}).role||'',created:s.created_at,expires:s.expires_at,ua:s.ua,mine:s.sid===store.sidH(req.sid)})),veiled:!!V})});
  app.post('/api/admin/sessions/end',need('users'),(req,res)=>{const {h,uid}=req.body||{}; const t=store.userById(uid); if(!t)return fail(res,new Error('not_found'),404);
    if(t.role==='owner'&&req.user.role!=='owner')return fail(res,new Error('owner')); if(t.id!==req.user.id&&!mayTouch(req.user,t))return denied(res);
    let n=0; if(h==='all'){if(t.id===req.user.id){store.endSessionsBut(t.id,req.sid)}else store.endSessions(t.id); n=-1}
    else for(const s of store.db.prepare('select sid from sessions where uid=?').all(t.id))if(hid(s.sid)===h&&s.sid!==store.sidH(req.sid)){store.db.prepare('delete from sessions where sid=?').run(s.sid); n++}
    audit(store,{user:req.user,action:'session.end',target:t.id,detail:{which:h==='all'?'all':'one',ended:n},ip:req.ip}); res.json({ok:true,ended:n})});

  // ---- stage D: support (the management's side) ----
  const tell=(uids,msg)=>{if(!push)return; for(const id of new Set(uids))push(store,id,msg,{log}).catch(()=>{})};
  const staffIds=p=>store.users().map(u=>store.userById(u.id)).filter(u=>can(u,p)).map(u=>u.id);
  app.get('/api/admin/support',need('view'),(req,res)=>{const R=rangeOf(req.query); res.json({range:R,stats:supportStats(store,R),tickets:ticketsList(store),topics:TOPIC_HE,
    staff:store.users().map(u=>store.userById(u.id)).filter(u=>can(u,'view')).map(u=>({id:u.id,email:u.email,name:u.name||''}))})});
  app.get('/api/admin/support/:id',need('view'),(req,res)=>{const t=ticketGet(store,req.params.id); if(!t)return fail(res,new Error('not_found'),404);
    store.db.prepare('update tickets set staff_seen_at=? where id=?').run(new Date().toISOString(),t.id); const U=store.userById(t.uid)||{};
    res.json({ticket:{...t,email:U.email||'(משתמש שהוסר)',name:U.name||'',role:U.role||'',msgs:t.msgs.map(m=>({...m,by:m.uid===t.uid?'user':((store.userById(m.uid)||{}).email||'?')}))},
      history:auditList(store,{target:'tkt:'+t.id,limit:50}),staff:store.users().map(u=>store.userById(u.id)).filter(u=>can(u,'view')).map(u=>({id:u.id,email:u.email,name:u.name||''})),roadmap:roadmapList(store).filter(r=>!['launched','existing'].includes(r.status)).map(r=>({id:r.id,title:r.title}))})});
  app.post('/api/admin/support/:id',need('edit'),(req,res)=>{try{const t=ticketStaff(store,req.user,req.params.id,req.body||{},req.ip);
    if((req.body||{}).reply&&!(req.body||{}).internal)tell([t.uid],{title:'תשובה לפנייה שלך',body:t.subject.slice(0,120),url:'./help.html#t'+t.id,tag:'ticket-'+t.id}); res.json({ok:true,ticket:t})}catch(e){fail(res,e,e.message==='not_found'?404:400)}});
  // ---- the roadmap ----
  const usageOf=u=>{const d=store.getDoc(u.role==='owner'?'usage/main':`data/users/${u.id}/usage`); return d.exists&&d.data&&d.data.days||{}};
  app.get('/api/admin/roadmap',need('view'),(req,res)=>{const users=store.users(); res.json({items:roadmapList(store).map(r=>({...r,impact:launchImpact(store,r,{users,usageOf,k:K_ANON})})),
    staff:users.map(u=>store.userById(u.id)).filter(u=>can(u,'view')).map(u=>({id:u.id,email:u.email,name:u.name||''}))})});
  app.post('/api/admin/roadmap',need('edit'),(req,res)=>{try{res.json({ok:true,item:roadmapSave(store,req.user,req.body||{},req.ip)})}catch(e){fail(res,e,e.message==='not_found'?404:400)}});
  app.delete('/api/admin/roadmap/:id',need('edit'),(req,res)=>{try{roadmapDelete(store,req.user,req.params.id,req.ip); res.json({ok:true})}catch(e){fail(res,e,404)}});
  // ---- the content ----
  app.get('/api/admin/content',need('view'),(req,res)=>res.json({items:contentList(store)}));
  app.post('/api/admin/content',need('edit'),(req,res)=>{try{res.json({ok:true,item:contentSave(store,req.user,req.body||{},req.ip)})}catch(e){fail(res,e,e.message==='not_found'?404:400)}});
  app.post('/api/admin/content/:id/status',need('edit'),(req,res)=>{try{res.json({ok:true,item:contentStatus(store,req.user,req.params.id,(req.body||{}).status,req.ip)})}catch(e){fail(res,e,e.message==='not_found'?404:400)}});
  // ---- the money ----
  const fxNow=()=>{const q=store.getDoc('quotes/latest').data; return q&&+q.usdIls>0?+q.usdIls:null};
  app.get('/api/admin/biz',need('view'),(req,res)=>res.json({...business(store,{months:Math.min(24,Math.max(3,+req.query.months||12)),fx:fxNow()}),cats:CAT_HE,featHe:FEAT_HE}));
  app.get('/api/admin/billing',need('view'),(req,res)=>res.json(billingAdmin(store,{people:can(req.user,'users')})));
  app.post('/api/admin/ledger',need('edit'),(req,res)=>{try{res.json({ok:true,item:ledgerAdd(store,req.user,req.body||{},req.ip)})}catch(e){fail(res,e)}});
  app.delete('/api/admin/ledger/:id',need('edit'),(req,res)=>{try{ledgerDelete(store,req.user,req.params.id,req.ip); res.json({ok:true})}catch(e){fail(res,e,404)}});

  // ---- stage D, the users' side: a ticket from the site, their own tickets and answers, the content for them ----
  const signed=(req,res,next)=>req.user?next():res.status(401).json({error:{code:'not_granted',message:'not signed in'}});
  const UERR={short:'כתוב נושא ותיאור קצר.',rate:'נשלחו כבר כמה פניות בשעה האחרונה. אפשר להוסיף לפנייה קיימת.',rate_reply:'נשלחו הרבה תגובות בשעה האחרונה. אפשר להמשיך בעוד שעה.',not_found:'הפנייה לא נמצאה.'};
  app.post('/api/support',signed,(req,res)=>{try{const t=ticketCreate(store,req.user,req.body||{},{ua:req.headers['user-agent']});
      bump('tickets',t.type,1); const kind={bug:'תקלה',idea:'הצעה',request:'בקשה',question:'שאלה'}[t.type]; tell(staffIds('edit').filter(id=>id!==req.user.id),{title:'פנייה חדשה: '+kind,body:t.subject.slice(0,120),url:'/admin#ticket/'+t.id,tag:'mc-ticket'});
      // 22.12 (round 2, U-22, GRO2-02): a mail to the owner too, as for a sign-up: without a registered phone a ticket waited for the next visit to the management
      if(req.user.role!=='owner')sendMailR({subject:`תיק צ׳יק – פנייה חדשה (${kind})`,text:`${req.user.email} פתח פנייה: ${t.subject}\nלקריאה ולתשובה: מרכז הניהול ← פניות.`,html:`<p dir="rtl"><b>${mesc(req.user.email)}</b> פתח פנייה (${kind}): ${mesc(t.subject)}</p><p dir="rtl">לקריאה ולתשובה: מרכז הניהול ← פניות.</p>`}).catch(()=>{});
      res.json({ok:true,id:t.id})}catch(e){res.status(e.message==='rate'?429:400).json({error:{code:e.message,message:UERR[e.message]||e.message}})}});
  app.get('/api/support',signed,(req,res)=>res.json({items:ticketsOfUser(store,req.user.id)}));
  app.get('/api/support/:id',signed,(req,res)=>{const t=ticketUserView(store,req.user,req.params.id); t?res.json(t):res.status(404).json({error:{code:'not_found',message:UERR.not_found}})});
  app.post('/api/support/:id',signed,(req,res)=>{try{ticketUserReply(store,req.user,req.params.id,(req.body||{}).body); const t=ticketGet(store,req.params.id);
      tell([t.assignee].filter(Boolean).length?[t.assignee]:staffIds('edit').filter(id=>id!==req.user.id),{title:'תגובה לפנייה',body:t.subject.slice(0,120),url:'/admin#ticket/'+t.id,tag:'mc-ticket'}); res.json({ok:true})}
    catch(e){res.status(e.message==='not_found'?404:e.message==='rate_reply'?429:400).json({error:{code:e.message,message:UERR[e.message]||e.message}})}});
  app.get('/api/content',signed,(req,res)=>{const u=req.user, pf=store.getDoc(u.role==='owner'?'portfolio/main':`data/users/${u.id}/portfolio`), hasPf=!!(pf.exists&&pf.data&&(pf.data.positions||[]).some(p=>p&&+p.qty>0));
    res.json({items:contentFor(store,u,{hasPf,newUser:Date.now()-Date.parse(u.created_at)<30*864e5}),unread:ticketsOfUser(store,u.id).filter(t=>t.unread).length})});

  // ---- stage E: the radar, the voice of the users, the intelligence ----
  app.get('/api/admin/radar',need('view'),(req,res)=>res.json({items:radarList(store,{days:+req.query.days||30}),at:(()=>{try{return JSON.parse(store.getMeta('radarAt')||'null')}catch(e){return null}})(),
    staff:store.users().map(u=>store.userById(u.id)).filter(u=>can(u,'view')).map(u=>({id:u.id,email:u.email,name:u.name||''}))}));
  app.post('/api/admin/radar/scan',need('system'),(req,res)=>{const o=radarScan(store,{cat:catalog(pageFile),log,push}); audit(store,{user:req.user,action:'radar.scan',target:'radar',detail:{opened:o.length},ip:req.ip}); res.json({ok:true,opened:o.length})});
  app.post('/api/admin/radar/:id',need('system'),(req,res)=>{try{res.json({ok:true,item:radarUpdate(store,req.user,req.params.id,req.body||{},req.ip)})}catch(e){fail(res,e,e.message==='not_found'?404:400)}});
  app.get('/api/admin/voice',need('view'),(req,res)=>{const R=rangeOf(req.query); res.json(voice(store,R))});
  app.get('/api/admin/intel',need('view'),(req,res)=>res.json({items:intelHistory(store,req.user.id),keyOff:!process.env.ANTHROPIC_API_KEY&&!app.locals.intelAsk}));
  const IERR={short:'כתוב שאלה.',rate:'הגעת ל-20 שאלות בשעה. אפשר להמשיך בעוד מעט.',upstream:'שאלה חופשית עוברת דרך מודל השפה, והוא לא ענה כרגע. השאלות הקבועות נענות בלי המודל.',no_answer:'התשובה לא הגיעה במבנה הנכון. נסה לנסח אחרת.'};
  app.post('/api/admin/intel',need('view'),async(req,res)=>{const b=req.body||{}; try{res.json(await intelAsk(store,req.user,b.q,{ask:app.locals.intelAsk||null,q:{range:b.range||'30',from:b.from,to:b.to,pageFile,fx:fxOf(),labCost},log}))}
    catch(e){res.status(e.message==='rate'?429:e.message==='upstream'?502:400).json({error:{code:e.message,message:IERR[e.message]||e.message}})}});

  // 5.11: the keys in Railway, by name only, and a check of one against its own service (the outcome and its time are kept)
  app.get('/api/admin/keys',need('system'),(req,res)=>res.json(keysList(store)));
  const KT=new Map(), KERR={unknown:'האתר לא משתמש במפתח בשם הזה, ולכן אין מה לבדוק. ספר ל-Claude לאיזה שירות הוא שייך, והוא יחובר.',missing:'המפתח לא שמור ב-Railway.',no_test:'למפתח הזה אין בדיקה מול שירות.'};
  app.post('/api/admin/keys/test',need('system'),async(req,res)=>{const n=String((req.body||{}).name||'').slice(0,64), last=KT.get(n)||0;
    if(Date.now()-last<10e3)return res.status(429).json({error:{code:'rate_limited',message:'בדיקה של המפתח הזה רצה לפני רגע. אפשר שוב בעוד כמה שניות.'}}); KT.set(n,Date.now());
    try{const r=await keyTest(store,n,{fetch:app.locals.keyFetch||globalThis.fetch}); audit(store,{user:req.user,action:'keys.test',target:n,detail:{st:r.st,code:r.code},ip:req.ip}); res.json(r)}
    catch(e){res.status(400).json({error:{code:e.message,message:KERR[e.message]||e.message}})}});

  // ---- the global news model ----
  // 4.11: Yahoo as a source (counted by kind and outcome) and the market it brings (public data)
  app.get('/api/admin/yahoo',need('view'),(req,res)=>res.json({status:yahooStatus(store,{days:Math.max(1,Math.min(30,+req.query.days||7))}),market:marketData(store),splits:splitsAdmin(store)}));
  // 20.12 (round 2, U-09; ACCESS.md): the world's news and the impact map name the securities people hold: the owner's alone
  app.use(['/api/admin/world','/api/admin/impact'],(req,res,next)=>coOwner(req.user)?next():res.status(403).json({error:{code:'permission_denied',message:'המסך הזה פתוח לבעלים בלבד.'}}));   // 23.12: a co-owner too (ACCESS.md)
  app.get('/api/admin/world',need('view'),(req,res)=>{const M=worldModel(store,{days:+req.query.days||3}); let brief=null; try{brief=JSON.parse(store.getMeta('worldBrief:'+M.days)||'null')}catch(e){} res.json({...M,brief,keyOff:!process.env.ANTHROPIC_API_KEY&&!app.locals.worldAsk})});
  // 31.12: the news model's training rows as a file, for the owner alone (not a co-owner: he asked for "רק לך")
  app.get('/api/admin/trainrows',need('view'),(req,res)=>{if(req.user.role!=='owner')return denied(res);
    try{const R=trainRows(store); audit(store,{user:req.user,action:'sensitive.view',target:'trainrows',detail:{what:'the news model\'s training rows',hist:R.hist.length,news:R.news.length},ip:req.ip});
      res.setHeader('content-disposition',`attachment; filename="tikchik-trainrows-${R.at.slice(0,10)}.json"`); res.setHeader('cache-control','no-store'); res.json(R)}
    catch(e){log('train rows failed: '+(e&&e.stack||e)); res.status(500).json({error:{code:'internal',message:'שורות האימון לא זמינות כרגע.'}})}});
  const WB=new Map();
  // 19.11 TikChik WORLD IMPACT, the admin's view: every event and every link, with the sources, the duplicates, the weak
  // links, the feeds' failures and the assets without a fresh price; the corrections need "edit" and are audited one by one
  app.get('/api/admin/impact',need('view'),(req,res)=>{try{res.json(impactWorld(store,{days:Math.max(1,Math.min(7,Math.round(+req.query.days)||7)),sensitive:can(req.user,'sensitive')}))}
    catch(e){log('impact world failed: '+(e&&e.stack||e)); res.status(500).json({error:{code:'internal',message:'מפת ההשפעה לא זמינה כרגע.'}})}});
  app.get('/api/admin/impact/audit',need('view'),(req,res)=>res.json({items:auditList(store,{action:'impact.',limit:Math.min(300,+req.query.limit||100)})}));
  // a correction is applied at once: the graph is rebuilt with it (the same run as after a reading; a few milliseconds)
  app.post('/api/admin/impact/fix',need('edit'),(req,res)=>{try{const r=impactFix(store,req.user,req.body||{},{ip:req.ip}); try{impactTask(store,{log})}catch(e){log('impact after a fix failed: '+(e&&e.message||e))} res.json(r)}
    catch(e){const st=e&&e.status||500; res.status(st).json({error:{code:st===403?'permission_denied':st===400?'invalid_argument':'internal',message:String(e&&e.message||e)}})}});
  // 22.11: how the engine's statements stood against what followed (the snapshots against the closes): a check of the engine
  app.get('/api/admin/impact/quality',need('view'),(req,res)=>{try{res.json(impactQuality(store,{days:Math.max(7,Math.min(180,Math.round(+req.query.days)||120))}))}
    catch(e){log('impact quality failed: '+(e&&e.stack||e)); res.status(500).json({error:{code:'internal',message:'מדידת האיכות לא זמינה כרגע.'}})}});
  // 22.11: the check of a sample of the events (twenty unless asked otherwise): ten questions an event, pass / look / fail
  app.get('/api/admin/impact/sample',need('view'),(req,res)=>{try{res.json(impactAudit(store,{n:Math.max(1,Math.min(60,Math.round(+req.query.n)||20)),sensitive:can(req.user,'sensitive')}))}
    catch(e){log('impact sample failed: '+(e&&e.stack||e)); res.status(500).json({error:{code:'internal',message:'בדיקת המדגם לא זמינה כרגע.'}})}});
  // 22.11: a run by hand also examines the pairs that wait (the relation of each event to each asset), within the daily cap
  app.post('/api/admin/impact/run',need('system'),async(req,res)=>{try{const r=impactTask(store,{log}); let rel=null; try{rel=await impactRelRun(store,{log,ask:app.locals.impactAsk||null})}catch(e){log('impact relations by hand failed: '+(e&&e.message||e))}
      audit(store,{user:req.user,action:'impact.run',target:'impact',detail:{...r,rel:rel?{asked:rel.asked,judged:rel.judged,none:rel.none,waiting:rel.waiting}:null},ip:req.ip}); res.json({...r,rel})}
    catch(e){res.status(500).json({error:{code:'internal',message:String(e&&e.message||e)}})}});
  app.post('/api/admin/world/brief',need('view'),async(req,res)=>{const last=WB.get(req.user.id)||0; if(Date.now()-last<20e3)return res.status(429).json({error:{code:'rate_limited',message:'התקציר הקודם עוד נכתב.'}}); WB.set(req.user.id,Date.now());
    try{res.json(await worldBrief(store,req.user,{days:+(req.body||{}).days||3,force:!!(req.body||{}).force,ask:app.locals.worldAsk||null,log}))}
    catch(e){res.status(e.message==='upstream'?502:400).json({error:{code:e.message,message:{upstream:'צ׳יקו לא ענה כרגע. נסה שוב בעוד רגע.',no_answer:'התקציר לא הגיע במבנה הנכון. נסה שוב.'}[e.message]||e.message}})}});

  // ---- the page: only to someone with "view". Anyone else gets the site's ordinary "not found", not a closed door ----
  const zc={m:0};
  app.get(['/admin','/admin/'],(req,res,next)=>{
    if(!req.user)return res.redirect(302,'/?next=admin');
    if(!can(req.user,'view'))return next();   // 5.12: the site's own 404 page, as for any address that is not there
    let st; try{st=fs.statSync(adminFile)}catch(e){return res.status(500).send('הדף לא נבנה')}
    if(zc.m!==st.mtimeMs){const raw=fs.readFileSync(adminFile); zc.m=st.mtimeMs; zc.raw=raw; zc.gz=zlib.gzipSync(raw,{level:9})}
    res.setHeader('content-type','text/html; charset=utf-8'); res.setHeader('cache-control','no-store'); res.setHeader('x-frame-options','DENY'); res.setHeader('x-content-type-options','nosniff'); res.setHeader('referrer-policy','no-referrer');
    res.setHeader('content-security-policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'");
    if(/\bgzip\b/.test(String(req.headers['accept-encoding']||''))){res.setHeader('content-encoding','gzip'); res.setHeader('vary','accept-encoding'); return res.end(zc.gz)} res.end(zc.raw)});
  app.locals.bump=bump;
}
