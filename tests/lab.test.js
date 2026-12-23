// 23.12: the research lab (server/lab.js): the command's acceptance tests, on a stand-in for the model. No network, no screen.
// What a stand-in cannot show (what real researchers write, what a real inquiry costs) is not claimed here.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {adminSchema, auditList, auditVerify, setPerms} from '../server/admin/core.js';
import {AGENTS, agentDecide, agentsView} from '../server/agents.js';
import {SCHEDULE} from '../server/jobs.js';
import {CHARTER, ROLES, labOpen, labGo, labExpose, labExtend, labBuild, labClose, labSwitch, labConfig, labHyp, labRead, labWork, labView, labInquiry} from '../server/lab.js';

process.env.JOBS='0';
const mk=({caps=true}={})=>{const s=new Store(':memory:'); adminSchema(s);
  const o=s.addUser({email:'o@x.co',password:'password1',role:'owner'}), a=s.addUser({email:'a@x.co',password:'password1',role:'admin'}), f=s.addUser({email:'dana@x.co',password:'password1',role:'friend'});
  const U={s,o:s.userById(o.id),a:s.userById(a.id),f:s.userById(f.id)}; if(caps)labConfig(s,U.o,{monthCap:40,inqCap:10}); return U};
const Q={q:'מה פירוש 80% הצלחה בניבוי חדשות, ואיך מודדים זאת?',background:'בדיקה פנימית.',sources:'נ1 | כיוון ב-5 ימים: 51 מכל 100 | research/newsscore\nנ2 | טווח התנועה: 90 מכל 100 | research/newsscore',test:true};
// a manager asks and the owner approves: the only way an inquiry gets to run
const go=async(s,id,by)=>{const o=s.userById(s.users().find(u=>u.role==='owner').id); return agentDecide(s,o,labGo(s,by||o,id).ask,true)};
const log=(s,what)=>auditList(s,{action:'agent.lab.'+what,limit:500});
// the stand-in: each researcher's memo carries a word of their own, so a prompt that holds another's memo is seen
const memo=(who,round,more={})=>({hypothesis:`השערת-${who}-${round}`,evidence:[{claim:'הכיוון סביב חצי',src:'נ1'},{claim:'טענה בלי מקור',src:'נ9'}],objection:'ההתנגדות',giveup:'אם המדידה תראה אחרת',insight:`הבחנת-${who}`,open:'',dropped:round===3?[{idea:`רעיון-${who}`,why:'לא נמדד',back:'מדידה'}]:[],why:round>2?'חידדתי':undefined,...more});
const stand=(over={})=>{const seen=[]; const ask=async P=>{seen.push(P); const f=over[P.who+P.round]||over[P.who]; if(f){const r=await f(P,seen); if(r)return {usage:{input_tokens:1000,output_tokens:500},...r}}
    let A; if(P.who==='synth')A={agree:['הכיוון סביב חצי'],disputes:[{topic:'האם 80% הוא יעד',sides:[{who:['decision'],says:'כן'},{who:['method'],says:'לא'}]}],unknown:['קצב הקריאות']};
    else if(P.who==='memo')A={hypothesis:'השערת ההחלטה',evidence:[{claim:'הכיוון סביב חצי',src:'נ1'}],objection:'הזזת קווי השער',experiment:'לספור קדימה',giveup:'שני חלונות בלי יתרון',checkBy:'2027-03-01'};
    else if(P.round===2)A={reviews:ROLES.filter(r=>r.id!==P.who).map((r,i)=>({target:r.id,kind:i?'agree':'object',reason:'נימוק קצר'}))};
    else A=memo(P.who,P.round);
    return {text:JSON.stringify(A),usage:{input_tokens:1000,output_tokens:500}}}; return {ask,seen}};

test('the lab is a layer above the ten agents: six researchers, one charter on every run, a job that never runs by the clock',async()=>{
  const {s,o}=mk(), {ask,seen}=stand();
  assert.equal(ROLES.length,6); assert.equal(AGENTS.length,10); assert.equal(agentsView(s,o).agents.length,10,'the register of ten does not list the lab');
  const j=SCHEDULE.find(x=>x.name==='lab'); assert.ok(j); assert.equal(j.when({h:3,min:0,d:1,m:1}),false);
  const {id}=labOpen(s,o,Q); await go(s,id); await labWork(s,{ask});
  assert.equal(seen.length,20,'six memos, six reviews, six rewrites, a synthesis, a decision memo');
  for(const P of seen)assert.ok(P.system.startsWith(CHARTER),'the charter opens every run');
  for(const r of ROLES)assert.ok(seen.filter(P=>P.who===r.id).every(P=>P.system.includes(r.def)),'the role is fixed for '+r.id);
});

