// 20.12: the community: what a thesis locks and how it is measured, that nobody's portfolio is in any answer, the reports'
// quarantine, and an account's traces on deletion. No network: prices and series are stand-ins.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {Store} from '../server/store.js';
import {legReturn, measure, isHit, communityTask, communitySchema, benchOf} from '../server/community.js';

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
  const app=createApp({store,siteDir:new URL('../site',import.meta.url).pathname,jobs:false}); let px=182.4, down=false;
  app.locals.cmChart=async t=>{if(down)throw new Error('HTTP 500'); return t==='^GSPC'?{px:6000,prev:5990,prevDate:D(-1),closeDate:D(0),ccy:'USD',time:Date.now()}:{px,prev:180,prevDate:D(-1),closeDate:D(0),ccy:'USD',time:Date.now()}}; app.locals.cmQuote=app.locals.cmChart; app.locals.cmBars=async()=>[];
  const srv=http.createServer(app); await new Promise(r=>srv.listen(0,r)); const base='http://127.0.0.1:'+srv.address().port+'/api/';
  try{const ck={}; for(const [k,n] of [['owner','owner'],['a','anna'],['b','beni'],['c','carl'],['d','dora']]){const r=await fetch(base+'login',{method:'POST',headers:{'content-type':'application/json','x-tc':'1'},body:JSON.stringify({email:n+'@example.com',password:n+'-pass-12345'})}); ck[k]=(r.headers.get('set-cookie')||'').split(';')[0]}
    const call=(w,m,p,body)=>fetch(base+'community/'+p,{method:m,headers:{...(body?{'content-type':'application/json'}:{}),'x-tc':'1',cookie:ck[w]||''},...(body?{body:JSON.stringify(body)}:{})}).then(async r=>({s:r.status,j:await r.json()}));
    await run({store,U,call,join:(w,h)=>call(w,'PUT','me',{handle:h,agree:true}),setPx:x=>{px=x},setDown:x=>{down=x}})}
  finally{srv.closeAllConnections(); srv.close()}}
const TH={kind:'thesis',title:'מובילה בתשתיות ל-AI',sym:'NVDA',name:'NVIDIA',sent:'bull',hz:90,holds:true};

test('a thesis: the price is locked by the server, the rules are kept, and it cannot be taken back', ()=>site(async({store,U,call,join,setPx,setDown})=>{
  assert.equal((await call('x','GET','feed')).s,401,'signed out');
  assert.equal((await call('a','POST','post',TH)).j.error.code,'no_profile');
  assert.equal((await call('a','PUT','me',{handle:'משקיע_ערך'})).s,400,'the rules are agreed to first'); assert.equal((await join('a','משקיע_ערך')).s,200);
  assert.equal((await join('b','משקיעערך')).s,400,'the same name with or without the underscore'); assert.equal((await join('b','תיק_ציק')).s,400,'not the house\'s name'); assert.equal((await join('b','Beni')).s,200);
  for(const bad of [{sym:null},{sent:null},{hz:45},{holds:undefined},{title:'קצר'},{sym:'5101234'},{sym:'IDX:ZZZ'}])assert.equal((await call('a','POST','post',{...TH,...bad})).s,400,JSON.stringify(bad));
  setDown(true); assert.equal((await call('a','POST','post',TH)).s,502,'no price, no thesis'); setDown(false);
  let r=await call('a','POST','post',{...TH,px:1,due:'2020-01-01'}); assert.equal(r.s,200); const id=r.j.post.id; assert.equal(r.j.post.px,182.4,'the server\'s price, not the sender\'s'); assert.equal(r.j.post.bench,'S&P 500'); assert.ok(r.j.post.due>D(80)); setPx(500);
  assert.equal((await call('b','GET','post?id='+id)).j.post.px,182.4); assert.equal((await call('a','POST','post',TH)).s,400,'the same call twice'); assert.equal((await call('a','DELETE','post?id='+id)).s,403); assert.equal((await call('b','DELETE','post?id='+id)).s,404);
  // the feeds: one's own securities, by what one holds or follows
  assert.equal((await call('b','GET','feed?tab=mine')).j.nosyms,true); store.setDoc(`data/users/${U.b.id}/portfolio`,{positions:[{sym:'NVDA',qty:7777,ccy:'USD'}],cash:[]});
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
