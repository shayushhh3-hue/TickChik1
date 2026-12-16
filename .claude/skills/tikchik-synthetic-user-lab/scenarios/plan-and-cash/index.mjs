// The deposit plan and the cash: the place most of the owner's reported bugs came from. For every synthetic user a
// small plan is made from the seed (deposits and purchases, some before the account's statement and some after), saved
// through the API, read back, and given to the page's own functions (cashLedger, planAdj, model, depTotal, realizedOf).
// The lab's own arithmetic, written from the house definitions (the tikchik skill), is the answer they are held to:
//   an account's cash = the statement's figure + every deposit marked after it − every purchase marked after it,
//   each in the currency it sits in, dollars at the rate of their own day; one figure on every screen;
//   a deposit is money from outside, never profit; a purchase moves cash into a holding; a sale's profit is first in, first out.
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {ROOT} from '../../engines/lab-server.mjs';
import {rng, hashSeed} from '../../personas/persona-generator.mjs';
import {oracle} from '../financial-calculations/index.mjs';

const WANT=['cashLedger','ledgerAll','mAllNow','depTotal','realizedOf','planAdjFor','model','acctIds','acctCcy'];
let PG=null;
// the page's functions with everything they call, found by running them: a name the page adds tomorrow is picked up by itself
export async function planFns(){
  if(PG)return PG;
  try{
    const {grab,PAGE}=await import(pathToFileURL(path.join(ROOT,'tests','page-src.js')).href);
    const G={P:null,Q:null,HS:null,DY:{points:{}},DRAFT:null,PLD:null,S:{},acct:'all',NAMEOF:{},FUNDOF:{},NUMSYM:new RegExp((/NUMSYM=\/(.+?)\/[;,]/.exec(PAGE)||[])[1]||'^\\d{5,9}$')};
    const names=[...WANT], build=()=>new Function('G',`with(G){${names.map(grab).join('\n')}\nreturn {${WANT.join(',')}}}`)(G);
    setup(G,{positions:[{sym:'A',acct:'exc',ccy:'USD',qty:1,costIls:1}],cash:[{acct:'exc',ccy:'ILS',amount:1}]},{usdIls:3.7,prices:{A:1},prev:{}},{deposits:[{id:'d',month:'2020-01',amount:1,at:'2020-01-05T09:00:00.000Z'}],purchases:[{id:'p',sym:'A',paidIls:1,qty:1,fx:3.7,at:'2020-01-06T09:00:00.000Z'}]},'2019-12-01',['exc','blink']);
    // run(fn): fn(F) with the page's functions; a name one portfolio's path needs and the others did not is added and fn runs again
    const run=fn=>{for(let i=0;i<200;i++){try{return fn(build())}catch(e){const m=/^(\w+) is not defined/.exec(e.message); if(!m||names.includes(m[1])||m[1] in G)throw e; try{grab(m[1]); names.push(m[1])}catch(x){G[m[1]]=null}}} throw new Error('the page functions did not load')};
    run(F=>{F.ledgerAll(); F.mAllNow(); F.depTotal(); F.planAdjFor('exc'); F.realizedOf([])});
    PG={ok:true,G,run};
  }catch(e){PG={ok:false,why:String(e&&e.message||e)}}
  return PG;
}
// the globals as the page holds them for one user: every account's statement is of one day (the opening point of its cash)
function setup(G,P,Q,plan,stmtDay,ids,open={}){
  G.Q=Q; G.P={...P,asOf:Object.fromEntries(ids.map(a=>[a,stmtDay])),...(open.figT?{figT:open.figT,cashAt:Object.fromEntries(Object.keys(open.figT).map(a=>[a,open.figT[a].slice(0,10)]))}:{})}; G.HS={accounts:[],depIlsNow:0,monthly:[]}; G.S={planAcct:{stocks:'all',idx:'all'}};
  G.PLD={start:'',opening:0,mode:'cheap',items:[],...plan,...(open.cashOk?{cashOk:open.cashOk}:{}),...(open.acctZero?{acctZero:open.acctZero}:{}),idx:{start:'',opening:0,mode:'manual',items:[],deposits:[],purchases:[]}};
}
const iso=(base,days,h=9)=>{const d=new Date(base.getTime()+days*864e5); d.setUTCHours(h,0,0,0); return d.toISOString()};
const r2=v=>Math.round(v*100)/100, near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(0.05,Math.abs(b)*1e-9);

