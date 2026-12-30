// 23.12: the agents' layer (server/agents.js): the register, the switches, the log, the approvals, the tickets, and what each
// of the three core agents finds. No network, no screen.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {adminSchema, auditList, auditVerify} from '../server/admin/core.js';
import {tell,AGENTS, agentOn, agentSwitch, agentRun, agentAsk, agentDecide, agentLevel, thresholdAsk, gate, dataFindings, agentsView, todayView, manager, LEVEL_HE, ACTIONS, TH} from '../server/agents.js';
import {PRESS_DOC} from '../server/pressure.js';
import {kpiView} from '../server/admin/kpi.js';
import {bizSchema} from '../server/admin/biz.js';
import {SCHEDULE} from '../server/jobs.js';
import {runsSetup} from '../server/admin/runs.js';

process.env.JOBS='0'; process.env.RESEND_API_KEY=''; process.env.MAIL_USER=''; process.env.MAIL_PASS='';
const mk=()=>{const s=new Store(':memory:'); adminSchema(s);
  const o=s.addUser({email:'o@x.co',password:'password1',role:'owner'}), a=s.addUser({email:'a@x.co',password:'password1',role:'admin'}), f=s.addUser({email:'dana@x.co',password:'password1',role:'friend'});
  return {s,o:s.userById(o.id),a:s.userById(a.id),f:s.userById(f.id)}};
const rows=s=>auditList(s,{action:'agent.',limit:500});
const go=(s,id,o={})=>agentRun(s,id,{...o,approved:true});   // the checks of what a run does; the wait for approval has its own test below
const open=s=>s.db.prepare("select * from incidents where kind='agent' and status in ('open','ack')").all();

test('the register: ten agents, three with code and a scheduled job, seven off that cannot be switched on',()=>{
  const {s,o}=mk();
  assert.equal(AGENTS.length,10); assert.deepEqual(AGENTS.filter(a=>a.run).map(a=>a.id),['admin','news','qa']);
  for(const a of AGENTS.filter(a=>a.run))assert.ok(SCHEDULE.some(j=>j.name===a.job),a.job+' is scheduled');
  const V=agentsView(s,o); assert.equal(V.agents.filter(a=>a.on).length,3); assert.equal(V.agents.filter(a=>!a.on).length,7);
  // 24.12: no ceiling that nobody set (so no "$0.00" budget on the screen); the cost that was really paid is kept
  for(const a of V.agents){assert.equal(a.cost,0); assert.equal(a.budget,null)}
  assert.throws(()=>agentSwitch(s,o,'social',true),/no_code/); assert.equal(agentOn(s,'social'),false);
});

test('the switches: an agent that is off, or all of them, does not run and writes nothing',async()=>{
  const {s,o}=mk(); await go(s,'admin'); const n=rows(s).length; assert.ok(n>0,'a run leaves a row in the log');
  agentSwitch(s,o,'admin',false); const before=rows(s).length;
  assert.deepEqual(await go(s,'admin'),{state:'כבוי, לא רץ'}); assert.equal(rows(s).length,before,'nothing written while off');
  assert.equal(agentsView(s,o).agents.find(a=>a.id==='admin').runs,1);
  agentSwitch(s,o,'admin',true); agentSwitch(s,o,'all',false);
  for(const id of ['admin','news','qa'])assert.deepEqual(await go(s,id),{state:'כבוי, לא רץ'});
  assert.equal(agentsView(s,o).agents.filter(a=>a.on).length,0);
  agentSwitch(s,o,'all',true); assert.equal(agentOn(s,'news'),true);
});

