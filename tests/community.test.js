// 20.12: the community: what a thesis locks and how it is measured, that nobody's portfolio is in any answer, the reports'
// quarantine, and an account's traces on deletion. No network: prices and series are stand-ins.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {Store} from '../server/store.js';
import {legReturn, measure, isHit, communityTask, communitySchema, benchOf, calib, qPoints, qClose, quarterOf, liquid, jumpy, _setCaps, QUIET, QUIET_N, guessDay, guessRet, heldClose, PROVEN, SYS_ROOMS, ilAt, afterQuiet} from '../server/community.js';
import {pathsOf} from '../server/pulse.js';
import {ilParts} from '../shared/market.js';

const near=(a,b,m)=>assert.ok(Math.abs(a-b)<1e-9,`${m||''} ${a} ≠ ${b}`);
const D=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);

test('a leg is measured from the locked price, also when the series was adjusted for a split or is in agorot', ()=>{
  const L={px:102,day:'2026-01-05',prev:100,prevDay:'2026-01-02'}, bars=[{d:'2026-01-02',c:100},{d:'2026-01-05',c:103},{d:'2026-02-04',c:112.2},{d:'2026-02-05',c:200}];
  near(legReturn(L,bars,'2026-02-04').ret,0.1); assert.equal(legReturn(L,bars,'2026-02-04').day,'2026-02-04');
  near(legReturn(L,bars.map(b=>({d:b.d,c:b.c/4})),'2026-02-04').ret,0.1,'a 4 for 1 split'); near(legReturn(L,bars.map(b=>({d:b.d,c:b.c*100})),'2026-02-04').ret,0.1,'agorot');
  near(legReturn({...L,prevDay:null},bars,'2026-02-04').ret,0.1,'without the day of the close before');
  assert.equal(legReturn(L,bars.slice(0,2),'2026-02-04'),null,'the day of the post itself is not a result'); assert.equal(legReturn(L,[],'2026-02-04'),null);
});
test('a thesis is a hit against its index; an index by its own move', ()=>{
  const p={sym:'NVDA',bsym:'IDX:SPX',px:100,px_day:'2026-01-05',prev:100,prev_day:'2026-01-02',bpx:50,bpx_day:'2026-01-05',bprev:50,bprev_day:'2026-01-02'};
  const a=[{d:'2026-01-02',c:100},{d:'2026-02-04',c:105}], b=[{d:'2026-01-02',c:50},{d:'2026-02-04',c:55}], m=measure(p,a,b,'2026-02-04'); near(m.ret,.05); near(m.bret,.1); near(m.ex,-.05);
  assert.equal(isHit('bull',m.ex),false,'it rose, and less than the index'); assert.equal(isHit('bear',m.ex),true);
  const i=measure({...p,sym:'IDX:TA125',bsym:'IDX:TA125'},a,null,'2026-02-04'); near(i.ex,.05); assert.equal(i.bret,null);
  assert.equal(benchOf('TLV:LUMI'),'IDX:TA125'); assert.equal(benchOf('IDX:TA35'),'IDX:TA125'); assert.equal(benchOf('NVDA'),'IDX:SPX');
});

async function site(run){
  const {createApp}=await import('../server/index.js'); const store=new Store(':memory:'), mk=(n,role)=>store.addUser({email:n+'@example.com',password:n+'-pass-12345',role});
  const U={owner:mk('owner','owner'),a:mk('anna','friend'),b:mk('beni','friend'),c:mk('carl','friend'),d:mk('dora','friend')};
  // 21.12: the site's quiet hours (on from midnight to 9:00 unless set) would hold the notices by the clock the tests run at; off here,
  // and tried on their own below
  for(const u of Object.values(U))store.setDoc(pathsOf(u).settings,{pulse:{quiet:{on:false}}});
  const app=createApp({store,siteDir:new URL('../site',import.meta.url).pathname,jobs:false}); let px=182.4, down=false;
  app.locals.cmChart=async t=>{if(down)throw new Error('HTTP 500'); return t==='^GSPC'?{px:6000,prev:5990,prevDate:D(-1),closeDate:D(0),ccy:'USD',time:Date.now()}:{px,prev:180,prevDate:D(-1),closeDate:D(0),ccy:'USD',time:Date.now()}}; app.locals.cmQuote=app.locals.cmChart; app.locals.cmBars=async()=>[];
  const srv=http.createServer(app); await new Promise(r=>srv.listen(0,r)); const base='http://127.0.0.1:'+srv.address().port+'/api/';
  try{const ck={}; for(const [k,n] of [['owner','owner'],['a','anna'],['b','beni'],['c','carl'],['d','dora']]){const r=await fetch(base+'login',{method:'POST',headers:{'content-type':'application/json','x-tc':'1'},body:JSON.stringify({email:n+'@example.com',password:n+'-pass-12345'})}); ck[k]=(r.headers.get('set-cookie')||'').split(';')[0]}
    const call=(w,m,p,body)=>fetch(base+'community/'+p,{method:m,headers:{...(body?{'content-type':'application/json'}:{}),'x-tc':'1',cookie:ck[w]||''},...(body?{body:JSON.stringify(body)}:{})}).then(async r=>({s:r.status,j:await r.json()}));
    await run({store,U,call,join:(w,h)=>call(w,'PUT','me',{handle:h,agree:true}),setPx:x=>{px=x},setDown:x=>{down=x}})}
  finally{srv.closeAllConnections(); srv.close()}}
const TH={kind:'thesis',title:'מובילה בתשתיות ל-AI',sym:'NVDA',name:'NVIDIA',sent:'bull',hz:90,holds:true,conf:70};

test('a thesis: the price is locked by the server, the rules are kept, and it cannot be taken back', ()=>site(async({store,U,call,join,setPx,setDown})=>{
  assert.equal((await call('x','GET','feed')).s,401,'signed out');
  assert.equal((await call('a','POST','post',TH)).j.error.code,'no_profile');
  assert.equal((await call('a','PUT','me',{handle:'משקיע_ערך'})).s,400,'the rules are agreed to first'); assert.equal((await join('a','משקיע_ערך')).s,200);
  assert.equal((await join('b','משקיעערך')).s,400,'the same name with or without the underscore'); assert.equal((await join('b','תיק_ציק')).s,400,'not the house\'s name'); assert.equal((await join('b','Beni')).s,200);
  for(const bad of [{sym:null},{sent:null},{hz:45},{holds:undefined},{conf:undefined},{conf:40},{conf:101},{conf:72.5},{title:'קצר'},{sym:'5101234'},{sym:'IDX:ZZZ'}])assert.equal((await call('a','POST','post',{...TH,...bad})).s,400,JSON.stringify(bad));
  setDown(true); assert.equal((await call('a','POST','post',TH)).s,502,'no price, no thesis'); setDown(false);
  let r=await call('a','POST','post',{...TH,px:1,due:'2020-01-01'}); assert.equal(r.s,200); const id=r.j.post.id; assert.equal(r.j.post.px,182.4,'the server\'s price, not the sender\'s'); assert.equal(r.j.post.bench,'S&P 500'); assert.ok(r.j.post.due>D(80)); setPx(500);
  assert.equal((await call('b','GET','post?id='+id)).j.post.px,182.4); assert.equal((await call('a','POST','post',TH)).s,400,'the same call twice'); assert.equal((await call('a','DELETE','post?id='+id)).s,403); assert.equal((await call('b','DELETE','post?id='+id)).s,404);
  // the feeds: one's own securities, by what one holds or follows
  assert.equal((await call('b','GET','feed?tab=mine')).j.nosyms,true);
  store.setDoc('watch/'+U.b.id,{marks:['NVDA']}); assert.equal((await call('b','GET','feed?tab=mine')).j.nosyms,true,'the owner of 21.12: the watchlist is not holdings'); assert.equal((await call('b','GET','morning')).j.syms,0,'nor in the morning card');
  store.setDoc(`data/users/${U.b.id}/portfolio`,{positions:[{sym:'NVDA',qty:7777,ccy:'USD'}],cash:[]});
  r=await call('b','GET','feed?tab=mine'); assert.equal(r.j.posts.length,1); assert.ok(!/7777|@example\.com/.test(JSON.stringify(r.j))&&!JSON.stringify(r.j).includes(U.a.id),'no amounts, no e-mail, no account id');
  assert.equal((await call('b','GET','feed?tab=following')).j.posts.length,0); await call('b','POST','mark',{kind:'follow',target:'משקיע_ערך'}); assert.equal((await call('b','GET','feed?tab=following')).j.posts.length,1);
  for(const [k,v] of [['sent=bear',0],['sent=bull',1],['kind=question',0]])assert.equal((await call('b','GET','feed?tab=hot&'+k)).j.posts.length,v,k);
  r=await call('b','POST','comment',{post:id,text:'מה עם התחרות?'}); await call('a','POST','comment',{post:id,text:'עדכון: הדוח יצא',parent:r.j.id}); r=await call('b','GET','notes'); assert.deepEqual(r.j.notes.map(n=>n.kind),['reply']);
  assert.deepEqual((await call('a','GET','notes')).j.notes.map(n=>n.kind).sort(),['comment','follow']); assert.equal((await call('a','GET','me')).j.unread,0,'read');
  assert.equal((await call('b','GET','asset?sym=NVDA')).j.mood.bull,null,'one person is not a community');
  // the account goes with all it left here
  store.removeUser(U.a.id); for(const t of ['cm_profiles','cm_posts','cm_comments'])assert.equal(store.db.prepare(`select count(*) n from ${t} where uid=?`).get(U.a.id).n,0,t); assert.equal(store.db.prepare('select count(*) n from cm_comments').get().n,0,'and what was written under it'); assert.equal((await call('b','GET','notes')).j.notes.length,0);
}));

