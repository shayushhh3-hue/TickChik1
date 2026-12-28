// 27.12: the new management centre (Ori's command): the board of commands (server/admin/board.js), the two summaries' hours,
// and the conductor's map of rules (server/agents.js). No network, no screen.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {adminSchema, auditList} from '../server/admin/core.js';
import {STAGES, boardView, boardSave, boardStage, boardClose, boardDelete, boardLimit, lastCut, summaryView, weeklyBadge, weeklySeen} from '../server/admin/board.js';
import {AGENTS, EXEC, RULES, agentAsk, agentDecide} from '../server/agents.js';
import {approvalsView} from '../server/lab.js';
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
  const now=new Date(Date.now()+864e5), D=summaryView(s,o,{now}); assert.equal(D.kind,'day'); assert.match(D.text,/נשלח לשי \(סומן "אושרה"\):\n- פקודה לסיכום \(לקלוד\)/); assert.match(D.text,/לא מחובר למייל/);
  assert.equal(summaryView(s,o,{now:new Date(Date.now()-3*864e5)}).empty,true,'a day before anything was written');
  const W=summaryView(s,o,{kind:'week',now:new Date(Date.now()+8*864e5)}); assert.equal(W.kind,'week'); assert.equal(ilParts(new Date(W.to)).wd,5); assert.equal(Date.parse(W.to)-Date.parse(W.from),7*864e5);
  assert.equal(weeklyBadge(s,o).fresh,true); weeklySeen(s,o); assert.equal(weeklyBadge(s,o).fresh,false,'until this person opened the tab');
  assert.equal(weeklyBadge(s,o,{now:new Date(Date.now()+8*864e5)}).fresh,true,'and again after the next Friday noon');
});

test('the conductor: every kind that can run has a rule; an unmapped kind is asked once and the answer enters the map; a rejection keeps its reason',async()=>{
  for(const k of Object.keys(EXEC))if(k!=='manual')assert.ok(RULES[k]&&RULES[k].risk&&RULES[k].ok&&RULES[k].no,k+' is on the map');
  assert.deepEqual(Object.keys(RULES).filter(k=>RULES[k].hard).sort(),['lab.run','mail.owner'],'only these alert a phone');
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