test('the approvals: an outside action waits, is not performed before a yes, and never after a no',async()=>{
  const {s,o,a,f}=mk(), sent=[], send=async m=>{sent.push(m); return {ok:true,reason:'sent'}};
  const q1=agentAsk(s,'admin',{kind:'mail.owner',what:'מייל לדוגמה',why:'בדיקה',src:'בדיקה 1',payload:{subject:'א',text:'נמצאו שני ממצאים.'},text:'נמצאו שני ממצאים.'});
  assert.ok(q1.id); assert.equal(sent.length,0,'asking sends nothing');
  assert.equal(agentAsk(s,'admin',{kind:'mail.owner',what:'מייל לדוגמה',src:'בדיקה 1',payload:{}}).dup,true,'the same request is not queued twice');
  await assert.rejects(agentDecide(s,f,q1.id,true,{send}),/permission_denied/); assert.equal(sent.length,0);
  const no=await agentDecide(s,a,q1.id,false,{send}); assert.equal(no.status,'rejected'); assert.equal(sent.length,0,'rejected: not performed');
  await assert.rejects(agentDecide(s,o,q1.id,true,{send}),/decided/); assert.equal(sent.length,0);
  const q2=agentAsk(s,'admin',{kind:'mail.owner',what:'מייל שני',src:'בדיקה 2',payload:{subject:'ב',text:'שלום'}});
  agentSwitch(s,o,'all',false); await assert.rejects(agentDecide(s,o,q2.id,true,{send}),/off/); assert.equal(sent.length,0,'nothing is performed while the agents are off'); agentSwitch(s,o,'all',true);
  const yes=await agentDecide(s,a,q2.id,true,{send}); assert.equal(yes.status,'done'); assert.equal(sent.length,1); assert.equal(sent[0].subject,'ב');
  // the QA agent may ask for nothing; an agent may not ask for a kind that is not its own
  assert.throws(()=>agentAsk(s,'qa',{kind:'mail.owner',what:'x',payload:{}}),/not_allowed/); assert.throws(()=>agentAsk(s,'news',{kind:'mail.owner',what:'x',payload:{}}),/not_allowed/);
});

test('a threshold of the news agent changes only after a manager approved it (24.12: Ori approves as a manager, not only the owner)',async()=>{
  const {s,o,a,f}=mk(); assert.throws(()=>thresholdAsk(s,a,{key:'nope',value:3}),/bad_value/);
  const q=thresholdAsk(s,a,{key:'minHit',value:50,why:'בדיקה'}); assert.equal(agentsView(s,o).th.minHit,TH.minHit,'unchanged while it waits');
  await assert.rejects(agentDecide(s,f,q.id,true),/permission_denied/,'a partner is not a manager'); assert.equal(agentsView(s,o).th.minHit,TH.minHit);
  assert.equal(manager(o),true); assert.equal(manager(a),true); assert.equal(manager(f),false);
  const r=await agentDecide(s,a,q.id,true); assert.equal(r.status,'done'); assert.equal(agentsView(s,o).th.minHit,50);
  const row=agentsView(s,o).asks.find(x=>x.id===q.id); assert.equal(row.by,'a@x.co','who approved is kept'); assert.ok(row.decided_at,'and when');
});

test('the gate: advice, a promised return and a person\'s details are stopped before the queue, with the reason in the log',()=>{
  const {s}=mk();
  assert.equal(gate(s,'נבדקו 20 מקורות, אחד בתקלה.').ok,true);
  assert.match(gate(s,'כדאי לקנות את המניה עכשיו.').why.join(),/המלצת השקעה/);
  assert.match(gate(s,'תשואה מובטחת של 8% בשנה.').why.join(),/הבטחת תשואה/);
  assert.match(gate(s,'המשתמש dana@x.co העלה דוח.').why.join(),/מידע פרטי/);
  const r=agentAsk(s,'admin',{kind:'mail.owner',what:'מייל',src:'בדיקה',payload:{subject:'x',text:'y'},text:'מומלץ למכור היום, רווח מובטח.'});
  assert.ok(r.blocked); assert.equal(s.db.prepare('select count(*) n from agent_asks').get().n,0);
  assert.match(rows(s)[0].detail.result,/נחסם בשער הציות/);
});