test('three people reporting one person: what they write next waits for a moderator; a friend is not one', ()=>site(async({call,join})=>{
  for(const [w,h] of [['owner','Boss'],['a','Anna'],['b','Beni'],['c','Carl'],['d','Dora']])await join(w,h);
  const id=(await call('a','POST','post',{kind:'question',title:'מניה חמה, כולם לקנות'})).j.post.id, rep=w=>call(w,'POST','report',{target:id,reason:'pump'});
  await rep('b'); await rep('b'); await rep('c'); let p=(await call('a','POST','post',{kind:'question',title:'שאלה שנייה שלי'})).j.post; assert.equal(p.status,'live','two people are not enough');
  await rep('d'); p=(await call('a','POST','post',{kind:'question',title:'שאלה שלישית שלי'})).j.post; assert.equal(p.status,'wait');
  assert.equal((await call('b','GET','post?id='+p.id)).s,404,'others do not see it'); assert.equal((await call('a','GET','post?id='+p.id)).s,200,'the writer does, marked as waiting'); assert.equal((await call('b','GET','mod')).s,403);
  assert.equal((await call('a','POST','post',{kind:'question',title:'שאלה רביעית שלי'})).s,429,'a newcomer\'s day');
  const M=(await call('owner','GET','mod')).j; assert.equal(M.items.length,2); assert.equal(M.items.find(x=>x.id===id).reports.pump,3); assert.deepEqual(M.held,['Anna']);
  await call('owner','POST','mod',{target:p.id,act:'ok'}); await call('owner','POST','mod',{target:id,act:'remove'}); await call('owner','POST','mod',{target:'Anna',act:'release'});
  assert.equal((await call('b','GET','post?id='+p.id)).s,200); assert.equal((await call('b','GET','post?id='+id)).s,404); assert.equal((await call('owner','GET','mod')).j.held.length,0);
}));

test('the nightly run: an open thesis is tracked, one whose time is over gets its result once, a security that stopped is not called a miss', async()=>{
  const store=new Store(':memory:'); communitySchema(store); const ins=(id,sym,sent,due)=>store.db.prepare("insert into cm_posts(id,uid,kind,title,sym,skey,sent,hz,holds,at,px,ccy,px_day,prev,prev_day,bsym,bpx,bprev,bprev_day,bpx_day,due,status,t_state) values(?,'u','thesis','t',?,?,?,30,0,?,100,'USD','2026-01-05',100,'2026-01-02','IDX:SPX',50,50,'2026-01-02','2026-01-05',?,'live','open')").run(id,sym,sym,sent,'2026-01-05T15:00:00Z',due);
  ins('p1','AAA','bull','2026-02-04'); ins('p2','AAA','bull','2026-06-04'); ins('p3','GONE','bull','2026-02-04');
  const bars=async t=>t==='^GSPC'?[{d:'2026-01-02',c:50},{d:'2026-02-04',c:51}]:t==='GONE'?[{d:'2026-01-02',c:100},{d:'2026-01-10',c:10}]:[{d:'2026-01-02',c:100},{d:'2026-02-04',c:110}], go=now=>communityTask(store,{now:new Date(now),bars,pause:0}), st=id=>store.db.prepare('select t_state s, t_ex x from cm_posts where id=?').get(id);
  assert.deepEqual(await go('2026-02-05T00:50:00+02:00'),{read:3,open:3,closed:1,waiting:1}); assert.equal(st('p1').s,'hit'); near(st('p1').x,.08); assert.equal(st('p2').s,'open'); near(st('p2').x,.08); assert.equal(st('p3').s,'open');
  await go('2026-02-06T00:50:00+02:00'); assert.equal(store.db.prepare("select count(*) n from cm_notes where post='p1'").get().n,1,'told once'); await go('2026-03-10T00:50:00+02:00'); assert.equal(st('p3').s,'void');
});

// ---- 21.12 (the owner's mockup of the community, eight screens): each screen's server part, and its empty state ----
test('the calibration, the points of a question, its day, the quarter, what is liquid and what is an unusual move (pure)', ()=>{
  assert.equal(calib([{conf:70,hit:1}]).score,null,'not from one');
  const L=[...Array(7).fill({conf:70,hit:1}),...Array(3).fill({conf:70,hit:0})]; assert.deepEqual([calib(L).score,calib(L).hit,calib(L).conf],[100,70,70],'said 70, right in 70');
  const O=Array(5).fill({conf:90,hit:0}).concat(Array(5).fill({conf:90,hit:1})); assert.equal(calib(O).score,20,'said 90, right in 50: forty points apart'); assert.equal(calib(O).over,true);
  assert.equal(qPoints('yes',50,true),0); assert.equal(qPoints('yes',100,true),25); assert.equal(qPoints('yes',100,false),-75); assert.equal(qPoints('no',80,false),21); assert.deepEqual([qPoints('yes',0,true),qPoints('no',0,true),qPoints('no',0,false)],[10,-10,10],'22.12: yes or no only, ten either way');
  assert.equal(qClose('2026-12-21'),'2027-01-01','a Monday: five days on is Saturday, so the Friday after it (a holiday in New York: its answer is the close before)');
  assert.equal(qClose('2026-12-25'),'2027-01-01'); assert.equal(quarterOf('2026-12-21'),'2026-Q4'); assert.equal(quarterOf('2027-04-01'),'2027-Q2');
  _setCaps({NVDA:{k:'S',cap:5e6},TINY:{k:'S',cap:50},'TLV:LUMI':{k:'T',cap:111110}});
  assert.ok(liquid('IDX:SPX')&&liquid('SPY')&&liquid('NVDA')&&liquid('TLV:LUMI')); assert.ok(!liquid('TINY')&&!liquid('UNKNOWN')&&!liquid('IDX:ZZZ'));
  assert.ok(jumpy('TINY',-12)&&jumpy('UNKNOWN',15)); assert.ok(!jumpy('TINY',4)&&!jumpy('NVDA',12)&&!jumpy('IDX:RUT',12)&&!jumpy('TINY',null));
});

test('the profile shows no followers; a thesis has a confidence, closes with what was learned, and counts in the season and the calibration', ()=>site(async({store,U,call,join})=>{
  await join('a','Anna'); await join('b','Beni'); await call('b','POST','mark',{kind:'follow',target:'Anna'});
  let u=(await call('b','GET','user?h=Anna')).j.user; assert.ok(!('followers' in u)&&!('follows' in u),'no count of followers'); assert.equal(u.rec.closed,0); assert.equal(u.rec.cal.score,null,'the empty state: no score');
  const id=(await call('a','POST','post',{kind:'thesis',title:'מובילה בתשתיות ל-AI',sym:'NVDA',sent:'bull',hz:30,holds:false,conf:80})).j.post.id;
  assert.equal((await call('a','POST','close',{id,learned:'למדתי משהו חשוב'})).j.error.code,'not_due','not before its day');
  const q=new Date(); store.db.prepare("update cm_posts set t_state='hit', t_ret=0.1, t_ex=0.04, t_day=?, due=? where id=?").run(q.toISOString().slice(0,10),q.toISOString().slice(0,10),id);
  let p=(await call('b','GET','post?id='+id)).j.post; assert.equal(p.conf,80); assert.equal(p.learned,null); assert.ok(Math.abs(p.t.cpx-182.4*1.1)<1e-6,'the close in the locked price\'s terms');
  assert.equal((await call('b','POST','close',{id,learned:'לא שלי בכלל'})).s,404,'only its writer'); assert.equal((await call('a','POST','close',{id,learned:'קצר'})).s,400,'what was learned is required');
  assert.equal((await call('a','POST','close',{id,learned:'הדוח הרבעוני היה המפתח'})).j.post.learned,'הדוח הרבעוני היה המפתח'); assert.equal((await call('a','POST','close',{id,learned:'ניסיון לשנות בדיעבד'})).j.error.code,'locked');
  const S=(await call('b','GET','season')).j; assert.equal(S.rows.length,1); assert.deepEqual([S.rows[0].handle,S.rows[0].hits,S.rows[0].closed],['Anna',1,1]); assert.equal(S.me,null);
  assert.equal((await call('b','GET','season?q=2020-Q1')).j.rows.length,0,'an empty season');
  for(const k of ['followers','follows'])assert.ok(!JSON.stringify((await call('b','GET','feed?tab=hot')).j).includes(`"${k}"`),k);
}));

