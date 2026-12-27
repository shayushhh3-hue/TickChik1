// 23.12 (the three systems' plan, phase 3): the forward log (server/fwd.js). A call is written before its session opens,
// once; the outcome comes from the spine's registry; the primary measure counts only sessions after the declaration.
// No network, no screen.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Store} from '../server/store.js';
import {fwdPut, fwdSum, fwdTask, openOf, sessOn, sessBefore, DECL, NEED} from '../server/fwd.js';
import {spineSchema, spineTask} from '../server/spine.js';
import {adminSchema, auditList} from '../server/admin/core.js';
import {BOOK_DOC, newsFeat} from '../server/evmodel.js';
import {SCORE_DOC} from '../server/newsx.js';
import {SCHEDULE, PULLS} from '../server/jobs.js';
import {EXPECT} from '../server/health.js';

process.env.JOBS='0';
const sessions=(from,n)=>{const D=[]; for(let d=sessOn(from);D.length<n;d=sessOn(new Date(Date.parse(d+'T12:00:00Z')+864e5).toISOString().slice(0,10)))D.push(d); return D};
const before=day=>new Date(openOf(day)-36e5);

test('the sessions of New York: holidays, weekends, and the open in winter and summer',()=>{
  assert.equal(sessOn('2026-12-25'),'2026-12-28','Christmas on a Friday, then the weekend'); assert.equal(sessBefore('2026-12-28'),'2026-12-24'); assert.equal(sessOn('2026-12-24'),'2026-12-24');
  assert.equal(new Date(openOf('2026-12-24')).toISOString(),'2026-12-24T14:30:00.000Z'); assert.equal(new Date(openOf('2026-07-01')).toISOString(),'2026-07-01T13:30:00.000Z')});

test('a call is written once, before its session opens; a second one and a late one are refused and audited',()=>{
  const s=new Store(':memory:'); adminSchema(s); spineSchema(s); const r={sec:'AAPL',d0:'2026-12-23',day:'2026-12-24',up:true,conf:0.61,show:true,c:0.58,v:6};
  assert.deepEqual(fwdPut(s,r,{now:before('2026-12-24')}),{ok:true,key:'AAPL|2026-12-23|5t'});
  const row=s.db.prepare('select * from sp_fwd').get(); assert.equal(row.up,1); assert.equal(row.show,1); assert.ok(Date.parse(row.at)<openOf(row.day),'its stamp is before the open');
  // the other side, later: the first stands
  assert.deepEqual(fwdPut(s,{...r,up:false,conf:0.7},{now:before('2026-12-24')}),{ok:false,why:'written'}); assert.equal(s.db.prepare('select up, conf from sp_fwd').get().up,1);
  // after the open: nothing is written
  assert.equal(fwdPut(s,{...r,sec:'MSFT'},{now:new Date(openOf('2026-12-24'))}).why,'late'); assert.equal(s.db.prepare('select count(*) n from sp_fwd').get().n,1);
  const A=auditList(s,{action:'fwd.refused'}); assert.equal(A.length,2); assert.deepEqual(A.map(a=>(typeof a.detail==='string'?JSON.parse(a.detail):a.detail).why).sort(),['late','written']); assert.ok(A.some(a=>a.target==='AAPL|2026-12-23|5t'));
  // and nobody edits a row behind the writer's back
  assert.throws(()=>s.db.prepare('update sp_fwd set up=0').run(),/append-only/); assert.throws(()=>s.db.prepare('delete from sp_fwd').run(),/append-only/)});