test('the manager: an agent that did not run in its time opens a ticket, and the ticket closes once it ran',async()=>{
  const {s}=mk(), t0=new Date('2026-12-20T08:00:00Z');
  await go(s,'news',{now:t0}); await go(s,'qa',{now:t0}); await go(s,'admin',{now:new Date(t0.getTime()+36e5)});
  assert.equal(open(s).filter(i=>i.key.startsWith('agent:admin:late')).length,0);
  const t1=new Date(t0.getTime()+3*864e5); await go(s,'qa',{now:t1}); await go(s,'admin',{now:t1});
  const late=open(s).filter(i=>i.key.startsWith('agent:admin:late')); assert.deepEqual(late.map(i=>i.key),['agent:admin:late:news']); assert.equal(late[0].sev,'bad'); assert.ok(late[0].src&&late[0].link);
  await go(s,'news',{now:t1}); await go(s,'admin',{now:new Date(t1.getTime()+6e4)});
  assert.equal(open(s).filter(i=>i.key.startsWith('agent:admin:late')).length,0,'closed after the next check');
  assert.equal(s.db.prepare("select resolution from incidents where key='agent:admin:late:news'").get().resolution,'נבדק שוב ולא נמצא');
  assert.ok(rows(s).some(r=>r.action==='agent.admin.ticket')&&rows(s).some(r=>r.action==='agent.admin.ticket-closed'));
});

test('the news agent: a measure that stopped and a direction under the threshold open tickets; switched off by the owner is no fault',async()=>{
  const {s}=mk(), now=new Date('2026-12-20T08:00:00Z'), iso=h=>new Date(now-h*36e5).toISOString();
  s.setDoc('research/news',{items:[{title:'A rises',pub:'Reuters',link:'https://r/1'},{title:'A rises',pub:'Reuters',link:'https://r/2'},{title:'B',link:'https://x/3'}]});
  s.setDoc('research/newsscore',{at:iso(60),calls:300,h:{1:{n:300,hit:51},5:{n:280,hit:44,hitRel:41},20:{n:100,hit:50}},spoke:{share:0},
    know:{size:{earn:{n:900,cover:91}},train:{at:iso(60),hist:{rows:1000,h:{1:{all:{hit:52},shown:{hit:60,lo:56,n:800,cover:3},bar:52,pass:true,cal:[{said:57,was:55,n:40}]}}}}}});
  await go(s,'news',{now}); let K=open(s).map(i=>i.key).sort();
  assert.deepEqual(K,['agent:news:acc','agent:news:stopped']);
  const v=agentsView(s,null).agents.find(a=>a.id==='news').kpi; assert.equal(v.dups,1); assert.equal(v.noPub,1); assert.equal(v.live[5].hit,41); assert.equal(v.train.hist[1].calGap,2);
  // the reading was switched off by the owner: the measure standing still is not a ticket
  s.setMeta('newsxStatus',JSON.stringify({at:iso(1),ai:false})); await go(s,'news',{now});
  assert.deepEqual(open(s).map(i=>i.key),['agent:news:acc']);
  // the trained model that passed no longer passes
  const d=s.getDoc('research/newsscore').data; d.know.train.hist.h[1].pass=false; d.h[5].hitRel=52; s.setDoc('research/newsscore',d); await go(s,'news',{now});
  assert.deepEqual(open(s).map(i=>i.key),['agent:news:pass:hist:1']);
});