test('the quiet settings: quiet from the first moment, and a switch that is off stops its notices', ()=>site(async({call,join})=>{
  assert.deepEqual((await call('a','GET','prefs')).j.prefs,{...QUIET,...QUIET_N},'the defaults, before joining'); assert.equal(QUIET.general,false); assert.equal(QUIET.digest,true);
  await join('a','Anna'); await join('b','Beni'); assert.equal((await call('a','PUT','prefs',{dm:false,general:true,bogus:true})).j.prefs.dm,false);
  const pr=(await call('a','GET','prefs')).j.prefs; assert.equal(pr.general,true); assert.ok(!('bogus' in pr));
  await call('b','POST','mark',{kind:'follow',target:'Anna'}); assert.equal((await call('a','GET','notes')).j.notes.length,0,'a follow is under the personal switch, which is off');
}));

test('the questions: from one\'s liquid securities and the indices, a vote with a confidence that locks, answered by the close of its day', ()=>site(async({store,U,call,join})=>{
  _setCaps({NVDA:{k:'S',cap:5e6},TINY:{k:'S',cap:50}}); await join('a','Anna');
  let j=(await call('a','GET','questions')).j; assert.equal(j.questions.length,0,'the empty state: no series yet, no question made up'); assert.equal(j.held,0);
  const d=[...Array(5)].map((_,i)=>new Date(Date.now()-(4-i)*864e5).toISOString().slice(0,10)); for(const [s,c] of [['IDX:SPX',6000],['IDX:TA125',2500],['NVDA',180],['TINY',2]])store.db.prepare('insert into cm_px(sym,d,c,at) values(?,?,?,?)').run(s,JSON.stringify(d),JSON.stringify([c,c,c,c,c]),new Date().toISOString());
  store.setDoc(`data/users/${U.a.id}/portfolio`,{positions:[{sym:'NVDA',qty:5,ccy:'USD'},{sym:'TINY',qty:5,ccy:'USD'}],cash:[]});
  j=(await call('a','GET','questions')).j; assert.deepEqual(j.questions.map(x=>x.sym).sort(),['IDX:SPX','IDX:TA125','NVDA'],'not on a small share'); assert.equal(j.held,1);
  const x=j.questions.find(x=>x.sym==='NVDA'); assert.equal(x.thr,180); assert.equal(x.yes,null,'no bar under three voters'); assert.ok(x.open); assert.deepEqual(j.questions.map(q=>[q.sym,q.held]).sort(),[['IDX:SPX',false],['IDX:TA125',false],['NVDA',true]],'the tag of a question on what one holds');
  assert.equal((await call('b','POST','vote',{q:x.id,side:'yes',conf:70})).j.error.code,'no_profile');
  for(const bad of [{side:'maybe'},{}])assert.equal((await call('a','POST','vote',{q:x.id,...bad})).s,400);
  assert.equal((await call('a','POST','vote',{q:x.id,side:'yes',conf:80})).j.question.mine.conf,0,'22.12: a confidence that is sent is not kept'); assert.equal((await call('a','POST','vote',{q:x.id,side:'no',conf:90})).j.error.code,'locked');
  for(const [w,h] of [['b','Beni'],['c','Carl']]){await join(w,h); await call(w,'POST','vote',{q:x.id,side:w==='b'?'no':'yes',conf:60})}
  assert.equal((await call('a','GET','questions')).j.questions.find(q=>q.id===x.id).yes,67,'the share of yes votes: two of three');
  // its day is over: the close of that day answers it
  store.db.prepare("update cm_q set closes=?, made=? where id=?").run(d[3],d[0],x.id); const bars=async t=>t==='NVDA'?d.map((dd,i)=>({d:dd,c:i===3?190:180})):[];
  await communityTask(store,{now:new Date(),bars,pause:0}); const r=store.db.prepare('select state, res from cm_q where id=?').get(x.id); assert.deepEqual([r.state,r.res],['yes',190]);
  j=(await call('a','GET','questions')).j; assert.equal(j.rep.pts,10); assert.equal(j.rep.answered,1); assert.equal(j.rep.cal.n,0,'a yes/no vote is not in the calibration'); assert.equal(j.questions.find(q=>q.id===x.id).state,'yes','kept in the list once answered');
  assert.equal((await call('b','GET','notes')).j.notes[0].kind,'qres');
}));

test('the rooms: open by style, private by invitation; a room\'s thesis is locked and seen by its members only', ()=>site(async({call,join})=>{
  for(const [w,h] of [['owner','Boss'],['a','Anna'],['b','Beni'],['c','Carl']])await join(w,h);
  let j=(await call('a','GET','rooms')).j; assert.deepEqual([j.mine.length,j.invites.length,j.open.length],[0,0,0],'the empty state: no rooms made up');
  assert.equal((await call('a','POST','room',{name:'חדר ערך',day:4,time:'20:30'})).j.error.code,'not_a_room','an open room is one of the existing rooms'); assert.equal((await call('a','POST','room',{name:'ערך לטווח ארוך',day:4})).s,400,'a weekly meeting is required');
  const open=(await call('a','POST','room',{name:'ערך לטווח ארוך',day:4,time:'20:30'})).j.room; assert.deepEqual([open.day,open.time,open.priv,open.size,open.role,open.name,open.style],[4,'20:30',false,1,'owner','ערך לטווח ארוך','value']);
  assert.equal((await call('b','POST','room/slot',{id:open.id,day:5,time:'10:00'})).s,403,'the time is the manager\'s alone'); assert.equal((await call('a','POST','room/slot',{id:open.id,day:5,time:'10:00'})).j.room.day,5);
  assert.equal((await call('a','POST','room',{name:'DCA בלי דרמה',day:1,time:'09:00'})).s,429,'one room a week');
  assert.equal((await call('b','GET','rooms')).j.open.length,1); await call('b','POST','room/join',{id:open.id}); assert.equal((await call('b','GET','room?id='+open.id)).j.members.length,2);
  const priv=(await call('owner','POST','room',{name:'חדר פרטי',priv:true,day:0,time:'21:00'})).j.room; assert.equal(priv.max,30);
  assert.equal((await call('c','GET','room?id='+priv.id)).s,404,'a private room is not seen'); assert.equal((await call('c','POST','room/join',{id:priv.id})).s,404,'nor joined uninvited');
  assert.equal((await call('a','POST','room/invite',{id:priv.id,h:'Carl'})).s,403,'only its opener invites'); await call('owner','POST','room/invite',{id:priv.id,h:'Carl'});
  assert.equal((await call('c','GET','rooms')).j.invites.length,1); assert.equal((await call('c','GET','notes')).j.notes[0].kind,'invite'); await call('c','POST','room/join',{id:priv.id});
  const t=(await call('c','POST','post',{...TH,room:priv.id})).j.post; assert.equal(t.room,priv.id); assert.equal(t.px,182.4,'locked like any thesis');
  assert.equal((await call('b','GET','post?id='+t.id)).s,404,'not seen outside the room'); assert.equal((await call('owner','GET','post?id='+t.id)).s,200,'seen by a member');
  assert.equal((await call('c','GET','feed?tab=following')).j.posts.length,0,'a room\'s thesis stays in the room'); assert.equal((await call('b','POST','post',{...TH,room:priv.id})).s,403);
  assert.equal((await call('a','GET','user?h=Carl')).j.user.rec.open,1,'and counts in the writer\'s record');
}));

