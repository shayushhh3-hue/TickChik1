// 23.12: the shared spine's foundations (server/spine.js): one identity per security, the ledger of events, the registry
// of outcomes and its comparison with the calculations that exist. No network, no screen.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Store} from '../server/store.js';
import {secId, formKey, outcome, spineTask, spineView, spineSchema} from '../server/spine.js';
import {ilIdOf} from '../server/ilsyms.js';
import {moveAfter} from '../server/newsx.js';
import {SCHEDULE, PULLS} from '../server/jobs.js';
import {EXPECT} from '../server/health.js';

process.env.JOBS='0';
const IL={stocks:[['LUMI','לאומי','לאומי','בנקים',604611]]};
// thirty trading days (weekends skipped), a close that moves a little each day
const days=(from,n)=>{const D=[]; for(let t=Date.parse(from+'T12:00:00Z');D.length<n;t+=864e5){const d=new Date(t); if(d.getUTCDay()%6)D.push(d.toISOString().slice(0,10))} return D};
const ser=(base,step)=>{const d=days('2026-11-02',30); return {d,c:d.map((_,i)=>Math.round((base+i*step+(i%3))*100)/100)}};

test('one identity for every way a security is written',()=>{
  const id=ilIdOf(IL);
  for(const [f,c] of [['TLV:LUMI'],['LUMI','ILS'],['LUMI.TA'],['604611'],['TLV:604611'],['tlv:lumi']])assert.equal(secId(f,c,id),'TLV:604611',f);
  assert.equal(secId('1159094','ILS',id),'TLV:1159094','a tracker held by its number');
  assert.equal(secId('ICL','USD',id),'ICL'); assert.equal(secId('ICL','ILS',id),'TLV:ICL','the shekel says Tel Aviv');
  assert.equal(secId('BRK.B','USD',id),'BRK.B'); assert.equal(secId('IDX:SPX',null,id),'IDX:SPX'); assert.equal(secId('TA125','ILS',id),'TA125');
  assert.equal(secId('',null,id),null);
  assert.equal(formKey('LUMI','ILS'),'LUMI|ILS'); assert.equal(formKey('LUMI','USD'),'LUMI'); assert.equal(formKey('TLV:LUMI','ILS'),'TLV:LUMI')});

test('an outcome: from a close to the close h trading days later, or to a day',()=>{
  const S={d:['2026-11-02','2026-11-03','2026-11-04','2026-11-05'],c:[100,110,121,99]};
  assert.equal(outcome(S,'2026-11-02',{h:1}).ret.toFixed(4),'0.1000'); assert.equal(outcome(S,'2026-11-02',{h:2}).d1,'2026-11-04');
  assert.equal(outcome(S,'2026-11-02',{to:'2026-11-08'}).p1,99); assert.equal(outcome(S,'2026-11-02',{h:9}),null); assert.equal(outcome(S,'2026-11-01',{h:1}),null);
  assert.equal(outcome(S,'2026-11-05',{to:'2026-11-05'}),null,'no close after the base')});

