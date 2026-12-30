// 30.12 (the command "תשלומים ומנויים"): plans, a monthly renewal, cancelling, changing the plan and an invoice for every
// payment, through Cardcom (API v11: secure.cardcom.solutions/Api/v11/Docs). The card is typed on Cardcom's own page and never
// reaches this server: what is kept is a token, which is good only together with the site's own terminal. Cardcom does not
// renew by itself, so the job "billing" charges the token when a month ends. The invoice is made by Cardcom in the same call.
// Three states: no CARDCOM_TERMINAL / CARDCOM_API_NAME = nothing can be paid; with them = the managers alone can try it;
// and BILLING_OPEN=1 = open to everybody. Nothing on the site closes to someone who does not pay (the owner, 29.12).
// Money is in agorot. The table pays is the record of what happened, and stays when an account is deleted.
import {randomUUID} from 'node:crypto';
import {ownerLike, sealTotp as seal, openTotp as unseal} from './store.js';
import {audit} from './admin/core.js';
import {pushTo} from './push.js';
import {sendMailR, mailReady} from './mail.js';
import {ilParts} from '../shared/market.js';

export const PLANS={pro:{name:'PRO',price:1900},gold:{name:'GOLD',price:3900},premium:{name:'PREMIUM',price:4900}};
const API='https://secure.cardcom.solutions/api/v11/', DAY=864e5, TRIES=3, OPEN_DAYS=3;
const conf=(env=process.env)=>+env.CARDCOM_TERMINAL>0&&env.CARDCOM_API_NAME?{TerminalNumber:+env.CARDCOM_TERMINAL,ApiName:String(env.CARDCOM_API_NAME)}:null;
export const billReady=()=>!!conf(), billOpen=()=>billReady()&&process.env.BILLING_OPEN==='1';
const err=(code,message,status=400)=>Object.assign(new Error(message),{code,status});
const iso=t=>new Date(t).toISOString();
// a month on, on the same day of the month as the first one (31 → 28.2 → 31.3)
export function addMonth(at,day){const d=new Date(at), n=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+2,0)).getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()+1); d.setUTCDate(Math.min(day,n)); return d.toISOString()}

export function billSchema(store){store.db.exec(`
  create table if not exists subs(uid text primary key, plan text not null, next_plan text, status text not null, until text not null, day integer not null, token text, exp text, last4 text, fails integer not null default 0, created_at text not null, canceled_at text);
  create table if not exists pays(id text primary key, uid text not null, kind text not null, plan text not null, amount integer not null, disc integer not null default 0, status text not null, lp text, url text, tran text, doc text, doc_url text, note text, at text not null, paid_at text);
  create index if not exists pays_uid on pays(uid);`)}
const sub=(store,uid)=>store.db.prepare('select * from subs where uid=?').get(uid)||null;
const live=s=>!!s&&(s.status==='active'||s.status==='past_due');
const addPay=(store,p)=>{const r={id:randomUUID(),disc:0,lp:null,url:null,note:null,at:iso(Date.now()),paid_at:null,...p};
  store.db.prepare('insert into pays(id,uid,kind,plan,amount,disc,status,lp,url,note,at,paid_at) values(?,?,?,?,?,?,?,?,?,?,?,?)').run(r.id,r.uid,r.kind,r.plan,r.amount,r.disc,r.status,r.lp,r.url,r.note,r.at,r.paid_at); return r};
// what the invitations are worth now, in percents of one month: 50 for one friend, 100 for two, less what was already used
export const credit=(store,uid)=>Math.max(0,Math.min(2,store.refCount(uid))*50-store.db.prepare("select coalesce(sum(disc),0) n from pays where uid=? and status='paid'").get(uid).n);
const price=(plan,disc)=>Math.round(PLANS[plan].price*(100-disc)/100);

// An answer with HTTP 200 is Cardcom's word on the payment. Anything else (a wrong key, a bad request, no network) says
// nothing about the card, so it throws and is never counted as a refusal
async function call(path,body,{fetch:f=globalThis.fetch}={}){
  const r=await f(API+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...conf(),...body}),signal:AbortSignal.timeout(40e3)});
  const j=await r.json().catch(()=>null); if(r.status!==200||!j||typeof j.ResponseCode!=='number')throw err('gateway',`Cardcom ${r.status} ${j&&j.ResponseCode||''} ${String(j&&j.Description||'').slice(0,120)}`,502); return j}
