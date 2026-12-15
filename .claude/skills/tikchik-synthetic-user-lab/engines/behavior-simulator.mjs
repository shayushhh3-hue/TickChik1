// A person's visit, not a random walk: what a user does follows their level, how often they come, how well they read the
// numbers and how often they give up or mistype. A visit's script comes from the seed and the user's id alone, so the
// same run can be played again step for step (session-plans.json in the run's report folder).
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {rng, hashSeed, CFG} from '../personas/persona-generator.mjs';
import {Client, sleep} from './client.mjs';
import {LAB} from './lab-server.mjs';
import {pageFns} from '../scenarios/financial-calculations/index.mjs';

const MENU={
  beginner:[['open_dashboard',5],['check_value',5],['understand_return',3],['open_term_explainer',3],['open_risk_calculator',2],['search_for_a_screen',3],['read_news',1]],
  intermediate:[['check_performance',4],['browse_holdings',3],['check_exposure',3],['read_news',3],['use_alerts',2],['compare_scenarios',2],['open_dashboard',2],['edit_position',1]],
  advanced:[['check_concentration',3],['analyse_sector_exposure',3],['compare_scenarios',3],['macro_event_impact',2],['use_risk_measures',2],['link_events_to_holdings',2],['edit_position',2],['read_news',1]],
};
const CAN_ABANDON=['edit_position','use_alerts','compare_scenarios','open_risk_calculator'];
export function planFor(p,seed=CFG.seed){
  const r=rng(hashSeed(seed+'|session|'+p.id)), U=p.usage, int=(a,b)=>a+Math.floor(r()*(b-a+1)), think=()=>int(...U.thinkMs), M=MENU[p.level], W=M.reduce((t,m)=>t+m[1],0);
  const draw=()=>{let x=r()*W; for(const [a,w] of M){x-=w; if(x<0)return a} return M[0][0]};
  const steps=[{a:'sign_in',think:think(),...(r()<U.errorRate?{error:'typo_login'}:{})}]; let prev=null;
  for(let i=0,n=int(...U.actionsPerSession);i<n;i++){const rep=prev&&r()<U.repeatRate, a=rep?prev:draw(), s={a,think:think(),...(rep?{repeat:true}:{})};
    if(r()<U.errorRate)s.error=a==='edit_position'?'stale_save':'bad_input';
    if(CAN_ABANDON.includes(a)&&r()<U.abandonRate)s.abandon=true;
    if(r()<0.06)s.unexpected=['double_click','back_and_forth','reload'][int(0,2)];
    steps.push(s); prev=a}
  steps.push({a:p.activity==='dormant'&&r()<0.5?'leave':'sign_out',think:0});
  return steps;
}

