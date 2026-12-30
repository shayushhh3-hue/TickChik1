// 27.12: the new management centre (Ori's command): the board of commands (server/admin/board.js), the two summaries' hours,
// and the conductor's map of rules (server/agents.js). No network, no screen.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {adminSchema, auditList} from '../server/admin/core.js';
import {STAGES, boardView, boardSave, boardStage, boardClose, boardDelete, boardLimit, boardOnDeploy, boardPast, lastCut, summaryView, weeklyBadge, weeklySeen} from '../server/admin/board.js';
import {AGENTS, EXEC, RULES, agentAsk, agentDecide} from '../server/agents.js';
import {approvalsView} from '../server/lab.js';
import {PAST} from '../server/admin/past.js';
import {business, bizSchema, ledgerAdd} from '../server/admin/biz.js';
import {SCHEDULE} from '../server/jobs.js';
import {ilParts} from '../shared/market.js';

process.env.JOBS='0'; process.env.RESEND_API_KEY=''; process.env.MAIL_USER=''; process.env.MAIL_PASS='';
const mk=()=>{const s=new Store(':memory:'); adminSchema(s); const o=s.addUser({email:'o@x.co',password:'password1',role:'owner'}), a=s.addUser({email:'a@x.co',password:'password1',role:'admin'});
  return {s,o:s.userById(o.id),a:s.userById(a.id)}};

test('a command: six stages by name, any of them with one mark, the last only after "בוצעה" and with what was checked',()=>{
  const {s,o,a}=mk(); assert.deepEqual(STAGES,['טיוטה','מחכה לאישור אורי','אושרה','אצל קלוד','בוצעה','נבדקה במערכת החיה']);
  assert.throws(()=>boardSave(s,o,{title:'א',dest:'claude',day:'2026-12-28'}),/title/); assert.throws(()=>boardSave(s,o,{title:'פקודה',dest:'jack',day:'2026-12-28'}),/bad_value/);
  assert.throws(()=>boardSave(s,o,{title:'פקודה',dest:'claude',day:'28.12'}),/bad_day/);
  const id=boardSave(s,a,{title:'מסך חדש',body:'פירוט',dest:'claude',day:'2026-12-28',hour:9}).item.id;
  assert.equal(boardStage(s,a,id,2).item.stage,2); assert.throws(()=>boardStage(s,o,id,5,'נבדק'),/verify/,'not before it was done');
  boardStage(s,o,id,3); boardStage(s,o,id,4); assert.throws(()=>boardStage(s,o,id,5,''),/verify/,'not without what was checked');
  const it=boardStage(s,o,id,5,'נפתח באתר החי ועובד').item; assert.equal(it.stage,5); assert.deepEqual(it.log.map(l=>l.stage),[2,3,4,5]); assert.equal(it.log[0].by,'a@x.co'); assert.ok(it.log[3].at);
  assert.throws(()=>boardDelete(s,o,id),/not_draft/); const d=boardSave(s,o,{title:'טיוטה למחיקה',dest:'shay',day:'2026-12-28'}).item.id; boardDelete(s,o,d);
  assert.equal(boardView(s).items.length,1); assert.ok(auditList(s,{action:'board.',limit:50}).length>=7,'every change is in the audit log');
});

test('the daily load: a day over the limit is named, discussions and closed matters do not count, and the limit is a setting',()=>{
  const {s,o}=mk(); for(let i=0;i<4;i++)boardSave(s,o,{title:'פקודה '+i,dest:i?'claude':'shay',day:'2026-12-29'});
  const t=boardSave(s,o,{title:'דיון',dest:'discuss',day:'2026-12-29'}).item.id; let V=boardView(s); assert.equal(V.limit,3); assert.equal(V.load['2026-12-29'],4); assert.deepEqual(V.over,['2026-12-29']);
  boardLimit(s,o,4); assert.deepEqual(boardView(s).over,[]); assert.throws(()=>boardLimit(s,o,0),/bad_value/);
  assert.throws(()=>boardClose(s,o,t,''),/why/); const c=boardClose(s,o,t,'הוחלט לדחות לינואר').item; assert.equal(c.decision,'הוחלט לדחות לינואר'); assert.equal(c.closed_by,'o@x.co');
  assert.throws(()=>boardStage(s,o,t,1),/closed/); assert.throws(()=>boardSave(s,o,{id:t,title:'אחר',dest:'discuss',day:'2026-12-29'}),/closed/);
});