// a user's marks, from the seed: `after` says on which side of the statement each one falls
export function marksFor(p,P,Q,now=new Date()){
  const R=rng(hashSeed('plan|'+p.id)), D0=new Date(now.getTime()-30*864e5), stmtDay=D0.toISOString().slice(0,10), monthly=p.preferences.monthlyDepositIls||500;
  const deposits=[], purchases=[], side=[-41,-12,3,9,16];
  const nd=2+Math.floor(R()*3); for(let i=0;i<nd;i++){const off=side[(i*2+Math.floor(R()*5))%5], at=iso(D0,off); deposits.push({id:'ld'+i,month:at.slice(0,7),amount:Math.round(monthly*(0.5+R())/50)*50||50,at,ent:at,after:off>0})}
  const held={}; for(const x of P.positions||[])(held[x.sym]=held[x.sym]||new Set()).add(x.acct);
  const can=(P.positions||[]).filter(x=>x.qty>0&&Q.prices[x.sym]!=null&&held[x.sym].size===1&&(x.ccy==='ILS'||x.ccy==='USD'));
  const np=can.length?Math.floor(R()*4):0; for(let i=0;i<np;i++){const x=can[Math.floor(R()*can.length)], off=side[Math.floor(R()*5)], at=iso(D0,off,11), usd=x.ccy==='USD', fx=usd?Math.round(Q.usdIls*(0.97+R()*0.06)*1e4)/1e4:null, qty=R()<0.5?1:0.5;
    purchases.push({id:'lp'+i,sym:x.sym,acct:x.acct,qty,paidIls:r2(qty*Q.prices[x.sym]*(usd?fx:1)*(0.98+R()*0.04)),...(usd?{fx}:{}),at,ent:at,usdSec:usd,after:off>0})}
  // a few trades for first in, first out: buys, then sales of no more than was bought
  const trades=[]; for(const sym of ['LABA','LABB']){let have=0; for(let i=0;i<5;i++){const sell=have>0&&R()<0.4, q=sell?Math.max(1,Math.floor(R()*have)):1+Math.floor(R()*9); have+=sell?-q:q; trades.push({date:iso(D0,-200+i*20+(sym==='LABB'?3:0)).slice(0,10),sym,qty:sell?-q:q,px:r2(20+R()*80)})}}
  return {stmtDay,deposits,purchases,trades};
}
const strip=L=>L.map(({after,usdSec,acct,...x})=>x);
// the house definition, in the lab's own arithmetic
// open: {at:{account: the moment of a later opening point}, zero:[accounts reset to ₪0 at that moment]}; without it the statement opens
export function cashOracle(P,Q,M,ids,ccyOf,open={}){
  const zero=open.zero||[], counts=(x,a)=>open.at&&open.at[a]?Date.parse(x.at)>Date.parse(open.at[a]):x.after;
  const by=Object.fromEntries(ids.map(a=>[a,{ils:0,usd:0}])); for(const c of P.cash||[])if(by[c.acct]&&!zero.includes(c.acct))by[c.acct][c.ccy==='USD'?'usd':'ils']+=+c.amount||0;
  const depA=ids.find(a=>ccyOf(a)!=='USD')||ids[0];   // a deposit goes to the first shekel account
  for(const d of M.deposits)if(counts(d,depA)){if(ccyOf(depA)==='USD')by[depA].usd+=d.amount/Q.usdIls; else by[depA].ils+=d.amount}
  let units=0; for(const x of M.purchases){if(!by[x.acct])continue; if(counts(x,x.acct)){if(x.usdSec)by[x.acct].usd-=x.paidIls/x.fx; else by[x.acct].ils-=x.paidIls} if(x.after)units+=x.qty*Q.prices[x.sym]*(x.usdSec?Q.usdIls:1)}
  let now=0; for(const a of ids){by[a].now=by[a].ils+by[a].usd*Q.usdIls; now+=by[a].now}
  return {by,now,units,depA};
}
function fifo(trades){const lots={}; let real=0; for(const t of [...trades].sort((a,b)=>a.date<b.date?-1:1)){const L=lots[t.sym]=lots[t.sym]||[]; if(t.qty>0)L.push([t.qty,t.px]); else{let q=-t.qty; while(q>1e-9&&L.length){const k=Math.min(q,L[0][0]); real+=k*(t.px-L[0][1]); L[0][0]-=k; q-=k; if(L[0][0]<=1e-9)L.shift()}}} return r2(real)}