test('the primary measure: shown calls decided after the declaration, with their count, range and cover',()=>{
  const s=new Store(':memory:'); adminSchema(s); spineSchema(s); const D=sessions('2026-12-24',11), out=s.db.prepare('insert into sp_out(key,sec,d0,h,bench,ret,bret,at) values(?,?,?,?,?,?,?,?)');
  const put=(sec,i,o,rose)=>{const d0=D[i], day=D[i+1]; assert.ok(fwdPut(s,{sec,d0,day,...o},{now:before(day)}).ok); if(rose!=null)out.run(`${sec}|${d0}|5t|SPY`,sec,d0,'5t','SPY',rose?0.03:-0.03,0.01,'x')};
  // forty shown calls "up", thirty of them right; ten not confident enough; two still waiting for their five days; one late
  for(let k=0;k<40;k++)put('S'+k,k%10,{up:true,conf:0.62,show:true},k%4!==0);
  for(let k=0;k<10;k++)put('Q'+k,k,{up:false,conf:0.52,show:false},k<5);
  put('W1',0,{up:true,conf:0.62,show:true},null); put('W2',0,{up:true,conf:0.52,show:false},null);
  assert.ok(fwdPut(s,{sec:'L1',d0:D[0],day:D[1],why:'late'},{now:new Date(openOf(D[1])+6e4)}).ok,'a marker of a session that opened with nothing said');
  // a call for the declaration day's own session exists and is not counted
  assert.ok(fwdPut(s,{sec:'OLD',d0:'2026-12-22',day:DECL,up:true,conf:0.9,show:true},{now:before(DECL)}).ok); out.run('OLD|2026-12-22|5t|SPY','OLD','2026-12-22','5t','SPY',0.05,0,'x');
  // the model's one-day call on the same share and session is a row of its own, and is not in the primary measure
  assert.ok(fwdPut(s,{h:1,sec:'S0',d0:D[0],day:D[1],up:false,conf:0.9,show:true},{now:before(D[1])}).ok); out.run(`S0|${D[0]}|1t|SPY`,'S0',D[0],'1t','SPY',-0.02,0.01,'x');
  const F=fwdSum(s); assert.equal(F.from,DECL); assert.equal(F.need,NEED); assert.equal(F.n,40); assert.equal(F.hit,75); assert.ok(F.lo<75&&F.hi>75&&F.lo>50);
  assert.equal(F.events,50); assert.equal(F.cover,80); assert.equal(F.wait,2); assert.equal(F.waitShown,1); assert.equal(F.late,1);
  assert.equal(F.all.n,50); assert.equal(F.all.hit,70,'30 right of the shown, 5 of the others'); assert.equal(F.bar,70,'35 of 50 rose: calling "up" always is the bar');
  assert.equal(F.ok,false,'no target is met under two hundred calls, however right');
  assert.equal(JSON.stringify(F).includes('S1'),false,'no security in the summary');
  const F1=fwdSum(s,{h:1}); assert.equal(F1.h,1); assert.equal(F1.n,1); assert.equal(F1.hit,100)});