test('the independent round: no prompt holds another memo, six memos are in before any is opened, an early reading is refused and logged',async()=>{
  const {s,o}=mk(), {ask,seen}=stand();
  const {id}=labOpen(s,o,Q); await go(s,id);
  assert.throws(()=>labRead(s,id,'method'),/sealed/); assert.match(log(s,'read-blocked')[0].detail.result,/עוד לא הגיש מזכר משלו/);
  // five memos are in and one researcher failed: still sealed, also for a researcher who handed in
  await labWork(s,{ask:stand({science1:async()=>{throw new Error('down')}}).ask});
  assert.equal(labInquiry(s,id).memos.length,5); assert.equal(labInquiry(s,id).inq.status,'r1'); assert.equal(labInquiry(s,id).inq.exposed_at,null);
  assert.throws(()=>labRead(s,id,'decision'),/sealed/); assert.match(log(s,'read-blocked')[0].detail.result,/הסבב העצמאי עוד לא נפתח/);
  assert.equal(log(s,'read-blocked').length,2); assert.equal(log(s,'read-blocked')[0].detail.who,'decision');
  // the sixth is in: opened by itself, and only then does anyone read
  await go(s,id); await labWork(s,{ask}); const V=labInquiry(s,id), r1=V.memos.filter(m=>m.round===1);
  assert.equal(r1.length,6); assert.equal(V.inq.exposed_by,'all'); assert.ok(r1.every(m=>m.at<=V.inq.exposed_at),'all six were handed in before the opening');
  assert.ok(V.reviews.every(x=>x.at>=V.inq.exposed_at));
  for(const P of seen.filter(P=>P.round===1))for(const r of ROLES)if(r.id!==P.who)assert.ok(!P.prompt.includes(`השערת-${r.id}`),`${P.who} wrote before seeing ${r.id}`);
  assert.ok(seen.find(P=>P.round===2&&P.who==='method').prompt.includes('השערת-decision-1'),'the review round does read the others');
  assert.equal(labRead(s,id,'method').memos.filter(m=>m.researcher==='method').length,0);
});

test('the round closed by hand: a manager, a reason, at least two memos; a researcher who handed in nothing still cannot read',async()=>{
  const {s,o,a}=mk(), {ask}=stand(); const {id}=labOpen(s,o,Q); await go(s,id);
  labSwitch(s,a,'science',false); await labWork(s,{ask});
  assert.equal(labInquiry(s,id).inq.status,'r1'); assert.match(labInquiry(s,id).inq.hold,/5 מתוך 6/);
  assert.throws(()=>labExpose(s,a,id,''),/why/); labExpose(s,a,id,'חוקר אחד כבוי השבוע'); await go(s,id); await labWork(s,{ask});
  const V=labInquiry(s,id); assert.equal(V.inq.exposed_by,'a@x.co'); assert.equal(V.inq.exposed_why,'חוקר אחד כבוי השבוע'); assert.equal(V.inq.status,'wait');
  assert.throws(()=>labRead(s,id,'science'),/sealed/); assert.equal(V.memos.filter(m=>m.researcher==='science').length,0);
  const {id:id2}=labOpen(s,o,Q); await go(s,id2); assert.throws(()=>labExpose(s,a,id2,'אין סבלנות'),/few/);
});

