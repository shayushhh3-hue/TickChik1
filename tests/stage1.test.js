// 21.12 (the audit, stage 1: reliability first): the fixes of F03 (mail), and the others as they land. No network: Resend
// and the sources are stand-ins.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';

const withResend=async(answers,fn)=>{
  const env0={k:process.env.RESEND_API_KEY,to:process.env.MAIL_TO,from:process.env.MAIL_FROM,r:process.env.MAIL_RETRY_MS}, f0=globalThis.fetch, calls=[];
  globalThis.fetch=async(u,o)=>{if(!String(u).includes('api.resend.com'))return f0(u,o); calls.push(JSON.parse(o.body)); const a=answers[Math.min(calls.length-1,answers.length-1)];
    if(a==='throw')throw new Error('socket hang up'); return new Response(a[1],{status:a[0]})};
  try{process.env.RESEND_API_KEY='re_test'; process.env.MAIL_TO='owner@example.com'; delete process.env.MAIL_FROM; process.env.MAIL_RETRY_MS='1'; await fn(calls)}
  finally{globalThis.fetch=f0; for(const [k,v] of [['RESEND_API_KEY',env0.k],['MAIL_TO',env0.to],['MAIL_FROM',env0.from],['MAIL_RETRY_MS',env0.r]])if(v==null)delete process.env[k]; else process.env[k]=v}};

test('F03: Resend\'s test-only refusal is named "domain", a server error or a dropped connection is tried once more, a refusal is not',async()=>{
  const {sendMailR,sendAllowed}=await import('../server/mail.js'); const m={subject:'s',text:'t'};
  await withResend([[403,'{"message":"You can only send testing emails to your own email address (a@b.c). To send emails to other recipients, please verify a domain at resend.com/domains"}']],async c=>{
    assert.deepEqual(await sendMailR(m),{ok:false,reason:'domain'}); assert.equal(c.length,1,'a refusal is not tried again')});
  await withResend([[500,'oops'],[200,'{"id":"x"}']],async c=>{assert.deepEqual(await sendMailR(m),{ok:true,reason:'sent'}); assert.equal(c.length,2)});
  await withResend(['throw',[200,'{"id":"x"}']],async c=>{assert.equal((await sendMailR(m)).ok,true,'a dropped connection, then sent'); assert.equal(c.length,2)});
  await withResend([[502,'x'],[502,'x']],async c=>{assert.deepEqual(await sendMailR(m),{ok:false,reason:'failed'}); assert.equal(c.length,2,'twice, no more')});
  await withResend([[422,'bad']],async c=>{assert.equal((await sendMailR(m)).reason,'failed'); assert.equal(c.length,1)});
  // the owner's own kinds: the page's record says "domain", and the health check names the fix
  await withResend([[403,'testing emails only']],async()=>{const s=new Store(':memory:'); s.setDoc('settings/main',{mail:{morning:true}});
    assert.equal(await sendAllowed(s,'morning',m),false); assert.equal(s.getDoc('system/mail').data.last.morning.result,'domain');
    const {sources}=await import('../server/health.js'); const it=sources(s,{env:{RESEND_API_KEY:'re_test'}}).find(x=>x.key==='mail');
    assert.equal(it.ok,false); assert.match(it.note,/morning/); assert.match(it.note,/לאמת דומיין/)});
});

test('F03: a live alert whose mail failed (and reached no phone) is kept for the next round, three tries at most; one that was off is not',async()=>{
  const {liveTask}=await import('../server/livealert.js'); const s=new Store(':memory:');
  s.setDoc('portfolio/main',{positions:[{sym:'NVDA'}]}); s.setDoc('quotes/latest',{prices:{NVDA:180},prev:{NVDA:200},stale:{}}); s.setDoc('settings/main',{liveAl:{move:4}});
  const t0=new Date('2026-10-30T13:00:00Z'), at=m=>new Date(t0.getTime()+m*60e3); let res={ok:false,result:'failed'}; const got=[];
  const send=async(st,kind,msg)=>{got.push(msg); return res}, push=async()=>0;
  let r=await liveTask(s,{now:at(0),send,push}); assert.equal(r.retry,true); assert.equal(s.getDoc('alerts/live').data.sent.length,0,'not marked as sent');
  r=await liveTask(s,{now:at(5),send,push}); assert.equal(r.waiting,true,'the next try waits the usual 20 minutes');
  r=await liveTask(s,{now:at(25),send,push}); assert.equal(r.retry,true); assert.equal(got.length,2);
  r=await liveTask(s,{now:at(50),send,push}); assert.equal(r.retry,undefined,'the third failure gives up'); assert.equal(s.getDoc('alerts/live').data.sent.length,1);
  r=await liveTask(s,{now:at(80),send,push}); assert.equal(r.fresh,0); assert.equal(got.length,3);
  // the mail off in the settings: marked at once, as before (switching on does not send the whole day)
  const s2=new Store(':memory:'); s2.setDoc('portfolio/main',{positions:[{sym:'NVDA'}]}); s2.setDoc('quotes/latest',{prices:{NVDA:180},prev:{NVDA:200},stale:{}}); s2.setDoc('settings/main',{liveAl:{move:4}});
  res={ok:false,result:'off'}; r=await liveTask(s2,{now:at(0),send,push}); assert.equal(r.retry,undefined); assert.equal(s2.getDoc('alerts/live').data.sent.length,1);
  // a test's plain true still counts as sent
  const s3=new Store(':memory:'); s3.setDoc('portfolio/main',{positions:[{sym:'NVDA'}]}); s3.setDoc('quotes/latest',{prices:{NVDA:180},prev:{NVDA:200},stale:{}}); s3.setDoc('settings/main',{liveAl:{move:4}});
  r=await liveTask(s3,{now:at(0),send:async()=>true,push}); assert.equal(r.sent,true);
});