test('the summaries: the day closes at 20:00 and the week on Friday at 12:00, by Israel\'s clock, winter and summer',()=>{
  for(const now of [new Date('2026-12-27T17:55:00Z'),new Date('2026-07-15T03:00:00Z')]){const d=lastCut(now,20), p=ilParts(d); assert.ok(d<=now&&now-d<864e5); assert.equal(p.h,20); assert.equal(p.min,0);
    const w=lastCut(now,12,5), q=ilParts(w); assert.ok(w<=now&&now-w<7*864e5); assert.equal(q.wd,5); assert.equal(q.h,12)}
  assert.equal(lastCut(new Date('2026-12-27T17:55:00Z'),20).toISOString(),'2026-12-26T18:00:00.000Z','19:55 in Israel: the last closed day is yesterday\'s');
  assert.equal(lastCut(new Date('2026-12-27T18:00:00Z'),20).toISOString(),'2026-12-27T18:00:00.000Z');
  const {s,o}=mk(), id=boardSave(s,o,{title:'פקודה לסיכום',dest:'claude',day:'2026-12-28'}).item.id; boardStage(s,o,id,2);
  const now=new Date(Date.now()+864e5), D=summaryView(s,o,{now}); assert.equal(D.kind,'day'); assert.match(D.text,/תנועה בלוח:\n- פקודה לסיכום \(לקלוד\): נכנס ללוח[^\n]*\n- פקודה לסיכום \(לקלוד\): אושרה/); assert.match(D.text,/לא מחובר למייל/);
  assert.equal(summaryView(s,o,{now:new Date(Date.now()-3*864e5)}).empty,true,'a day before anything was written');
  const W=summaryView(s,o,{kind:'week',now:new Date(Date.now()+8*864e5)}); assert.equal(W.kind,'week'); assert.equal(ilParts(new Date(W.to)).wd,5); assert.equal(Date.parse(W.to)-Date.parse(W.from),7*864e5);
  assert.equal(weeklyBadge(s,o).fresh,true); weeklySeen(s,o); assert.equal(weeklyBadge(s,o).fresh,false,'until this person opened the tab');
  assert.equal(weeklyBadge(s,o,{now:new Date(Date.now()+8*864e5)}).fresh,true,'and again after the next Friday noon');
});

test('the conductor: every kind that can run has a rule; an unmapped kind is asked once and the answer enters the map; a rejection keeps its reason',async()=>{
  for(const k of Object.keys(EXEC))if(k!=='manual')assert.ok(RULES[k]&&RULES[k].risk&&RULES[k].ok&&RULES[k].no,k+' is on the map');
  assert.deepEqual(Object.keys(RULES).filter(k=>RULES[k].hard).sort(),['delete','lab.run','mail.owner','money.spend','perms','publish','shutdown','user.data','users.message'],'only what cannot be undone alerts a phone');
  const {s,o,a}=mk(), q=agentAsk(s,'admin',{kind:'post.social',what:'פוסט לרשת'}); assert.equal(q.map,true); assert.equal(agentAsk(s,'admin',{kind:'post.social',what:'פוסט לרשת'}).dup,true,'asked once');
  let A=approvalsView(s,o); assert.equal(A.wait.length,1); assert.equal(A.wait[0].kind,'map'); assert.ok(A.wait[0].rule.risk);
  assert.equal((await agentDecide(s,a,q.id,true)).status,'done'); assert.equal(approvalsView(s,o).map['post.social'],'approve');
  const q2=agentAsk(s,'admin',{kind:'post.social',what:'פוסט לרשת'}); assert.ok(!q2.map); const r=await agentDecide(s,o,q2.id,true); assert.match(r.result,/הביצוע בידי אדם/);
  const q3=agentAsk(s,'admin',{kind:'delete.all',what:'מחיקה'}); const no=await agentDecide(s,o,q3.id,false,{reason:'לא רוצים סוג כזה'}); assert.equal(no.status,'rejected'); assert.match(no.result,/לא רוצים סוג כזה/);
  assert.throws(()=>agentAsk(s,'admin',{kind:'delete.all',what:'מחיקה'}),/not_allowed/,'the answer was "never"');
  A=approvalsView(s,o); assert.equal(A.wait.length,0); assert.equal(A.done.length,2); assert.equal(A.done[0].what,'פוסט לרשת','the name it waited with'); assert.equal(A.done[0].by,'o@x.co'); assert.ok(A.done[0].decided_at);
  assert.equal(A.rejected.length,1); assert.match(A.rejected[0].result,/לא רוצים סוג כזה/); assert.equal(A.tabs.approved,2);
});