test('the flow and its history: every change of state is logged, a rewrite is a new version beside the old memo, nothing is updated or deleted',async()=>{
  const {s,o}=mk(), {ask}=stand(); const {id}=labOpen(s,o,Q); await go(s,id); await labWork(s,{ask});
  const V=labInquiry(s,id); assert.equal(V.inq.status,'wait'); assert.equal(V.inq.statusHe,'ממתינה להחלטת אורי ושי');
  assert.deepEqual(log(s,'state').map(r=>r.detail.to).reverse(),['r1','r2','r3','synth','wait']); assert.match(log(s,'state').pop().detail.result,/אושרה בתור האישורים בידי o@x\.co/); assert.equal(log(s,'approved')[0].actor,'o@x.co');
  assert.equal(V.memos.length,12); const d=V.memos.filter(m=>m.researcher==='decision'); assert.deepEqual(d.map(m=>[m.round,m.v,m.hypothesis]),[[1,1,'השערת-decision-1'],[3,2,'השערת-decision-3']]); assert.equal(d[1].why,'חידדתי');
  assert.equal(V.reviews.length,30); assert.equal(V.reviews.filter(x=>x.kind==='object').length,6);
  for(const t of ['lab_memos','lab_reviews','lab_runs']){assert.throws(()=>s.db.prepare(`delete from ${t}`).run(),/append-only/); assert.throws(()=>s.db.prepare(`update ${t} set inq=0`).run(),/append-only/)}
  // a claim leans on a source that was given, or is marked as having none
  assert.deepEqual(d[0].evidence.map(e=>e.src),['נ1',null]);
  // the registers and each researcher's own memory
  const L=labView(s,o); assert.equal(L.hyps.length,7); assert.equal(L.hyps.find(h=>h.by==='memo').check_by,'2027-03-01'); assert.equal(L.dropped.length,6);
  labHyp(s,o,L.hyps[0].id,{status:'dropped',note:'לא נמדד',back:'מדידה חדשה'}); assert.equal(labView(s,o).dropped.length,7);
  const st2=stand(); const {id:id2}=labOpen(s,o,Q); await go(s,id2); await labWork(s,{ask:st2.ask});
  const P=st2.seen.find(P=>P.who==='method'&&P.round===1); assert.ok(P.prompt.includes('הבחנת-method')&&P.prompt.includes('רעיון-method'),'a researcher gets their own memory');
  for(const r of ROLES)if(r.id!=='method')assert.ok(!P.prompt.includes('הבחנת-'+r.id),'and nobody else\'s');
  assert.equal(auditVerify(s).ok,true);
});

test('the synthesis: a summary that lost the dispute is not accepted; the one kept names both sides',async()=>{
  const {s,o}=mk(); let n=0; const {ask}=stand({synth:async()=>++n===1?{text:JSON.stringify({agree:['כולם מסכימים'],disputes:[],unknown:[]})}:null});
  const {id}=labOpen(s,o,Q); await go(s,id); await labWork(s,{ask});
  let V=labInquiry(s,id); assert.equal(V.inq.status,'synth'); assert.equal(V.inq.synth,null); assert.match(V.runs.find(r=>r.researcher==='synth').note,/לא שמרה אף מחלוקת, למרות 6 התנגדויות/);
  await go(s,id); await labWork(s,{ask}); V=labInquiry(s,id);
  assert.equal(V.inq.status,'wait'); assert.equal(V.inq.synth.disputes.length,1); assert.deepEqual(V.inq.synth.disputes[0].sides.map(x=>x.who[0]),['decision','method']);
  const M=V.inq.memo; for(const k of ['hypothesis','objection','experiment','giveup'])assert.ok(M[k]); assert.ok(JSON.stringify(M).length<2600,'one page');
});

test('the cost: every call is a row, per researcher and round, against ceilings that only the owner sets and no call may pass',async()=>{
  const {s,o,a}=mk({caps:false}), {ask,seen}=stand();
  // no ceiling was set: nothing runs and nothing is spent
  const z=labOpen(s,a,Q); await go(s,z.id,a); await labWork(s,{ask}); assert.equal(seen.length,0); assert.match(labInquiry(s,z.id).inq.hold,/תקרת התקציב/);
  assert.throws(()=>labConfig(s,a,{monthCap:50}),/permission_denied/); labConfig(s,o,{monthCap:40,inqCap:10}); labClose(s,a,z.id,{outcome:'dropped',why:'נפתחה בלי תקציב'});
  assert.equal(labOpen(s,a,{...Q,budget:500}).id>0&&labView(s,o).inquiries[0].budget,10,'an inquiry cannot be given more than the owner\'s ceiling');
  const {id}=labOpen(s,o,Q); await go(s,id); await labWork(s,{ask});
  const V=labInquiry(s,id); assert.equal(V.runs.length,20); assert.ok(V.runs.every(r=>r.ok===1&&r.cost>0&&r.input===1000&&r.output===500));
  assert.equal(V.costBy.length,20); assert.ok(Math.abs(V.inq.cost-V.costBy.reduce((t,r)=>t+r.cost,0))<1e-9); assert.ok(Math.abs(V.inq.cost-20*0.007)<1e-9,'sonnet at the list price: 1,000 in and 500 out a call');
  assert.ok(Math.abs(labView(s,o).month.spent-V.inq.cost)<1e-9); assert.ok(Math.abs(agentsView(s,o).log.filter(r=>r.action==='agent.lab.run').reduce((t,r)=>t+r.detail.cost,0)-V.inq.cost)<1e-9,'the same cost in the signed log');
  // a ceiling under the dearest the next round can be: stopped before the call, with a ticket; the month's ceiling the same way
  const st=stand(); labConfig(s,o,{inqCap:0.5}); const t=labOpen(s,o,Q); await go(s,t.id); await labWork(s,{ask:st.ask});
  assert.equal(st.seen.length,0); assert.match(labInquiry(s,t.id).inq.hold,/נעצרה בתקרת התקציב של החקירה/); assert.equal(log(s,'stopped').length,2);
  assert.ok(s.db.prepare("select 1 from incidents where key=? and status='open'").get('agent:lab:over:'+t.id));
  labConfig(s,o,{inqCap:10,monthCap:0.3}); const m=labOpen(s,o,Q); await go(s,m.id); await labWork(s,{ask:st.ask});
  assert.equal(st.seen.length,0); assert.match(labInquiry(s,m.id).inq.hold,/תקרה החודשית/);
  // spent 0.14 of 0.17: near the month's ceiling
  labConfig(s,o,{monthCap:0.17}); assert.ok(s.db.prepare("select 1 from incidents where key='agent:lab:near:month' and status='open'").get());
});

