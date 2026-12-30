// The plans and the payments (server/billing.js), against a stand-in for Cardcom that follows its published API (v11)
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {adminSchema} from '../server/admin/core.js';
import {bizSchema, business} from '../server/admin/biz.js';
import {billSchema, startPay, settle, billingTask, cancelSub, changePlan, myBilling, billingAdmin, credit, addMonth} from '../server/billing.js';

const DAY=864e5, base='https://t.example', B='https://secure.cardcom.solutions/';
const on=(open='1')=>Object.assign(process.env,{CARDCOM_TERMINAL:'1',CARDCOM_API_NAME:'t',BILLING_OPEN:open});
afterEach(()=>{for(const k of ['CARDCOM_TERMINAL','CARDCOM_API_NAME','BILLING_OPEN','SITE_URL'])delete process.env[k]});
// the gateway: pages opened, charges by their own number, and what it should answer next
function gate(){const g={pages:{},tx:{},calls:[],decline:false,drop:false,tamper:null,http:200};
  g.fetch=async(u,o)=>{const p=u.split('/v11/')[1], b=JSON.parse(o.body); g.calls.push([p,b]); const out=j=>({status:g.http,json:async()=>j});
    if(p==='LowProfile/Create'){const id='lp'+Object.keys(g.pages).length; g.pages[id]=b; return out({ResponseCode:0,LowProfileId:id,Url:B+'pay/'+id})}
    if(p==='LowProfile/GetLpResult'){const x=g.pages[b.LowProfileId]; if(!x.done)return out({ResponseCode:5117}); const ch=x.Operation==='ChargeAndCreateToken';
      return out({ResponseCode:0,ReturnValue:x.ReturnValue,TokenInfo:{Token:'tok-'+b.LowProfileId,CardMonth:3,CardYear:2030},...(ch?{TranzactionInfo:{ResponseCode:0,TranzactionId:77,Amount:x.Amount,CoinId:1,Last4CardDigitsString:'4242'},DocumentInfo:{ResponseCode:0,DocumentNumber:501,DocumentUrl:B+'doc/501'}}:{}),...g.tamper})}
    if(p==='Transactions/Transaction'){if(g.decline)return out({ResponseCode:33,Description:'סירוב'}); if(g.tx[b.ExternalUniqTranId])return out({ResponseCode:608}); g.tx[b.ExternalUniqTranId]=b; if(g.drop)throw new Error('timeout'); return out({ResponseCode:0,TranzactionId:88,DocumentNumber:502,DocumentUrl:B+'doc/502'})}
    const t=g.tx[b.ExternalUniqTranId]; return out(t?{ResponseCode:0,TranzactionId:88,DocumentNumber:502}:{ResponseCode:9})};
  return g}
function setup(){const s=new Store(':memory:'); adminSchema(s); bizSchema(s); billSchema(s); const g=gate();
  const add=(n,age=30)=>{const u=s.addUser({email:n+'@x.co',password:'pass-12345',role:'friend'}); s.db.prepare('update users set created_at=? where id=?').run(new Date(Date.now()-age*DAY).toISOString(),u.id); return s.userById(u.id)};
  const open=()=>s.db.prepare("select * from pays where status='open'").all(), sub=u=>s.db.prepare('select * from subs where uid=?').get(u.id), late=(u,d=0)=>{const t=new Date(Date.now()-d*DAY-1000); s.db.prepare('update subs set until=?, day=? where uid=?').run(t.toISOString(),t.getUTCDate(),u.id)};
  const buy=async(u,plan)=>{await startPay(s,u,plan,{base,fetch:g.fetch}); const r=open()[0]; g.pages[r.lp].done=true; return settle(s,r,g)};
  const run=()=>billingTask(s,{fetch:g.fetch}), pays=(u,k)=>s.db.prepare('select * from pays where uid=? and kind=? order by at, rowid').all(u.id,k);
  return {s,g,add,open,sub,late,buy,run,pays}}