test('each agent has a trigger, and the hours it names are the scheduler\'s',()=>{
  assert.equal(AGENTS.length,10); for(const a of AGENTS)assert.ok(a.trig,a.id); const w=n=>SCHEDULE.find(j=>j.name===n).when;
  assert.ok(w('agent-admin')({h:8,min:20})); assert.ok(w('agent-news')({h:7,min:45})&&w('agent-news')({h:19,min:45})); assert.ok(w('agent-qa')({h:1,min:5}));
});

// 28.12 (the command "אוטונומיה ואוטומציה למערכת הניהולית")
test('the cards move by themselves: a yes at the conductor, a version that names the command, a clean acceptance round; a no closes with its reason',async()=>{
  const {s,o,a}=mk(), at=id=>boardView(s).items.find(i=>i.id===id), env=id=>({env:{RAILWAY_GIT_COMMIT_SHA:'abc1234def',RAILWAY_GIT_COMMIT_MESSAGE:'28.12 a new screen (mc#'+id+', mc#999)'}});
  const id=boardSave(s,a,{title:'מסך חדש',body:'הנוסח המלא',dest:'claude',day:'2026-12-29'}).item.id; boardStage(s,a,id,1);
  let A=approvalsView(s,o); assert.equal(A.wait.length,1); assert.equal(A.wait[0].kind,'board.ok'); assert.match(A.wait[0].what,/פקודה לקלוד: מסך חדש/); assert.equal(A.wait[0].body,'הנוסח המלא');
  for(const k of ['risk','ok','no','to'])assert.ok(A.wait[0].rule[k],k);
  boardSave(s,a,{id,title:'מסך חדש ומתוקן',body:'נוסח שני',dest:'claude',day:'2026-12-29'}); A=approvalsView(s,o); assert.equal(A.wait.length,1,'an edit asks again, once'); assert.match(A.wait[0].what,/מתוקן/);
  assert.equal((await agentDecide(s,o,A.wait[0].id,true)).status,'done'); let it=at(id), m=it.log[it.log.length-1]; assert.equal(it.stage,2); assert.equal(m.by,'o@x.co'); assert.ok(m.auto&&m.at);
  A=approvalsView(s,o); assert.equal(A.done[0].what,'פקודה לקלוד: מסך חדש ומתוקן','in "אושרו" under the name it waited with'); assert.equal(A.done[0].approver,'o@x.co'); assert.ok(A.done[0].decided_at);
  assert.deepEqual(boardOnDeploy(s,env(id)),[id]); it=at(id); assert.equal(it.stage,4); assert.match(it.log[it.log.length-1].note,/abc1234/);
  boardStage(s,o,id,3); assert.deepEqual(boardOnDeploy(s,env(id)),[],'a restart of the same version does not undo a correction'); boardStage(s,o,id,4);
  const qa=x=>{const S=JSON.parse(s.getMeta('agents')); S.a.qa=x; s.setMeta('agents',JSON.stringify(S))}, soon=new Date(Date.now()+5000).toISOString();
  assert.equal(at(id).stage,4,'no acceptance round yet'); qa({last:{at:soon,ok:true},kpi:{screens:40,accFound:2}}); assert.equal(at(id).stage,4,'a round with findings moves nothing');
  qa({last:{at:soon,ok:true},kpi:{screens:40,accFound:0}}); it=at(id); m=it.log[it.log.length-1]; assert.equal(it.stage,5); assert.match(m.note,/40 מסכים, בלי ממצאים/); assert.equal(m.at,soon);
  const id2=boardSave(s,a,{title:'פקודה שתידחה',dest:'claude',day:'2026-12-29'}).item.id; boardStage(s,a,id2,1);
  assert.equal((await agentDecide(s,o,approvalsView(s,o).wait[0].id,false,{reason:'לא עכשיו'})).status,'rejected'); const c=at(id2); assert.ok(c.closed_at); assert.equal(c.decision,'נדחתה אצל המנצח: לא עכשיו'); assert.equal(c.closed_by,'o@x.co');
  const id3=boardSave(s,a,{title:'תיקון ביד',dest:'shay',day:'2026-12-29'}).item.id; boardStage(s,a,id3,1); boardStage(s,o,id3,2); assert.equal(approvalsView(s,o).wait.length,0,'a mark by hand takes the card out of the queue');
  const id4=boardSave(s,a,{title:'עניין לשי',dest:'shay',day:'2026-12-29'}).item.id; for(const n of [1,2,3,4])boardStage(s,o,id4,n); qa({last:{at:new Date(Date.now()+9000).toISOString(),ok:true},kpi:{screens:40,accFound:0}}); assert.equal(at(id4).stage,4,'a round over the site says nothing about a matter for Shay');
  const id5=boardSave(s,a,{title:'חיכתה לפני הגרסה',dest:'claude',day:'2026-12-29'}).item.id; s.db.prepare("update mc_items set stage=1 where id=?").run(id5); boardView(s); assert.equal(approvalsView(s,o).wait.filter(w=>/חיכתה לפני הגרסה/.test(w.what)).length,1,'a card that already waited gets its request');
  assert.ok(auditList(s,{action:'agent.admin.board',limit:20}).length>=3,'every move is in the log');
});