test('the approval gate: a decision memo becomes a build command only by the owner\'s yes in the approvals; more rounds the same way',async()=>{
  const {s,o,a}=mk(), {ask}=stand(); const {id}=labOpen(s,o,Q); await go(s,id);
  // more rounds than the default wait for the owner
  const x=labExtend(s,a,id,{rounds:4,why:'עוד סבב'}); assert.equal(labInquiry(s,id).inq.max_rounds,3); await assert.rejects(agentDecide(s,a,x.id,true),/permission_denied/);
  await agentDecide(s,o,x.id,true); assert.equal(labInquiry(s,id).inq.max_rounds,4);
  await labWork(s,{ask}); assert.deepEqual(log(s,'state').map(r=>r.detail.to).reverse(),['r1','r2','r3','r4','synth','wait']); assert.equal(labInquiry(s,id).memos.length,18);
  // the way around the approvals is shut, and logged
  assert.throws(()=>labClose(s,o,id,{outcome:'approved',why:'נראה לי טוב'}),/needs_approval/); assert.equal(log(s,'build-blocked').length,1); assert.equal(labInquiry(s,id).inq.status,'wait');
  const q=labBuild(s,a,id); assert.ok(q.id); assert.equal(labInquiry(s,id).inq.status,'wait','asking builds nothing'); assert.equal(labBuild(s,a,id).dup,true);
  await assert.rejects(agentDecide(s,a,q.id,true),/permission_denied/); assert.equal(labInquiry(s,id).inq.status,'wait');
  await agentDecide(s,o,q.id,false); let V=labInquiry(s,id); assert.equal(V.inq.status,'closed'); assert.equal(V.inq.outcome,'rejected'); assert.equal(V.inq.decision.by,'o@x.co');
  const b=labOpen(s,o,Q); await go(s,b.id); await labWork(s,{ask}); const q2=labBuild(s,a,b.id); const r=await agentDecide(s,o,q2.id,true);
  assert.equal(r.status,'done'); V=labInquiry(s,b.id); assert.equal(V.inq.outcome,'approved'); assert.equal(V.asks[0].by,'o@x.co');
  assert.throws(()=>labClose(s,a,labOpen(s,o,Q).id,{outcome:'rejected',why:'לא מעניין'}),/permission_denied/,'rejecting is the owner\'s');
});