export default {
  id:'plan-and-cash', title:'תוכנית ההפקדה והמזומן',
  async global(ctx){
    const no=(id,title,why)=>ctx.check('plan-and-cash',id,false,{status:'not_run',severity:'Informational',component:'page/live.html',title,actual:why});
    no('sale-through-the-page','מכירה דרך הדף: התמורה נכנסת למזומן והשווי לא יורד','זרם של הדף (אישור, שמירת שני מסמכים), לא פונקציה אחת; כאן נבדק רק חישוב הרווח הממומש');
    no('locked-month','חודש נעול לא משתנה, גם אחרי דוח חדש','דורש את מסך התוכנית; נבדק ב-tests/browser.test.js');
    no('statement-deposit-once','הפקדה שנקראה מדוח והפקדה שסומנה בתוכנית הן הפקדה אחת','קריאת דוחות כבויה במעבדה (AI); נבדק ב-tests/page-math.test.js');
    no('tax-estimates','הערכות מס','אין למעבדה חישוב עצמאי למס; נבדק ב-tests/page-math.test.js');
  },
  async user(ctx,u){
    const p=u.persona, pg=await planFns(), c=(id,ok,o)=>ctx.check('plan-and-cash',id,ok,{persona:p,component:'page/live.html',severity:'Critical',...o});
    if(!pg.ok){if(u===ctx.users[0])ctx.check('plan-and-cash','page-functions-load',false,{status:'blocked',severity:'High',component:'page/live.html',title:'פונקציות התוכנית והמזומן נטענות מהדף',actual:pg.why}); return}
    // everything that waits is done first: the page's globals are shared, so the arithmetic below runs in one go
    const R=await u.client.docs([u.paths.portfolio,'quotes/latest'],'plan-read'); if(R.status!==200)return c('documents-read',false,{severity:'High',component:'server',title:'קריאת התיק והמחירים',expected:200,actual:R.status});
    const P=R.json.docs[u.paths.portfolio].b.data, Q=R.json.docs['quotes/latest'].b.data, M=marksFor(p,P,Q);
    const doc={...u.docs.plan,deposits:strip(M.deposits),purchases:strip(M.purchases)};
    const S1=await u.client.save(u.paths.plan,doc,null,'plan-save'), back=await u.client.doc(u.paths.plan,'plan-read-back'), saved=back.json&&back.json.data;
    c('plan-saved-and-read-back',S1.status===200&&!!saved&&JSON.stringify(saved.deposits)===JSON.stringify(doc.deposits)&&JSON.stringify(saved.purchases)===JSON.stringify(doc.purchases),{severity:'High',component:'server',title:'שמירת נתונים: התוכנית נשמרת ונקראת בחזרה זהה',expected:`${doc.deposits.length} הפקדות, ${doc.purchases.length} קניות`,actual:S1.status!==200?'שמירה: '+S1.status:saved?'התוכן שונה':'קריאה: '+back.status});
    await u.client.save(u.paths.plan,u.docs.plan,null,'plan-restore');
    if(!saved)return;
    // run() starts the arithmetic again when it had to add a page function: results are kept aside and recorded once
    const {G}=pg, c0=c, out=[]; pg.run(F=>{ out.length=0; const c=(...a)=>{out.push(a)}; setup(G,P,Q,{deposits:saved.deposits,purchases:saved.purchases},M.stmtDay,['exc','blink']); const ids=F.acctIds(); setup(G,P,Q,{deposits:saved.deposits,purchases:saved.purchases},M.stmtDay,ids);
    const O=cashOracle(P,Q,M,ids,F.acctCcy), o=oracle(P,Q), ev={statement:M.stmtDay,deposits:M.deposits.map(d=>`${d.at.slice(0,10)} ₪${d.amount}${d.after?'':' (לפני הדוח)'}`),purchases:M.purchases.map(x=>`${x.at.slice(0,10)} ${x.sym} ₪${x.paidIls}${x.after?'':' (לפני הדוח)'}`)};
    let bad=[], split=[]; for(const a of ids){const L=F.cashLedger(a), w=O.by[a]; if(!near(L.now,w.now))bad.push(`${a}: ${L.now} (צפוי ${r2(w.now)})`); if(w.ils>=0&&w.usd>=0&&(!near(L.ils,w.ils)||!near(L.usd,w.usd)))split.push(`${a}: ₪${L.ils} + $${L.usd} (צפוי ₪${r2(w.ils)} + $${r2(w.usd)})`)}
    c('cash-is-statement-plus-marks',!bad.length,{title:'מזומן של חשבון = הסכום מהדוח + הפקדות שסומנו אחריו − קניות שסומנו אחריו',expected:'כל החשבונות תואמים',actual:bad.join('; ')||'תואם',evidence:ev,fix:'cashLedger / cashAnchor / markEff ב-page/live.html'});
    c('cash-in-its-own-currency',!split.length,{title:'כל תנועה בצד המטבע שלה: הפקדה בשקלים, קניית מניה דולרית בדולרים לפי שער יום הקנייה',expected:'שקלים ודולרים תואמים בנפרד',actual:split.join('; ')||'תואם',evidence:ev});
    const m=F.mAllNow(), all=F.ledgerAll(), views=ids.map(a=>F.model(G.P,Q,a,F.planAdjFor(a)).cash), sumV=views.reduce((t,v)=>t+v,0);
    c('one-cash-figure-everywhere',near(m.cash,O.now)&&near(all.now,O.now)&&near(sumV,O.now),{title:'מזומן אחד בכל מסך: יומן המזומן, שווי התיק ותצוגת כל חשבון מראים אותו סכום',expected:r2(O.now),actual:`יומן ${all.now}, שווי התיק ${r2(m.cash)}, סכום החשבונות ${r2(sumV)}`,evidence:ev,fix:'שתי דרכים מחשבות מזומן (planOpen/planAdj מול cashLedger); לבדוק איזו מהן סוטה מההגדרה'});
    c('value-is-holdings-plus-cash',near(m.total,o.total-o.cash+O.units+O.now),{title:'שווי התיק = האחזקות (כולל יחידות שנקנו אחרי הדוח) + המזומן',expected:r2(o.total-o.cash+O.units+O.now),actual:r2(m.total),evidence:ev});
    // a deposit is money from outside: the value and the cash rise by it, the money put in rises by it, the profit does not move
    {const X=1234, d0=F.depTotal(), at=iso(new Date(),-1); G.PLD.deposits.push({id:'lx',month:at.slice(0,7),amount:X,at,ent:at}); const m2=F.mAllNow(), d1=F.depTotal(); G.PLD.deposits.pop();
      c('deposit-is-not-profit',near(m2.total-m.total,X)&&near(m2.cash-m.cash,X)&&near(d1-d0,X)&&near((m2.pnl||0)-(m.pnl||0),0),{title:'הפקדה היא כסף שנכנס מבחוץ: השווי, המזומן וסך ההפקדות עולים בה, והרווח לא זז',expected:`שווי +${X}, מזומן +${X}, הפקדות +${X}, רווח +0`,actual:`שווי +${r2(m2.total-m.total)}, מזומן +${r2(m2.cash-m.cash)}, הפקדות +${r2(d1-d0)}, רווח +${r2((m2.pnl||0)-(m.pnl||0))}`})}
    // a purchase moves cash into a holding at what was paid
    {const x=(P.positions||[]).find(q=>q.qty>0&&Q.prices[q.sym]!=null&&(P.positions||[]).filter(z=>z.sym===q.sym).length===1&&(q.ccy==='ILS'||q.ccy==='USD'));
      if(x){const usd=x.ccy==='USD', worth=Q.prices[x.sym]*(usd?Q.usdIls:1), paid=r2(worth*1.01), at=iso(new Date(),-1,11); G.PLD.purchases.push({id:'lx',sym:x.sym,qty:1,paidIls:paid,...(usd?{fx:Q.usdIls}:{}),at,ent:at}); const m2=F.mAllNow(); G.PLD.purchases.pop();
        c('purchase-moves-cash-into-a-holding',near(m2.cash-m.cash,-paid)&&near(m2.total-m.total,worth-paid),{title:'קנייה מעבירה מזומן לאחזקה: המזומן יורד במה ששולם, והשווי משתנה רק בהפרש בין המחיר למה ששולם',expected:`מזומן −${paid}, שווי ${r2(worth-paid)}`,actual:`מזומן ${r2(m2.cash-m.cash)}, שווי ${r2(m2.total-m.total)}`,evidence:{sym:x.sym}})}}
    // an opening point that is not a statement, six days after it (two of the five mark days fall after it): the cash typed
    // by hand, "the cash already includes what I marked", and a reset to ₪0 of the account the deposits go to. The latest
    // opening point wins; the units of a purchase still wait for a statement, so the holdings do not change with it
    {const T=new Date(Date.parse(M.stmtDay+'T12:00:00.000Z')+6*864e5).toISOString(), all=Object.fromEntries(ids.map(a=>[a,T])), plan={deposits:saved.deposits,purchases:saved.purchases}, inv=o.total-o.cash+O.units;
      const kinds=[['typed-cash','מזומן שהוקלד ביד',{figT:all},{at:all}],['cash-already-includes','"המזומן כבר כולל את מה שסימנתי"',{cashOk:all},{at:all}],['reset-to-zero','איפוס החשבון ל-₪0',{acctZero:{[O.depA]:T}},{at:{[O.depA]:T},zero:[O.depA]}]];
      // on the day the cash was typed: a deposit written two hours before it is in the figure, one written two hours after is not
      // (the owner, 25.11: a one-time deposit written an hour after the cash was typed never reached the account's box)
      const sameDay=[-2,2].map((h,i)=>{const at=new Date(Date.parse(T)+h*36e5).toISOString(); return {id:'ls'+i,month:at.slice(0,7),amount:300+i*100,at,ent:at}});
      for(const [id,he,open,oo] of kinds){const typed=id==='typed-cash', pl=typed?{...plan,deposits:[...plan.deposits,...sameDay]}:plan, Mv=typed?{...M,deposits:[...M.deposits,...sameDay]}:M;
        setup(G,P,Q,pl,M.stmtDay,ids,open); const W=cashOracle(P,Q,Mv,ids,F.acctCcy,oo), bad=[]; for(const a of ids){const L=F.cashLedger(a); if(!near(L.now,W.by[a].now))bad.push(`${a}: ${L.now} (צפוי ${r2(W.by[a].now)})`)}
        const mm=F.mAllNow(); if(!near(mm.cash,W.now))bad.push(`מזומן בשווי התיק: ${r2(mm.cash)} (צפוי ${r2(W.now)})`); if(!near(mm.total,inv+W.now))bad.push(`שווי התיק: ${r2(mm.total)} (צפוי ${r2(inv+W.now)})`);
        c('opening-point-'+id,!bad.length,{title:`נקודת פתיחה: ${he}. המזומן מתחיל ממנה, ורק מה שסומן אחריה נוסף או יורד`,expected:'כל החשבונות ושווי התיק תואמים',actual:bad.join('; ')||'תואם',evidence:{...ev,openingPoint:T.slice(0,16),account:id==='reset-to-zero'?O.depA:'כל החשבונות'},fix:'cashAnchor / zeroOf / markEff ב-page/live.html'})}
      setup(G,P,Q,plan,M.stmtDay,ids)}
    {const got=F.realizedOf(M.trades), want=fifo(M.trades);
      c('realized-profit-first-in-first-out',near(got,want),{title:'רווח ממומש ממכירה: נכנס ראשון יוצא ראשון',expected:want,actual:got,evidence:{trades:M.trades.map(t=>`${t.date} ${t.sym} ${t.qty}@${t.px}`)}})}
    });
    for(const a of out)c0(...a);
  },
};