test('the line that cannot be undone waits whoever asks; the summaries carry the same headings every time',async()=>{
  const {s,o}=mk(), q=agentAsk(s,'admin',{kind:'users.message',what:'מייל לכל המשתמשים'}); assert.ok(q.id&&!q.map); const w=approvalsView(s,o).wait.find(x=>x.id===q.id); assert.equal(w.rule.hard,true);
  boardStage(s,o,boardSave(s,o,{title:'פקודה תקועה',dest:'claude',day:'2026-12-20'}).item.id,2);
  const D=summaryView(s,o,{now:new Date(Date.now()+864e5)}); assert.deepEqual(D.parts.map(p=>p.h.split(',')[0]),['מה בוצע','מה מחכה לאישור (הכרטיסים בלשונית מנצח)','תקלות פתוחות וגילן','מצב סוכנים','תנועה בלוח','החלטות שנסגרו ודחיות','תקלות שנפתחו ונסגרו']);
  assert.match(D.text,/מה מחכה לאישור[^\n]*:\n- מייל לכל המשתמשים · מחכה/); assert.match(D.text,/מצב סוכנים[^\n]*:\n- מנהל מערכת, ציות ופרטיות: פעיל/); assert.match(D.text,/7 סוכנים רשומים וכבויים/);
  assert.match((await agentDecide(s,o,q.id,true)).result,/הביצוע בידי אדם/);
  const W=summaryView(s,o,{kind:'week',now:new Date(Date.now()+8*864e5),kpi:()=>({metrics:[{k:'new',label:'משתמשים חדשים',value:2},{k:'perUser',label:'עלות למשתמש פעיל',value:null,unit:'usd'}]})});
  assert.deepEqual(W.parts.map(p=>p.h.split(',')[0]),['מה נעשה','מה תקוע ובאיזה שלב','פקודות לפי שלב','החלטות שנסגרו','משתמשים ועלות למשתמש','מה מחכה לאישור (הכרטיסים בלשונית מנצח)']);
  assert.match(W.text,/- פקודה תקועה \(לקלוד\): בשלב "אושרה" מאז \d+\.\d+\. נקבעה ליום 20\.12/); assert.match(W.text,/- אושרה: 1 \(פקודה תקועה\)/); assert.match(W.text,/- משתמשים חדשים: 2\n- עלות למשתמש פעיל: חסר/);
  assert.match(summaryView(s,o,{kind:'week'}).text,/חסר: המדדים לא נקראו/);
});