test('personal messages: locked until both follow, a block ends the conversation and the follows, a message is reported from inside', ()=>site(async({call,join})=>{
  for(const [w,h] of [['owner','Boss'],['a','Anna'],['b','Beni']])await join(w,h);
  assert.deepEqual((await call('a','GET','dms')).j,{mutual:[],pending:[],convs:[]},'the empty state');
  await call('a','POST','mark',{kind:'follow',target:'Beni'}); let j=(await call('a','GET','dm?h=Beni')).j; assert.equal(j.open,false); assert.equal(j.user.mutual,false);
  assert.equal((await call('a','POST','dm',{h:'Beni',text:'שלום'})).j.error.code,'not_mutual');
  await call('b','POST','mark',{kind:'follow',target:'Anna'}); assert.equal((await call('a','GET','dm?h=Beni')).j.open,true); assert.deepEqual((await call('a','GET','dms')).j.mutual,['Beni']);
  const m=(await call('a','POST','dm',{h:'Beni',text:'מה דעתך על NVDA?'})).j.id; assert.equal((await call('b','GET','me')).j.dms,1); j=(await call('b','GET','dm?h=Anna')).j; assert.equal(j.messages.length,1); assert.equal((await call('b','GET','me')).j.dms,0,'read');
  assert.equal((await call('a','POST','report',{target:m,reason:'abuse'})).s,400,'not one\'s own'); assert.equal((await call('owner','POST','report',{target:m,reason:'abuse'})).s,404,'not by someone outside the conversation');
  assert.equal((await call('b','POST','report',{target:m,reason:'abuse'})).s,200); assert.ok((await call('owner','GET','mod')).j.items.some(x=>x.id===m),'to the moderators');
  await call('b','POST','block',{h:'Anna'}); j=(await call('a','GET','dm?h=Beni')).j; assert.equal(j.open,false); assert.equal(j.user.following,false,'the follows end both ways'); assert.equal((await call('b','GET','dm?h=Anna')).j.user.blocked,true);
  assert.equal((await call('a','POST','mark',{kind:'follow',target:'Beni'})).j.error.code,'blocked'); assert.equal((await call('a','POST','dm',{h:'Beni',text:'עוד'})).j.error.code,'not_mutual');
  await call('a','POST','post',{kind:'question',title:'שאלה שלי על השוק'}); assert.equal((await call('b','GET','feed?tab=hot&kind=')).j.posts.length,0); assert.ok(!(await call('b','GET','user?h=Anna')).j.posts.length,'nothing of who one blocked');
}));

test('the morning card and the hot theses: counts of others on one\'s securities, and the writer\'s record weighs before the likes', ()=>site(async({store,U,call,join})=>{
  for(const [w,h] of [['a','Anna'],['b','Beni'],['c','Carl']])await join(w,h);
  assert.deepEqual((await call('a','GET','morning')).j,{syms:0,theses:0,open:0,mood:[],closed:0,qsoon:0},'the empty state: no securities, nothing made up');
  store.setDoc(`data/users/${U.a.id}/portfolio`,{positions:[{sym:'NVDA',qty:9,ccy:'USD'}],cash:[]});
  const x=(await call('b','POST','post',TH)).j.post.id; await call('c','POST','post',{...TH,sym:'AAPL',name:'Apple'});
  const M=(await call('a','GET','morning')).j; assert.deepEqual([M.syms,M.theses,M.open],[1,1,1]); assert.ok(!JSON.stringify(M).includes('9'),'no amount');
  // Carl has five measured hits; Beni's thesis has a like. Carl's is first
  for(let i=0;i<5;i++)store.db.prepare("insert into cm_posts(id,uid,kind,title,sym,skey,sent,hz,holds,at,px,bsym,due,status,t_state,t_ex,conf) values(?,?,'thesis','t','MSFT','MSFT','bull',30,0,?,1,'IDX:SPX','2026-01-01','live','hit',.05,90)").run('px'+i,U.c.id,'2026-01-01T00:00:00Z');
  await call('a','POST','mark',{kind:'like',target:x}); const H=(await call('a','GET','feed?tab=hot')).j.posts; assert.equal(H[0].by.handle,'Carl'); assert.equal(H[0].by.rec.hit,100);
  assert.equal(H[0].by.rec.cal.score,80,'said 90, right in 100');
}));

// ---- 21.12 (the owner's commands "ניחוש יומי" and "מודל פרסום ודירוג", and the tags' definitions) ----
test('the day a guess is about, and its measure against the price at the moment of guessing (pure)', ()=>{
  const at=(iso,tz)=>new Date(iso+(tz||'+02:00'));
  assert.equal(guessDay('IDX:SPX',at('2026-12-21T20:00:00')),'2026-12-21','a Monday evening in Israel: New York trades until 23:00');
  assert.equal(guessDay('IDX:SPX',at('2026-12-21T23:30:00')),'2026-12-22','after the close: the next session');
  assert.equal(guessDay('NVDA',at('2026-12-24T21:00:00')),'2026-12-28','an early close at 13:00 New York (20:00 here), then Christmas and the weekend');
  assert.equal(guessDay('TLV:LUMI',at('2026-12-21T16:00:00')),'2026-12-21'); assert.equal(guessDay('IDX:TA125',at('2026-12-21T18:00:00')),'2026-12-22');
  assert.equal(guessDay('IDX:TA35',at('2026-12-25T15:00:00')),'2026-12-28','Friday after 14:00: Monday');
  const bars=[{d:'2026-12-18',c:100},{d:'2026-12-21',c:103}]; assert.ok(Math.abs(guessRet({px:102,prev:100,prev_day:'2026-12-18'},bars,'2026-12-21')-(103/102-1))<1e-9);
  assert.ok(Math.abs(guessRet({px:102,prev:100,prev_day:'2026-12-18'},bars.map(b=>({d:b.d,c:b.c*100})),'2026-12-21')-(103/102-1))<1e-9,'agorot');
  assert.equal(guessRet({px:102,prev:100,prev_day:'2026-12-18'},bars,'2026-12-22'),null,'not before its close'); assert.equal(guessRet({px:102,prev:100,prev_day:null},bars,'2026-12-21'),null);
});

test('the daily guess: five a day, liquid only, locked with its time; the results the next morning, anonymous for everyone and one\'s own in the profile', ()=>site(async({store,U,call,join})=>{
  _setCaps({NVDA:{k:'S',cap:5e6},TINY:{k:'S',cap:50},AAPL:{k:'S',cap:4e6},MSFT:{k:'S',cap:4e6}});
  let j=(await call('a','GET','guesses')).j; assert.equal(j.left,5); assert.deepEqual(j.cands.map(c=>c.sym),['IDX:SPX','IDX:NDX','IDX:TA125','IDX:TA35'],'the empty state: the indices, nothing made up'); assert.deepEqual([j.results.length,j.history.length,j.rec.n],[0,0,0]);
  assert.equal((await call('a','POST','guess',{sym:'NVDA',side:'up',conf:70})).j.error.code,'no_profile'); for(const [w,h] of [['a','Anna'],['b','Beni'],['c','Carl'],['d','Dora']])await join(w,h);
  for(const bad of [{sym:'TINY',side:'up',conf:70},{sym:'NVDA',side:'flat',conf:70},{sym:'NVDA',side:'up'},{sym:'NVDA',side:'up',conf:20}])assert.equal((await call('a','POST','guess',bad)).s,400,JSON.stringify(bad));
  const g=(await call('a','POST','guess',{sym:'NVDA',side:'up',conf:70})).j.guess; assert.equal(g.px,182.4,'the line: the price at the moment'); assert.ok(Date.now()-Date.parse(g.at)<5000,'with its time');
  assert.equal((await call('a','POST','guess',{sym:'NVDA',side:'down',conf:90})).j.error.code,'locked');
  for(const s of ['IDX:SPX','AAPL','MSFT','IDX:NDX'])assert.equal((await call('a','POST','guess',{sym:s,side:'up',conf:60})).s,200,s);
  assert.equal((await call('a','POST','guess',{sym:'IDX:TA125',side:'up',conf:60})).j.error.code,'rate_limited','five a day'); assert.equal((await call('a','GET','guesses')).j.left,0);
  for(const w of ['b','c'])await call(w,'POST','guess',{sym:'NVDA',side:w==='b'?'down':'up',conf:80});
  // the day ends: move the guesses one day back, and the night measures them against that day's close
  const gday=store.db.prepare("select gday from cm_guess where sym='NVDA' limit 1").get().gday, D=new Date(Date.parse(gday)-864e5).toISOString().slice(0,10), P=new Date(Date.parse(gday)-3*864e5).toISOString().slice(0,10);
  store.db.prepare('update cm_guess set gday=?, prev_day=?').run(D,P); const bars=async t=>t==='NVDA'?[{d:P,c:180},{d:D,c:190}]:[{d:P,c:100},{d:D,c:100}];
  const night=new Date(Date.parse(new Date(Date.now()+864e5+2*36e5).toISOString().slice(0,10)+'T00:50:00+02:00'));   // tomorrow's run: its notice is for 8:01 then
  await communityTask(store,{now:night,bars,pause:0}); assert.equal((await call('a','GET','notes')).j.notes.filter(n=>n.kind==='guess').length,0,'not before the morning digest');
  store.db.prepare("update cm_notes set at=? where kind='guess'").run(new Date(Date.now()-1000).toISOString()); const N=(await call('a','GET','notes')).j.notes.find(n=>n.kind==='guess'); assert.deepEqual([N.n,N.m],[1,5],'one right of five: the four others closed a little under the price at the moment of guessing');
  j=(await call('d','GET','guesses')).j; const r=j.results.find(x=>x.sym==='NVDA'); assert.equal(r.n,3); assert.equal(r.right,67); assert.ok(Math.abs(r.dret-(190/180-1))<1e-9,'the day\'s own move');
  assert.ok(!/Anna|Beni|Carl/.test(JSON.stringify(j.results)),'nobody\'s name in the summary');
  assert.equal((await call('d','GET','user?h=Carl')).j.user.rec.guess.n,1,'one\'s own accuracy is in the profile');
}));