test('the portfolio\'s data: a dividend written twice, one that stopped coming, a fee out of size; a partner\'s findings as counts only',async()=>{
  const docs={'portfolio/main':{positions:[{sym:'KO',acct:'exc',qty:5}]},'quotes/latest':{prices:{KO:70}},
    'history/main':{accounts:[{acct:'exc',through:'2026-11-30',trades:[
      {date:'2025-09-15',sym:'KO',div:true,total:2.3},{date:'2025-12-15',sym:'KO',div:true,total:2.4},{date:'2026-03-15',sym:'KO',div:true,total:2.4},{date:'2026-03-15',sym:'KO',div:true,total:2.4},
      {date:'2026-02-01',sym:'KO',qty:1,px:60,fee:7},{date:'2026-02-02',sym:'KO',qty:10,px:60,fee:7}]}]}};
  const F=dataFindings(docs,{now:new Date('2026-12-20T08:00:00Z')});
  assert.deepEqual(F.map(f=>f.k).sort(),['divDup','divMiss','fee']);
  // a minimum fee on every small monthly buy is the account's usual, not a finding; one far above it is
  const small=n=>Array.from({length:n},(_,i)=>({date:'2026-0'+(i+1)+'-05',sym:'VOO',qty:1,px:200,fee:6}));
  assert.deepEqual(dataFindings({'history/main':{accounts:[{acct:'exc',through:'2026-07-01',trades:small(6)}]}}),[]);
  assert.deepEqual(dataFindings({'history/main':{accounts:[{acct:'exc',through:'2026-07-01',trades:[...small(6),{date:'2026-06-20',sym:'VOO',qty:1,px:200,fee:40}]}]}}).map(f=>f.k),['fee']); for(const f of F)assert.match(f.ref,/^history › exc › KO \d{4}-\d\d-\d\d$/);
  const {s,o,a,f}=mk(); for(const [p,d] of Object.entries(docs))s.setDoc(p,d);
  s.setDoc(`data/users/${f.id}/history`,docs['history/main']); s.setDoc(`data/users/${f.id}/portfolio`,docs['portfolio/main']);
  let walked=0; await go(s,'qa',{now:new Date('2026-12-20T08:00:00Z'),walk:async()=>{walked++; return {n:40,links:12,F:[{k:'wide',sev:'warn',at:['התיק שלי (נייד, יום)'],t:'המסך רחב מהטלפון וגולש הצידה'}]}}});
  assert.equal(walked,1); const T=open(s); assert.deepEqual(T.map(i=>i.key).sort(),['agent:qa:acc:wide','agent:qa:data:divDup','agent:qa:data:divMiss','agent:qa:data:fee']);
  const dup=T.find(i=>i.key.endsWith('divDup')); assert.match(dup.note,/1 בתיק של בעל האתר, 1 בתיקי שותפים/); assert.doesNotMatch(dup.note,/KO/,'the ticket names no security');
  assert.equal(agentsView(s,o).agents.find(x=>x.id==='qa').detail.length,3); assert.equal(agentsView(s,a).agents.find(x=>x.id==='qa').detail,undefined,'the details are the owner\'s alone');
  // the next round finds the screen fixed: its ticket closes, the data ones stay
  await go(s,'qa',{now:new Date('2026-12-21T08:00:00Z'),walk:async()=>({n:40,links:12,F:[]})});
  assert.deepEqual(open(s).map(i=>i.key).sort(),['agent:qa:data:divDup','agent:qa:data:divMiss','agent:qa:data:fee']);
});

test('the log is the audit log: every row has its source, cost and result, the chain holds, and a row cannot be changed or removed',async()=>{
  const {s,o}=mk(); await go(s,'admin'); await go(s,'news'); agentSwitch(s,o,'qa',false);
  const L=rows(s); assert.ok(L.length>=3); for(const r of L){assert.equal(typeof r.detail.src,'string'); assert.equal(r.detail.cost,0); assert.ok(r.detail.result)}
  assert.equal(auditVerify(s).ok,true);
  assert.throws(()=>s.db.prepare('delete from audit').run(),/append-only/); assert.throws(()=>s.db.prepare("update audit set action='x'").run(),/append-only/);
});

