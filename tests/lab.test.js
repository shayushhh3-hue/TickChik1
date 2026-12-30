// 23.12: the research lab (server/lab.js): the command's acceptance tests, on a stand-in for the model. No network, no screen.
// What a stand-in cannot show (what real researchers write, what a real inquiry costs) is not claimed here.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {adminSchema, auditList, auditVerify, setPerms} from '../server/admin/core.js';
import {AGENTS, agentDecide, agentsView} from '../server/agents.js';
import {SCHEDULE} from '../server/jobs.js';
import {CHARTER, ROLES, labOpen, labGo, labExpose, labExtend, labBuild, labClose, labSwitch, labConfig, labHyp, labRead, labWork, labView, labInquiry, reportName, approvalsView, labMonthCost} from '../server/lab.js';

process.env.JOBS='0';
const mk=({caps=true}={})=>{const s=new Store(':memory:'); adminSchema(s);
  const o=s.addUser({email:'o@x.co',password:'password1',role:'owner'}), a=s.addUser({email:'a@x.co',password:'password1',role:'admin'}), f=s.addUser({email:'dana@x.co',password:'password1',role:'friend'});
  const U={s,o:s.userById(o.id),a:s.userById(a.id),f:s.userById(f.id)}; if(caps)labConfig(s,U.o,{monthCap:40,inqCap:10}); return U};
const Q={q:'מה פירוש 80% הצלחה בניבוי חדשות, ואיך מודדים זאת?',background:'בדיקה פנימית.',sources:'נ1 | כיוון ב-5 ימים: 51 מכל 100 | research/newsscore\nנ2 | טווח התנועה: 90 מכל 100 | research/newsscore',test:true};
// a manager asks and the owner approves: the only way an inquiry gets to run
// 30.12: one question is one inquiry, so a test that needs another inquiry asks another question
const Qn=n=>({...Q,q:Q.q+' שאלה '+n});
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
  const {id:id2}=labOpen(s,o,Qn(2)); await go(s,id2); assert.throws(()=>labExpose(s,a,id2,'אין סבלנות'),/few/);
});