test('the tags: "משקיע מוכח" by measured results over time only, a licensed adviser by the site\'s managers only, the DNA by the person\'s choice and without securities', ()=>site(async({store,U,call,join})=>{
  for(const [w,h] of [['owner','Boss'],['a','Anna'],['b','Beni']])await join(w,h);
  const put=(n,o)=>{for(let i=0;i<n;i++)store.db.prepare("insert into cm_posts(id,uid,kind,title,sym,skey,sent,hz,holds,at,px,bsym,due,status,t_state,t_ex,t_day,conf) values(?,?,'thesis','t','MSFT','MSFT','bull',30,0,?,1,'IDX:SPX',?,'live',?,?,?,?)").run('px'+o.k+i,U.a.id,'2026-01-01T00:00:00Z',o.day(i),o.st(i),o.ex,o.day(i),o.conf)};
  put(9,{k:'a',st:i=>i<7?'hit':'miss',ex:.02,conf:75,day:i=>`2026-0${1+Math.floor(i/3)}-1${i%3}`});
  let u=(await call('b','GET','user?h=Anna')).j.user; assert.equal(u.rec.proven,false,'nine are not ten');
  put(1,{k:'b',st:()=>'hit',ex:.02,conf:75,day:()=>'2026-06-01'}); u=(await call('b','GET','user?h=Anna')).j.user; assert.equal(u.rec.proven,true,'ten, over five months, 80% hit, calibrated, above the index');
  store.db.prepare("update cm_posts set t_day='2026-01-10' where uid=?").run(U.a.id); assert.equal((await call('b','GET','user?h=Anna')).j.user.rec.proven,false,'all in one day is not over time');
  assert.equal((await call('a','POST','mod',{act:'advisor',target:'Anna',license:'12345'})).s,403,'not by oneself');
  assert.equal((await call('owner','POST','mod',{act:'advisor',target:'Anna'})).s,400,'the licence checked is required'); await call('owner','POST','mod',{act:'advisor',target:'Anna',license:'12345'});
  u=(await call('b','GET','user?h=Anna')).j.user; assert.equal(u.adv,true); assert.ok(!JSON.stringify(u).includes('12345'),'the licence number stays with the managers');
  store.setDoc(`data/users/${U.b.id}/portfolio`,{positions:[{sym:'SPY',qty:3},{sym:'NVDA',qty:2},{sym:'AAPL',qty:1},{sym:'5130638',qty:9}],cash:[]}); _setCaps({SPY:{k:'E',cap:0},NVDA:{k:'S',cap:5e6},AAPL:{k:'S',cap:4e6}});
  assert.equal((await call('a','GET','user?h=Beni')).j.user.dna,null,'not without the person\'s choice'); await call('b','PUT','me',{bio:'',style:'value',dna:true});
  u=(await call('a','GET','user?h=Beni')).j.user; assert.equal(u.dna,'משולב: קרנות ומניות · ממוקד'); assert.ok(!/SPY|NVDA|AAPL|5130638|\b9\b/.test(JSON.stringify(u)),'no security, no amount');
  assert.equal((await call('b','GET','me')).j.me.dna,true); await call('b','PUT','me',{bio:'',style:'value',dna:false}); assert.equal((await call('a','GET','user?h=Beni')).j.user.dna,null,'and off again');
}));

test('the corrected command: the rooms of the mockup with real members, the digest at one\'s own hour, the site\'s quiet hours, mentor and mentee', ()=>site(async({store,U,call,join})=>{
  await join('a','Anna'); await join('b','Beni');
  let j=(await call('a','GET','rooms')).j; assert.deepEqual(j.fixed.map(r=>r.name),SYS_ROOMS.map(x=>x[1])); assert.deepEqual(j.fixed.map(r=>r.name),['ערך לטווח ארוך','DCA בלי דרמה','מאקרו ישראל','דוחות בלייב']);
  assert.ok(j.fixed.every(r=>r.size===0&&r.sys&&!r.priv&&r.next>=D(-1)&&r.next<=D(8)),'real members, from none; the next meeting within the week'); assert.equal(j.open.length,0,'not listed twice');
  await call('a','POST','room/join',{id:'rs-macro'}); assert.equal((await call('b','GET','rooms')).j.fixed.find(r=>r.id==='rs-macro').size,1,'a real member');
  assert.equal((await call('a','GET','rooms')).j.mine.length,0,'nor among one\'s own'); assert.equal((await call('a','GET','rooms')).j.fixed.find(r=>r.id==='rs-macro').role,'member');
  // the digest at one's own hour
  assert.equal((await call('a','PUT','prefs',{digestH:4})).j.prefs.digestH,8,'out of range is not taken'); assert.equal((await call('a','PUT','prefs',{digestH:6})).j.prefs.digestH,6); assert.equal((await call('a','GET','prefs')).j.prefs.digestH,6,'kept');
  assert.equal(ilAt('2026-12-21',6,1).toISOString(),'2026-12-21T04:01:00.000Z','winter'); assert.equal(ilAt('2026-07-01',8).toISOString(),'2026-07-01T05:00:00.000Z','summer');
  const pq={quiet:{on:true,from:'00:00',to:'09:00'}}; assert.equal(afterQuiet(pq,new Date('2026-12-21T22:50:00Z')).toISOString(),'2026-12-22T07:00:00.000Z','a notice of the night waits for 9:00');
  assert.equal(afterQuiet(pq,new Date('2026-12-21T12:00:00Z')).toISOString(),'2026-12-21T12:00:00.000Z','in the day it comes at once'); assert.equal(+afterQuiet({quiet:{on:false,from:'00:00',to:'09:00'}},new Date('2026-12-21T22:50:00Z')),Date.parse('2026-12-21T22:50:00Z'),'off');
  // mentor and mentee: only with "משקיע מוכח"; the request follows and carries the DNA alone
  await call('a','PUT','me',{bio:'ערך, לאט',style:'value'}); assert.equal((await call('a','PUT','me',{mentor:'offer'})).s,403,'not without the tag');
  for(let i=0;i<10;i++)store.db.prepare("insert into cm_posts(id,uid,kind,title,sym,skey,sent,hz,holds,at,px,bsym,due,status,t_state,t_ex,t_day,conf) values(?,?,'thesis','t','MSFT','MSFT','bull',30,0,?,1,'IDX:SPX',?,'live',?,.02,?,75)").run('pm'+i,U.a.id,'2026-01-01T00:00:00Z',`2026-0${1+Math.floor(i/3)}-1${i%3}`,i<8?'hit':'miss',`2026-0${1+Math.floor(i/3)}-1${i%3}`);
  assert.equal((await call('a','PUT','me',{mentor:'offer'})).s,200); const A=(await call('b','GET','user?h=Anna')).j.user; assert.equal(A.mentor,'offer'); assert.equal(A.bio,'ערך, לאט','the rest of the profile kept'); assert.equal(A.style,'value');
  assert.deepEqual((await call('b','GET','mentors')).j.mentors.map(x=>x.handle),['Anna']); assert.equal((await call('a','POST','mentor',{h:'Beni'})).s,404,'only who offers');
  store.setDoc(`data/users/${U.b.id}/portfolio`,{positions:[{sym:'SPY',qty:3},{sym:'NVDA',qty:2},{sym:'AAPL',qty:1}],cash:[]}); _setCaps({SPY:{k:'E',cap:0},NVDA:{k:'S',cap:5e6},AAPL:{k:'S',cap:4e6}});
  assert.equal((await call('b','POST','mentor',{h:'Anna'})).s,200); assert.equal((await call('b','POST','mentor',{h:'Anna'})).s,409,'once a month');
  assert.equal((await call('b','GET','user?h=Anna')).j.user.following,true,'asking follows the mentor');
  const N=(await call('a','GET','notes')).j.notes.find(n=>n.kind==='mentor'); assert.equal(N.from,'Beni'); assert.equal(N.dna,null,'no DNA while the profile does not show it'); await call('b','PUT','me',{dna:true}); assert.ok((await call('a','GET','notes')).j.notes.find(n=>n.kind==='mentor').dna,'the portfolio\'s DNA, once the asker shows it'); assert.ok((await call('b','POST','clinic',{text:'האם התיק שלי מפוזר מספיק בין הקבוצות?',dna:true})).j.case.dna,'the clinic: the DNA by the asker\'s switch'); assert.ok(!/SPY|NVDA|AAPL|"qty"/.test(JSON.stringify(N)),'no security, no amount');
  await call('a','PUT','prefs',{dm:false}); await call('c','PUT','me',{handle:'Carl',agree:true}); assert.equal((await call('c','POST','mentor',{h:'Anna'})).s,200);
  assert.equal((await call('a','GET','notes')).j.notes.filter(n=>n.kind==='mentor').length,1,'its switch (a personal message) off: no new notice');
  // the quiet hours are the site's own (one setting): a notice in them waits for their end; the bell is silent meanwhile
  const hm=t=>{const P=ilParts(new Date(t)); return String(P.h).padStart(2,'0')+':'+String(P.min).padStart(2,'0')};
  store.setDoc(`data/users/${U.b.id}/settings`,{pulse:{quiet:{on:true,from:hm(Date.now()-36e5),to:hm(Date.now()+2*36e5)}}});
  await call('a','POST','mark',{kind:'follow',target:'Beni'}); assert.equal((await call('b','GET','notes')).j.notes.filter(n=>n.kind==='follow').length,0,'nothing in the quiet hours');
  const me=(await call('b','GET','me')).j; assert.equal(me.quiet,true); assert.equal(me.unread,0); assert.equal(me.dms,0);
  const at=store.db.prepare("select at from cm_notes where uid=? and kind='follow'").get(U.b.id).at; assert.ok(Date.parse(at)>Date.now()+36e5,'it waits for the end of the quiet hours');
  store.db.prepare("update cm_notes set at=? where uid=? and kind='follow'").run(new Date(Date.now()-1000).toISOString(),U.b.id); store.setDoc(`data/users/${U.b.id}/settings`,{pulse:{quiet:{on:false}}});
  assert.equal((await call('b','GET','notes')).j.notes.filter(n=>n.kind==='follow').length,1,'and then comes');
}));