// "Auto": the kind of the document (an exempt or a licensed dealer) is what is set in the Cardcom account, not here
const docOf=(u,plan,amount)=>({Name:String(u.name||u.email).slice(0,50),...(u.email.length<=50?{Email:u.email}:{}),IsSendByEmail:u.email.length<=50,DocumentTypeToCreate:'Auto',Products:[{Description:`תיק צ׳יק ${PLANS[plan].name}, מנוי לחודש`,Quantity:1,UnitCost:amount/100}]});

// what a card given now pays today and at the next charge. startPay charges by it, and the page shows it before the person agrees
export function terms(store,user,plan){const s=sub(store,user.id), now=Date.now(), trial=user.role==='friend'&&!s?Date.parse(user.created_at)+7*DAY:0;
  // days already given (the trial week) or already paid for: the card is only kept today, and charged when they end
  const free=Math.max(trial,s&&s.status!=='ended'?Date.parse(s.until):0), disc=Math.min(100,credit(store,user.id)), wait=free>now, hold=wait||disc===100;
  if(live(s))plan=s.next_plan||s.plan;   // only the card is replaced
  return {plan,hold,disc,amount:hold?0:price(plan,disc),next:wait?iso(free):addMonth(iso(now),live(s)&&hold?s.day:new Date(now).getUTCDate()),nextAmount:price(plan,wait?disc:0)}}