test('F03: the "something stopped updating" mail that failed is not counted as told',async()=>{
  const {pxWatchTask}=await import('../server/pxwatch.js'); const s=new Store(':memory:');
  s.setDoc('settings/main',{mail:{pxalert:true}}); const now=new Date('2026-10-28T15:00:00Z');   // a Wednesday, New York open
  s.setDoc('quotes/latest',{updatedAt:new Date(now-5*36e5).toISOString(),prices:{A:1}});
  await withResend([[503,'x'],[503,'x']],async()=>{const r=await pxWatchTask(s,{now}); assert.equal(r.sent,0);
    assert.deepEqual(s.getDoc('system/pxwatch').data.sent,{},'nothing marked as told')});
  await withResend([[200,'{"id":"x"}']],async c=>{const r=await pxWatchTask(s,{now:new Date(now.getTime()+60e3)}); assert.ok(r.sent>=1,'told on the next round'); assert.equal(c.length,1)});
});

test('F05: one minute\'s Finnhub budget: the prices take a place only while room is left for the paced client, then go to Yahoo',async()=>{
  const G=await import('../shared/fhgate.js'); G._resetGate(); const t=1e12;
  for(let i=0;i<G.PX_MAX;i++)assert.equal(G.fhTryTake(G.PX_MAX,t),true);
  assert.equal(G.fhTryTake(G.PX_MAX,t),false,'the prices stop at their share'); assert.equal(G.fhTryTake(G.FH_MIN,t),true,'the paced client still has room');
  assert.equal(G.fhTryTake(G.PX_MAX,t+G.WIN),true,'a minute later, room again'); G._resetGate();
  const {fetchAll}=await import('../shared/quotes.js'); const k0=process.env.FINNHUB_API_KEY; process.env.FINNHUB_API_KEY='k';
  const fh=[], f=async u=>{u=String(u); if(u.includes('finnhub.io')){fh.push(u); return new Response(JSON.stringify({c:10,pc:9,t:Math.floor(Date.now()/1000)}),{status:200})} return new Response('{}',{status:404})};
  try{const syms=Array.from({length:50},(_,i)=>'A'+String.fromCharCode(65+i%26)+String.fromCharCode(65+Math.floor(i/26))), logs=[];
    const r=await fetchAll(syms,{fetch:f,ctx:false,log:m=>logs.push(m)}); assert.equal(fh.length,G.PX_MAX,'no more than the prices\' share in a minute');
    assert.equal(Object.values(r.quotes).filter(q=>q&&q.src==='finnhub').length,G.PX_MAX); assert.ok(logs.some(m=>/budget was full, 15/.test(m)),logs.join('|'))}
  finally{if(k0==null)delete process.env.FINNHUB_API_KEY; else process.env.FINNHUB_API_KEY=k0; G._resetGate()}
});

test('F01: when the reading by Claude is off, the run says why, and the health check says "off" with the reason, not a fault',async()=>{
  const {newsxTask}=await import('../server/newsx.js'); const {sources}=await import('../server/health.js');
  const e0={k:process.env.ANTHROPIC_API_KEY,n:process.env.NEWS_AI}; const s=new Store(':memory:'), logs=[];
  try{process.env.ANTHROPIC_API_KEY='k'; delete process.env.NEWS_AI;
    const st=await newsxTask(s,{log:m=>logs.push(m),general:null,fed:null,now:new Date('2026-12-21T09:00:00Z')});
    assert.equal(st.ai,false); assert.match(st.off,/NEWS_AI is "not set"/); assert.ok(logs.some(m=>/the reading by Claude is off: NEWS_AI/.test(m)),logs.join('|'));
    const it=sources(s,{env:{ANTHROPIC_API_KEY:'k'}}).find(x=>x.key==='newsx'); assert.equal(it.off,true); assert.match(it.note,/NEWS_AI/);
    delete process.env.ANTHROPIC_API_KEY; const st2=await newsxTask(s,{log:()=>{},general:null,fed:null}); assert.equal(st2.off,'no ANTHROPIC_API_KEY')}
  finally{for(const [k,v] of [['ANTHROPIC_API_KEY',e0.k],['NEWS_AI',e0.n]])if(v==null)delete process.env[k]; else process.env[k]=v}
});