test('the job: readings become calls before the open, from closes up to the base; the spine decides them',async()=>{
  const s=new Store(':memory:'); adminSchema(s); const lines=[], D=sessions('2026-11-02',60), i0=D.indexOf('2026-12-23'), ser=(base,n)=>({d:D.slice(0,n),c:D.slice(0,n).map((_,i)=>Math.round((base+i*0.4+(i%3)*1.1+(i%5)*0.3)*100)/100)});
  assert.ok(i0>20); s.setDoc('quotes/c_AAPL',ser(200,i0+1)); s.setDoc('quotes/c_SPY',ser(500,i0+1)); s.setDoc('quotes/c_TSLA',ser(300,i0+1)); s.setDoc(SCORE_DOC,{at:'x',calls:1});
  // a fit that follows the reading's side: 88 of 100 sure, shown from 60
  const fit={m:{f:['d'],mu:[0],sd:[1],w:[0,2],c:0.6}}; s.setDoc(BOOK_DOC,{bt:{train:{v:6,at:'2026-12-23T02:00:00Z',news:{h:{1:fit,5:fit}}}}});
  const it=(id,at,sym,dir,o={})=>({id,at,level:'imp',cert:'fact',type:'other',kind:'news',pub:'p',aff:[{sym,how:'direct',dir}],...o});
  s.setDoc('research/newsarc/2026-12',{items:[
    it('n1','2026-12-23T22:30:00Z','AAPL','pos'),                       // after the close: tomorrow's session, today's close is the base
    it('n2','2026-12-23T16:00:00Z','NVDA','neg'),                       // inside the session: the same; its closes come from the source
    it('n3','2026-12-23T12:00:00Z','TSLA','pos'),                       // before today's open, met after it: late
    it('n4','2026-12-23T22:31:00Z','MSFT','pos'),it('n5','2026-12-23T22:32:00Z','MSFT','neg'),   // opposite readings: no row
    it('n6','2026-12-23T22:33:00Z','GOOG','pos',{kind:'analysis'}),it('n7','2026-12-23T22:34:00Z','META','pos',{rules:true}),it('n8','2026-12-23T22:35:00Z','TLV:LUMI','pos'),
    it('n9','2026-12-22T22:00:00Z','AMZN','pos')]});                     // before the declaration
  const asked=[], get=async(t,sym)=>{asked.push(sym); return ser(900,i0+1)};
  const now=new Date('2026-12-24T02:00:00Z'), R=await fwdTask(s,{now,get,wait:0,log:m=>lines.push(m)});
  assert.equal(R.wrote,4,'two shares, each at five days and at one'); assert.equal(R.shown,4); assert.equal(R.late,1); assert.deepEqual(asked,['NVDA'],'opposite readings ask the source nothing');
  assert.deepEqual(s.db.prepare("select sec, up from sp_fwd where h='1t' order by sec").all().map(r=>({...r})),[{sec:'AAPL',up:1},{sec:'NVDA',up:0},{sec:'TSLA',up:null}]);
  const rows=Object.fromEntries(s.db.prepare("select * from sp_fwd where h='5t'").all().map(r=>[r.sec,r])); assert.deepEqual(Object.keys(rows).sort(),['AAPL','NVDA','TSLA']);
  assert.equal(rows.AAPL.up,1); assert.equal(rows.AAPL.d0,'2026-12-23'); assert.equal(rows.AAPL.day,'2026-12-24'); assert.equal(rows.AAPL.conf,0.8808); assert.equal(rows.AAPL.c,0.6); assert.equal(rows.AAPL.ev,'n1'); assert.equal(rows.AAPL.v,6);
  assert.equal(rows.NVDA.up,0); assert.equal(rows.NVDA.dir,-1); assert.equal(rows.TSLA.up,null); assert.equal(rows.TSLA.why,'late'); assert.equal(rows.TSLA.day,'2026-12-23');
  for(const r of Object.values(rows))if(r.up!=null)assert.ok(Date.parse(r.at)<openOf(r.day));
  assert.equal(s.getDoc('quotes/c_NVDA').exists,false,'the source\'s year is used and not saved over anybody\'s series');
  assert.equal(s.getDoc(SCORE_DOC).data.fwd.from,DECL); assert.equal(s.getDoc(SCORE_DOC).data.calls,1); assert.match(lines[0],/^forward log: 4 written \(4 confident enough to show\), 1 late/);
  // the same hour again: nothing twice. And before the base's close nothing is said at all
  assert.equal((await fwdTask(s,{now,get,wait:0})).wrote,0); assert.equal(s.db.prepare('select count(*) n from sp_fwd').get().n,6);
  const s2=new Store(':memory:'); adminSchema(s2); s2.setDoc(BOOK_DOC,s.getDoc(BOOK_DOC).data); s2.setDoc('research/newsarc/2026-12',{items:[it('n2','2026-12-23T16:00:00Z','NVDA','neg')]});
  assert.deepEqual((({wrote,wait,asked})=>({wrote,wait,asked}))(await fwdTask(s2,{now:new Date('2026-12-23T20:00:00Z'),get,wait:0})),{wrote:0,wait:1,asked:0});
  // five sessions later the closes are there: the spine writes the one outcome and the summary reads it
  s.setDoc('quotes/c_AAPL',ser(200,i0+6)); s.setDoc('quotes/c_SPY',ser(500,i0+6)); await spineTask(s,{now:new Date('2027-01-05T01:40:00Z')});
  const o=s.db.prepare('select * from sp_out where key=?').get('AAPL|2026-12-23|5t|SPY'); assert.ok(o&&o.ret!=null&&o.bret!=null);
  const F=fwdSum(s); assert.equal(F.events,1); assert.equal(F.n,1); assert.equal(F.hit,(o.ret-o.bret>0)?100:0); assert.equal(F.wait,1,'the share with no saved closes waits');
  assert.ok(s.db.prepare('select 1 from sp_out where key=?').get('AAPL|2026-12-23|1t|SPY')); assert.equal(fwdSum(s,{h:1}).n,1,'the one-day call has its own outcome');
  // no fit at five days yet (too few readings with five sessions after them): the one-day call is written, the page is
  // told, and the open leaves one marker at five days
  const s3=new Store(':memory:'), L3=[]; adminSchema(s3); s3.setDoc(BOOK_DOC,{bt:{train:{v:6,at:'x',news:{h:{1:fit}}}}}); s3.setDoc(SCORE_DOC,{at:'x'}); s3.setDoc('quotes/c_AAPL',ser(200,i0+1)); s3.setDoc('quotes/c_SPY',ser(500,i0+1));
  s3.setDoc('research/newsarc/2026-12',{items:[it('n1','2026-12-23T22:30:00Z','AAPL','pos')]});
  const R3=await fwdTask(s3,{now,get,wait:0,log:m=>L3.push(m)}); assert.equal(R3.wrote,1); assert.equal(s3.db.prepare('select h from sp_fwd').get().h,'1t'); assert.match(L3[0],/no trained fit at 5 days/);
  const P3=s3.getDoc(SCORE_DOC).data.fwd; assert.equal(P3.fit,false); assert.equal(P3.d1.fit,true); assert.equal(P3.d1.wait,1);
  assert.equal((await fwdTask(s3,{now,get,wait:0})).wrote,0,'and the source is not asked again for a call already written');
  const open=new Date('2026-12-24T15:00:00Z'); assert.equal((await fwdTask(s3,{now:open,get,wait:0})).late,1); assert.equal((await fwdTask(s3,{now:open,get,wait:0})).late,0);
  assert.deepEqual(s3.db.prepare('select h, up, why from sp_fwd order by h').all().map(r=>({...r})),[{h:'1t',up:1,why:null},{h:'5t',up:null,why:'late'}])});