test('the owner of 21.12: in quiet mode the feed shows only proven investors (and one\'s own), with the paging whole', ()=>site(async({store,U,call,join})=>{
  for(const [w,h] of [['a','Anna'],['b','Beni'],['c','Carl']])await join(w,h);
  const put=(uid,k,n,st)=>{for(let i=0;i<n;i++)store.db.prepare("insert into cm_posts(id,uid,kind,title,sym,skey,sent,hz,holds,at,px,bsym,due,status,t_state,t_ex,t_day,conf) values(?,?,'thesis','t','MSFT','MSFT','bull',30,0,?,1,'IDX:SPX',?,'live',?,?,?,?)").run('pq'+k+i,uid,'2026-01-01T00:00:00Z',`2026-0${1+Math.floor(i/2)}-1${i%2}`,st(i),.02,`2026-0${1+Math.floor(i/2)}-1${i%2}`,75)};
  put(U.a.id,'a',10,i=>i<8?'hit':'miss'); put(U.b.id,'b',3,()=>'hit');
  assert.equal((await call('c','GET','user?h=Anna')).j.user.rec.proven,true); assert.equal((await call('c','GET','user?h=Beni')).j.user.rec.proven,false);
  for(const t of ['Anna','Beni'])await call('c','POST','mark',{kind:'follow',target:t}); store.db.prepare("insert into cm_posts(id,uid,kind,title,status,at) values('pqc',?,'post','mine','live','2026-01-02T00:00:00Z')").run(U.c.id);
  const who=async()=>{const j=(await call('c','GET','feed?tab=following')).j; return [j.proven||false,[...new Set(j.posts.map(p=>p.by.handle))].sort()]};
  assert.deepEqual(await who(),[false,['Anna','Beni']],'off by default: everyone I follow (not my own: the owner\'s fix list)');
  assert.equal((await call('c','GET','prefs')).j.prefs.proven,false); await call('c','PUT','prefs',{proven:true}); assert.equal((await call('c','GET','prefs')).j.prefs.proven,true,'kept');
  assert.deepEqual(await who(),[true,['Anna']],'on: the proven only');
  assert.equal((await call('c','GET','feed?tab=saved')).j.proven,undefined,'not on the saved list');
  await call('c','PUT','prefs',{proven:false}); assert.deepEqual(await who(),[false,['Anna','Beni']],'and off again');
  // the owner of 21.12: the thesis card's Hit Rate is the season's. Anna's ten were due in 2026's first half; two more this quarter, one hit
  const today=ilParts(new Date()).iso; for(const [i,st] of [[0,'hit'],[1,'miss']])store.db.prepare("insert into cm_posts(id,uid,kind,title,sym,skey,sent,hz,holds,at,px,bsym,due,status,t_state,t_ex,t_day,conf) values(?,?,'thesis','t','MSFT','MSFT','bull',30,0,?,1,'IDX:SPX',?,'live',?,0.01,?,70)").run('pqs'+i,U.a.id,'2026-01-01T00:00:00Z',today,st,today);
  const ss=(await call('c','GET','user?h=Anna')).j.user.rec.season; assert.deepEqual([ss.closed,ss.hits,ss.hit],[2,1,50],'this quarter only'); assert.equal((await call('c','GET','user?h=Beni')).j.user.rec.season.closed,0);
}));

test('31.12: a sum that says how big a portfolio is, is not published in a post or a comment; a price, percents and millions are', ()=>site(async({call,join})=>{
  await join('a','Anna'); const post=(title,body='')=>call('a','POST','post',{kind:'update',title,body});
  for(const t of ['יש לי 250,000 ₪ בתיק','התיק שלי ₪1,250,000 היום','קניתי ב-$ 45000 היום','הפקדתי 120 אלף שקל החודש','נשארו 10,000 ש"ח במזומן'])assert.equal((await post(t)).j.error?.code,'amount',t);
  assert.equal((await post('שאלה על התיק שלי','הסכום הוא 80,000 דולר')).j.error?.code,'amount','in the text too'); const id=(await post('NVDA נראית יקרה ב-$182.40')).j.post.id;
  assert.equal((await call('a','POST','comment',{post:id,text:'שמתי 30,000 ₪'})).j.error?.code,'amount');
  for(const t of ['היעד שלי הוא $1,050','המדד עבר את 21,500 נקודות','הכנסות של 2.3 מיליון דולר','נמכרו 100,000 יחידות','עלתה 12.5% ל-₪ 3,542'])assert.equal((await call('a','POST','comment',{post:id,text:t})).s,200,t);
}));
test('the owner of 21.12: the anonymous portfolio clinic, a question with no name and no amounts, answered by the proven only', ()=>site(async({store,U,call,join})=>{
  for(const [w,h] of [['a','Anna'],['b','Beni'],['c','Carl']])await join(w,h);
  for(let i=0;i<10;i++)store.db.prepare("insert into cm_posts(id,uid,kind,title,sym,skey,sent,hz,holds,at,px,bsym,due,status,t_state,t_ex,t_day,conf) values(?,?,'thesis','t','MSFT','MSFT','bull',30,0,?,1,'IDX:SPX',?,'live',?,0.02,?,75)").run('kc'+i,U.a.id,'2026-01-01T00:00:00Z',`2026-0${1+Math.floor(i/2)}-1${i%2}`,i<8?'hit':'miss',`2026-0${1+Math.floor(i/2)}-1${i%2}`);
  assert.equal((await call('c','POST','clinic',{text:'יש לי 50,000 ₪ בקרן אחת, זה בסדר?'})).j.error.code,'amount','no amounts');
  let r=await call('c','POST','clinic',{text:'האם התיק שלי מפוזר מספיק? רוב הכסף בקרן מחקה אחת.',mix:[['מניות',40],['קרנות',55],['מזומן',5],['x'.repeat(50),1],['bad',0]]}); assert.equal(r.s,200); const id=r.j.case.id; assert.equal(r.j.case.dna,null,'no DNA unless the asker chose it');
  assert.deepEqual(r.j.case.mix.map(x=>x[1]),[40,55,5,1],'whole percents, nothing at 0'); assert.equal(r.j.case.mix[3][0].length,30,'a label is short');
  assert.equal((await call('c','POST','clinic',{text:'עוד שאלה אחת על התיק שלי'})).s,429,'once a week');
  let j=(await call('b','GET','clinic')).j; assert.equal(j.cases.length,1); assert.equal(j.canAnswer,false); assert.equal(j.cases[0].mine,false); assert.ok(!/Carl/.test(JSON.stringify(j))&&!JSON.stringify(j).includes(U.c.id),'the asker is not named');
  assert.equal((await call('b','POST','clinic/answer',{id,text:'כדאי לפזר על עוד קרן אחת לפחות.'})).j.error.code,'not_proven');
  assert.equal((await call('c','POST','clinic/answer',{id,text:'עונה לעצמי על השאלה'})).s,400,'not one\'s own');
  assert.equal((await call('a','GET','clinic')).j.canAnswer,true); assert.equal((await call('a','POST','clinic/answer',{id,text:'קרן מחקה רחבה היא כבר פיזור טוב; כדאי לבדוק את החשיפה למטבע.'})).s,200);
  assert.equal((await call('a','POST','clinic/answer',{id,text:'ועוד משהו על אותה שאלה'})).s,409,'one answer each');
  const N=(await call('c','GET','notes')).j.notes.find(n=>n.kind==='clinic'); assert.equal(N.from,'Anna'); assert.equal(N.post,id);
  j=(await call('c','GET','clinic')).j; assert.equal(j.cases[0].mine,true); assert.equal(j.cases[0].answers[0].by.handle,'Anna');
  assert.equal((await call('b','POST','report',{target:id,reason:'spam'})).j.ok,true,'reported like a comment');
  // the owner's fix list: a person reported from the personal chat, beside "block", even with no message; kept for the managers
  assert.equal((await call('b','POST','report',{target:'u:Carl',reason:'abuse'})).j.ok,true); assert.equal(store.db.prepare("select count(*) n from cm_marks where kind='report' and target='u:Carl'").get().n,1,'kept');
  assert.equal((await call('c','POST','report',{target:'u:Carl',reason:'abuse'})).s,400,'not oneself'); assert.equal((await call('b','POST','report',{target:'u:Nobody'})).s,404);
  assert.equal((await call('b','DELETE','clinic?id='+id)).s,404,'only the asker removes it'); assert.equal((await call('c','DELETE','clinic?id='+id)).j.ok,true); assert.equal((await call('a','GET','clinic')).j.cases.length,0);

}));