test('the content gate and the switches: advice is taken out and the memo marked, a promise stops the answer, a person\'s address stays out, off means off',async()=>{
  const {s,o,a}=mk(); const {ask,seen}=stand({decision1:async()=>({text:JSON.stringify(memo('decision',1,{objection:'ההתנגדות עומדת. כדאי לקנות את המניה עכשיו.'}))}),
    method1:async()=>({text:JSON.stringify(memo('method',1,{giveup:'זו השקעה בלי סיכון'}))}),
    // a side of a dispute must be a researcher who has a memo: the methodologist has none here
    synth:async()=>({text:JSON.stringify({agree:[],disputes:[{topic:'האם 80% הוא יעד',sides:[{who:['decision'],says:'כן'},{who:['science'],says:'לא'}]}],unknown:[]})})});
  assert.throws(()=>labOpen(s,o,{...Q,background:'המשתמש dana@x.co שאל'}),/gate:.*מידע פרטי/);
  const {id}=labOpen(s,o,Q); await go(s,id); await labWork(s,{ask}); const V=labInquiry(s,id);
  const d=V.memos.find(m=>m.researcher==='decision'); assert.equal(d.flag,1); assert.equal(d.objection,'ההתנגדות עומדת.');
  assert.equal(V.memos.filter(m=>m.researcher==='method').length,0); assert.match(V.runs.find(r=>r.researcher==='method').note,/נחסם בשער הציות: הבטחת תשואה/); assert.equal(log(s,'blocked').length,2);
  // the lab switched off: no call; one researcher off: the others go on once the round is closed by hand
  const n=seen.length; labSwitch(s,a,'lab',false); await assert.rejects(go(s,id),/off/); await labWork(s,{ask}); assert.equal(seen.length,n); assert.equal(labView(s,o).on,false);
  await assert.rejects(async()=>labBuild(s,a,id),/bad_status/);
  labSwitch(s,a,'lab',true); labSwitch(s,a,'method',false); labExpose(s,a,id,'המתודולוג נחסם פעמיים'); await go(s,id); await labWork(s,{ask});
  assert.equal(labInquiry(s,id).inq.status,'wait'); assert.equal(labInquiry(s,id).memos.filter(m=>m.round===3).length,5);
});

test('a run goes through the approvals: a press only asks, the owner alone approves, one approval is one run',async()=>{
  const {s,o,a}=mk(), {ask,seen}=stand(); const {id}=labOpen(s,o,Q);
  const q=labGo(s,a,id); assert.ok(q.ask); assert.equal(labGo(s,o,id).dup,true,'one open request per inquiry'); assert.equal(labInquiry(s,id).inq.status,'open');
  const A=labInquiry(s,id).asks[0]; assert.equal(A.kind,'lab.run'); assert.match(A.what,/להתחיל את חקירה/); assert.match(A.why,/התקרה לחקירה \$10\.00/);
  await labWork(s,{ask}); assert.equal(seen.length,0,'asked for, not approved: nothing runs');
  await assert.rejects(agentDecide(s,a,q.ask,true),/permission_denied/); await agentDecide(s,o,q.ask,false);
  await labWork(s,{ask}); assert.equal(seen.length,0,'refused: nothing runs'); assert.equal(labInquiry(s,id).inq.status,'open');
  // approved: the job is started once, and works this inquiry only
  const other=labOpen(s,o,Q), jobs=[]; const r=await agentDecide(s,o,labGo(s,a,id).ask,true,{runJob:(n,by)=>jobs.push(n)});
  assert.equal(r.status,'done'); assert.deepEqual(jobs,['lab']); assert.equal(labInquiry(s,id).inq.status,'r1');
  await labWork(s,{ask:stand({science1:async()=>{throw new Error('down')}}).ask}); assert.equal(labInquiry(s,id).memos.length,5); assert.equal(labInquiry(s,other.id).inq.status,'open');
  // it stopped; going on is a new request, also for "run a job now"
  await labWork(s,{ask}); assert.equal(seen.length,0); assert.equal(labInquiry(s,id).memos.length,5);
  const q2=labGo(s,a,id); assert.match(labInquiry(s,id).asks[0].what,/להמשיך את חקירה/); await agentDecide(s,o,q2.ask,true); await labWork(s,{ask}); assert.equal(labInquiry(s,id).inq.status,'wait');
});
// 23.12 (the owner: "שים אותו גם עם כל ההרשאות שיש לי"): an admin the owner gave "sensitive" acts as the owner in the lab
test('a co-owner approves a run, sets the ceilings and rejects; an admin without "sensitive" still does not',async()=>{
  const {s,o,a}=mk(); setPerms(s,o,a.id,['view','edit','users','system','sensitive']); const c=s.userById(a.id), {id}=labOpen(s,o,Q);
  assert.equal(labView(s,c).owner,true); assert.equal(labConfig(s,c,{monthCap:20}).monthCap,20);
  const r=await agentDecide(s,c,labGo(s,o,id).ask,true); assert.equal(r.status,'done'); assert.equal(labInquiry(s,id).inq.status,'r1');
  labClose(s,c,labOpen(s,o,Q).id,{outcome:'rejected',why:'לא מעניין'});
  setPerms(s,o,a.id,['view','edit','users','system']); assert.equal(labView(s,s.userById(a.id)).owner,false); assert.throws(()=>labConfig(s,s.userById(a.id),{monthCap:50}),/permission_denied/);
});