test('23.12 a run waits for a manager: the scheduled run only asks and tells the managers once; refused or unanswered it does not run; approved it runs once and the next time asks again',async()=>{
  const {s,o,a,f}=mk(), told=[], runs=()=>agentsView(s,o).agents.find(x=>x.id==='news').runs, waiting=()=>agentsView(s,o).asks.filter(x=>x.kind==='run'&&x.status==='pending');
  runsSetup({push:async(st,uid,m)=>{told.push(m)},users:()=>[o,a,f],canSystem:u=>u.role!=='friend'});
  // 24.12: this is the level "מחכה לאישור", which a manager sets for an agent; the default of the three core agents is "מבצע לבד"
  agentLevel(s,o,'news','approve'); agentLevel(s,o,'qa','approve');
  try{
    assert.deepEqual(await agentRun(s,'news'),{state:'מחכה לאישור, לא רץ'}); assert.equal(runs(),0);
    const q=waiting()[0]; assert.ok(q&&q.src,'what it reads is in the request'); assert.match(q.why,/עלות: \$0/); assert.match(q.what,/חדשות ומודל/);
    assert.equal(told.length,0,'27.12 (Ori\'s command): the phone rings only for an approval that cannot be undone and for a live incident; a run waits in the queue');
    await agentRun(s,'news'); assert.equal(waiting().length,1,'no second request while one waits'); tell(s,'run',{title:'x',body:'y',url:'/admin#wait'}); assert.equal(told.length,0); tell(s,'mail.owner',{title:'x',body:'y',url:'/admin#wait'}); assert.equal(told.length,2,'what cannot be undone rings both managers, not the partner'); assert.equal(told[0].url,'/admin#wait');
    await agentDecide(s,a,q.id,false); assert.equal(runs(),0,'refused: not run');
    await agentRun(s,'news'); const q2=waiting()[0]; assert.notEqual(q2.id,q.id); await assert.rejects(agentDecide(s,f,q2.id,true),/permission_denied/);
    assert.equal((await agentDecide(s,a,q2.id,true)).status,'done'); assert.equal(runs(),1,'approved by a manager: run once');
    assert.deepEqual(await agentRun(s,'news'),{state:'מחכה לאישור, לא רץ'}); assert.equal(runs(),1,'the next time asks again');
    // with the scheduler: the approval is one pass, and the job that the scheduler starts takes it
    const ran=[]; await agentDecide(s,o,waiting()[0].id,true,{runJob:n=>{ran.push(n); return true}}); assert.deepEqual(ran,['agent-news']); assert.equal(runs(),1);
    await agentRun(s,'news'); assert.equal(runs(),2); await agentRun(s,'news'); assert.equal(runs(),2); assert.equal(waiting().length,1);
    // a switched-off agent asks for nothing
    agentSwitch(s,o,'qa',false); await agentRun(s,'qa'); assert.equal(agentsView(s,o).asks.filter(x=>x.agent==='qa').length,0);
  }finally{runsSetup({})}
});

// ---- 24.12 (Ori's command, the layer of operation) ----
test('24.12 the levels of autonomy: the three core agents run their round alone, a deferred agent only proposes, a manager may make an agent wait; a request that is no longer needed leaves the queue with its reason',async()=>{
  const {s,o,a}=mk(), V=()=>agentsView(s,o), row=id=>V().agents.find(x=>x.id===id), runAsks=()=>V().asks.filter(x=>x.kind==='run');
  assert.deepEqual(Object.keys(LEVEL_HE),['auto','propose','approve']); for(const k of Object.keys(LEVEL_HE))assert.ok(ACTIONS[k].length>=5,k);
  assert.ok(ACTIONS.approve.some(x=>/דוח של מעבדת המחקר/.test(x))); assert.ok(ACTIONS.auto.some(x=>/ביקורת יומית/.test(x))); assert.ok(ACTIONS.propose.some(x=>/מחיר/.test(x)));
  for(const id of ['admin','news','qa']){assert.equal(row(id).level,'auto'); assert.equal(row(id).canLevel,true)}
  assert.equal(row('support').level,'approve'); assert.equal(row('social').level,'propose'); assert.equal(row('social').canLevel,false);
  assert.equal(V().above[0].id,'lab','the lab stands above the agents'); assert.equal(V().above[0].level,'approve');
  // alone: the scheduled round runs with no request, and its cost and last action are kept
  assert.notDeepEqual(await agentRun(s,'news'),{state:'מחכה לאישור, לא רץ'}); assert.equal(row('news').runs,1); assert.equal(runAsks().length,0);
  assert.equal(row('news').lastCost.cost,0); assert.ok(row('news').lastAct.at);
  // a manager (the admin too) makes it wait; then back to alone, and the request that waited leaves the queue, not run and not lost
  agentLevel(s,a,'news','approve'); assert.equal(row('news').level,'approve');
  assert.deepEqual(await agentRun(s,'news'),{state:'מחכה לאישור, לא רץ'}); assert.equal(row('news').runs,1); assert.equal(runAsks().filter(x=>x.status==='pending').length,1);
  agentLevel(s,a,'news','auto'); await agentRun(s,'news'); assert.equal(row('news').runs,2);
  const q=runAsks()[0]; assert.equal(q.status,'lapsed'); assert.match(q.result,/לא נדרש עוד/);
  assert.throws(()=>agentLevel(s,o,'social','auto'),/no_code/); assert.throws(()=>agentLevel(s,o,'news','propose'),/bad_value/); assert.throws(()=>agentLevel(s,o,'nope','auto'),/not_found/);
  assert.ok(rows(s).some(r=>r.action==='agent.level'&&/מחכה לאישור/.test(r.detail.result)),'a change of level is in the log');
  // the switch stops new actions and keeps the history
  agentSwitch(s,o,'all',false); const n=rows(s).length; assert.deepEqual(await agentRun(s,'news'),{state:'כבוי, לא רץ'}); assert.equal(row('news').runs,2); assert.ok(rows(s).length>=n);
});