export async function startPay(store,user,plan,{base,fetch}={}){
  if(!PLANS[plan])throw err('invalid_argument','חבילה לא מוכרת.');
  if(!billReady()||!(billOpen()||ownerLike(user)))throw err('closed','התשלום עוד לא נפתח.',403);
  if(!/^https:/.test(base||''))throw err('no_base','חסרה כתובת האתר (SITE_URL).',503);
  const now=Date.now(), {hold,disc,amount,...t}=terms(store,user,plan); plan=t.plan;
  const old=store.db.prepare("select url from pays where uid=? and status='open' and kind=? and plan=? and amount=? and at>?").get(user.id,hold?'card':'first',plan,amount,iso(now-20*6e4));
  if(old)return old.url;   // a second press gets the same page, not a second payment
  const id=randomUUID(), back=x=>`${base}/index.html?pay=${x}`;
  const r=await call('LowProfile/Create',{Operation:hold?'CreateTokenOnly':'ChargeAndCreateToken',ReturnValue:id,Amount:(amount||PLANS[plan].price)/100,ISOCoinId:1,Language:'he',ProductName:`תיק צ׳יק ${PLANS[plan].name}`,
    SuccessRedirectUrl:back('ok'),FailedRedirectUrl:back('fail'),CancelRedirectUrl:back('back'),WebHookUrl:`${base}/api/pay/hook`,AdvancedDefinition:{MaxNumOfPayments:1,...(hold?{JValidateType:2}:{})},...(hold?{}:{Document:docOf(user,plan,amount)})},{fetch});
  if(r.ResponseCode!==0||!r.LowProfileId||!/^https:\/\/secure\.cardcom\.solutions\//.test(r.Url||''))throw err('gateway',`Cardcom ${r.ResponseCode} ${String(r.Description||'').slice(0,120)}`,502);
  addPay(store,{id,uid:user.id,kind:hold?'card':'first',plan,amount,disc:hold?0:disc,status:'open',lp:r.LowProfileId,url:r.Url}); return r.Url}

const paid=(store,id,from,t)=>store.db.prepare("update pays set status='paid', paid_at=?, tran=?, doc=?, doc_url=?, note=null where id=? and status=?").run(iso(Date.now()),String(t.tran||'')||null,t.doc?String(t.doc):null,/^https:\/\//.test(t.url||'')?t.url:null,id,from).changes===1;
// The result of a payment page is asked of Cardcom itself; the webhook's body and the address the person came back with are
// only a reason to ask. Called by all three (the webhook, the return, the job): the first to change the row does the rest
export async function settle(store,row,{fetch,log=()=>{}}={}){
  if(!row||row.status!=='open'||!conf())return false;
  const r=await call('LowProfile/GetLpResult',{LowProfileId:row.lp},{fetch});
  if(r.ResponseCode!==0){if(Date.now()-Date.parse(row.at)>OPEN_DAYS*DAY)store.db.prepare("update pays set status='expired' where id=? and status='open'").run(row.id); return false}
  const T=r.TranzactionInfo||{}, K=r.TokenInfo||{}, first=row.kind==='first', D=r.DocumentInfo||{};
  if(r.ReturnValue!==row.id||(first?T.ResponseCode!==0||T.CoinId!==1||Math.round(T.Amount*100)!==row.amount:!K.Token)){
    store.db.prepare("update pays set status='review', note='התשובה של קארדקום לא תואמת את הבקשה' where id=? and status='open'").run(row.id); log('billing: an answer that does not match, for review',row.id); return false}
  if(!paid(store,row.id,'open',{tran:T.TranzactionId||r.TranzactionId,doc:D.ResponseCode===0&&D.DocumentNumber,url:D.DocumentUrl}))return false;
  const u=store.userById(row.uid); if(!u){log('billing: paid by an account that was deleted',row.id); return true}
  const s=sub(store,u.id), now=Date.now(), left=s&&s.status!=='ended'?Date.parse(s.until):!s&&u.role==='friend'?Date.parse(u.created_at)+7*DAY:0, from=iso(Math.max(now,left)), keep=live(s)&&!first, day=keep?s.day:new Date(from).getUTCDate();
  const mm=String(K.CardMonth||T.CardMonth||'').padStart(2,'0'), yy=String(K.CardYear||T.CardYear||'').slice(-2);
  store.db.prepare(`insert into subs(uid,plan,status,until,day,token,exp,last4,created_at) values(?,?,'active',?,?,?,?,?,?) on conflict(uid) do update set plan=excluded.plan, next_plan=?, status='active', until=excluded.until, day=excluded.day, token=excluded.token, exp=excluded.exp, last4=excluded.last4, fails=0, canceled_at=null`)
    .run(u.id,keep?s.plan:row.plan,first?addMonth(from,day):from,day,seal(K.Token||null),mm+yy,String(T.Last4CardDigitsString||'').slice(-4)||null,iso(now),keep?s.next_plan:null);
  audit(store,{user:u,action:first?'pay.first':'pay.card',target:row.id,detail:{plan:row.plan,amount:row.amount/100}});
  if(!first)await renewOne(store,u.id,{fetch,log}).catch(e=>log('billing: renew failed:',e.message));   // a free month, or a month that already ended
  return true}

const told=(store,u,title,body,log)=>{pushTo(store,u.id,{title,body,url:'./',tag:'pay'},{log}).catch(()=>{});
  if(mailReady())sendMailR({to:u.email,subject:'תיק צ׳יק: '+title,text:body,html:`<p dir="rtl">${body}</p>`}).catch(()=>{})};
const extend=(store,s,p)=>{const base=Math.max(Date.parse(s.until),Date.now()-DAY*TRIES), day=base>Date.parse(s.until)?new Date(base).getUTCDate():s.day;   // after a long stop of the site the months that were missed are not billed
  store.db.prepare('update subs set plan=?, next_plan=case when next_plan=? then null else next_plan end, until=?, day=?, fails=0, status=case when status=\'past_due\' then \'active\' else status end where uid=?').run(p.plan,p.plan,addMonth(base,day),day,s.uid)};
const busy=new Set();
export async function renewOne(store,uid,{fetch,log=()=>{}}={}){
  if(busy.has(uid)||!conf())return null; busy.add(uid);
  try{const s=sub(store,uid); if(!live(s)||Date.parse(s.until)>Date.now())return null;
    const u=store.userById(uid); if(!u||u.status==='suspended'){if(u)cancelSub(store,u,'החשבון מושעה'); return null}
    // a charge whose answer never came is sent again under its own number, and Cardcom does not charge one number twice
    let p=store.db.prepare("select * from pays where uid=? and status='sending'").get(uid);
    if(!p){const plan=s.next_plan||s.plan, disc=Math.min(100,credit(store,uid)), amount=price(plan,disc);
      if(!amount){p=addPay(store,{uid,kind:'renew',plan,amount,disc,status:'paid',paid_at:iso(Date.now()),note:'חודש חינם על הזמנת חברים'}); extend(store,s,p); return 'free'}
      p=addPay(store,{uid,kind:'renew',plan,amount,disc,status:'sending'})}
    const token=unseal(s.token);
    let t=token?await call('Transactions/Transaction',{Amount:p.amount/100,Token:token,CardExpirationMMYY:s.exp,ISOCoinId:1,NumOfPayments:1,ExternalUniqTranId:p.id,CardOwnerInformation:{FullName:u.name||undefined,CardOwnerEmail:u.email},Document:docOf(u,p.plan,p.amount)},{fetch}):{ResponseCode:-1,Description:'אין כרטיס שמור'};
    if(t.ResponseCode===608)t=await byNumber(p,{fetch});
    if(t.ResponseCode===0){if(paid(store,p.id,'sending',{tran:t.TranzactionId,doc:t.DocumentNumber,url:t.DocumentUrl})){const c=sub(store,uid); if(c)extend(store,c,p); audit(store,{user:u,action:'pay.renew',target:p.id,detail:{plan:p.plan,amount:p.amount/100}})} return 'paid'}
    const n=s.fails+1, end=n>=TRIES; store.db.prepare("update pays set status='failed', note=? where id=?").run(`${t.ResponseCode} ${String(t.Description||'').slice(0,120)}`,p.id);
    store.db.prepare("update subs set fails=?, status=?, token=case when ? then null else token end where uid=? and status in ('active','past_due')").run(n,end?'ended':'past_due',end?1:0,uid);
    if(end)addPay(store,{uid,kind:'end',plan:s.plan,amount:0,status:'done',note:'שלושה חיובים נכשלו'});
    told(store,u,end?'המנוי הסתיים':'החיוב החודשי לא עבר',end?'החיוב לא עבר שלוש פעמים, והמנוי הסתיים. אפשר להצטרף שוב בהגדרות, "חבילות ותשלום".':'החיוב החודשי לא עבר. ננסה שוב מחר. אפשר להחליף כרטיס בהגדרות, "חבילות ותשלום".',log);
    return end?'ended':'failed'}
  finally{busy.delete(uid)}}
const byNumber=(p,o)=>call('Transactions/GetTransactionByExternalUniqTran',{ExternalUniqTranId:p.id},o);

export async function billingTask(store,{log=()=>{},fetch}={}){billSchema(store); if(!conf())return null; const o={fetch,log}, st={checked:0,renewed:0,failed:0};
  const safe=async f=>{try{return await f()}catch(e){st.failed++; log('billing:',e.message); return null}};
  for(const r of store.db.prepare("select * from pays where status='open'").all()){await safe(()=>settle(store,r,o)); st.checked++}
  // an unanswered charge of someone who cancelled meanwhile (the others are sent again below)
  for(const p of store.db.prepare("select p.* from pays p left join subs s on s.uid=p.uid where p.status='sending' and (s.uid is null or s.status not in ('active','past_due'))").all())await safe(async()=>{const t=await byNumber(p,o), s=sub(store,p.uid);
    if(t.ResponseCode===0){if(paid(store,p.id,'sending',{tran:t.TranzactionId,doc:t.DocumentNumber,url:t.DocumentUrl})&&s)extend(store,s,p)} else store.db.prepare("update pays set status='failed', note='בוטל לפני החיוב' where id=?").run(p.id)});
  for(const s of store.db.prepare("select uid from subs where status in ('active','past_due') and until<=?").all(iso(Date.now())))if(await safe(()=>renewOne(store,s.uid,o)))st.renewed++;
  log(`billing: ${st.checked} open pages checked, ${st.renewed} renewals tried, ${st.failed} failed`); return st}

export function changePlan(store,user,plan){const s=sub(store,user.id); if(!PLANS[plan]||!live(s))throw err('invalid_argument','אין מנוי פעיל לשנות.');
  store.db.prepare('update subs set next_plan=? where uid=?').run(plan===s.plan?null:plan,user.id); audit(store,{user,action:'pay.plan',target:user.id,detail:{from:s.plan,to:plan}})}
// what was paid for stays until its end; the card's token is dropped at once
export function cancelSub(store,user,note=null){const s=sub(store,user.id); if(!live(s))throw err('invalid_argument','אין מנוי פעיל לבטל.');
  store.db.prepare("update subs set status='canceled', canceled_at=?, token=null, next_plan=null where uid=?").run(iso(Date.now()),user.id);
  addPay(store,{uid:user.id,kind:'cancel',plan:s.plan,amount:0,status:'done',note}); audit(store,{user,action:'pay.cancel',target:user.id,detail:{plan:s.plan}})}

export function myBilling(store,user){const s=sub(store,user.id), c=Math.min(100,credit(store,user.id)), next=s&&(s.next_plan||s.plan), t=user.role==='friend'&&!s?Date.parse(user.created_at)+7*DAY:0;
  const can=billReady()&&(billOpen()||ownerLike(user)), q=k=>{if(!can)return null; const {amount,next,nextAmount}=terms(store,user,k); return {amount,next,nextAmount}};
  return {ready:billReady(),open:billOpen(),can,credit:c,trialEnd:t>Date.now()?iso(t):null,plans:Object.entries(PLANS).map(([k,p])=>({k,...p,q:q(k)})),
    sub:s?{plan:s.plan,next:s.next_plan,status:s.status,until:s.until,last4:s.last4,amount:live(s)?price(next,c):null}:null,
    pays:store.db.prepare("select plan,kind,amount,disc,status,doc,doc_url,paid_at from pays where uid=? and kind in ('first','renew') and status='paid' order by paid_at desc limit 60").all(user.id)}}

// the management's view: from the records above alone. Without a gateway and without records a figure is null ("חסר")
export function billingAdmin(store,{people=false}={}){const one=(q,...a)=>store.db.prepare(q).get(...a).n, mo=ilParts(new Date()).iso.slice(0,7), has=billReady()||one('select count(*) n from pays')>0;
  const P=store.db.prepare('select p.*, u.email from pays p left join users u on u.id=p.uid order by p.at desc').all(), inMo=x=>ilParts(new Date(x)).iso.slice(0,7)===mo, M=P.filter(p=>p.status==='paid'&&p.amount>0&&inMo(p.paid_at));
  const F={active:one("select count(*) n from subs where status='active' and uid in (select uid from pays where status='paid' and amount>0)"),trial:one("select count(*) n from subs where status='active' and uid not in (select uid from pays where status='paid' and amount>0)"),pastDue:one("select count(*) n from subs where status='past_due'"),revenue:M.reduce((a,p)=>a+p.amount,0)/100,renewals:M.filter(p=>p.kind==='renew').length,cancels:P.filter(p=>['cancel','end'].includes(p.kind)&&inMo(p.at)).length};
  const payers=new Set(P.filter(p=>p.status==='paid'&&p.amount>0).map(p=>p.uid)), U=store.db.prepare('select id,email,ref_by from users').all(), by={};
  for(const u of U)if(u.ref_by)(by[u.ref_by]??=[]).push({email:u.email,paid:payers.has(u.id)});
  return {ready:billReady(),open:billOpen(),mode:process.env.BILLING_OPEN==='1',month:mo,plans:Object.values(PLANS),figures:has?F:Object.fromEntries(Object.keys(F).map(k=>[k,null])),
    noDoc:P.filter(p=>p.status==='paid'&&p.amount>0&&!p.doc).length,review:P.filter(p=>p.status==='review'||p.status==='sending').length,
    refs:Object.entries(by).map(([id,L])=>({email:people?(U.find(u=>u.id===id)||{}).email||'(משתמש שהוסר)':null,friends:people?L:[],n:L.length,paid:L.filter(x=>x.paid).length})),
    log:people?P.filter(p=>p.status!=='open'&&p.status!=='expired').slice(0,100).map(p=>({at:p.paid_at||p.at,email:p.email||'(משתמש שהוסר)',kind:p.kind,plan:PLANS[p.plan].name,amount:p.amount/100,disc:p.disc,status:p.status,doc:p.doc,note:p.note})):[]}}
// by month, in shekels, for the business screen
export function paidByMonth(store){const o={}; try{for(const p of store.db.prepare("select amount,paid_at from pays where status='paid' and amount>0").all()){const m=ilParts(new Date(p.paid_at)).iso.slice(0,7); o[m]=(o[m]||0)+p.amount/100}}catch(e){} return o}

// before the site's own-header check: Cardcom's server calls this one. Only the page's number is read from the body
export function billingHook(app,store,{log}){app.post('/api/pay/hook',async(req,res)=>{const id=String(req.body&&req.body.LowProfileId||''), row=id?store.db.prepare('select * from pays where lp=?').get(id):null;
  try{await settle(store,row,{log}); res.json({ok:true})}catch(e){log('billing hook:',e.message); res.status(502).json({ok:false})}})}   // Cardcom tries again
export function billingRoutes(app,store,{needUser,siteBase,log}){
  const go=f=>async(req,res)=>{try{const x=await f(req); res.json(x||myBilling(store,req.user))}catch(e){if(!e.status)log('billing:',e.message); else if(e.code==='gateway'||e.code==='no_base')log('billing:',e.message);
    res.status(e.status||502).json({error:{code:e.code||'failed',message:e.status&&e.code!=='gateway'?e.message:'שירות התשלומים לא ענה. לא חויבת. אפשר לנסות שוב בעוד כמה דקות.'}})}};
  app.get('/api/pay',needUser,go(()=>null));
  app.post('/api/pay/start',needUser,go(async req=>({url:await startPay(store,req.user,String((req.body||{}).plan||''),{base:siteBase(req)})})));
  app.post('/api/pay/check',needUser,go(async req=>{for(const r of store.db.prepare("select * from pays where uid=? and status='open'").all(req.user.id))await settle(store,r,{log})}));
  app.post('/api/pay/plan',needUser,go(req=>changePlan(store,req.user,String((req.body||{}).plan||''))));
  app.post('/api/pay/cancel',needUser,go(req=>cancelSub(store,req.user)))}