async function visit(ctx,u,steps,pg){
  const p=u.persona, c=new Client(ctx.lab,{ip:u.client.ip,persona:p,log:ctx.logAction}), odd=[], out={actions:0,abandoned:0,userErrors:0};
  const want=(R,ok,what)=>{out.actions++; if(!ok.includes(R.status))odd.push(`${what}: ${R.status||R.err} (expected ${ok.join('/')})`); return R};
  const own=async()=>{const R=want(await c.docs([u.paths.portfolio,'quotes/latest'],'view'),[200],'portfolio and prices'); const D=R.json&&R.json.docs; return D?{P:D[u.paths.portfolio].b.data,Q:D['quotes/latest'].b.data}:null};
  const nav=async route=>want(await c.post('/api/ev',{nav:Object.fromEntries(route.map((x,i)=>[x+'>'+route[(i+1)%route.length],1]).filter(([k])=>{const [a,b]=k.split('>'); return a!==b})),dwell:{[route[0]]:5}},{action:'navigate'}),[200],'navigation');
  for(const s of steps){
    if(ctx.stopped())break; await sleep(s.think*LAB.thinkScale);
    if(s.error==='bad_input'){out.userErrors++; want(await c.doc('../'+s.a,'user-error'),[400,403],'a mistyped address is refused')}
    if(s.unexpected==='reload'){want(await c.get('/api/me',{action:'reload'}),[200],'reload')}
    if(s.unexpected==='back_and_forth')await nav(['overview','mine','overview','risk']);
    switch(s.a){
      case 'sign_in':{if(s.error==='typo_login'){out.userErrors++; want(await c.post('/api/login',{email:p.email,password:u.password+'x'},{action:'sign-in-typo'}),[401],'a wrong password is refused')}
        want(await c.post('/api/login',{email:p.email,password:u.password},{action:'sign-in'}),[200],'sign-in'); break}
      case 'open_dashboard':{want(await c.get('/api/me',{action:'open-dashboard'}),[200],'me'); want(await c.docs([u.paths.portfolio,u.paths.settings,u.paths.history,u.paths.plan,'quotes/latest','research/news'],'open-dashboard'),[200],'the home\'s documents'); break}
      case 'check_value':case 'understand_return':case 'check_exposure':case 'check_concentration':case 'analyse_sector_exposure':case 'use_risk_measures':{
        const d=await own(); if(d&&pg.ok){try{const m=pg.model(d.P,d.Q,'all'); if(!Number.isFinite(m.total))odd.push(s.a+': the value is not a number')}catch(e){odd.push(s.a+': '+e.message)}}
        if(s.a==='understand_return')await nav(['overview','mine','history']); break}
      case 'check_performance':{await own(); want(await c.doc(u.paths.history,'performance'),[200],'history'); break}
      case 'open_term_explainer':{await nav(['overview','risk']); break}
      case 'search_for_a_screen':{await nav(p.knownFeatures.slice(0,5).concat('settings')); break}
      case 'browse_holdings':{want(await c.doc('research/latest','browse'),[200],'research'); break}
      case 'read_news':{want(await c.doc('research/news','news'),[200],'news'); want(await c.doc('research/newsx','news'),[200],'readings'); break}
      case 'open_risk_calculator':case 'compare_scenarios':{const d=await own(); if(s.abandon){out.abandoned++; break}
        if(d&&pg.ok)for(const pct of [-10,-20,-30]){try{const r=pg.stress(d.P,d.Q,{kind:'all',pct}); if(r&&!Number.isFinite(r.after))odd.push('scenario: not a number')}catch(e){odd.push('scenario: '+e.message)}} break}
      case 'use_alerts':{const S=want(await c.doc(u.paths.settings,'alerts'),[200],'settings'); if(s.abandon){out.abandoned++; break}
        const sym=(p.positions[0]||{sym:'VOO'}).sym; want(await c.patch(u.paths.settings,{pxAlerts:{[sym]:{above:999999}}},'set-alert'),[200],'an alert rule saved'); u.dirtySettings=true; void S; break}
      // 429 is the map's own brake (one reading per 1.5s per user); on a busy machine two visits land closer than they were sent
      case 'macro_event_impact':case 'link_events_to_holdings':{const wait=1600-(Date.now()-(u.lastImpact||0)); if(wait>0)await sleep(wait); u.lastImpact=Date.now(); want(await c.get('/api/impact',{action:'impact'}),[200,429],'the impact map'); break}
      case 'edit_position':{const G=want(await c.doc(u.paths.portfolio,'edit-open'),[200],'the portfolio opened for an edit'); if(s.abandon||!G.json||!G.json.data.positions.length){if(s.abandon)out.abandoned++; break}
        const was=G.json.data, next={...was,positions:was.positions.map((x,i)=>i?x:{...x,qty:x.qty+1})}; let base=G.json.updatedAt;
        if(s.error==='stale_save'){out.userErrors++; want(await c.save(u.paths.portfolio,next,'2020-01-01T00:00:00.000Z','edit-stale'),[409],'a save from an old copy is refused'); base=(await c.doc(u.paths.portfolio,'edit-reopen')).json.updatedAt}
        if(s.unexpected==='double_click'){const [a,b]=await Promise.all([c.save(u.paths.portfolio,next,base,'edit-save'),c.save(u.paths.portfolio,next,base,'edit-save')]); out.actions+=2; if(![a.status,b.status].includes(200)||[a.status,b.status].some(x=>x!==200&&x!==409))odd.push(`a double click on save: ${a.status}, ${b.status}`)}
        else want(await c.save(u.paths.portfolio,next,base,'edit-save'),[200],'the edit saved');
        want(await c.save(u.paths.portfolio,was,null,'edit-undo'),[200],'the edit taken back'); break}
      case 'sign_out':{want(await c.post('/api/logout',{},{action:'sign-out'}),[200],'sign-out'); const M=await c.get('/api/me',{action:'after-sign-out'}); out.actions++; if(!M.json||M.json.me!==null)odd.push('still signed in after signing out'); break}
      case 'leave':break;
    }
    if(s.repeat&&s.a==='check_value')await own();
  }
  if(u.dirtySettings){await u.client.save(u.paths.settings,u.docs.settings,null,'restore'); u.dirtySettings=false}
  const end=await u.client.doc(u.paths.portfolio,'after-visit'), same=!!end.json&&JSON.stringify(end.json.data)===JSON.stringify(u.docs.portfolio);
  ctx.check('sessions','visit-as-expected',!odd.length,{persona:p,severity:'High',component:'API',title:'כל פעולה בביקור המדומה קיבלה את התשובה הצפויה',expected:'התשובות הצפויות לכל שלב',actual:odd.slice(0,4).join(' | ')||'תקין',evidence:{steps:steps.map(s=>s.a+(s.error?'!'+s.error:'')+(s.abandon?'~':'')).join(' → ')}});
  ctx.check('sessions','visit-leaves-data-intact',same,{persona:p,severity:'Critical',component:'/api/db/doc',title:'אחרי ביקור (כולל נטישות, טעויות ולחיצה כפולה) התיק השמור זהה למה שהיה',expected:'התיק כפי שנשמר',actual:same?'זהה':'שונה'});
  if(!same)await u.client.save(u.paths.portfolio,u.docs.portfolio,null,'restore');
  return out;
}