test('24.12 the daily round: what is broken, blocked, missing or wrong and what needs a person; every finding with its source, time and link, and "not verified" where the source had nothing to check against',async()=>{
  const {s,o}=mk(), t1=new Date('2026-12-24T06:20:00Z'), t2=new Date('2026-12-25T06:20:00Z');
  await go(s,'admin',{now:t1}); let T=todayView(s,o,{now:t1}), D=T.day;
  assert.ok(D&&D.at===t1.toISOString()); assert.deepEqual(D.checks.map(c=>c.k),['mail','push','risk','pf','news']);
  for(const c of D.checks){assert.ok(c.src&&c.link&&c.at&&c.note,c.k); assert.equal(c.verified,c.state!=='unknown')}
  // an empty system: nothing to check the figures against, and that is said, not passed over
  for(const k of ['push','risk','pf','news']){const c=D.checks.find(x=>x.k===k); assert.equal(c.state,'unknown'); assert.equal(c.verified,false); assert.match(c.note,/אין מול מה לבדוק/)}
  assert.ok(D.data.filter(x=>x.verified===false).length>=4); for(const L of [D.broken,D.blocked,D.data,D.human])for(const x of L)assert.ok(x.t&&x.src&&x.link&&x.at);
  assert.equal(T.tickets.length,0,'a ticket only for what needs a person'); assert.equal(T.late,false);
  // real data, one figure wrong: the level kept for B does not follow from its own signals
  s.setDoc(PRESS_DOC,{at:t2.toISOString(),syms:{A:{signals:[{w:2.5},{w:2}],score:4.5,level:2},B:{signals:[{w:1}],score:5,level:2}}},{silent:true});
  s.setDoc('quotes/latest',{updatedAt:t2.toISOString(),usdIls:3.6},{silent:true});
  s.setDoc('research/news',{items:[{title:'א',pub:'Reuters',link:'https://x.co/1',at:t2.toISOString()},{title:'ב',pub:'',link:'https://x.co/2',at:t2.toISOString()}]},{silent:true});
  await go(s,'admin',{now:t2}); T=todayView(s,o,{now:t2}); D=T.day; const ck=k=>D.checks.find(x=>x.k===k);
  assert.equal(ck('risk').state,'bad'); assert.match(ck('risk').note,/1 מתוך 2/); assert.equal(ck('risk').verified,true);
  assert.equal(ck('pf').verified,true); assert.notEqual(ck('pf').state,'unknown'); assert.equal(ck('news').state,'warn'); assert.match(ck('news').note,/1 בלי מקור או בלי שם המפרסם/);
  const tk=T.tickets.find(t=>t.key==='agent:admin:check:risk'); assert.ok(tk,'wrong data needs a person: a ticket'); assert.equal(tk.verified,1); assert.equal(tk.checked_at,t2.toISOString()); assert.ok(tk.src&&tk.link);
  assert.ok(D.human.some(x=>/נתוני הסיכון/.test(x.t)));
  // fixed at the source: the ticket closes by itself, with the reason and the time
  const t3=new Date('2026-12-26T06:20:00Z'); s.setDoc(PRESS_DOC,{at:t3.toISOString(),syms:{A:{signals:[{w:2.5},{w:2}],score:4.5,level:2},B:{signals:[{w:1}],score:1,level:0}}},{silent:true});
  await go(s,'admin',{now:t3}); T=todayView(s,o,{now:t3}); assert.equal(T.tickets.length,0); const c=T.closed.find(t=>t.key==='agent:admin:check:risk'); assert.ok(c&&c.closed_at&&c.resolution);
  assert.equal(T.day.checks.find(x=>x.k==='risk').state,'ok');
  // what waits for approval is listed as blocked, with the way to the tab
  agentAsk(s,'admin',{kind:'mail.owner',what:'מייל לדוגמה',why:'בדיקה',src:'בדיקה',payload:{subject:'א',text:'שלום'}});
  await go(s,'admin',{now:new Date('2026-12-27T06:20:00Z')}); assert.ok(todayView(s,o).day.blocked.some(x=>/מחכה לאישור: מייל לדוגמה/.test(x.t)&&x.link==='#wait'));
});