test('closed: nobody pays without the gateway, and until it is opened the managers alone',async()=>{
  const {s,g,add}=setup(), u=add('a'), go=x=>startPay(s,x,'pro',{base,fetch:g.fetch});
  await assert.rejects(go(u),{code:'closed'}); assert.equal(myBilling(s,u).can,false); assert.equal(billingAdmin(s).figures.active,null,'missing, not 0'); assert.equal(await billingTask(s,{fetch:g.fetch}),null);
  on('0'); await assert.rejects(go(u),{code:'closed'}); const o=s.addUser({email:'o@x.co',password:'pass-12345',role:'owner'}); assert.match(await go(s.userById(o.id)),/^https:\/\/secure\.cardcom/);
});
test('a first payment, an invoice, one payment however many times it is told, and the income in the books',async()=>{
  on(); const {s,g,add,open,sub,buy,pays}=setup(), u=add('a'); assert.equal(await buy(u,'gold'),true);
  const c=g.calls[0][1]; assert.equal(c.Amount,39); assert.equal(c.ISOCoinId,1); assert.equal(c.Document.Products[0].UnitCost,39);
  const p=pays(u,'first')[0], S=sub(u); assert.deepEqual([p.status,p.amount,p.doc,p.doc_url],['paid',3900,'501',B+'doc/501']); assert.deepEqual([S.status,S.plan,S.last4,S.exp],['active','gold','4242','0330']);
  assert.equal(await settle(s,{...p,status:'open'},g),false,'the webhook and the return together: once'); assert.equal(sub(u).until,S.until); assert.equal(open().length,0);
  const A=billingAdmin(s,{people:true}); assert.deepEqual([A.figures.active,A.figures.trial,A.figures.revenue,A.noDoc],[1,0,39,0]);
  const m=business(s,{months:3,fx:3.9}).months.at(-1); assert.equal(m.revenue,10); assert.doesNotMatch(JSON.stringify(myBilling(s,u)),/tok-/,'the token never leaves the server');
});
test('an answer that does not match the request opens nothing',async()=>{
  on(); for(const t of [{ReturnValue:'x'},{TranzactionInfo:{ResponseCode:0,Amount:1,CoinId:1}},{TranzactionInfo:{ResponseCode:0,Amount:19,CoinId:2}},{TranzactionInfo:{ResponseCode:6,Amount:19,CoinId:1}}]){
    const {g,add,sub,buy,pays}=setup(), u=add('a'); g.tamper=t; await buy(u,'pro'); assert.equal(sub(u),undefined); assert.equal(pays(u,'first')[0].status,'review')}
});
test('the trial week: the card is kept, and charged only when the week ends',async()=>{
  on(); const {s,g,add,sub,late,buy,run,pays}=setup(), u=add('a',2); await buy(u,'pro');
  assert.equal(g.calls[0][1].Operation,'CreateTokenOnly'); assert.equal(sub(u).until,new Date(Date.parse(u.created_at)+7*DAY).toISOString()); await run(); assert.equal(Object.keys(g.tx).length,0);
  assert.deepEqual([billingAdmin(s).figures.active,billingAdmin(s).figures.trial],[0,1]);
  late(u); await run(); assert.equal(pays(u,'renew')[0].amount,1900); assert.ok(sub(u).until>new Date(Date.now()+27*DAY).toISOString());
  await run(); assert.equal(Object.keys(g.tx).length,1,'once a month');
});
test('a charge whose answer was lost is not charged twice',async()=>{
  on(); const {g,add,sub,late,buy,run,pays}=setup(), u=add('a'); await buy(u,'pro'); late(u); g.drop=true; await run(); assert.equal(pays(u,'renew')[0].status,'sending'); assert.equal(sub(u).fails,0,'no answer is not a refusal');
  g.drop=false; await run(); assert.deepEqual(pays(u,'renew').map(p=>p.status),['paid']); assert.equal(Object.keys(g.tx).length,1); assert.equal(sub(u).status,'active');
});
test('a gateway error (a wrong key) is never counted as a refused card; three refusals end the subscription',async()=>{
  on(); const {g,add,sub,late,buy,run,pays}=setup(), u=add('a'); await buy(u,'pro'); late(u); g.http=401; await run(); await run(); assert.deepEqual([sub(u).status,sub(u).fails],['active',0]);
  g.http=200; g.decline=true; await run(); assert.equal(sub(u).status,'past_due'); await run(); await run(); assert.deepEqual([sub(u).status,sub(u).token],['ended',null]); const n=pays(u,'renew').length; await run(); assert.equal(pays(u,'renew').length,n);
});
test('cancelling: paid until the end, the token is gone, no charge after; joining again keeps the days that were paid',async()=>{
  on(); const {s,g,add,sub,late,buy,run}=setup(), u=add('a'); await buy(u,'pro'); const until=sub(u).until; cancelSub(s,u); assert.deepEqual([sub(u).status,sub(u).until,sub(u).token],['canceled',until,null]);
  await buy(u,'gold'); assert.deepEqual([sub(u).status,sub(u).until,sub(u).plan],['active',until,'gold']); assert.equal(Object.keys(g.tx).length,0,'not charged for days already paid for');
  cancelSub(s,u); late(u); await run(); assert.equal(Object.keys(g.tx).length,0); assert.equal(billingAdmin(s).figures.cancels,2); assert.throws(()=>cancelSub(s,u));
});
test('a plan is changed from the next renewal, and a deleted account is never charged',async()=>{
  on(); const {s,g,add,sub,late,buy,run,pays}=setup(), u=add('a'); await buy(u,'pro'); changePlan(s,u,'premium'); assert.equal(sub(u).plan,'pro'); assert.equal(myBilling(s,u).sub.amount,4900);
  late(u); await run(); assert.deepEqual([sub(u).plan,sub(u).next_plan,pays(u,'renew')[0].amount],['premium',null,4900]);
  late(u); s.removeUser(u.id); await run(); assert.equal(Object.keys(g.tx).length,1); assert.equal(s.db.prepare('select count(*) n from pays').get().n,2,'the record of the payments stays');
});
test('invitations: one friend is half a month, two are a free month, each once; who invited and who paid',async()=>{
  on(); const {s,g,add,sub,late,buy,run,pays}=setup(), u=add('a'), f1=add('f1'); s.refSet(f1.id,u.id); assert.equal(credit(s,u.id),50);
  await buy(u,'pro'); assert.deepEqual([pays(u,'first')[0].amount,credit(s,u.id)],[950,0]);
  const f2=add('f2'); s.refSet(f2.id,u.id); late(u); await run(); assert.equal(pays(u,'renew')[0].amount,950); late(u); await run(); assert.equal(pays(u,'renew')[1].amount,1900,'used up');
  const v=add('v'); for(const n of ['g1','g2'])s.refSet(add(n).id,v.id); await buy(v,'gold'); assert.deepEqual([pays(v,'renew')[0].amount,pays(v,'renew')[0].disc,credit(s,v.id)],[0,100,0]); assert.ok(Date.parse(sub(v).until)>Date.now()+27*DAY);
  await buy(f1,'pro'); const R=billingAdmin(s,{people:true}).refs.find(r=>r.email==='a@x.co'); assert.deepEqual([R.n,R.paid],[2,1]); assert.equal(billingAdmin(s).refs[0].email,null,'no addresses without the permission');
});
test('after a long stop of the site the missed months are not billed, and the new month is a whole one',async()=>{
  on(); const {g,add,sub,late,buy,run}=setup(), u=add('a'); await buy(u,'pro'); late(u,75); await run(); await run(); assert.equal(Object.keys(g.tx).length,1); assert.ok(Date.parse(sub(u).until)>Date.now()+24*DAY);
});
test('a new card after a refused charge pays for the plan that was asked for, not the old one',async()=>{
  on(); const {s,g,add,sub,late,buy,run,pays}=setup(), u=add('a'); await buy(u,'premium'); changePlan(s,u,'pro'); late(u); g.decline=true; await run(); assert.equal(sub(u).status,'past_due');
  await buy(u,'premium'); assert.equal(pays(u,'first').at(-1).amount,1900); assert.deepEqual([sub(u).plan,sub(u).next_plan,sub(u).status],['pro',null,'active']);
});
test('what the page says before the payment is what is charged: today, the next date and its sum',async()=>{
  on(); const {s,g,add,sub,buy,pays}=setup(), next=u=>[sub(u).until.slice(0,10),myBilling(s,u).sub.amount];
  for(const [age,refs] of [[30,0],[30,1],[30,2],[2,0],[2,1],[2,2]]){const u=add('u'+age+refs,age); for(let i=0;i<refs;i++)s.refSet(add('r'+age+refs+i).id,u.id);
    const q=myBilling(s,u).plans[1].q; await buy(u,'gold');
    assert.deepEqual([pays(u,'first').reduce((a,p)=>a+p.amount,0),...next(u)],[q.amount,q.next.slice(0,10),q.nextAmount],age+' days, '+refs+' friends')}
  delete process.env.CARDCOM_TERMINAL; assert.equal(myBilling(s,add('z')).plans[0].q,null);
});
test('the end of a short month',()=>{assert.equal(addMonth('2027-01-31T08:00:00.000Z',31),'2027-02-28T08:00:00.000Z'); assert.equal(addMonth('2027-02-28T08:00:00.000Z',31),'2027-03-31T08:00:00.000Z'); assert.equal(addMonth('2026-12-15T08:00:00.000Z',15),'2027-01-15T08:00:00.000Z')});
test('over the site: the webhook believes Cardcom and not its own body, and a person sees their own payments alone',async()=>{
  on(); process.env.SITE_URL=base; const {createApp}=await import('../server/index.js'), s=new Store(':memory:'), g=gate(), real=globalThis.fetch, app=createApp({store:s,siteDir:new URL('../site',import.meta.url).pathname,jobs:false}), srv=await new Promise(r=>{const x=app.listen(0,'127.0.0.1',()=>r(x))}), at='http://127.0.0.1:'+srv.address().port;
  globalThis.fetch=(u,o)=>String(u).startsWith(B)?g.fetch(u,o):real(u,o);
  try{const ck={}; for(const n of ['a','b']){const u=s.addUser({email:n+'@x.co',password:'pass-12345',role:'friend'}); s.db.prepare("update users set created_at='2026-01-01T00:00:00.000Z' where id=?").run(u.id); ck[n]='tc_sid='+s.newSession(u.id)}
    const req=async(n,m,p,b,h={'x-tc':'1'})=>{const r=await real(at+p,{method:m,headers:{...h,'content-type':'application/json',...(n?{cookie:ck[n]}:{})},body:b&&JSON.stringify(b)}); return [r.status,await r.json()]};
    assert.equal((await req(null,'GET','/api/pay'))[0],401); assert.equal((await req('a','POST','/api/pay/start',{plan:'pro'},{}))[0],403); assert.equal((await req('a','POST','/api/pay/start',{plan:'x'}))[0],400);
    assert.match((await req('a','POST','/api/pay/start',{plan:'pro'}))[1].url,/^https:\/\/secure\.cardcom/); await req('a','POST','/api/pay/start',{plan:'pro'}); assert.equal(Object.keys(g.pages).length,1,'a second press: the same page');
    const hook=()=>req(null,'POST','/api/pay/hook',{LowProfileId:'lp0',ResponseCode:0},{}); assert.equal((await hook())[0],200); assert.equal((await req('a','GET','/api/pay'))[1].sub,null,'a body that says "paid" is not a payment');
    g.pages.lp0.done=true; await hook(); assert.equal((await req('a','GET','/api/pay'))[1].sub.status,'active'); assert.deepEqual((await req('b','GET','/api/pay'))[1].pays,[]);
    assert.equal((await req('a','POST','/api/pay/cancel'))[1].sub.status,'canceled'); assert.equal((await req('b','GET','/api/admin/billing'))[0],403)}
  finally{globalThis.fetch=real; srv.close()}
});