test('22.12 a vacation: quiet from its first day to its last, and a notice waits for the morning after it',async()=>{
  const {pulsePrefs,inQuiet}=await import('../server/pulse.js'), V={from:'2026-12-24',to:'2026-12-27'};
  const pr=pulsePrefs({pulse:{quiet:{on:false},vac:V}}); assert.deepEqual(pr.vac,V);
  assert.equal(inQuiet(pr,new Date('2026-12-23T21:59:00Z')),false,'the evening before, in Israel');
  assert.equal(inQuiet(pr,new Date('2026-12-23T22:00:00Z')),true,'midnight in Israel: the first day, also with the quiet hours off');
  assert.equal(inQuiet(pr,new Date('2026-12-27T21:59:00Z')),true,'the last minute of the last day');
  assert.equal(inQuiet(pr,new Date('2026-12-27T22:00:00Z')),false,'the day after');
  assert.equal(pulsePrefs({pulse:{vac:{from:'2026-12-27',to:'2026-12-24'}}}).vac,null,'an end before the start is no vacation');
  assert.equal(pulsePrefs({pulse:{vac:null}}).vac,null); assert.equal(pulsePrefs({}).vac,null);
  const pq=pulsePrefs({pulse:{vac:V}});   // with the default quiet hours, 00:00 to 09:00
  assert.equal(afterQuiet(pq,new Date('2026-12-25T10:00:00Z')).toISOString(),'2026-12-28T07:00:00.000Z','a notice of the vacation comes at 9:00 on the morning after it');
});

test('22.12 the live voice room: opened by the room\'s manager, for its members only; the connection messages pass between two in the room and never between two who blocked each other; the manager ends it for all, and nothing of it is kept', ()=>site(async({store,call,join})=>{
  for(const [w,h] of [['owner','Boss'],['a','Anna'],['b','Beni'],['c','Carl']])await join(w,h);
  const room=(await call('a','POST','room',{name:'חדר חברים',priv:true,day:0,time:'21:00',kind:'chart'})).j.room, id=room.id; assert.deepEqual([room.kind,room.voice],['chart',null]);
  for(const [w,h] of [['b','Beni'],['c','Carl']]){await call('a','POST','room/invite',{id,h}); await call(w,'POST','room/join',{id})}
  const poll=(w,L,v)=>call(w,'GET',`live/poll?id=${id}&sid=${L.me.sid}&v=${v}`);
  assert.equal((await call('b','POST','live/start',{id})).s,403,'only the room\'s manager opens a meeting'); assert.equal((await call('a','POST','live/join',{id})).j.error.code,'ended','no meeting yet');
  await call('a','POST','live/start',{id,topic:'דוח רבעוני',sym:'NVDA',name:'NVIDIA'}); assert.equal((await call('a','POST','live/start',{id})).s,409);
  const v=(await call('b','GET','room?id='+id)).j.room.voice; assert.deepEqual([v.kind,v.topic,v.host,v.n],['chart','דוח רבעוני','Anna',0],'the room\'s own kind, the topic and the manager, seen from the room');
  const live=async()=>(await call('b','GET','room?id='+id)).j.room.live; assert.equal(await live(),false,'30.12: a meeting that is open with nobody in it is not "active now"');
  assert.equal((await call('owner','POST','live/join',{id})).s,404,'not a member of the room: not in its meeting');
  const A=(await call('a','POST','live/join',{id})).j.live, B=(await call('b','POST','live/join',{id})).j.live, C=(await call('c','POST','live/join',{id})).j.live;
  assert.deepEqual([A.me.host,B.me.host,B.sym,B.people.length,C.people.every(x=>x.muted)],[true,false,'NVDA',2,true],'everyone comes in muted'); assert.equal(await live(),true,'someone is in it');
  const wait=poll('b',B,C.v); await call('a','POST','live/signal',{id,sid:A.me.sid,to:'Beni',data:[{sdp:{type:'offer',sdp:'x'}}]});
  assert.deepEqual((await wait).j.sig,[{from:'Anna',d:{sdp:{type:'offer',sdp:'x'}}}],'the waiting request is answered when a message comes');
  await call('b','POST','live/set',{id,sid:B.me.sid,muted:false,hand:true}); assert.deepEqual((await poll('a',A,0)).j.live.people.find(x=>x.h==='Beni'),{h:'Beni',k:'',muted:false,hand:true,host:false});
  assert.equal((await call('b','POST','live/view',{id,kind:'learn'})).s,403,'the view is the manager\'s'); await call('a','POST','live/view',{id,kind:'learn'});
  await call('c','POST','live/ask',{id,sid:C.me.sid,text:'מה ההבדל בין רווח תפעולי לרווח נקי?'}); assert.equal((await poll('a',A,0)).j.live.qs[0].by,'Carl');
  // the chat and the vote: in memory only, the vote is the manager's, one answer each and it can be changed until it closes
  await call('b','POST','live/chat',{id,sid:B.me.sid,text:'שלום לכולם'}); assert.equal((await call('b','POST','live/chat',{id,sid:B.me.sid,text:'שוב'})).s,429,'not a flood'); await call('c','POST','live/chat',{id,sid:C.me.sid,text:'היי'});
  assert.deepEqual((await poll('a',A,0)).j.live.chat.map(x=>[x.by,x.text,x.mine]),[['Beni','שלום לכולם',false],['Carl','היי',false]]);
  assert.equal((await call('b','POST','live/vote',{id,q:'נמשיך גם בשבוע הבא?'})).s,403,'a vote is opened by the manager'); assert.equal((await call('b','POST','live/ballot',{id,sid:B.me.sid,a:'yes'})).s,409,'no vote yet');
  await call('a','POST','live/vote',{id,q:'נמשיך גם בשבוע הבא?'}); await call('b','POST','live/ballot',{id,sid:B.me.sid,a:'yes'}); await call('c','POST','live/ballot',{id,sid:C.me.sid,a:'yes'}); await call('b','POST','live/ballot',{id,sid:B.me.sid,a:'no'});
  {const V=(await poll('b',B,0)).j.live.vote; assert.deepEqual([V.q,V.yes,V.no,V.mine,V.left>170e3],['נמשיך גם בשבוע הבא?',1,1,'no',true],'one answer each, and it can be changed')}
  await call('a','POST','live/vote',{id,close:true}); assert.equal((await call('c','POST','live/ballot',{id,sid:C.me.sid,a:'no'})).s,409,'closed: the result stays as it was'); assert.deepEqual((v2=>[v2.yes,v2.no,v2.left])((await poll('a',A,0)).j.live.vote),[1,1,0]);
  await call('c','POST','block',{h:'Beni'}); assert.equal((await call('b','POST','live/signal',{id,sid:B.me.sid,to:'Carl',data:[{c:1}]})).j.ok,false,'no connection between two who blocked');
  assert.deepEqual([(await poll('b',B,0)).j.live.chat.length,(await poll('c',C,0)).j.live.chat.map(x=>x.by).join()],[1,'Carl'],'nor each other\'s chat lines');
  let L=(await poll('b',B,0)).j.live; assert.deepEqual([L.kind,L.sym,L.people.find(x=>x.h==='Carl').blocked,L.qs.length],['learn','NVDA',true,0],'and neither sees the other\'s question');
  const B2=(await call('b','POST','live/join',{id})).j.live; assert.equal((await poll('b',B,0)).j.error.code,'replaced','a second tab takes the place of the first'); assert.equal((await poll('b',B2,0)).s,200);
  assert.equal((await call('b','POST','live/end',{id})).s,403); assert.equal((await call('a','POST','live/end',{id})).s,200); assert.equal((await poll('b',B2,0)).j.error.code,'ended');
  assert.equal((await call('b','GET','room?id='+id)).j.room.voice,null); assert.equal(store.db.prepare('select count(*) n from cm_live').get().n,0,'nothing of the meeting is kept');
  await call('a','POST','live/start',{id,kind:'talk',topic:'x'}); const A3=(await call('a','POST','live/join',{id})).j.live; await call('a','POST','live/leave',{id,sid:A3.me.sid});
  assert.equal((await call('b','GET','room?id='+id)).j.room.voice,null,'the last one out closes the meeting: no LIVE room with nobody in it');
  // 30.12 (command 6): the weekly hour itself does not make a room active
  const P=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jerusalem',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
  await call('a','POST','room/slot',{id,day:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(P.weekday),time:P.hour+':'+P.minute}); assert.equal(await live(),false);
}));

