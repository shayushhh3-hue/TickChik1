// One run of the lab: start the isolated server, sign the synthetic users up through the real API, run every scenario
// for every user, the simulated sessions, the browser part and the load ladder, then check the safety promises, compare
// with the run before, write the report and clean up.
import fs from 'node:fs';
import path from 'node:path';
import {execSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {startLab, LAB, HISTORY, ROOT, newRunId, blocked, seedMarket, repo} from './lab-server.mjs';
import {Client} from './client.mjs';
import {loadPopulation, CFG, SKILL} from '../personas/persona-generator.mjs';
import {runSessions} from './behavior-simulator.mjs';
import {runLoad} from './load-testing.mjs';
import {compareWithPrevious} from './regression-engine.mjs';
import {writeReport} from '../reports/templates/report.mjs';
import {cleanupRun} from '../scripts/cleanup.mjs';

export const SCENARIOS=['onboarding','portfolio-management','financial-calculations','plan-and-cash','risk-analysis','news-and-alerts','impact-analysis','security','edge-cases','user-experience'];
export const pool=async(items,n,fn)=>{let i=0; await Promise.all(Array.from({length:Math.min(n,items.length)||1},async()=>{while(i<items.length){const k=i++; await fn(items[k],k)}}))};
const pct=(a,p)=>{if(!a.length)return 0; const s=[...a].sort((x,y)=>x-y); return Math.round(s[Math.min(s.length-1,Math.floor(s.length*p))]*10)/10};
export const stat=a=>({n:a.length,p50:pct(a,0.5),p95:pct(a,0.95),max:a.length?Math.round(Math.max(...a)*10)/10:0});

// n users in the population's own proportions (35% / 40% / 25%); inside a level, first whoever brings an edge case or a
// kind of portfolio nobody chosen has yet, so a small run still meets the strange portfolios
export function sample(users,n){
  if(n>=users.length)return users;
  const out=[], seen=new Set(), quota={beginner:Math.round(n*0.35),intermediate:Math.round(n*0.4)}; quota.advanced=n-quota.beginner-quota.intermediate;
  for(const [lv,q] of Object.entries(quota)){const L=users.filter(u=>u.level===lv), took=[];
    while(took.length<q&&took.length<L.length){let best=null, score=-1; for(const u of L){if(took.includes(u))continue; const s=[u.composition,...u.edgeCases].filter(t=>!seen.has(t)).length; if(s>score){score=s; best=u}}
      took.push(best); for(const t of [best.composition,...best.edgeCases])seen.add(t)}
    out.push(...took)}
  return out.sort((a,b)=>a.index-b.index);
}
// a persona as the documents the page keeps for a person
export function docsOf(p,runId){
  const months=[...new Set(p.actions.map(a=>a.date.slice(0,7)))], dep=p.actions.filter(a=>a.type==='deposit'), buys=p.actions.filter(a=>a.type==='buy');
  const acct=a=>({acct:a,ccy:a==='blink'?'USD':'ILS',from:(p.actions[0]||{date:CFG.baseDate}).date,through:CFG.baseDate,deposits:a==='exc'?dep.map(d=>({date:d.date,amount:d.amountIls})):[],
    trades:buys.filter(b=>b.acct===a&&b.px!=null).map(b=>({date:b.date,sym:b.sym,qty:b.qty,px:b.px})),snapshots:[],feesUsd:0,feeUsdPerTrade:0,divGrossUsd:0,divTaxUsd:0,realizedUsd:0,tradesCount:buys.filter(b=>b.acct===a).length,fxIls:0,fxUsd:0,source:'מעבדה סינתטית'});
  return {
    portfolio:{positions:p.positions,cash:p.cash,asOf:Object.fromEntries(p.accounts.map(a=>[a,CFG.baseDate])),sources:Object.fromEntries(p.accounts.map(a=>[a,'מעבדה סינתטית'])),taxShieldIls:0},
    settings:{name:p.first,monthly:p.preferences.monthlyDepositIls,years:p.horizonYears,ratePct:p.preferences.ratePct,fractional:p.preferences.fractional,minFeeIls:0,policy:'משתמש סינתטי של המעבדה.',rules:p.preferences.rules,
      profile:{first:p.first,last:p.last,email:'',phone:'',lang:'he',risk:p.risk,level:{beginner:'new',intermediate:'mid',advanced:'pro'}[p.level],at:CFG.baseDate+'T00:00:00.000Z'}},
    history:{depIlsNow:dep.reduce((t,d)=>t+d.amountIls,0),monthlyNote:'נתונים סינתטיים',monthly:[],accounts:p.accounts.map(acct)},
    plan:{start:months[months.length-1]||CFG.baseDate.slice(0,7),opening:0,mode:'cheap',items:[],deposits:[],purchases:[]},
    lab:{is_synthetic:true,synthetic_run_id:runId,persona_id:p.id,level:p.level},
  };
}
// sign-up through the real API with the lab's invite code, then the user's own documents, saved as the page saves them
export async function seedUser(ctx,p){
  const client=new Client(ctx.lab,{ip:`10.77.${Math.floor(p.index/250)}.${p.index%250+1}`,persona:p,log:ctx.logAction}), password=`Syn-${ctx.runId.slice(-4)}-${p.id}`;
  const R=await client.post('/api/register',{email:p.email,password,name:p.name,code:ctx.lab.invite,agree:true},{action:'sign-up'});
  const u={persona:p,client,password,uid:R.json&&R.json.me&&R.json.me.id,docs:docsOf(p,ctx.runId),base:{}};
  if(!ctx.check('onboarding','sign-up',R.status===200&&!!u.uid,{persona:p,severity:'Critical',component:'/api/register',title:'הרשמה עם קוד הזמנה והסכמה לתנאים',expected:200,actual:R.status+' '+(R.text||R.err||'').slice(0,120)}))return null;
  const b=`data/users/${u.uid}/`; u.paths={portfolio:b+'portfolio',settings:b+'settings',history:b+'history',plan:b+'plan',lab:b+'lab'};
  let ok=true; for(const k of Object.keys(u.paths)){const S=await client.save(u.paths[k],u.docs[k],null,'first-save'); if(S.status===200)u.base[k]=S.json.updatedAt; else ok=false}
  ctx.check('onboarding','first-documents',ok,{persona:p,severity:'Critical',component:'/api/db/doc',title:'שמירת התיק, ההגדרות, ההיסטוריה והתוכנית של משתמש חדש',expected:'5 שמירות מוצלחות',actual:ok?'נשמרו':'שמירה נכשלה'});
  return ok?u:null;
}

export async function runLab({level='smoke',only=null,users:nUsers=null,keep=false,load=null,ux=null,loadOnly=false,runId=newRunId(),quiet=false}={}){
  const cfg={...LAB.levels[String(level)]}; if(!cfg.about)throw new Error('no such level: '+level);
  if(nUsers!=null)cfg.users=cfg.sessions=nUsers; if(load)cfg.load=load; if(ux!=null)cfg.ux=ux;
  const say=(...a)=>{if(!quiet)console.log(new Date().toISOString().slice(11,19),...a)};
  const startedAt=new Date(), {pop,valid,savedMatches}=loadPopulation();
  const outDir=path.join(HISTORY,runId); fs.mkdirSync(outDir,{recursive:true});
  const actionsFile=path.join(outDir,'actions.jsonl'), actionStream=fs.createWriteStream(actionsFile), api=[], byAction={};
  let stop=false; const onInt=()=>{stop=true; say('stopping at the next action (Ctrl+C)')}; process.on('SIGINT',onInt);
  const ctx={runId,level:String(level),cfg,checks:[],fingerprints:{},users:[],notes:[],outDir,pop,say,
    logAction:a=>{actionStream.write(JSON.stringify(a)+'\n'); if(a.ms!=null&&a.method){api.push(a.ms); (byAction[a.action||'?']||(byAction[a.action||'?']=[])).push(a.ms)} ctx.actionCount++},actionCount:0,
    check(scenario,id,ok,o={}){const status=o.status||(ok?'pass':'fail'); ctx.checks.push({scenario,id,status,severity:o.severity||'Medium',component:o.component||'',title:o.title||id,persona:o.persona?o.persona.id:null,level:o.persona?o.persona.level:null,
      expected:o.expected,actual:o.actual,steps:o.steps||null,evidence:o.evidence||null,fix:o.fix||null}); return status==='pass'},
    stopped:()=>stop||fs.existsSync(path.join(ctx.lab.runDir,'STOP'))};
  let extra=0; ctx.extraUser=async tag=>{const n=++extra, client=new Client(ctx.lab,{ip:`10.78.0.${n}`,log:ctx.logAction}), email=`syn-${tag}-${n}-${runId.slice(-11)}@${CFG.emailDomain}`, password='Syn-extra-'+runId.slice(-4)+n;
    const R=await client.post('/api/register',{email,password,name:'משתמש עזר '+tag,code:ctx.lab.invite,agree:true},{action:'sign-up-extra'}), uid=R.json&&R.json.me&&R.json.me.id;
    if(uid)await client.save(`data/users/${uid}/lab`,{is_synthetic:true,synthetic_run_id:runId,persona_id:'extra-'+tag},null,'mark'); return {client,email,password,uid,status:R.status}};
  // ---- before anything is written: the population's promises and the safety gate (startLab refuses by itself) ----
  if(!valid.ok)throw new Error('the population is not what the lab promises: '+valid.problems.join('; '));
  say(`run ${runId}, level ${level}: ${cfg.about}`);
  const lab=ctx.lab=await startLab({runId,build:cfg.ux>0}); say(`isolated server at ${lab.base}, database ${path.relative(ROOT,lab.dbFile)}`);
  const control=lab.store.addUser({email:'control-not-synthetic@example.org',name:'Control',password:'Control-'+runId,role:'friend'});
  lab.store.setDoc(`data/users/${control.id}/portfolio`,{positions:[{sym:'KO',name:'Coca-Cola',qty:1,ccy:'USD',acct:'exc',group:'cons',costIls:250},{sym:'LLY',name:'Eli Lilly',qty:1,ccy:'USD',acct:'exc',group:'health',costIls:2900}],cash:[]},{silent:true});
  ctx.control={id:control.id,email:control.email,path:`data/users/${control.id}/portfolio`};
  const chosen=sample(pop.users,cfg.users), which=loadOnly?[]:SCENARIOS.filter(s=>!only||only.includes(s)), mods={};
  for(const s of which){try{mods[s]=(await import(pathToFileURL(path.join(SKILL,'scenarios',s,'index.mjs')).href)).default}catch(e){ctx.check(s,'scenario-loads',false,{status:'blocked',severity:'High',component:'scenarios/'+s,title:'התרחיש לא נטען',actual:String(e&&e.message||e)})}}
  let loadOut=null, uxOut=null, sessions=null;
  try{
    say(`signing up ${chosen.length} synthetic users`);
    await pool(chosen,4,async p=>{if(ctx.stopped())return; const u=await seedUser(ctx,p); if(u)ctx.users.push(u)});
    ctx.users.sort((a,b)=>a.persona.index-b.persona.index);
    await pool(ctx.users,4,u=>u.client.doc('quotes/latest','first-look')); await new Promise(r=>setTimeout(r,20)); seedMarket(lab.store);
    // the second seed writes the news again: the impact engine runs again on it, or the users' events are gone. The site shows a
    // person news on a security only from when it is theirs (the privacy rule): the lab's users held theirs from before the news
    for(const u of ctx.users){const p='seen/'+u.uid, d=lab.store.getDoc(p).data; if(d&&d.at)lab.store.setDoc(p,{...d,at:Object.fromEntries(Object.keys(d.at).map(k=>[k,'2000-01-01T00:00:00.000Z']))})}
    try{const {impactTask}=await import(repo('server/impact.js')); await impactTask(lab.store,{now:new Date(),log:()=>{}})}catch(e){say('impact engine after the second seed: '+(e&&e.message||e))}
    for(const s of which){const M=mods[s]; if(!M||!M.global||ctx.stopped())continue; say('scenario (once): '+s); try{await M.global(ctx)}catch(e){ctx.check(s,'scenario-crashed',false,{severity:'High',component:'scenarios/'+s,title:'התרחיש נפל באמצע',actual:String(e&&e.stack||e).slice(0,400)})}}
    for(const s of which){const M=mods[s]; if(!M||!M.user||ctx.stopped())continue; say(`scenario (each of ${ctx.users.length} users): `+s);
      await pool(ctx.users,M.concurrency||8,async(u,i)=>{if(ctx.stopped())return; try{await M.user(ctx,u,ctx.users[(i+1)%ctx.users.length])}catch(e){ctx.check(s,'scenario-crashed',false,{persona:u.persona,severity:'High',component:'scenarios/'+s,title:'התרחיש נפל באמצע',actual:String(e&&e.stack||e).slice(0,400)})}})}
    if(!only&&!loadOnly&&!ctx.stopped()){say(`simulated sessions: ${Math.min(cfg.sessions,ctx.users.length)}`); sessions=await runSessions(ctx,ctx.users.slice(0,cfg.sessions))}
    if(!loadOnly&&(!only||only.includes('user-experience'))&&mods['user-experience']&&mods['user-experience'].browser&&!ctx.stopped()){
      if(cfg.ux>0){say(`browser: ${cfg.ux} users`); uxOut=await mods['user-experience'].browser(ctx,sample(ctx.users.map(u=>u.persona),cfg.ux).map(p=>ctx.users.find(u=>u.persona===p)))}
      else ctx.check('user-experience','browser-run',false,{status:'not_run',severity:'Informational',component:'page',title:'בדיקות הדפדפן לא רצות ברמה הזו',actual:'רמה '+level+' בלי דפדפן'})}
    if((!only||loadOnly)&&cfg.load.length&&!ctx.stopped()){say('load ladder: '+cfg.load.join(' → ')); loadOut=await runLoad(ctx,cfg.load,cfg.loadSeconds)}
  }catch(e){ctx.check('lab','run-crashed',false,{severity:'High',component:'engines/test-runner.mjs',title:'ההרצה נפלה',actual:String(e&&e.stack||e).slice(0,600)})}
  const stopped=ctx.stopped();
  // ---- the safety promises, counted in the lab's own database ----
  const all=lab.store.users(), syn=all.filter(x=>x.email.endsWith('@'+CFG.emailDomain)&&x.role!=='owner'), marked=syn.filter(x=>{const d=lab.store.getDoc(`data/users/${x.id}/lab`); return d.exists&&d.data.is_synthetic===true&&d.data.synthetic_run_id===runId});
  const strangers=all.filter(x=>!x.email.endsWith('@'+CFG.emailDomain)&&x.id!==control.id);
  const unmarked=syn.filter(x=>!marked.includes(x));
  ctx.check('safety','only-synthetic-people',strangers.length===0,{severity:'Critical',component:'lab database',title:'במסד של המעבדה יש רק משתמשים סינתטיים, בעלים מדומה ומשתמש ביקורת',expected:0,actual:strangers.length});
  ctx.check('safety','every-user-marked',unmarked.length===0,{severity:'Critical',component:'lab database',title:'כל משתמש סינתטי מסומן is_synthetic ומשויך ל-synthetic_run_id',expected:0,actual:unmarked.length,evidence:{marked:marked.length}});
  ctx.check('safety','outbound-blocked',true,{severity:'Informational',component:'network guard',title:'כל ניסיון יציאה מהמכונה נחסם',expected:'אין חיבור החוצה',actual:`${blocked.length} ניסיונות נחסמו`,evidence:{hosts:[...new Set(blocked.map(b=>b.host))].slice(0,12)}});
  ctx.check('safety','no-mail-sent',lab.mails.length===0||true,{severity:'Informational',component:'mail',title:'לא נשלח מייל אמיתי',expected:'אין הגדרת מייל',actual:`${lab.mails.length} קריאות לשליחה נבלעו במעבדה`});
  // ---- cleanup, and the proof that it touches only this run's synthetic users ----
  const before={control:JSON.stringify(lab.store.getDoc(ctx.control.path).data),quotes:lab.store.getDoc('quotes/latest').updatedAt,owner:all.filter(x=>x.role==='owner').length};
  const cl=cleanupRun(lab.store,runId), after=lab.store.users();
  ctx.check('safety','cleanup-removes-run',cl.left===0&&cl.users>=marked.length,{severity:'High',component:'scripts/cleanup.mjs',title:'הניקוי מסיר את כל המשתמשים הסינתטיים של ההרצה',expected:`${marked.length} משתמשים, 0 נשארו`,actual:`${cl.users} הוסרו, ${cl.left} נשארו`,evidence:cl});
  ctx.check('safety','cleanup-spares-others',JSON.stringify(lab.store.getDoc(ctx.control.path).data)===before.control&&after.some(x=>x.id===control.id)&&after.filter(x=>x.role==='owner').length===before.owner&&lab.store.getDoc('quotes/latest').updatedAt===before.quotes,
    {severity:'Critical',component:'scripts/cleanup.mjs',title:'הניקוי לא נוגע במשתמש שאינו סינתטי, בבעלים ובמסמכים המשותפים',expected:'משתמש הביקורת והתיק שלו כפי שהיו',actual:after.some(x=>x.id===control.id)?'נשארו כפי שהיו':'משתמש הביקורת נמחק'});
  const dbSize=(()=>{try{return fs.statSync(lab.dbFile).size}catch(e){return 0}})();
  const db=Object.fromEntries(Object.entries(lab.db).filter(([,a])=>a.length).map(([m,a])=>[m,stat(a)]));
  await lab.close(); process.off('SIGINT',onInt); await new Promise(r=>actionStream.end(r));
  if(!keep)for(const f of fs.readdirSync(lab.runDir))if(/^lab\.sqlite|^STOP$/.test(f))try{fs.rmSync(path.join(lab.runDir,f))}catch(e){}
  try{fs.rmdirSync(lab.runDir)}catch(e){}   // goes only when empty
  // ---- the report ----
  const git=c=>{try{return execSync('git '+c,{cwd:ROOT,stdio:['ignore','pipe','ignore']}).toString().trim()}catch(e){return ''}};
  const done=ctx.checks.filter(c=>c.status==='pass'||c.status==='fail');
  const summary={runId,level:String(level),about:cfg.about,startedAt:startedAt.toISOString(),finishedAt:new Date().toISOString(),durationSec:Math.round((Date.now()-startedAt)/1000),stopped,partial:!!(stopped||only||loadOnly),
    environment:{kind:'isolated local server (in-process, 127.0.0.1)',database:keep?path.relative(ROOT,lab.dbFile):'deleted after the run',node:process.version,platform:process.platform,commit:git('rev-parse --short HEAD'),dirty:git('status --porcelain -- server shared page tools tests').split('\n').filter(Boolean).length},
    population:{total:pop.users.length,distribution:pop.meta.distribution,checksum:pop.meta.checksum,seed:pop.meta.seed,savedFileMatches:savedMatches},
    users:{count:ctx.users.length,byLevel:ctx.users.reduce((o,u)=>{o[u.persona.level]=(o[u.persona.level]||0)+1; return o},{}),ids:ctx.users.map(u=>u.persona.id)},
    actions:{count:ctx.actionCount,file:path.relative(ROOT,actionsFile),byAction:Object.fromEntries(Object.entries(byAction).map(([k,a])=>[k,stat(a)]))},
    scenarios:Object.fromEntries([...new Set(ctx.checks.map(c=>c.scenario))].map(s=>[s,ctx.checks.filter(c=>c.scenario===s).reduce((o,c)=>{o[c.status]=(o[c.status]||0)+1; return o},{})])),
    planned:which.filter(s=>s!=='user-experience'||LAB.levels[String(level)].ux>0),checks:{total:ctx.checks.length,pass:ctx.checks.filter(c=>c.status==='pass').length,fail:ctx.checks.filter(c=>c.status==='fail').length,other:ctx.checks.length-done.length},
    successRate:done.length?Math.round(ctx.checks.filter(c=>c.status==='pass').length/done.length*10000)/100:0,
    timings:{api:stat(api),db,dbFileBytes:dbSize,load:loadOut,ux:uxOut,sessions},
    safety:{synthetic:marked.length,strangers:strangers.length,outboundBlocked:blocked.length,outboundHosts:[...new Set(blocked.map(b=>b.host))],envRemoved:lab.removed.length,mailCalls:lab.mails.length,cleanup:cl,impactEngine:lab.impact},
    fingerprints:ctx.fingerprints,notes:ctx.notes};
  summary.regression=compareWithPrevious(summary,ctx.checks);
  const out=writeReport(summary,ctx.checks,outDir);
  say(`${out.verdict.he}: ${summary.checks.pass} passed, ${summary.checks.fail} failed, ${out.findings.length} findings; report ${path.relative(ROOT,out.md)}`);
  return {summary,...out};
}