test('24.12 the KPI screen: users, activation, retention, cost per user, revenue, profit or loss; a figure with no real source is missing, never zero and never an estimate',()=>{
  const {s,o,f}=mk(); bizSchema(s); const K=kpiView(s,{}), m=k=>K.metrics.find(x=>x.k===k);
  assert.deepEqual(K.metrics.map(x=>x.k),['new','mau','wau','dau','activation','retention','cost','perUser','revenue','profit']);
  for(const x of K.metrics)assert.ok(x.src&&x.label,x.k+' names its source');
  assert.equal(m('new').value,3); assert.equal(m('activation').value,0); assert.equal(m('activation').of,3);
  for(const k of ['cost','perUser','revenue','profit']){assert.equal(m(k).value,null,k+' is missing, not 0'); assert.ok(m(k).note,k+' says why')}
  // a portfolio entered, a cost and an income written down: the figures appear, each from its source
  s.setDoc(`data/users/${f.id}/portfolio`,{positions:[{sym:'KO',qty:1,ccy:'USD'}],cash:[]},{silent:true});
  const mo=new Date().toISOString().slice(0,7), day=new Date().toISOString().slice(0,10);
  s.db.prepare("insert into active_days(uid,day,hits,src) values(?,?,1,'req')").run(f.id,day); s.db.prepare("insert into active_days(uid,day,hits,src) values(?,?,1,'req')").run(o.id,day);
  const led=s.db.prepare('insert into ledger(month,kind,category,amount,ccy,note,created_by,created_at) values(?,?,?,?,?,?,?,?)'); led.run(mo,'cost','infra',40,'USD','','o@x.co',day); led.run(mo,'revenue','other',30,'USD','','o@x.co',day);
  const K2=kpiView(s,{labCost:x=>x===mo?2.5:0}), n=k=>K2.metrics.find(x=>x.k===k);
  assert.equal(n('activation').value,1); assert.equal(n('cost').value,42.5,'what was written down and what the lab really paid'); assert.equal(n('revenue').value,30);
  assert.equal(n('perUser').value,21.25); assert.equal(n('profit').value,12.5); assert.match(n('profit').label,/^הפסד/); assert.equal(K2.months.at(-1).profit,-12.5);
});

test('30.12 one count of the agents: the rows of the list, the head and the conductor say the same, also when all are off',()=>{
  const {s,o}=mk(); for(const off of [false,true]){if(off)agentSwitch(s,o,'all',false);
    const V=agentsView(s,o), L=[...V.above,...V.agents], T=todayView(s,o);
    assert.equal(V.n.on,L.filter(a=>a.on).length); assert.equal(V.n.off,L.length-V.n.on); assert.deepEqual(T.n,V.n); assert.ok(V.n.text.includes(V.n.on+' פעילים')); if(off)assert.equal(V.n.on,0)}
});