test('the features of a session\'s readings: the most important reading speaks, opposite ones say nothing',()=>{
  const P={sd:2,ru:4.47}, r=(level,dir,o={})=>({it:{level,cert:'fact',type:'earn',kind:'news',pub:'a',...o},dir,ss:'post'});
  const x=newsFeat([r('watch',-1),r('imp',1,{kind:'pr',pub:'b'})],P); assert.equal(x.d,1); assert.equal(x.d_imp,1); assert.equal(x.d_fact,1); assert.equal(x.d_t_earn,1); assert.equal(x.d_post,1); assert.equal(x.d_pr,1); assert.equal(x.d_src,1);
  assert.ok(Math.abs(x.vol-Math.log(2))<1e-9); assert.ok(Math.abs(x.ru-1)<0.01); assert.equal(newsFeat([r('imp',1),r('imp',-1)],P),null)});

test('on the clock, watched, paused with the sources; the score keeps the summary; the page claims no figure of its own',()=>{
  const j=SCHEDULE.find(x=>x.name==='fwd'); assert.ok(j&&j.lane==='fwd'); assert.ok(j.when({h:3,min:17})&&j.when({h:15,min:57})&&!j.when({h:3,min:18})); assert.ok(PULLS.has('fwd')); assert.equal(EXPECT.fwd,2);
  assert.ok(fs.readFileSync(new URL('../server/newsx.js',import.meta.url),'utf8').includes("['sizeLive','optLive','fwd']"));
  const page=fs.readFileSync(new URL('../page/live.html',import.meta.url),'utf8'), a=page.indexOf('function nsKnow('), z=page.indexOf('function nsShut('), board=page.slice(a,z);
  assert.ok(a>0&&z>a&&board.includes('function nsFwd(')); assert.equal(/(^|[^\d.])80([^\d]|$)/.test(board),false,'the scoreboard writes no "80"');
  assert.equal(/80 מכל 100|80 אחוז|דיוק של 80|80% דיוק/.test(page),false,'and no screen claims it')});

test('decision 2: the target is looked at on the first 200, 400... shown calls only, never in between',()=>{
  const mk=()=>{const s=new Store(':memory:'); spineSchema(s); return s}, day=i=>new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10);
  const add=(s,i,ok)=>{const k=`S${i}|${day(i)}|5t`; s.db.prepare("insert into sp_fwd(key,sec,d0,day,h,at,up,conf,show) values(?,?,?,?,'5t','2026-12-24T00:00:00Z',1,0.75,1)").run(k,'S'+i,day(i),day(i+1));
    s.db.prepare("insert into sp_out(key,sec,d0,h,bench,ret,bret,src,at) values(?,?,?,'5t','SPY',?,0.01,'x','2027-01-01')").run(k+'|SPY','S'+i,day(i),ok?0.03:-0.03)};
  const a=mk(); for(let i=0;i<199;i++)add(a,i,true); let F=fwdSum(a); assert.deepEqual([F.n,F.checked,F.ok],[199,0,false],'not looked at before 200');
  add(a,199,true); F=fwdSum(a); assert.deepEqual([F.n,F.checked,F.ok],[200,200,true]);
  for(let i=200;i<260;i++)add(a,i,false); F=fwdSum(a); assert.deepEqual([F.n,F.checked,F.ok],[260,200,true],'the verdict of the first 200 stands until 400');
  const b=mk(); for(let i=0;i<200;i++)add(b,i,i<166); F=fwdSum(b); assert.equal(F.hit,83); assert.equal(F.ok,false,'83 of 100 whose range starts under the bar')});