// 30.12 (the command "מרכז ניהול, היסטוריית בוצעה וכפילויות")
test('what was done outside the board enters its history once, on its own day, and adds nothing to the day\'s load',()=>{
  const {s,o}=mk(), now=new Date('2026-12-30T18:00:00Z'), env={RAILWAY_GIT_COMMIT_SHA:'feedbee1234'}; assert.equal(boardPast(s,{env,now}),PAST.length); assert.equal(boardPast(s,{env,now}),0,'a restart adds nothing');
  assert.equal(new Set(PAST.map(p=>p.k)).size,PAST.length); const V=boardView(s,{now}), by=t=>V.items.find(i=>i.title===t); assert.equal(V.items.length,PAST.length); assert.deepEqual(V.load,{}); assert.deepEqual(V.over,[]);
  const a=by('מרכז ניהול חדש לתיק צ׳יק'); assert.equal(a.stage,4); assert.equal(a.day,'2026-12-28'); assert.equal(a.log[0].ok,'שי'); assert.match(a.log[0].note,/769c633/);
  const n=by('מרכז ניהול, היסטוריית בוצעה וכפילויות'); assert.equal(n.day,'2026-12-30'); assert.match(n.log[0].note,/feedbee/); assert.equal(by('הקהילה: הפקודה המתוקנת').log[0].ok,undefined,'no approval on record is not made up');
  boardSave(s,o,{title:'פקודה רגילה',dest:'claude',day:'2026-12-30'}); assert.equal(boardView(s).load['2026-12-30'],1);
});

test('"אושרו": the runs of one agent are one row with a count; a failed one, another agent and any other request stay apart',()=>{
  const {s,o}=mk(); approvalsView(s,o); const add=(agent,kind,what,status,at)=>s.db.prepare("insert into agent_asks(at,agent,kind,what,status,by,decided_at,result) values(?,?,?,?,?,'o@x.co',?,'')").run(at,agent,kind,what,status,at);
  add('qa','run','להריץ QA','done','2026-12-24T01:00:00Z'); add('qa','run','להריץ QA','done','2026-12-26T01:00:00Z'); add('qa','run','להריץ QA','done','2026-12-25T01:00:00Z'); add('qa','run','להריץ QA','failed','2026-12-25T02:00:00Z');
  add('news','run','להריץ חדשות','done','2026-12-25T03:00:00Z'); add('admin','mail.owner','מייל','done','2026-12-25T04:00:00Z'); add('admin','mail.owner','מייל','done','2026-12-25T05:00:00Z');
  const A=approvalsView(s,o), q=A.done.find(x=>x.agent==='qa'&&x.status==='done'); assert.equal(A.done.length,5); assert.equal(A.tabs.approved,5,'the tab counts rows'); assert.equal(q.decided_at,'2026-12-26T01:00:00Z'); assert.deepEqual(q.runs.map(r=>r.at.slice(8,10)),['26','25','24']); assert.ok(q.runs[0].approver);
});

test('the forecast: two full months wait for a third; late in the month the current one joins and is said to be partial',()=>{
  const {s,o}=mk(); bizSchema(s); for(const [month,amount] of [['2026-10',10],['2026-11',20],['2026-12',30]])ledgerAdd(s,o,{kind:'cost',month,category:'servers',amount},'');
  const F=iso=>business(s,{now:new Date(iso)}); assert.equal(F('2026-12-10T10:00:00Z').forecast,null); assert.deepEqual(F('2026-12-10T10:00:00Z').forecastOf,['2026-10','2026-11']);
  assert.deepEqual(F('2026-12-30T10:00:00Z').forecast,{next:40,slope:10,from:3,partial:true}); assert.deepEqual(F('2027-01-05T10:00:00Z').forecast,{next:40,slope:10,from:3,partial:false});
});