export async function runSessions(ctx,users){
  const pg=await pageFns(), plans=Object.fromEntries(users.map(u=>[u.persona.id,planFor(u.persona)])), again=Object.fromEntries(users.map(u=>[u.persona.id,planFor(u.persona)]));
  const planHash=createHash('sha256').update(JSON.stringify(plans)).digest('hex').slice(0,16);
  ctx.check('sessions','plans-reproducible',JSON.stringify(plans)===JSON.stringify(again),{severity:'Medium',component:'engines/behavior-simulator.mjs',title:'תסריטי הביקורים זהים בכל הפקה מאותו seed',expected:'זהים',actual:JSON.stringify(plans)===JSON.stringify(again)?'זהים':'שונים'});
  fs.writeFileSync(path.join(ctx.outDir,'session-plans.json'),JSON.stringify({seed:CFG.seed,planHash,plans},null,1));
  const T={sessions:0,actions:0,abandoned:0,userErrors:0,planHash}; let i=0;
  await Promise.all(Array.from({length:Math.min(LAB.sessionConcurrency,users.length)||1},async()=>{while(i<users.length){const u=users[i++]; if(ctx.stopped())return;
    try{const o=await visit(ctx,u,plans[u.persona.id],pg); T.sessions++; T.actions+=o.actions; T.abandoned+=o.abandoned; T.userErrors+=o.userErrors}
    catch(e){ctx.check('sessions','visit-crashed',false,{persona:u.persona,severity:'High',component:'engines/behavior-simulator.mjs',title:'הביקור המדומה נפל',actual:String(e&&e.stack||e).slice(0,300)})}}}));
  return T;
}