test('the flow and its history: every change of state is logged, a rewrite is a new version beside the old memo, nothing is updated or deleted',async()=>{
  const {s,o}=mk(), {ask}=stand(); const {id}=labOpen(s,o,Q); await go(s,id); await labWork(s,{ask});
  const V=labInquiry(s,id); assert.equal(V.inq.status,'wait'); assert.equal(V.inq.statusHe,'הדוח מחכה לאישור של אורי או שי'); assert.equal(V.inq.report,'דוח ״'+Q.q+'״');
  assert.deepEqual(log(s,'state').map(r=>r.detail.to).reverse(),['r1','r2','r3','synth','wait']); assert.match(log(s,'state').pop().detail.result,/אושרה ב"מחכים לאישור" בידי o@x\.co/); assert.equal(log(s,'approved')[0].actor,'o@x.co');
  assert.equal(V.memos.length,12); const d=V.memos.filter(m=>m.researcher==='decision'); assert.deepEqual(d.map(m=>[m.round,m.v,m.hypothesis]),[[1,1,'השערת-decision-1'],[3,2,'השערת-decision-3']]); assert.equal(d[1].why,'חידדתי');
  assert.equal(V.reviews.length,30); assert.equal(V.reviews.filter(x=>x.kind==='object').length,6);
  for(const t of ['lab_memos','lab_reviews','lab_runs']){assert.throws(()=>s.db.prepare(`delete from ${t}`).run(),/append-only/); assert.throws(()=>s.db.prepare(`update ${t} set inq=0`).run(),/append-only/)}
  // a claim leans on a source that was given, or is marked as having none
  assert.deepEqual(d[0].evidence.map(e=>e.src),['נ1',null]);
  // the registers and each researcher's own memory
  const L=labView(s,o); assert.equal(L.hyps.length,7); assert.equal(L.hyps.find(h=>h.by==='memo').check_by,'2027-03-01'); assert.equal(L.dropped.length,6);
  labHyp(s,o,L.hyps[0].id,{status:'dropped',note:'לא נמדד',back:'מדידה חדשה'}); assert.equal(labView(s,o).dropped.length,7);
  const st2=stand(); const {id:id2}=labOpen(s,o,Qn(2)); await go(s,id2); await labWork(s,{ask:st2.ask});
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

test('the cost: every call is a row, per researcher and round. 24.12: a ceiling that nobody set stops no inquiry and is never shown as $0.00; a sum set in so many words (the owner\'s, or typed for one inquiry) no call may pass',async()=>{
  const {s,o,a}=mk({caps:false}), {ask,seen}=stand();
  // no ceiling was set: the inquiry runs to its end, and what it really cost is kept
  const z=labOpen(s,a,Q); assert.equal(labView(s,o).inquiries[0].budget,0); assert.match(log(s,'opened')[0].detail.result,/בלי תקרת תקציב/);
  const g=labGo(s,a,z.id); assert.match(labInquiry(s,z.id).asks[0].why,/לא נקבעה תקרה לחקירה, העלות בפועל נרשמת/); await agentDecide(s,o,g.ask,true); await labWork(s,{ask});
  assert.equal(seen.length,20); const Z=labInquiry(s,z.id); assert.equal(Z.inq.status,'wait'); assert.equal(Z.inq.hold,null); assert.ok(Math.abs(Z.inq.cost-20*0.007)<1e-9,'the cost is written down all the same');
  let W=labView(s,o); assert.deepEqual(W.caps,{month:0,inq:0}); assert.equal(W.month.over,false); assert.equal(W.month.near,false); assert.ok(Math.abs(W.month.spent-Z.inq.cost)<1e-9);
  for(const r of auditList(s,{action:'agent.lab.',limit:500}))assert.doesNotMatch(JSON.stringify(r.detail),/תקרה[^·]*\$0\.00|תקציב \$0\.00/,'no "$0.00" ceiling in the log');
  assert.ok(Math.abs(labMonthCost(s,new Date().toISOString().slice(0,7))-Z.inq.cost)<1e-4); assert.equal(labMonthCost(s,'2020-01'),0);
  // a sum typed for one inquiry is a ceiling set in so many words: the call that could pass it does not leave
  const e=labOpen(s,a,{...Qn(2),budget:0.05}), st0=stand(); await go(s,e.id,a); await labWork(s,{ask:st0.ask}); assert.equal(st0.seen.length,0); assert.match(labInquiry(s,e.id).inq.hold,/נעצרה בתקרת התקציב של החקירה/);
  labView(s,o); assert.ok(s.db.prepare("select 1 from incidents where key=? and status='open'").get('agent:lab:over:'+e.id)); labClose(s,a,e.id,{outcome:'dropped',why:'נעצרה בתקרה שהוקלדה'});
  // the ceilings are the owner's alone; an inquiry that is dropped takes its report out of the queue
  assert.throws(()=>labConfig(s,a,{monthCap:50}),/permission_denied/); labConfig(s,o,{monthCap:40,inqCap:10});
  assert.equal(approvalsView(s,o).wait.length,1); labClose(s,a,z.id,{outcome:'dropped',why:'נסגרה אחרי הבדיקה'}); assert.equal(approvalsView(s,o).wait.length,0); assert.equal(approvalsView(s,o).approved.length,0);
  assert.equal(labOpen(s,a,{...Qn(3),budget:500}).id>0&&labView(s,o).inquiries[0].budget,10,'an inquiry cannot be given more than the owner\'s ceiling');
  const {id}=labOpen(s,o,Q); await go(s,id); await labWork(s,{ask});
  const V=labInquiry(s,id); assert.equal(V.runs.length,20); assert.ok(V.runs.every(r=>r.ok===1&&r.cost>0&&r.input===1000&&r.output===500));
  assert.equal(V.costBy.length,20); assert.ok(Math.abs(V.inq.cost-V.costBy.reduce((t,r)=>t+r.cost,0))<1e-9); assert.ok(Math.abs(V.inq.cost-20*0.007)<1e-9,'sonnet at the list price: 1,000 in and 500 out a call');
  assert.ok(Math.abs(labView(s,o).month.spent-2*V.inq.cost)<1e-9); assert.ok(Math.abs(agentsView(s,o).log.filter(r=>r.action==='agent.lab.run').reduce((t,r)=>t+r.detail.cost,0)-2*V.inq.cost)<1e-9,'the same cost in the signed log');
  // a ceiling under the dearest the next round can be: stopped before the call, with a ticket; the month's ceiling the same way
  const st=stand(); labConfig(s,o,{inqCap:0.5}); const t=labOpen(s,o,Qn(4)); await go(s,t.id); await labWork(s,{ask:st.ask});
  assert.equal(st.seen.length,0); assert.match(labInquiry(s,t.id).inq.hold,/נעצרה בתקרת התקציב של החקירה/); assert.equal(log(s,'stopped').length,2);
  assert.ok(s.db.prepare("select 1 from incidents where key=? and status='open'").get('agent:lab:over:'+t.id));
  labConfig(s,o,{inqCap:10,monthCap:0.3}); const m=labOpen(s,o,Qn(5)); await go(s,m.id); await labWork(s,{ask:st.ask});
  assert.equal(st.seen.length,0); assert.match(labInquiry(s,m.id).inq.hold,/תקרה החודשית/);
  // spent 0.28 of 0.33: near the month's ceiling
  labConfig(s,o,{monthCap:0.33}); assert.ok(s.db.prepare("select 1 from incidents where key='agent:lab:near:month' and status='open'").get());
  // back to no ceiling: 0 means that none is set, and the alert closes by itself
  labConfig(s,o,{monthCap:0,inqCap:0}); W=labView(s,o); assert.deepEqual(W.caps,{month:0,inq:0}); assert.equal(W.month.near,false); assert.ok(!s.db.prepare("select 1 from incidents where key='agent:lab:near:month' and status='open'").get());
});

test('24.12 the report: when an inquiry ends its report waits in "מחכים לאישור" as "דוח" and the question; a manager approves and it stands in "אושרו" under the very same name, with who approved and when; a rejected report does not get there; more rounds wait the same way',async()=>{
  const {s,o,a,f}=mk(), {ask}=stand(); const {id}=labOpen(s,o,Q); await go(s,id);
  // more rounds than the default wait for a manager (Ori, an admin, approves as one), not for a partner
  const x=labExtend(s,a,id,{rounds:4,why:'עוד סבב'}); assert.equal(labInquiry(s,id).inq.max_rounds,3); await assert.rejects(agentDecide(s,f,x.id,true),/permission_denied/);
  await agentDecide(s,a,x.id,true); assert.equal(labInquiry(s,id).inq.max_rounds,4);
  await labWork(s,{ask}); assert.deepEqual(log(s,'state').map(r=>r.detail.to).reverse(),['r1','r2','r3','r4','synth','wait']); assert.equal(labInquiry(s,id).memos.length,18);
  // the report left the lab by itself, once, under its name
  const NAME='דוח ״'+Q.q+'״'; assert.equal(reportName({q:Q.q}),NAME);
  let A=approvalsView(s,a); assert.equal(A.can,true); assert.equal(approvalsView(s,f).can,false);
  assert.equal(A.wait.length,1); const w=A.wait[0]; assert.equal(w.what,NAME); assert.equal(w.kind,'lab.report'); assert.equal(w.report.inq,id); assert.ok(w.report.memo.hypothesis,'the one-page memo is read in the tab');
  assert.equal(A.approved.length,0); assert.deepEqual(A.tabs,{wait:1,approved:2},'27.12: the two requests a manager already approved (the run, the extra round) stand in "אושרו" too'); assert.equal(log(s,'report').length,1); assert.match(log(s,'report')[0].detail.result,/מחכה ב"מחכים לאישור"/);
  assert.equal(labBuild(s,a,id).dup,true,'never twice'); labView(s,o); labInquiry(s,id); assert.equal(approvalsView(s,a).wait.length,1); assert.equal(labInquiry(s,id).asks[0].what,NAME);
  // the way around the approvals is shut, and logged
  assert.throws(()=>labClose(s,o,id,{outcome:'approved',why:'נראה לי טוב'}),/needs_approval/); assert.equal(log(s,'build-blocked').length,1); assert.equal(labInquiry(s,id).inq.status,'wait');
  await assert.rejects(agentDecide(s,f,w.id,true),/permission_denied/); assert.equal(labInquiry(s,id).inq.status,'wait');
  // rejected: closed, and not in "אושרו"
  await agentDecide(s,a,w.id,false); let V=labInquiry(s,id); assert.equal(V.inq.status,'closed'); assert.equal(V.inq.outcome,'rejected'); assert.equal(V.inq.decision.by,'a@x.co');
  A=approvalsView(s,a); assert.equal(A.wait.length,0); assert.equal(A.approved.length,0,'a rejected report does not move');
  // approved by Ori as a manager: the same name, his name and the time; the approval builds nothing and orders nothing
  s.db.prepare("update users set name='אורי' where id=?").run(a.id); const ori=s.userById(a.id);
  const b=labOpen(s,o,Q); await go(s,b.id); await labWork(s,{ask}); const q2=approvalsView(s,ori).wait[0]; assert.equal(q2.what,NAME);
  const r=await agentDecide(s,ori,q2.id,true); assert.equal(r.status,'done'); assert.match(r.result,/אישור הדוח אינו פקודה/);
  V=labInquiry(s,b.id); assert.equal(V.inq.status,'closed'); assert.equal(V.inq.outcome,'approved'); assert.equal(V.inq.decision.name,'אורי'); assert.equal(V.inq.decision.by,'a@x.co'); assert.ok(V.inq.decision.at); assert.equal(V.asks[0].by,'a@x.co');
  A=approvalsView(s,o); assert.equal(A.wait.length,0); assert.equal(A.approved.length,1); const ok=A.approved[0];
  assert.equal(ok.name,q2.what,'exactly the name it waited under'); assert.equal(ok.name,NAME); assert.equal(ok.approver,'אורי'); assert.equal(ok.at,V.inq.decision.at); assert.equal(ok.inq,b.id); assert.ok(ok.memo.hypothesis);
  assert.ok(log(s,'approved').some(x=>x.actor==='a@x.co'),'who approved is in the signed log');
  // a manager rejects from the inquiry's own screen too (a partner does not); what it had in the queue leaves with the reason
  const c=labOpen(s,o,Qn(3)); await go(s,c.id); await labWork(s,{ask}); assert.throws(()=>labClose(s,f,c.id,{outcome:'rejected',why:'לא מעניין'}),/permission_denied/);
  labClose(s,a,c.id,{outcome:'rejected',why:'לא מעניין אותנו'}); A=approvalsView(s,o); assert.equal(A.wait.length,0); assert.equal(A.approved.length,1);
  assert.equal(labInquiry(s,c.id).asks[0].status,'rejected');
  // a report that was asked for under the old wording (before 24.12) shows under the report's name and is decided the same way
  const d=labOpen(s,o,Qn(4)); await go(s,d.id); await labWork(s,{ask}); const old=approvalsView(s,o).wait[0];
  s.db.prepare("update agent_asks set kind='lab.build', what='להפוך את מזכר ההחלטה לפקודת בנייה' where id=?").run(old.id);
  A=approvalsView(s,o); assert.equal(A.wait.length,1); assert.equal(A.wait[0].what,reportName(Qn(4))); assert.ok(A.wait[0].report);
  await agentDecide(s,o,old.id,true); A=approvalsView(s,o); assert.equal(A.approved.length,2); assert.equal(A.approved[0].name,reportName(Qn(4))); assert.equal(A.approved[0].approver,'o@x.co');
  // an inquiry that ended before 24.12 and has no request in the queue gets its report there the next time the lab is looked at
  const g=labOpen(s,o,Qn(5)); await go(s,g.id); await labWork(s,{ask}); s.db.prepare("delete from agent_asks where agent='lab' and kind='lab.report' and status='pending'").run();
  assert.equal(s.db.prepare("select count(*) n from agent_asks where status='pending'").get().n,0); assert.equal(approvalsView(s,o).wait.length,1);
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

test('a run goes through the approvals: a press only asks, a manager approves (24.12: Ori as an admin too, a partner never), one approval is one run',async()=>{
  const {s,o,a,f}=mk(), {ask,seen}=stand(); const {id}=labOpen(s,o,Q);
  const q=labGo(s,a,id); assert.ok(q.ask); assert.equal(labGo(s,o,id).dup,true,'one open request per inquiry'); assert.equal(labInquiry(s,id).inq.status,'open');
  const A=labInquiry(s,id).asks[0]; assert.equal(A.kind,'lab.run'); assert.match(A.what,/להתחיל את חקירה/); assert.match(A.why,/התקרה לחקירה \$10\.00/);
  await labWork(s,{ask}); assert.equal(seen.length,0,'asked for, not approved: nothing runs');
  await assert.rejects(agentDecide(s,f,q.ask,true),/permission_denied/); await agentDecide(s,a,q.ask,false);
  await labWork(s,{ask}); assert.equal(seen.length,0,'refused: nothing runs'); assert.equal(labInquiry(s,id).inq.status,'open');
  // approved: the job is started once, and works this inquiry only
  const other=labOpen(s,o,Qn(2)), jobs=[]; const r=await agentDecide(s,o,labGo(s,a,id).ask,true,{runJob:(n,by)=>jobs.push(n)});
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
  labClose(s,c,labOpen(s,o,Qn(2)).id,{outcome:'rejected',why:'לא מעניין'});
  setPerms(s,o,a.id,['view','edit','users','system']); assert.equal(labView(s,s.userById(a.id)).owner,false); assert.throws(()=>labConfig(s,s.userById(a.id),{monthCap:50}),/permission_denied/);
});
test('27.12 a stop that the cancelled ceiling gate left behind: with no ceiling set the inquiry is no longer held and its ticket closes with the reason and the time; a ceiling that was set still holds',()=>{
  const old='נעצרה בתקרת התקציב של החקירה: נרשמו $0.00, השלב הבא עלול לעלות עד $0.98, והתקרה $0.00', iso=new Date().toISOString();
  const stuck=({s,o})=>{const {id}=labOpen(s,o,Q), k='agent:lab:over:'+id; s.db.prepare("update lab_inq set status='r1', hold=? where id=?").run(old,id);
    s.db.prepare("insert into incidents(key,kind,name,sev,opened_at,status,note,auto,updated_at) values(?,'agent','חקירה נעצרה בתקרת התקציב','bad',?,'open',?,1,?)").run(k,iso,old,iso);
    approvalsView(s,o); return {inq:labInquiry(s,id), t:s.db.prepare('select * from incidents where key=?').get(k)}};
  const A=stuck(mk({caps:false}));
  assert.equal(A.inq.inq.hold,null); assert.equal(A.t.status,'closed'); assert.ok(A.t.closed_at); assert.match(A.t.resolution,/שער התקציב בוטל/);
  assert.ok(A.inq.log.some(r=>/העצירה בתקרת התקציב הוסרה/.test(r.detail.result)),'the release is a row of the inquiry\'s own log');
  const B=stuck(mk()); assert.equal(B.inq.inq.hold,old); assert.equal(B.t.status,'open');
});
// 30.12 (Ori's command 3): what the live lab looked like on 29.12: doubles of one question, three runs of six calls that were all refused with 401
test('30.12 the lab as it was found: the doubles are one inquiry, a second one is not opened, the stop says why, a refused call is not billed, a call with no count is unknown, an inquiry stands once in "אושרו"',async()=>{
  const {s,o,a}=mk({caps:false}), no=stand(Object.fromEntries(ROLES.map(r=>[r.id,async()=>{throw new Error('המודל ענה HTTP 401')}])));
  labView(s,o); const raw=q=>Number(s.db.prepare("insert into lab_inq(at,by,q,background,sources,test,max_rounds,budget) values(?,'o@x.co',?,'רקע','[]',0,3,0)").run(new Date().toISOString(),q).lastInsertRowid);
  const x=raw('מה עושה משקיע שלא מתערב?'), y=raw('מה עושה  משקיע שלא מתערב'), z=raw('שאלה אחרת לגמרי');
  // both doubles ran and were refused before the change; the screens are not read until both have
  for(const id of [x,y]){await go(s,id); await labWork(s,{ask:no.ask})} await go(s,y); await labWork(s,{ask:no.ask}); assert.equal(no.seen.length,18);
  const L=labView(s,o), K=L.inquiries.find(i=>i.id===x); assert.deepEqual(L.inquiries.map(i=>i.id),[z,x]); assert.equal(K.merged,String(y));
  assert.deepEqual([K.calls,K.failed,K.cost,K.unknown,K.memos],[18,18,0,0,0]); assert.equal(K.state.k,'stuck'); assert.match(K.state.why,/הוגשו 0 מתוך 6.*דחה את מפתח ה-AI.*HTTP 401/);
  assert.equal(L.inquiries[0].state.k,'open'); assert.deepEqual([L.researchers[0].calls,L.researchers[0].failed,L.total.failed],[3,3,18]);
  const V=labInquiry(s,y); assert.equal(V.inq.status,'closed'); assert.equal(V.inq.outcome,'merged'); assert.equal(V.inq.merged,x); assert.equal(labInquiry(s,x).runs.length,18); assert.equal(labInquiry(s,x).who.length,6); assert.equal(log(s,'merged').length,1);
  // "אושרו": three yeses to run are one row, and the number on the tab is the number of rows
  let A=approvalsView(s,o); assert.equal(A.done.length,1); assert.equal(A.done[0].runs.length,3); assert.equal(A.tabs.approved,1); assert.equal(A.approved.length,0,'no report was made up');
  // the same question again: the open one is given back, with nothing written
  assert.deepEqual(labOpen(s,a,{q:'מה עושה משקיע, שלא מתערב??'}),{id:x,dup:true}); assert.equal(s.db.prepare('select count(*) n from lab_inq').get().n,3);
  // the key works again: the same inquiry goes on to its report, with what was really paid; while it runs the screen says so
  let mid=null; const ok=stand({decision1:async()=>{mid=labView(s,o).inquiries.find(i=>i.id===x).state.k; return null}}); await go(s,x); await labWork(s,{ask:ok.ask}); assert.equal(mid,'run');
  const D=labInquiry(s,x); assert.equal(D.inq.status,'wait'); assert.equal(D.inq.calls,38); assert.ok(Math.abs(D.inq.cost-20*0.007)<1e-9); assert.deepEqual(labOpen(s,a,{q:'מה עושה משקיע שלא מתערב?'}).dup,true);
  // approved: no command is born; asked again it is still the same inquiry
  await agentDecide(s,a,approvalsView(s,o).wait[0].id,true); assert.equal(labOpen(s,a,{q:'מה עושה משקיע שלא מתערב?'}).dup,true); assert.equal(s.db.prepare("select count(*) n from sqlite_master where name='mc_items'").get().n?s.db.prepare('select count(*) n from mc_items').get().n:0,0);
  // rejected with a reason: the reason stays on the inquiry, and the question may be asked again
  await go(s,z); await labWork(s,{ask:stand().ask}); await agentDecide(s,a,approvalsView(s,o).wait[0].id,false,{reason:'חסרים מקורות'}); const R=labInquiry(s,z).inq; assert.equal(R.outcome,'rejected'); assert.equal(R.decision.why,'חסרים מקורות'); assert.ok(!labOpen(s,o,{q:'שאלה אחרת לגמרי'}).dup);
  A=approvalsView(s,o); assert.deepEqual(A.done.map(q=>[q.src,q.runs.length]),[['חקירה #'+z,1],['חקירה #'+x,4]],'a row for each inquiry, never one for all'); assert.equal(A.tabs.approved,A.done.length+A.approved.length);
  // a call that ended with no answer at all may have been billed: unknown, not nil
  const u=labOpen(s,o,Qn(9)); await go(s,u.id); await labWork(s,{ask:async()=>{throw new Error('הקריאה למודל לא הגיעה')}}); assert.equal(labInquiry(s,u.id).inq.unknown,6);
});
test('30.12 two inquiries approved one after the other: the second is not left behind while the first runs',async()=>{
  const {s,o}=mk(), p=labOpen(s,o,Q), q=labOpen(s,o,Qn(2)); await go(s,p.id); let n=0;
  const {ask}=stand({decision1:async()=>{if(!n++){await go(s,q.id); assert.equal(labView(s,o).inquiries[0].state.k,'queue'); assert.equal((await labWork(s,{ask})).state,'כבר רץ')} return null}});
  await labWork(s,{ask}); assert.equal(labInquiry(s,p.id).inq.status,'wait'); assert.equal(labInquiry(s,q.id).inq.status,'wait');
});
// seen on the live lab, 30.12: the double that ran and was refused was folded into the older one, which then said "never ran"
test('30.12 an inquiry whose folded double ran and failed is stuck with the reason, not "never ran"',async()=>{
  const {s,o}=mk({caps:false}), no=stand(Object.fromEntries(ROLES.map(r=>[r.id,async()=>{throw new Error('המודל ענה HTTP 401')}])));
  labView(s,o); const raw=()=>Number(s.db.prepare("insert into lab_inq(at,by,q,background,sources,test,max_rounds,budget) values(?,'o@x.co','אותה שאלה','','[]',0,3,0)").run(new Date().toISOString()).lastInsertRowid);
  const x=raw(), y=raw(); await go(s,y); await labWork(s,{ask:no.ask}); const K=labView(s,o).inquiries.find(i=>i.id===x);
  assert.equal(K.merged,String(y)); assert.equal(K.state.k,'stuck'); assert.match(K.state.why,/HTTP 401/);
});