test('22.12 a thesis whose result came a week ago with nothing learned written gets one reminder, once',()=>site(async({store,call,join})=>{
  const now=new Date(), day=n=>new Date(+now-n*864e5).toISOString().slice(0,10), ids={};
  for(const [w,h,d] of [['a','Anna',8],['b','Beni',1],['c','Carl',40],['d','Dora',8]]){await join(w,h);
    ids[w]=(await call(w,'POST','post',{kind:'thesis',title:'מובילה בתשתיות ל-AI',sym:'NVDA',sent:'bull',hz:30,holds:false,conf:70})).j.post.id;
    store.db.prepare("update cm_posts set t_state='miss', t_ret=-0.1, t_ex=-0.04, t_day=?, due=? where id=?").run(day(d),day(d),ids[w])}
  assert.equal((await call('d','POST','close',{id:ids.d,learned:'הדוח הרבעוני היה המפתח'})).s,200);
  const go=()=>communityTask(store,{now,bars:async()=>[],pause:0}), learn=()=>store.db.prepare("select post from cm_notes where kind='learn' order by id").all().map(r=>r.post);
  await go(); assert.deepEqual(learn(),[ids.a],'only the one a week old and still open: not yesterday\'s, not a 40 days old one, not one already closed');
  await go(); assert.deepEqual(learn(),[ids.a],'never a second reminder');
  const n=(await call('a','GET','notes')).j.notes.find(x=>x.kind==='learn'); assert.deepEqual([n.post,n.state,n.learned],[ids.a,'miss',false],'the page gets the thesis, its result and that nothing was written');
  // the quiet settings' switch for closing notices stops it
  await call('b','PUT','prefs',{closing:false}); store.db.prepare('update cm_posts set t_day=?, due=? where id=?').run(day(9),day(9),ids.b);
  await go(); assert.deepEqual(learn(),[ids.a],'off with the closing notices');
}));

test('22.12 the month\'s calibration challenge: five decided forecasts of the month and more, told once on the first; one\'s own profile shows the month',()=>site(async({store,U,call,join})=>{
  const {monthCal}=await import('../server/community.js'); await join('a','Anna'); await join('b','Beni');
  const g=(u,i,d,conf,st)=>store.db.prepare("insert into cm_guess(id,uid,sym,gday,side,conf,px,at,state) values(?,?,?,?,?,?,?,?,?)").run('gt'+u.id+i,u.id,'NVDA',d,'up',conf,100,d+'T10:00:00Z',st);
  ['hit','hit','miss','miss','miss'].forEach((st,i)=>g(U.a,i,'2026-11-'+String(10+i).padStart(2,'0'),80,st)); g(U.a,9,'2026-10-30',80,'hit'); g(U.a,8,'2026-11-20',80,'open');
  ['hit','miss','miss','miss'].forEach((st,i)=>g(U.b,i,'2026-11-'+String(10+i).padStart(2,'0'),90,st));
  const c=monthCal(store.db,U.a.id,'2026-11'); assert.deepEqual([c.n,c.conf,c.hit,c.score,c.over],[5,80,40,20,true],'November only, and only what was decided');
  assert.equal(monthCal(store.db,U.b.id,'2026-11').score,null,'four are not enough');
  await communityTask(store,{now:new Date('2026-12-01T03:00:00Z'),bars:async()=>[],pause:0});
  const N=store.db.prepare("select uid, n, m from cm_notes where kind='cal'").all(); assert.deepEqual(N.map(x=>[x.uid,x.n,x.m]),[[U.a.id,80,40]],'one notice, to who had five: the confidence said and the part that was right');
  await communityTask(store,{now:new Date('2026-12-02T03:00:00Z'),bars:async()=>[],pause:0}); assert.equal(store.db.prepare("select count(*) n from cm_notes where kind='cal'").get().n,1,'only on the first');
  const mine=(await call('a','GET','user?h=Anna')).j.user, seen=(await call('b','GET','user?h=Anna')).j.user;
  assert.equal(mine.month.need,5); assert.equal(typeof mine.month.n,'number'); assert.equal(seen.month,undefined,'nobody else sees one\'s month');
}));

test('a guess on an index while the live source refuses: the stored close, only while its market is closed', ()=>{
  const Q={bench:{SPX:{px:7349.16,prev:7301.33,date:'2026-12-21',prevDate:'2026-12-18',at:Date.parse('2026-12-21T21:00:00Z')},TA125:{px:4108,prev:4127,date:'2026-12-22',prevDate:'2026-12-21',at:Date.parse('2026-12-22T12:00:00Z')}}};
  const at=z=>Date.parse(z);
  assert.deepEqual(heldClose(Q,'IDX:SPX',at('2026-12-22T12:11:00Z')),{px:7349.16,ccy:'USD',day:'2026-12-21',prev:7301.33,prevDay:'2026-12-18',at:'2026-12-21T21:00:00.000Z',name:''},'14:11 in Israel, New York closed: Monday\'s close');
  assert.equal(heldClose(Q,'IDX:SPX',at('2026-12-22T15:00:00Z')),null,'New York trades: a stored reading is not the price of now');
  assert.equal(heldClose(Q,'IDX:SPX',at('2026-12-22T22:00:00Z')),null,'after Tuesday\'s close the stored close is still Monday\'s: too old');
  assert.equal(heldClose(Q,'IDX:TA125',at('2026-12-22T12:11:00Z')),null,'Tel Aviv trades at 14:11');
  assert.equal(heldClose(Q,'NVDA',at('2026-12-22T12:11:00Z')),null,'a share has its own second source');
  assert.equal(heldClose({},'IDX:SPX',at('2026-12-22T12:11:00Z')),null,'nothing stored');
});

test('22.12 the avatars: each member\'s picture comes from their own settings, and only one of the thirty ids counts', ()=>site(async({store,U,call,join})=>{
  await join('a','Anna_a'); await join('b','Beni_b'); await join('c','Carl_c');
  const set=(u,avatar)=>store.setDoc(pathsOf(u).settings,{...store.getDoc(pathsOf(u).settings).data,avatar});
  set(U.a,'avatar_f_07'); set(U.b,'avatar_m_16'); set(U.d,'avatar_m_02');   // b: not one of the thirty; d: not in the community
  assert.deepEqual((await call('c','GET','me')).j.avs,{Anna_a:'avatar_f_07'});
  set(U.b,'avatar_m_15'); set(U.a,'<svg onload=alert(1)>'); assert.deepEqual((await call('a','GET','me')).j.avs,{Beni_b:'avatar_m_15'},'a change shows at the next read; markup is never an id');
}));

test('28.12 (the security pass): the clinic keeps the asker unnamed: a block does not change the answer a member gets, and the managers\' queue shows a reported question with no name', ()=>site(async({store,U,call,join})=>{
  for(const [w,h] of [['a','Anna'],['b','Beni'],['c','Carl']])await join(w,h);
  const id=(await call('c','POST','clinic',{text:'האם התיק שלי מפוזר מספיק? רוב הכסף בקרן מחקה אחת.'})).j.case.id;
  const before=await call('b','POST','clinic/answer',{id,text:'כדאי לפזר על עוד קרן אחת לפחות.'}); assert.equal(before.j.error.code,'not_proven');
  assert.equal((await call('b','POST','block',{h:'Carl'})).s,200);
  const after=await call('b','POST','clinic/answer',{id,text:'כדאי לפזר על עוד קרן אחת לפחות.'}); assert.deepEqual([after.s,after.j.error.code],[before.s,'not_proven'],'the same answer with the asker blocked');
  assert.equal((await call('b','POST','report',{target:id,reason:'spam'})).j.ok,true);
  const M=(await call('owner','GET','mod')).j.items.find(x=>x.id===id); assert.ok(M,'in the queue'); assert.equal(M.by,'','no name'); assert.ok(!/Carl/.test(JSON.stringify(M)));
}));