test('the night: identities, the ledger written once, outcomes compared with what exists',async()=>{
  const s=new Store(':memory:'), o=s.addUser({email:'o@x.co',password:'password1',role:'owner'}), a=s.addUser({email:'a@x.co',password:'password1',role:'admin'}), f=s.addUser({email:'dana@x.co',password:'password1',role:'friend'});
  const A=ser(200,1), SPY=ser(600,0.5), L=ser(3000,7);
  s.setDoc('research/ilsyms',IL); s.setDoc('quotes/c_AAPL',{key:'AAPL',...A}); s.setDoc('quotes/c_SPY',{key:'SPY',...SPY}); s.setDoc('quotes/c_TLV_LUMI',{key:'TLV:LUMI',...L});
  s.setDoc('portfolio/main',{positions:[{sym:'AAPL',qty:1,ccy:'USD'},{sym:'LUMI',qty:2,ccy:'ILS'},{sym:'1159094',qty:1,ccy:'ILS'}]});
  s.setDoc(`data/users/${f.id}/portfolio`,{positions:[{sym:'TLV:LUMI',qty:5,ccy:'ILS'}]});
  s.setDoc('history/main',{accounts:[{manual:[{id:'t1',date:'2026-11-10',sym:'AAPL',side:'buy',qty:1,px:210,ccy:'USD',at:'2026-11-10T10:00:00Z'}]}]});
  s.setDoc(`data/users/${f.id}/plan`,{purchases:[{id:'p1',sym:'TLV:LUMI',month:'2026-11',at:'2026-11-12T09:00:00Z'}]});
  s.setDoc('journal/main',{entries:[{id:'j1',at:'2026-11-11T08:00:00Z',t:'note',sym:'AAPL'}]});
  s.setDoc('alerts/pulse',{items:[{k:'mv:AAPL:2026-11-12:u',at:'2026-11-12T15:00:00Z',holds:[{sym:'AAPL'}]}]});
  // the archive's own figures (moveAfter), and one that the series no longer agrees with
  const day=A.d[5], good=moveAfter(A,day), bad={...good,r5:good.r5+1};
  s.setDoc('research/newsarc/2026-11',{items:[{id:'n1',at:day+'T14:00:00Z',syms:['AAPL'],aff:[{sym:'AAPL',dir:'pos'}],out:{AAPL:{...good,t:1}}},
    {id:'n2',at:day+'T16:00:00Z',syms:['AAPL','MSFT'],aff:[{sym:'AAPL',dir:'none'}],out:{AAPL:{...bad,t:1},MSFT:{d0:A.d[4],p0:400,r1:1,r5:null,r20:null,t:1}}}]});
  // the pressure record: its fifth close after the day, straight from the series
  s.setDoc('research/pressure_track',{items:[{id:'AAPL:'+A.d[3],sym:'AAPL',date:A.d[3],px0:203.5,px5:A.c[8],d5:1}]});
  // the results-day range: the day's move less the market's
  const i=10, ar=((A.c[i]/A.c[i-1]-1)-(SPY.c[i]/SPY.c[i-1]-1))*100;
  s.setDoc('research/impactsize',{items:{['AAPL|'+A.d[i]]:{sym:'AAPL',day:A.d[i],lo:-5,hi:5,r:Math.round(ar*100)/100}}});
  // a closed thesis: locked at 3100 when the close before it was 3000 on the series' own day
  spineSchema(s); const px=3100, ret=L.c[20]/(px*(L.c[2]/3000))-1;
  s.db.prepare("insert into cm_posts(id,uid,kind,title,sym,skey,sent,hz,at,px,prev,prev_day,bsym,t_state,t_ret,t_day) values('p1',?,'thesis','לאומי','TLV:LUMI','LUMI','bull',30,?,?,?,?,'TLV:LUMI','hit',?,?)").run(f.id,L.d[3]+'T09:00:00Z',px,3000,L.d[2],ret,L.d[20]);

  const lines=[], D=await spineTask(s,{now:new Date('2026-12-23T01:40:00Z'),log:m=>lines.push(m)});
  // identities: three ways of writing Leumi are one security, and the numbered tracker is named as having no closes
  const lumi=s.db.prepare("select * from sp_sec where id='TLV:604611'").get(); assert.deepEqual(JSON.parse(lumi.forms).sort(),['LUMI|ILS','TLV:LUMI']); assert.equal(lumi.series,'quotes'); assert.equal(lumi.held,1);
  assert.equal(s.db.prepare("select id from sp_alias where form='LUMI|ILS'").get().id,'TLV:604611');
  assert.deepEqual(D.secs.noSeries,['TLV:1159094']); assert.deepEqual(D.secs.noNum,[]); assert.equal(D.secs.twoForms,1);
  // the ledger: every list, one line each
  assert.deepEqual(D.ev.by,{action:3,alert:1,news:3,outcome:1,pred:1,thesis:1}); assert.equal(D.ev.n,10);
  assert.equal(s.db.prepare("select sec from sp_ev where key=?").get(`act|${f.id}|p|p1`).sec,'TLV:604611','a partner\'s purchase meets the owner\'s holding on one key');
  // the comparison: the archive's three horizons agree, the changed one differs, the one with no closes waits
  assert.deepEqual(D.cmp.news,{same:5,diff:1,wait:1}); assert.deepEqual(D.cmp.press,{same:1,diff:0,wait:0}); assert.deepEqual(D.cmp.size,{same:1,diff:0,wait:0}); assert.deepEqual(D.cmp.thesis,{same:1,diff:0,wait:0});
  assert.equal(D.diffs.length,1); assert.equal(D.diffs[0].key,'news|n2|AAPL|5'); assert.ok(Math.abs(D.diffs[0].theirs-D.diffs[0].ours-1)<0.02);
  const out=s.db.prepare("select * from sp_out where key=?").get(`AAPL|${good.d0}|5t|SPY`); assert.ok(out&&out.bret!=null&&out.src==='quotes','one outcome with its benchmark and its source');
  assert.equal(D.clean,0,'a night with a difference is not a clean night'); assert.match(lines[0],/^spine: 5 securities/);

  // the same night again: nothing is written twice, and a difference that was settled stays as it was found
  const n0=s.db.prepare('select count(*) n from sp_out').get().n, D2=await spineTask(s,{now:new Date('2026-12-23T02:40:00Z')});
  assert.equal(D2.ev.added,0); assert.equal(D2.ev.n,10); assert.equal(D2.out.n,n0); assert.deepEqual(D2.cmp,D.cmp); assert.equal(D2.runs.length,1);
  assert.throws(()=>s.db.prepare("update sp_ev set kind='x'").run(),/append-only/);
  // an admin gets the counts, not the names; a person who left takes their lines with them
  const V=spineView(s,s.userById(a.id)); assert.equal(V.secs.noSeries,1); assert.equal(V.diffs,1); assert.deepEqual(spineView(s,s.userById(o.id)).secs.noSeries,['TLV:1159094']);
  s.removeUser(f.id); const D3=await spineTask(s,{now:new Date('2026-12-24T01:40:00Z')}); assert.equal(s.db.prepare('select count(*) n from sp_ev where uid=?').get(f.id).n,0); assert.equal(D3.runs.length,2); assert.equal(D3.clean,1,'an old difference does not spoil a night that added none');
  assert.deepEqual(spineView(new Store(':memory:'),null),{at:null})});

test('the job is on the clock, watched, and never paused; a numbered Tel Aviv security gets closes when the map names it',()=>{
  const j=SCHEDULE.find(x=>x.name==='spine'); assert.ok(j&&j.lane==='spine'); assert.ok(j.when({h:3,min:40})&&!j.when({h:3,min:41})); assert.ok(!PULLS.has('spine')); assert.equal(EXPECT.spine,26);
  assert.ok(fs.readFileSync(new URL('../server/tasks.js',import.meta.url),'utf8').includes('(/^\\d{5,9}$/.test(s)&&map[s])'))});
