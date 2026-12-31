// The page's calculations, checked on small portfolios whose answers are known by hand: values, weights, currency,
// missing prices, an empty portfolio, deposits and withdrawals, fees, realized profit, period results, the forecast,
// the peak alert per account, plan marks a later statement covers, and the date in Israel.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './page-src.js';
import fs from 'node:fs';

const near=(a,b,eps=0.005,msg='')=>{if(typeof eps==='string'){msg=eps;eps=0.005} assert.ok(Math.abs(a-b)<=eps,`${a} ≠ ${b} ${msg}`)};
const dayAgo=k=>new Date(Date.now()-k*864e5).toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});

// one set of globals, as the page has them; each test sets what it needs
const G={P:null,Q:null,HS:null,DY:null,DRAFT:null,PLD:null,S:null,NAMEOF:{},FUNDOF:{},
  acctIds:()=>['exc','blink'], acctCcy:a=>a==='blink'?'USD':'ILS'};
const F=load(['GROUPS','NAMEOF','isFundLike','effGroup','allDep','ilDay','usdRate','depNet','stmtDay','markDay','coveredBy','planOpen','planDepExtra','depTotal','feesOf','yearCost',
  'planAdj','resetAdj','mAllNow','realBuys','model','planDeposit','project','ymAdd','entered','resultOf','realizedOf','CR_DAY','crisisInfo','txBag','txUse','historyWithTx',
  'numOr','ymNow','upMonths','fxOfMonth','savedBefore','upCovers','planCovered','planExtraList','depUp','monthSeries','acctOpens','isoDay','pxOver','weekGain','jumpIn','pots','potOutQ','potOutSnap','potFlowRec','potFlowList','potFlowTotal','monRows','seriesMap','depBumps','dailyBumped','dateBack','knownDay','US_IDX','EUR_IDX','USD_IDX','expCcy','US_TRACK','ccyOfPos','rateOf','CCYHE','CCYSYM','fmtPx','pxLag','pxLagInfo','dayOfIso','HDAY',
  'fxAvg','costBasis','fxDay','realizedIls','divIls','divNetIls','decompOf','dollarCost','monthFlow','planActual','DIV_WH','divHistory'],G,['allBuy']);
const plan=(deposits=[],purchases=[])=>{G.PLD={deposits,purchases,idx:{deposits:[],purchases:[]}}};
plan();

test('model: value, weights, dollars, cash, cost, the day', ()=>{
  G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:2,costIls:600,group:'tech'},{sym:'1159250',acct:'exc',ccy:'ILS',qty:10,costIls:300},{sym:'KO',acct:'blink',ccy:'USD',qty:1,costIls:null,group:'cons'}],
    cash:[{acct:'exc',ccy:'ILS',amount:100},{acct:'blink',ccy:'USD',amount:10}]};
  G.Q={usdIls:3.5,prices:{MSFT:100,'1159250':35,KO:50},prev:{MSFT:95}};
  const m=F.model(G.P,G.Q,'all');
  near(m.total,700+350+175+100+35); near(m.cash,135);
  const ms=m.pos.find(p=>p.sym==='MSFT'); near(ms.val,700); near(ms.w,700/1360*100); near(ms.pnlPct??0,0);
  assert.equal(m.pos.find(p=>p.sym==='1159250').group,'il','an Israeli security number is an Israeli holding');
  near(m.cost,900); near(m.pnl,(700+350)-900); assert.equal(m.missingCost,1,'KO has no cost');
  near(m.dayIls,2*5*3.5); near(m.dayPct,35/(1360-35)*100);   // 16.12: against yesterday's whole portfolio, the cash too (it was the holdings alone: 1225)
  near(Object.values(m.groups).reduce((t,g)=>t+g.w,0),100,1e-6);
  assert.equal(m.acct,'all');
  const b=F.model(G.P,G.Q,'blink'); near(b.total,175+35); assert.equal(b.acct,'blink');
});

test('the day in shekels has the dollar\'s own move in it, as the houses show it: the dollar holdings at yesterday\'s prices and the dollar cash', ()=>{
  G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:2,costIls:600,group:'tech'},{sym:'1159250',acct:'exc',ccy:'ILS',qty:10,costIls:300},{sym:'KO',acct:'blink',ccy:'USD',qty:1,costIls:null,group:'cons'}],
    cash:[{acct:'exc',ccy:'ILS',amount:100},{acct:'blink',ccy:'USD',amount:10}]};
  // MSFT 95 → 100 $, the dollar 3.6 → 3.5 (a close from the same source); KO and the fund have no close of yesterday
  G.Q={usdIls:3.5,prices:{MSFT:100,'1159250':35,KO:50},prev:{MSFT:95},fxPrev:{rate:3.6,now:3.5,date:'2026-10-29'}};
  const m=F.model(G.P,G.Q,'all'), ms=m.pos.find(p=>p.sym==='MSFT');
  near(ms.dayFx,2*95*(3.5-3.6)); near(ms.dayIls,2*5*3.5+2*95*(3.5-3.6),1e-9,'the holding\'s day in shekels: its price and its rate');
  near(ms.dayPct,(100/95-1)*100,1e-9,'the percent stays the price\'s own');
  near(m.dayFx,2*95*(-0.1)+10*(-0.1)); near(m.dayIls,35-19-1);
  near(m.dayIls,(2*100*3.5+10*3.5)-(2*95*3.6+10*3.6),1e-9,'today\'s value less yesterday\'s, for what has a close of yesterday');
  // another source for the rate's close: the prices alone, as before
  G.Q={...G.Q,fxPrev:{rate:3.6,now:3.55}}; const m2=F.model(G.P,G.Q,'all'); near(m2.dayIls,35); assert.equal(m2.dayFx,0);
  // one account: only its own dollar cash
  G.Q={...G.Q,fxPrev:{rate:3.6,now:3.5}}; const e=F.model(G.P,G.Q,'exc'); near(e.dayFx,2*95*(-0.1));
});

test('prices: which of a portfolio\'s securities stop at an older close than the market\'s last session', ()=>{
  G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:1,costIls:300},{sym:'1159250',acct:'exc',ccy:'ILS',qty:10,costIls:300},{sym:'5113428',acct:'blink',ccy:'ILS',qty:5,costIls:100}],cash:[]};
  G.Q={usdIls:3.5,prices:{MSFT:100,'1159250':35,'5113428':20},meta:{MSFT:{date:'2026-10-16'},'1159250':{date:'2026-10-15',ccy:'ILS'},'5113428':{date:'2026-10-16',ccy:'ILS'}},
    lag:{il:{have:'2026-10-15',want:'2026-10-16',n:1,of:2}}};
  assert.equal(F.pxLag(),true);
  const g=F.pxLagInfo(F.model(G.P,G.Q,'all'));
  assert.deepEqual(g.map(x=>[x.k,x.name,x.syms]),[['il','תל אביב',['1159250']]],'only the Israeli security without Friday');
  assert.deepEqual(F.pxLagInfo(F.model(G.P,G.Q,'blink')),[],'the other account has Friday for all of its securities');
  assert.equal(F.dayOfIso('2026-10-16'),'יום ו׳');
  G.Q={usdIls:3.5,prices:{MSFT:100},meta:{MSFT:{date:'2026-10-16'}},lag:{}}; assert.equal(F.pxLag(),false); assert.deepEqual(F.pxLagInfo(F.model(G.P,G.Q,'all')),[]);
});

test('model: a security priced in another currency uses that currency\'s rate, or waits for it', ()=>{
  G.P={positions:[{sym:'SAP.DE',acct:'exc',ccy:'USD',qty:2,costIls:800,group:'tech'},{sym:'MSFT',acct:'exc',ccy:'USD',qty:1,costIls:300,group:'tech'}],cash:[]};
  G.Q={usdIls:3.5,prices:{'SAP.DE':100,MSFT:100},prev:{'SAP.DE':98},meta:{'SAP.DE':{ccy:'EUR'}},rates:{EUR:{rate:4}}};
  let m=F.model(G.P,G.Q,'all'); const sap=m.pos.find(p=>p.sym==='SAP.DE');
  near(sap.val,800,1e-6); assert.equal(sap.ccy,'EUR','the quote currency wins over the table'); near(sap.dayIls,2*2*4); near(m.usdPct,100,1e-6,'every foreign currency counts toward the currency cap');
  G.Q={usdIls:3.5,prices:{'SAP.DE':100,MSFT:100},meta:{'SAP.DE':{ccy:'EUR'}}};
  m=F.model(G.P,G.Q,'all'); assert.equal(m.pos.length,1,'no rate yet: left out, never priced as dollars'); assert.deepEqual(m.noRate,['SAP.DE']); near(m.total,350);
});

test('model: a missing price, an empty portfolio, no division by zero', ()=>{
  G.Q={usdIls:3.5,prices:{MSFT:100},prev:{}};
  const m=F.model({positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:1,costIls:300},{sym:'NVDA',acct:'exc',ccy:'USD',qty:5,costIls:2000}],cash:[]},G.Q,'all');
  near(m.total,350); assert.deepEqual(m.pos.map(p=>p.sym),['MSFT'],'a security without a price is left out of the value');
  const e=F.model({positions:[],cash:[]},G.Q,'all');
  assert.equal(e.total,0); assert.equal(e.dayPct,null); assert.equal(e.pnlPct,0); assert.ok(Object.values(e.groups).every(g=>g.w===0));
  assert.equal(e.hasDay,false);
});

test('deposits: a withdrawal comes off the money put in, once', ()=>{
  G.Q={usdIls:3.5,prices:{},prev:{}}; plan();
  G.HS={depIlsNow:1000,accounts:[{acct:'exc',ccy:'ILS',deposits:[{date:'2026-09-01',amount:1000},{date:'2026-09-20',amount:-200}],trades:[]},
    {acct:'blink',ccy:'USD',deposits:[{date:'2026-09-02',amount:-10}],trades:[]}]};
  near(F.depNet(),1000-200-35,1e-9);
  G.HS.accounts[0].deposits[1].inDep=true; G.HS.accounts[1].deposits[0].inDep=true;
  near(F.depNet(),1000,1e-9,'withdrawals already taken off are not taken off again');
  G.HS=null; assert.equal(F.depNet(),0);
});

test('reading a statement twice: deposits, withdrawals, fees and trades counted once', ()=>{
  G.Q={usdIls:3.5,prices:{},prev:{}}; G.HS={depIlsNow:0,accounts:[],monthly:[]};
  G.DRAFT={tx:[{acct:'exc',date:'2026-10-01',side:'deposit',amount:500,ccy:'ILS'},{acct:'exc',date:'2026-10-05',side:'withdraw',amount:200,ccy:'ILS'},
    {acct:'exc',date:'2026-10-06',side:'fee',amount:5,ccy:'ILS'},{acct:'exc',date:'2026-10-02',side:'buy',sym:'MSFT',qty:1,px:100,ccy:'USD',fee:6},
    {acct:'exc',date:'2026-10-03',side:'sell',sym:'MSFT',qty:1,px:120,ccy:'USD',fee:6}]};
  let r=F.historyWithTx(); G.HS=r.H; const A=()=>G.HS.accounts.find(a=>a.acct==='exc');
  near(G.HS.depIlsNow,300); assert.equal(A().deposits.find(d=>d.amount<0).inDep,true); near(F.depNet(),300);
  assert.equal(A().fees.length,1); near(F.feesOf(A(),3.5).ils,5+12*3.5); near(A().realizedUsd,20);
  r=F.historyWithTx(); G.HS=r.H;
  assert.equal(r.added,0,'nothing new'); near(G.HS.depIlsNow,300); near(F.depNet(),300); assert.equal(A().fees.length,1); assert.equal(A().trades.length,2);
  near(F.feesOf(A(),3.5).ils,5+12*3.5,'the same fees after reading it again');
});

test('fees: the trade\'s own fee, else the account\'s fee per US trade, plus fee rows and the note', ()=>{
  const exc={acct:'exc',ccy:'ILS',feeUsdPerTrade:6,feesNote:'ועוד 3 ₪ על קניית ת״א 125',trades:[
    {date:'2026-02-19',sym:'PEP',qty:1,px:163.8},{date:'2026-02-19',sym:'MSFT',qty:1,px:397.66},{date:'2026-03-01',sym:'TA125',qty:2,px:30,ccy:'ILS',feeIls:3},
    {date:'2026-03-02',sym:'KO',qty:-1,px:70,fee:2},{date:'2026-03-03',sym:'KO',qty:0.01,px:70,div:true}]};
  const f=F.feesOf(exc,3);
  near(f.ils,6*3+6*3+3+2*3,'the note describes the ₪3 of the TA-125 trade; it is not added again'); assert.equal(f.trades.length,4,'a dividend is not a trade'); assert.equal(f.own,2);
  assert.equal(f.trades.find(t=>t.ym==='2026-03'&&t.fee===3)!=null,true,'the shekel trade has its own ₪3, not a dollar fee');
  const none=F.feesOf({acct:'blink',ccy:'USD',trades:[{date:'2026-05-27',sym:'NVTS',qty:10,px:31.81}]},3);
  assert.equal(none.ils,0); assert.equal(none.known,false);
  near(F.feesOf({acct:'x',trades:[],fees:[{date:'2026-01-01',amount:4,ccy:'USD'},{date:'2026-01-02',amount:10,ccy:'ILS'}]},3.5).ils,24);
  assert.equal(F.feesOf({acct:'x'},3.5).ils,0);
});

test('the plan: a mark the account\'s cash already holds (cashOk) is not counted again in the cash; its units still are, and a later mark is', ()=>{
  G.Q={usdIls:3.5,prices:{MSFT:100},prev:{}};
  G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:1,costIls:350}],cash:[{acct:'exc',ccy:'ILS',amount:1000}],asOf:{exc:'2026-10-10'}};
  plan([{amount:500,at:'2026-10-12T09:00:00Z'}],[{sym:'MSFT',paidIls:350,qty:1,at:'2026-10-12T10:00:00Z'}]);
  const G2=Object.assign(Object.create(G),{trackAcct:()=>'all'});
  const C=load(['GROUPS','NAMEOF','isFundLike','effGroup','US_IDX','EUR_IDX','USD_IDX','expCcy','US_TRACK','ccyOfPos','rateOf','CCYHE','CCYSYM','allDep','ilDay','usdRate','stmtDay','markDay','coveredBy','cashOkAt','inCashOk','buyAcct','depAcct','planOpen','planAdj','resetAdj','mAllNow','model'],G2);
  // both marks came after the statement of 10.10: the deposit raises the cash, the purchase takes it and adds a unit
  let m=C.mAllNow(); near(m.cash,1000+500-350); near(m.total,2*350+1150);
  // the owner: the account's ₪1,000 already holds what was marked up to 12.10 noon
  G.PLD.cashOk={exc:'2026-10-12T12:00:00Z'};
  const o=C.planOpen(); assert.deepEqual(o.deps,[]); assert.deepEqual(o.buys.map(b=>b.sym),['MSFT'],'the unit is still to come in a statement'); assert.equal(o.inCash.length,1);
  m=C.mAllNow(); near(m.cash,1000,'the account\'s own figure, no money counted twice'); near(m.total,2*350+1000);
  G.PLD.deposits.push({amount:200,at:'2026-10-13T09:00:00Z'}); near(C.mAllNow().cash,1200,'a mark after that moment moves the cash again');
  plan();
});
test('the deposits\' dollars are a sum of parts, each at its own day\'s rate: a new deposit joins and re-rates nothing', ()=>{
  const U=load(['depUsd','usdParts'],{});
  // ₪700 when a dollar was ₪3.50, then ₪400 when it was ₪4.00
  const first=[{amount:700,fx:3.5,fxDay:'2026-10-01'}]; assert.deepEqual(U.usdParts(first),{usd:200,ils:700,n:1,miss:0});
  const both=[...first,{amount:400,fx:4,fxDay:'2026-11-25',once:true}], r=U.usdParts(both);
  assert.equal(r.usd,300,'$200 as they were, and $100 at the new rate; not ₪1,100 at today\'s rate ($275)'); assert.equal(r.ils,1100); assert.equal(r.n,2);
  near(U.depUsd(both[0]),200); near(U.depUsd(both[1]),100);
  // a deposit recorded before rates were kept is said, not guessed
  assert.deepEqual(U.usdParts([...both,{amount:500}]),{usd:300,ils:1100,n:2,miss:1}); assert.equal(U.depUsd({amount:500}),null);
});
test('the plan: marks a later statement covers are not added again', ()=>{
  G.Q={usdIls:3.5,prices:{MSFT:100,NVDA:200},prev:{}};
  G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:1,costIls:350}],cash:[{acct:'exc',ccy:'ILS',amount:0}],asOf:{exc:'2026-10-10'}};
  plan([{amount:1000,at:'2026-10-05T09:00:00Z'},{amount:500,at:'2026-10-12T09:00:00Z'},{amount:50}],
       [{sym:'MSFT',paidIls:350,qty:1,at:'2026-10-05T09:00:00Z'},{sym:'NVDA',paidIls:700,qty:1,at:'2026-10-12T09:00:00Z'}]);
  const o=F.planOpen(); assert.deepEqual(o.deps.map(d=>d.amount),[500,50],'the 5.10 deposit is in the 10.10 statement; one without a date stays');
  assert.deepEqual(o.buys.map(b=>b.sym),['NVDA']);
  const adj=F.planAdj(); near(adj.dep,550); assert.equal(adj.buys.length,1);
  near(F.mAllNow().total,350+550,1e-9,'MSFT and the open deposits; NVDA is not held yet, so its purchase stays as cash');
  // the deposits total: the history already has the 5.10 deposit (6.10, same amount), so the plan's copy is not added
  G.HS={depIlsNow:1000,accounts:[{acct:'exc',ccy:'ILS',deposits:[{date:'2026-10-06',amount:1000}],trades:[]}]};
  near(F.planDepExtra(),550); near(F.depTotal(),1550);
  G.HS={depIlsNow:0,accounts:[]}; near(F.planDepExtra(),1550,1e-9,'without it in the history, every plan deposit counts');
  plan();
});

test('the peak alert: one account against its own peak, money moved since counted', ()=>{
  G.Q={usdIls:3.5,prices:{MSFT:100,KO:100},prev:{}}; plan();
  G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'ILS',qty:50},{sym:'KO',acct:'blink',ccy:'ILS',qty:39}],cash:[],asOf:{}};
  G.DY={points:{[dayAgo(20)]:{v:9000,dep:9000,by:{exc:5500,blink:3500}},[dayAgo(10)]:{v:10000,dep:9000,by:{exc:6000,blink:4000}},[dayAgo(5)]:{v:9800,dep:9000,by:{exc:5900,blink:3900}}}};
  G.HS={depIlsNow:9000,accounts:[{acct:'exc',ccy:'ILS',deposits:[],trades:[]},{acct:'blink',ccy:'ILS',deposits:[],trades:[]}]};
  const bl=F.model(G.P,G.Q,'blink'); near(bl.total,3900);
  assert.equal(F.crisisInfo(bl),null,'blink at 3,900 is 2.5% under its own peak of 4,000, not 61% under all the accounts\' 10,000');
  G.P.positions[0].qty=46; const all=F.model(G.P,G.Q,'all'); near(all.total,8500);
  const cr=F.crisisInfo(all); assert.ok(cr&&cr.peak); near(cr.peak.pct,15);
  // 1,000 withdrawn since the peak: the comparison drops by the same amount
  G.HS.depIlsNow=8000; G.HS.accounts[0].deposits.push({date:dayAgo(2),amount:-1000,inDep:true});
  const cr2=F.crisisInfo(all); assert.ok(!cr2||!cr2.peak||cr2.peak.pct<10,'5.6% under the peak after the withdrawal');
  G.P.positions[1].qty=30; G.HS.accounts[1].deposits.push({date:dayAgo(1),amount:-800,inDep:true});
  assert.equal(F.crisisInfo(F.model(G.P,G.Q,'blink')),null,'3,000 after taking out 800 is 6% under 3,200');
});

test('realized profit: first in, first out', ()=>{
  near(F.realizedOf([{date:'2026-01-01',sym:'A',qty:10,px:10},{date:'2026-02-01',sym:'A',qty:10,px:20},{date:'2026-03-01',sym:'A',qty:-15,px:30}]),10*20+5*10);
  near(F.realizedOf([{date:'2026-03-01',sym:'B',qty:-5,px:30}]),0,'a sale with no known buy adds nothing');
  assert.equal(F.realizedOf([]),0);
});

test('the average buy rate of the dollars: statement totals and saved conversions, a rate under 1 is dollars per shekel', ()=>{
  near(F.fxAvg({accounts:[{acct:'exc',fxIls:9000,fxUsd:2400}]}),3.75,1e-9);
  near(F.fxAvg({accounts:[{acct:'blink',fx:[{date:'2026-07-01',amount:350,ccy:'ILS',toCcy:'USD',toAmount:100},{date:'2026-07-02',amount:700,ccy:'ILS',toCcy:'USD',rate:3.5},
    {date:'2026-07-03',amount:400,ccy:'ILS',toCcy:'USD',rate:0.25},{date:'2026-07-04',amount:100,ccy:'USD',toCcy:'ILS',toAmount:350},{date:'2026-07-05',amount:50,ccy:'ILS',toCcy:'USD'}]}]}),(350+700+400)/(100+200+100),1e-9,
    'a conversion with neither the dollars nor a rate, and a sale of dollars, do not count');
  assert.equal(F.fxAvg({accounts:[]}),null); assert.equal(F.fxAvg(null),null);
});

// the breakdown of the result: a made-up portfolio whose parts are known by hand
const decP=()=>({positions:[
  {sym:'MSFT',acct:'exc',ccy:'USD',qty:2,costIls:600,costUsd:150,group:'tech'},        // the statement gives both costs
  {sym:'KO',acct:'blink',ccy:'USD',qty:4,costIls:null,group:'cons'},                    // only the trades: 4 bought at $40
  {sym:'NVDA',acct:'exc',ccy:'USD',qty:3,costIls:1500,group:'tech'},                    // a shekel cost; the trades cover one unit of three
  {sym:'TA125',acct:'exc',ccy:'ILS',qty:10,costIls:300,group:'il'},
  {sym:'AAPL',acct:'blink',ccy:'USD',qty:1,group:'tech'}],                              // no cost at all
  cash:[{acct:'exc',ccy:'ILS',amount:100}],asOf:{}});
const decQ=()=>({usdIls:3.5,prices:{MSFT:100,KO:50,NVDA:150,TA125:35,AAPL:200},prev:{},meta:{TA125:{ccy:'ILS'}}});
const decH=()=>({depIlsNow:3000,monthly:[],accounts:[
  {acct:'exc',ccy:'ILS',fxIls:9000,fxUsd:2400,realizedUsd:999,fees:[{date:'2026-03-01',amount:10,ccy:'ILS'}],deposits:[],trades:[
    {date:'2026-01-05',sym:'NVDA',qty:1,px:100,ccy:'USD'},{date:'2026-02-01',sym:'TA125',qty:5,px:20,ccy:'ILS'},{date:'2026-03-01',sym:'TA125',qty:-5,px:30,ccy:'ILS'},
    {date:'2026-04-01',sym:'MSFT',qty:0.01,px:100,ccy:'USD',div:true,total:1}]},
  {acct:'blink',ccy:'USD',divGrossUsd:2,divTaxUsd:0.5,deposits:[],trades:[{date:'2026-01-10',sym:'KO',qty:4,px:40}]}]});

test('the cost of each holding: the statement\'s, the lots from the trades, or an estimate at the average buy rate', ()=>{
  const B=F.costBasis(decP(),decQ(),decH()), by=Object.fromEntries(B.rows.map(r=>[r.sym,r]));
  near(B.avg,3.75,1e-9);
  assert.equal(by.MSFT.src,'stmt'); near(by.MSFT.costNat,150); near(by.MSFT.costIls,600); assert.equal(by.MSFT.ilsEst,false);
  assert.equal(by.KO.src,'trades'); near(by.KO.costNat,160); near(by.KO.costIls,600,1e-9,'the dollar cost at the average buy rate'); assert.equal(by.KO.ilsEst,true);
  assert.equal(by.NVDA.src,'est','one unit of three in the trades is not enough'); near(by.NVDA.costNat,400,1e-9); near(by.NVDA.costIls,1500);
  assert.equal(by.TA125.src,'stmt'); near(by.TA125.costNat,300);
  assert.equal(by.AAPL.noCost,true); assert.equal(by.AAPL.costNat,null); near(by.AAPL.val,700);
  // a sale takes the first lots: 3 bought at 10, 2 at 20, 3 sold: the 2 left cost 20 each
  const hs={accounts:[{acct:'exc',ccy:'ILS',trades:[{date:'2026-01-01',sym:'A',qty:3,px:10,ccy:'USD'},{date:'2026-01-02',sym:'A',qty:2,px:20,ccy:'USD'},{date:'2026-01-03',sym:'A',qty:-3,px:50,ccy:'USD'}]}]};
  const a=F.costBasis({positions:[{sym:'A',acct:'exc',ccy:'USD',qty:2}]},{usdIls:3.5,prices:{A:60}},hs).rows[0];
  assert.equal(a.src,'trades'); near(a.costNat,40); near(a.costIls,40*3.5,1e-9,'no buy rate known: today\'s');
  // the same security in another account has its own lots
  assert.equal(F.costBasis({positions:[{sym:'A',acct:'blink',ccy:'USD',qty:2}]},{usdIls:3.5,prices:{A:60}},hs).rows[0].noCost,true);
  // no history at all: the statement's costs only
  assert.equal(F.costBasis({positions:[{sym:'A',acct:'exc',ccy:'USD',qty:2,costIls:700}]},{usdIls:3.5,prices:{A:60}},null).rows[0].costNat,null);
});

test('sales and dividends from the history, in shekels: shekel trades as they are, the rest at today\'s rate', ()=>{
  const [exc,blink]=decH().accounts;
  near(F.realizedIls(exc,3.5),50,1e-9,'TA-125 sold in shekels: 5 × (30 − 20); the statement\'s 999 is not used when the trades are there');
  near(F.realizedIls(blink,3.5),0); near(F.realizedIls({acct:'x',ccy:'USD',realizedUsd:20},3.5),70,1e-9,'no trades: the statement\'s number');
  near(F.divNetIls(exc,3.5),3.5,1e-9,'the dividend row\'s amount'); near(F.divNetIls(blink,3.5),1.5*3.5,1e-9,'no dividend rows: the statement\'s totals');
  near(F.divNetIls({acct:'x',ccy:'USD',trades:[{date:'2026-01-01',sym:'KO',qty:0.5,px:2,div:true}]},3.5),3.5,1e-9,'no amount shown: units times price');
});

test('where the result came from: the same bottom line as the headline, and the parts add up to it', ()=>{
  G.P=decP(); G.Q=decQ(); G.HS=decH(); G.DY=null; plan();
  const m=F.mAllNow(), D=F.decompOf(G.P,G.Q,G.HS,m,F.planOpen().buys,F.depTotal());
  near(m.total,700+700+1575+350+700+100); near(D.total,m.total-3000,1e-9,'the headline\'s result: value today against the money put in');
  near(D.price,175+140+175+50,1e-9,'each holding\'s move in its own currency, at today\'s rate');
  near(D.fx,-75-40-100,1e-9,'the dollar: the dollar cost at today\'s rate against the shekel cost');
  near(D.real,50,1e-9); near(D.div,3.5+5.25,1e-9); near(D.fees,-10,1e-9);
  near(D.price+D.fx+D.real+D.div+D.fees+D.other,D.total,1e-9,'the parts add up to the whole');
  assert.deepEqual(D.est,['KO','NVDA'],'estimated at the average buy rate'); assert.deepEqual(D.none,['AAPL']); near(D.noneVal,700); assert.deepEqual(D.allPx,[]);
  // a deposit and a purchase ticked in the plan: the value and the money in move together, so the result does not
  plan([{amount:500}],[{sym:'MSFT',paidIls:300,qty:1,px:100,fx:3}]);
  const m2=F.mAllNow(), D2=F.decompOf(G.P,G.Q,G.HS,m2,F.planOpen().buys,F.depTotal());
  near(m2.total,m.total+500-300+350,1e-9,'₪500 more cash; ₪300 of cash became one MSFT worth ₪350 today'); near(F.depTotal(),3500);
  near(D2.total,D.total+50,1e-9,'the deposit moves nothing; the purchase is up ₪50'); near(D2.price,D.price,1e-9,'bought at $100, worth $100'); near(D2.fx,D.fx+50,1e-9,'bought at a rate of 3, held at 3.5: $100 × 0.5');
  near(D2.price+D2.fx+D2.real+D2.div+D2.fees+D2.other,D2.total,1e-9);
  // a dollar holding with a shekel cost and nothing to split it by goes under prices, and says so
  G.HS.accounts[0].fxIls=0; G.HS.accounts[0].fxUsd=0; plan();
  const D3=F.decompOf(G.P,G.Q,G.HS,F.mAllNow(),[],F.depTotal());
  assert.deepEqual(D3.allPx,['NVDA']); assert.deepEqual(D3.est,['KO'],'KO\'s dollar cost becomes shekels at today\'s rate, so its shekel cost is an estimate'); near(D3.price+D3.fx+D3.real+D3.div+D3.fees+D3.other,D3.total,1e-9);
  const ko=F.costBasis(G.P,G.Q,G.HS).rows.find(r=>r.sym==='KO'); near(ko.costIls,160*3.5,1e-9); assert.equal(ko.ilsEst,true);
  G.P=null; G.Q=null; G.HS=null; plan();
});

test('the dollar view: each holding\'s dollar cost and the dollar value of the same part, so the profit leaves the rate out', ()=>{
  G.P=decP(); G.Q=decQ(); G.HS=decH(); plan();
  const D=F.dollarCost(G.P,G.Q,G.HS,[]);
  assert.deepEqual(Object.keys(D).sort(),['KO','MSFT','NVDA','TA125'],'a holding with no cost at all is not in it');
  near(D.MSFT.cost,150); near(D.MSFT.val,200); assert.equal(D.MSFT.est,false,'the statement\'s dollar cost');
  near(D.KO.cost,160); near(D.KO.val,200); assert.equal(D.KO.est,false,'the lots from the trades');
  near(D.NVDA.cost,400,1e-9); near(D.NVDA.val,450); assert.equal(D.NVDA.est,true,'estimated at the average buy rate');
  near(D.TA125.cost,300/3.5,1e-9); near(D.TA125.val,350/3.5,1e-9); assert.equal(D.TA125.est,true,'a shekel holding: its own profit, at today\'s rate');
  // a purchase ticked in the plan adds its dollars at the price it marked; one account alone has only its own rows
  const D2=F.dollarCost(G.P,G.Q,G.HS,[{sym:'MSFT',paidIls:300,qty:1,px:100,fx:3}]); near(D2.MSFT.cost,250); near(D2.MSFT.val,300);
  const D3=F.dollarCost(G.P,G.Q,G.HS,[{sym:'MSFT',paidIls:300,qty:1,px:100,fx:3}],'blink'); assert.deepEqual(Object.keys(D3),['KO'],'the plan\'s purchase belongs to the whole portfolio only');
  G.P=null; G.Q=null; G.HS=null;
});

test('the plan chart\'s real part: the money in and the holdings at cost, month by month, ending on today\'s totals', ()=>{
  const cur=F.ymNow(), m=k=>F.ymAdd(cur,-k); plan(); G.DY=null;
  // ₪10,000 three months ago, ₪2,000 last month (read from a screenshot); MSFT bought three months ago ($100 × 20 at 3.5),
  // KO last month ($50 × 10); ₪500 cash today
  G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:20,costIls:7000},{sym:'KO',acct:'exc',ccy:'USD',qty:10,costIls:1750}],cash:[{acct:'exc',ccy:'ILS',amount:500}]};
  G.Q={usdIls:3.5,prices:{MSFT:120,KO:50},prev:{}};
  G.HS={depIlsNow:12000,monthly:[],accounts:[{acct:'exc',ccy:'ILS',deposits:[{date:m(3)+'-02',amount:10000},{date:m(1)+'-05',amount:2000}],
    trades:[{date:m(3)+'-03',sym:'MSFT',qty:20,px:100,ccy:'USD'},{date:m(1)+'-06',sym:'KO',qty:10,px:50,ccy:'USD'}]}]};
  near(F.monthFlow(m(1)),2000); near(F.monthFlow(m(2)),0);
  const A=F.planActual(F.mAllNow());
  assert.deepEqual(A.map(r=>r.ym),[m(3),m(2),m(1),cur],'from the first month the records know of, to today');
  assert.deepEqual(A.map(r=>r.ad),[10000,10000,12000,12000],'the money in, as the deposits read');
  assert.deepEqual(A.map(r=>r.ai),[7000,7000,8750,8750],'in securities at cost: today\'s holdings, less what was bought after each month');
  near(A[3].ad,F.depTotal(),1e-9,'today is the headline\'s total');
  // a plan that starts earlier shows the months before as well, with nothing in
  const B=F.planActual(F.mAllNow(),m(5)); assert.equal(B[0].ym,m(5)); assert.equal(B[0].ad,0); assert.equal(B[0].ai,0);
  // no history: one point, today, from the portfolio
  G.HS=null; const C=F.planActual(F.mAllNow()); assert.deepEqual(C.map(r=>[r.ym,r.ad,r.ai]),[[cur,0,8750]]);
  G.P=null; G.Q=null;
});

test('16.12 the audit: two equal deposits or purchases of one statement are two, and reading it again adds none', ()=>{
  G.Q={usdIls:3.5,prices:{},prev:{}}; G.HS={depIlsNow:0,accounts:[],monthly:[]}; G.DY=null;
  const tx=[{acct:'exc',date:'2026-07-01',side:'deposit',amount:1000,ccy:'ILS'},{acct:'exc',date:'2026-07-01',side:'deposit',amount:1000,ccy:'ILS'},
    {acct:'exc',date:'2026-07-02',side:'buy',sym:'TEVA',qty:10,px:50,ccy:'ILS'},{acct:'exc',date:'2026-07-02',side:'buy',sym:'TEVA',qty:10,px:50,ccy:'ILS'},
    {acct:'blink',date:'2026-07-01',side:'deposit',amount:1000,ccy:'USD'},{acct:'exc',date:'2026-07-03',side:'fee',amount:5,ccy:'ILS'},{acct:'exc',date:'2026-07-03',side:'fee',amount:5,ccy:'ILS'}];
  G.DRAFT={tx}; let hx=F.historyWithTx(); G.HS=hx.H; const E=()=>G.HS.accounts.find(a=>a.acct==='exc');
  assert.equal(E().deposits.length,2,'two deposits of 1,000 on one day'); assert.equal(E().trades.length,2,'two equal purchases'); assert.equal(E().fees.length,2);
  assert.equal(G.HS.depIlsNow,2000+3500,'both shekel deposits and the dollar one counted');
  G.DRAFT={tx}; hx=F.historyWithTx(); G.HS=hx.H; assert.equal(E().deposits.length,2,'the same statement again: nothing more'); assert.equal(E().trades.length,2); assert.equal(G.HS.depIlsNow,5500);
  G.DRAFT={tx:[tx[0],tx[2]]}; hx=F.historyWithTx(); G.HS=hx.H; assert.equal(E().deposits.length,2,'an overlapping statement with one of them: still two');
  G.DRAFT=null; G.HS=null; G.Q=null;
});

test('dividends received: a cash one is kept, its tax too; per security gross, tax, net and where the net went', ()=>{
  G.Q={usdIls:3.5,prices:{},prev:{}}; G.HS={depIlsNow:0,accounts:[],monthly:[]}; G.DY=null;
  // KO pays $15 net in cash with $5 withheld; MSFT reinvests $7.5 net in 0.02 units ($375 each), tax not shown; read twice
  const tx=[{acct:'blink',date:'2026-07-01',side:'div',sym:'KO',qty:null,px:null,amount:15,tax:5,ccy:'USD'},{acct:'blink',date:'2026-08-01',side:'div',sym:'MSFT',qty:0.02,px:375,amount:7.5,ccy:'USD'}];
  G.DRAFT={tx}; let hx=F.historyWithTx(); G.HS=hx.H; G.DRAFT={tx}; hx=F.historyWithTx(); G.HS=hx.H;
  const B=G.HS.accounts.find(a=>a.acct==='blink'); assert.equal(B.trades.length,2,'the cash dividend is kept, once');
  const ko=B.trades.find(t=>t.sym==='KO'); assert.deepEqual([ko.qty,ko.div,ko.total,ko.tax],[0,true,15,5]);
  const D=F.divHistory(G.HS,3.5), by=Object.fromEntries(D.rows.map(r=>[r.sym,r]));
  near(by.KO.gross,20*3.5); near(by.KO.tax,5*3.5); near(by.KO.net,15*3.5); near(by.KO.cash,15*3.5); assert.equal(by.KO.est,false);
  near(by.MSFT.net,7.5*3.5); near(by.MSFT.tax,7.5/0.75*0.25*3.5,1e-9,'not shown: 25% of the gross'); assert.equal(by.MSFT.est,true); near(by.MSFT.re,7.5*3.5); near(by.MSFT.units,0.02,1e-12);
  near(D.tot.net,22.5*3.5); near(D.tot.gross,D.tot.net+D.tot.tax,1e-9); assert.equal(D.tot.n,2);
  assert.equal(F.realizedOf(B.trades.filter(t=>!t.div)),0,'a dividend is not a sale'); near(F.feesOf(B,3.5).ils,0);
  // an account with only its statement's totals is one row of that account
  const S=F.divHistory({accounts:[{acct:'exc',ccy:'ILS',trades:[],divGrossUsd:10,divTaxUsd:2.5}]},3.5);
  assert.equal(S.rows[0].stmt,true); near(S.tot.gross,35); near(S.tot.tax,8.75); near(S.tot.net,26.25);
  assert.deepEqual(F.divHistory(null,3.5).rows,[]);
  G.HS=null; G.DRAFT=null; G.Q=null;
});

test('a period\'s result: the change in value less the change in deposits; the return counts money in from mid-month', ()=>{
  const S={'2026-01':{val:1000,dep:1000},'2026-02':{val:1300,dep:1200},'2026-03':{val:1100,dep:1200}};
  // February: +100 on 1,000 at the start and 200 put in during the month, counted for half of it (Modified Dietz)
  const r=F.resultOf(S,['2026-02']); near(r.gain,100); near(r.dep,200); near(r.pct,100/(1000+200*0.5)*100);
  // three months from nothing: January's 1,000 is where the period starts (counted in full), February's 200 for 1.5 of 3 months
  const q=F.resultOf(S,['2026-01','2026-02','2026-03']); assert.equal(q.fromZero,true); near(q.gain,-100); near(q.pct,-100/(1000+200*1.5/3)*100);
  // a first month that is not where the money starts: the period starts a month later
  const n=F.resultOf({...S,'2026-01':{val:1000,dep:1000,nostart:true}},['2026-01','2026-02']); assert.equal(n.first,'2026-02'); assert.equal(n.cut,true); near(n.gain,100);
  // one month from a table uploaded from the app keeps the app's own return
  near(F.resultOf({...S,'2026-02':{val:1300,dep:1200,ret:7.5,up:true}},['2026-02']).pct,7.5);
  assert.equal(F.resultOf(S,['2025-05']).ok,false);
  // 1.12 (the court): the month the holdings were entered (from ₪0 to 24,592 with 500 put in) is not a gain of 24,092;
  // its start is not known, so it has no result and the next month is measured from it
  const E={'2026-10':{val:0,dep:0},'2026-11':{val:24592,dep:500},'2026-12':{val:24897,dep:500}};
  assert.equal(F.resultOf(E,['2026-11']).ok,false); const d=F.resultOf(E,['2026-12']); near(d.gain,305);
  const y=F.resultOf(E,['2026-10','2026-11','2026-12']); assert.equal(y.first,'2026-12'); near(y.gain,305);
});

test('a monthly table without years: the latest month is the latest one up to today, back one month at a time', ()=>{
  const r=F.monRows([{month:11,value:100,returnPct:1,flow:0},{month:12,value:110,returnPct:2,flow:5},{month:1,value:120,returnPct:3,flow:0},{month:2,value:130,returnPct:-1,flow:-10}],'2026-02-20');
  assert.deepEqual(r.map(x=>x.ym),['2025-11','2025-12','2026-01','2026-02']); assert.equal(r[3].part,true); assert.equal(r[3].asOf,'2026-02-20'); assert.equal(r[0].part,undefined);
  assert.deepEqual([r[3].v,r[3].ret,r[3].flow,r[3].ccy],[130,-1,-10,'ILS']);
  // newest first, as some apps show it; February is over by March
  const d=F.monRows([{month:2,value:130},{month:1,value:120},{month:12,value:110}],'2026-03-05');
  assert.deepEqual(d.map(x=>x.ym),['2025-12','2026-01','2026-02']); assert.equal(d.some(x=>x.part),false);
  // a month after this one is last year's
  assert.deepEqual(F.monRows([{month:11,value:1},{month:12,value:2}],'2026-10-14').map(x=>x.ym),['2025-11','2025-12']);
  // years that are shown are kept; a row without a month or a value is left out
  assert.deepEqual(F.monRows([{month:5,year:2024,value:1},{month:6,year:2024,value:2},{month:0,value:3},{month:7,value:null}],'2026-10-14').map(x=>x.ym),['2024-05','2024-06']);
  assert.deepEqual(F.monRows(null,'2026-10-14'),[]);
  // two screenshots that overlap: a row that shows twice is one month
  assert.deepEqual(F.monRows([7,8,9,8,9,10].map(m=>({month:m,value:m*100})),'2026-10-14').map(x=>x.ym),['2026-07','2026-08','2026-09','2026-10']);
  // thirteen months listed oldest first: October comes twice, a year apart
  assert.deepEqual(F.monRows([10,11,12,1,2,3,4,5,6,7,8,9,10].map((m,i)=>({month:m,value:100+i})),'2026-10-14').map(x=>x.ym).filter(x=>x.endsWith('-10')),['2025-10','2026-10']);
});

test('the months: a table uploaded from an app, its own returns, and the money in counted once', ()=>{
  const cur=F.ymNow(), m=k=>F.ymAdd(cur,-k);
  const up=[{ym:m(3),v:10100,ccy:'ILS',ret:1,flow:10000},{ym:m(2),v:10302,ccy:'ILS',ret:2,flow:0},{ym:m(1),v:15000,ccy:'ILS',ret:-1.5,flow:5000}];
  G.HS={depIlsNow:0,monthly:[],accounts:[{acct:'exc',ccy:'ILS',trades:[],deposits:[],monthly:up}]}; G.P=null; G.Q=null; G.DY=null; plan();
  let S=F.monthSeries();
  assert.deepEqual(S.map(r=>[r.ym,r.src,r.val,r.flow,r.dep]),[[m(3),'up',10100,10000,10000],[m(2),'up',10302,0,10000],[m(1),'up',15000,5000,15000]]);
  assert.equal(S[0].gain,null,'the first month: its start is not known'); assert.equal(S[0].ret,1); assert.equal(S[0].own,true,'the app\'s own return'); near(S[2].gain,15000-10302-5000);
  near(F.depUp(),15000,'all the money in comes from the table');
  // a deposit saved one by one in a month the table covers is not counted again
  G.HS.accounts[0].deposits=[{date:m(1)+'-10',amount:5000,ccy:'ILS'}]; G.HS.depIlsNow=5000;
  near(F.depTotal(),15000);
  // the plan's deposit of such a month is covered by the table too
  plan([{month:m(1),amount:400,at:m(1)+'-12T10:00:00Z'}]); near(F.planDepExtra(),0); near(F.depTotal(),15000); plan();
  // with a portfolio: the current month is today's value, and its money in is what came in since the last month-end
  G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:50,costIls:15000,group:'tech'}],cash:[]}; G.Q={usdIls:3.5,prices:{MSFT:100},prev:{}};
  S=F.monthSeries(); const now=S[S.length-1]; assert.equal(now.now,true); near(now.val,17500); near(now.flow,0); near(now.gain,2500); near(now.ret,2500/15000*100);
  // a saved month-end (from a statement) wins over the uploaded table for its month, and its money in is not added again
  G.HS.monthly=[{ym:m(2),tot:10400,by:{exc:10400},dep:10000}];
  S=F.monthSeries(); const two=S.find(r=>r.ym===m(2)); assert.equal(two.src,'saved'); assert.equal(two.val,10400); near(F.depUp(),15000-5000,'month -2 is the statement\'s now');
  // another account that holds something today but has no monthly data: those months are only part of the portfolio
  G.HS.monthly=[]; G.P.positions.push({sym:'KO',acct:'blink',ccy:'USD',qty:1,costIls:200,group:'cons'});
  S=F.monthSeries(); assert.deepEqual(S.filter(r=>r.miss).map(r=>r.ym),[m(3),m(2),m(1)]); assert.deepEqual(S[0].miss,['blink']);
  // money put in long before the table (₪50,000 a year ago): it is in the total, but no month of the table and not this
  // month shows it as money in
  G.P.positions=G.P.positions.filter(p=>p.acct==='exc'); G.HS.accounts[0].deposits.push({date:m(12)+'-05',amount:50000,ccy:'ILS'}); G.HS.depIlsNow=55000;
  S=F.monthSeries(); const n2=S[S.length-1]; near(F.depTotal(),65000); near(n2.flow,0); near(n2.gain,2500); near(S.find(r=>r.ym===m(1)).flow,5000); near(S.find(r=>r.ym===m(3)).dep,60000,0.01,'the deposits so far include what came before the table');
  // a month with no row of its own still has its money in: the months before it count it in their deposits so far
  G.HS.accounts[0].deposits=[{date:m(1)+'-10',amount:5000,ccy:'ILS'}]; G.HS.depIlsNow=5000; G.HS.accounts[0].monthly=up.slice(0,2);   // the table ends at month -2
  S=F.monthSeries(); near(S.find(r=>r.ym===m(2)).dep,10000,0.01,'month -1 has no row, but its ₪5,000 is not counted before it'); near(S[S.length-1].flow,0);
  // the reports of someone whose only month is this one, with holdings and no money put in: the month the portfolio was
  // entered, so no result (1.12, the court: its whole value is not a gain); with the money in that explains it, from the start
  // 1.12: a saved month is its whole value with the plan's own cash, not the accounts alone (its deposits include the plan's)
  {const pm=F.ymAdd(cur,-1); G.HS={depIlsNow:500,monthly:[{ym:pm,exc:24591.87,blink:0,tot:25091.86,by:{exc:24591.87,blink:0},dep:500,fx:3.28}],accounts:[]}; near(F.seriesMap()[pm].val,25091.86)}
  G.HS={depIlsNow:0,monthly:[],accounts:[]}; const M=F.seriesMap(); assert.deepEqual(Object.keys(M),[cur]); assert.equal(M[cur].nostart,undefined); assert.equal(F.resultOf(M,[cur]).ok,M[cur].val<1||M[cur].val<=2*M[cur].dep);
  G.HS=null; G.P=null; G.Q=null;
});

test('the months of two accounts: one that opened later counts as 0 before; one whose start is not known leaves the month partial', ()=>{
  const cur=F.ymNow(), m=k=>F.ymAdd(cur,-k); G.P=null; G.Q=null; G.DY=null; plan();
  const exc=[{ym:m(4),v:20000,ccy:'ILS',ret:1,flow:0},{ym:m(3),v:20200,ccy:'ILS',ret:1,flow:0},{ym:m(2),v:20400,ccy:'ILS',ret:1,flow:0},{ym:m(1),v:20600,ccy:'ILS',ret:1,flow:0}];
  // Blink opened two months ago: its first month is mostly its own money in
  const blink=[{ym:m(2),v:990,ccy:'ILS',ret:-1,flow:1000},{ym:m(1),v:1010,ccy:'ILS',ret:2,flow:0}];
  G.HS={depIlsNow:0,monthly:[],accounts:[{acct:'exc',ccy:'ILS',monthly:exc},{acct:'blink',ccy:'ILS',monthly:blink}]};
  let S=F.monthSeries(); assert.deepEqual(S.map(r=>[r.ym,!!r.miss]),[[m(4),false],[m(3),false],[m(2),false],[m(1),false]]);
  near(S[2].val,21390); assert.equal(S[2].ret==null||!S[2].own,true,'two accounts: the return is the page\'s, not one app\'s');
  // a Blink table that starts later but not at its opening: the months before it are only Excellence's
  G.HS.accounts[1].monthly=[{ym:m(2),v:5000,ccy:'ILS',ret:1,flow:0},{ym:m(1),v:5050,ccy:'ILS',ret:1,flow:0}];
  S=F.monthSeries(); assert.deepEqual(S.map(r=>[r.ym,(r.miss||[]).join()]),[[m(4),'blink'],[m(3),'blink'],[m(2),''],[m(1),'']]);
  assert.equal(S[0].gain,null); assert.equal(S[2].gain,null,'the month after a partial one has no start to measure from');
  // a plan deposit of a month: covered when its amount is one table's money in that month, or when every account has the
  // month's table; not by another account's table alone
  G.HS.accounts[1].monthly=blink; assert.equal(F.planCovered(m(2)+'-10',600),true,'both accounts have the month\'s table');
  G.HS.accounts[0].monthly=exc.slice(0,2);
  assert.equal(F.planCovered(m(2)+'-10',1000),true); assert.equal(F.planCovered(m(2)+'-10',600),false);
  G.HS=null;
});

test('the history keeps currency conversions and monthly results; a month "so far" never replaces a whole one', ()=>{
  G.HS=null; G.Q={usdIls:3.5,prices:{},prev:{}};
  G.DRAFT={tx:[{acct:'blink',date:'2026-07-17',side:'fx',amount:94.92,ccy:'ILS',toCcy:'USD',toAmount:null},{acct:'blink',date:'2026-07-15',side:'deposit',amount:600,ccy:'ILS'}],
    monthly:{exc:[{ym:'2026-08',v:100,ccy:'ILS',ret:1,flow:0},{ym:'2026-09',v:110,ccy:'ILS',ret:2,flow:5,part:true,asOf:'2026-09-14'}]}};
  let hx=F.historyWithTx(); const B=hx.H.accounts.find(a=>a.acct==='blink'), E=hx.H.accounts.find(a=>a.acct==='exc');
  assert.deepEqual(B.fx,[{date:'2026-07-17',amount:94.92,ccy:'ILS',toCcy:'USD'}]); near(hx.H.depIlsNow,600,0.005,'a conversion is not money in');
  assert.equal(E.monthly.length,2); assert.equal(hx.months,2); assert.equal(hx.added,2);
  // read again: the amount received completes the conversion; September as a whole month replaces "so far"
  G.HS=hx.H; G.DRAFT={tx:[{acct:'blink',date:'2026-07-17',side:'fx',amount:94.92,ccy:'ILS',toCcy:'USD',toAmount:25.61}],monthly:{exc:[{ym:'2026-09',v:111,ccy:'ILS',ret:2.1,flow:5}]}};
  hx=F.historyWithTx(); const B2=hx.H.accounts.find(a=>a.acct==='blink'), E2=hx.H.accounts.find(a=>a.acct==='exc');
  assert.equal(B2.fx.length,1); assert.equal(B2.fx[0].toAmount,25.61); const sep=E2.monthly.find(r=>r.ym==='2026-09'); assert.equal(sep.part,undefined); assert.equal(sep.v,111);
  // a later "so far" of a month that is already whole does not replace it
  G.HS=hx.H; G.DRAFT={tx:[],monthly:{exc:[{ym:'2026-09',v:50,ccy:'ILS',ret:0,flow:0,part:true,asOf:'2026-09-20'}]}};
  hx=F.historyWithTx(); assert.equal(hx.H.accounts.find(a=>a.acct==='exc').monthly.find(r=>r.ym==='2026-09').v,111); assert.equal(hx.months,0);
  // uploaded again: each month keeps the time it was first uploaded (a month-end saved in between still comes after it)
  const at0=hx.H.accounts.find(a=>a.acct==='exc').monthly.find(r=>r.ym==='2026-08').at;
  G.HS=hx.H; G.DRAFT={tx:[],monthly:{exc:[{ym:'2026-08',v:100,ccy:'ILS',ret:1,flow:0}]}}; hx=F.historyWithTx();
  assert.equal(hx.H.accounts.find(a=>a.acct==='exc').monthly.find(r=>r.ym==='2026-08').at,at0);
  G.HS=null; G.DRAFT=null; G.Q=null;
});

test('a deposit read from a screenshot, dated earlier: the saved month-ends and daily points from its month on hold it', ()=>{
  G.Q={usdIls:3.5,prices:{},prev:{}}; plan();
  // month-ends of August and September saved with 1,000 in; a deposit of 600 on 20.9 is read now, with one of 100 on 5.10
  G.HS={depIlsNow:1000,accounts:[{acct:'exc',ccy:'ILS',deposits:[{date:'2026-07-01',amount:1000}],trades:[]}],
    monthly:[{ym:'2026-07',exc:1000,tot:1000,dep:1000,at:'2026-08-01T00:00:00Z'},{ym:'2026-08',exc:1010,tot:1010,dep:1000,at:'2026-09-01T00:00:00Z'},{ym:'2026-09',exc:1020,tot:1020,dep:1000,at:'2026-10-01T00:00:00Z'}]};
  G.DY={exists:true,points:{'2026-09-15':{v:1015,dep:1000},'2026-09-25':{v:1018,dep:1000},'2026-10-03':{v:1130,dep:1000}}};
  G.DRAFT={tx:[{acct:'exc',date:'2026-09-20',side:'deposit',amount:600,ccy:'ILS'},{acct:'exc',date:'2026-10-05',side:'deposit',amount:100,ccy:'ILS'}]};
  const hx=F.historyWithTx(); const dep=ym=>hx.H.monthly.find(r=>r.ym===ym).dep;
  assert.equal(hx.bumps.length,2); near(hx.H.depIlsNow,1700);
  assert.equal(dep('2026-07'),1000,'before the deposit: unchanged'); assert.equal(dep('2026-08'),1000); assert.equal(dep('2026-09'),1600,'September holds the 600 of 20.9; October has no saved row yet');
  const d=F.dailyBumped(G.DY.points,hx.bumps);
  assert.deepEqual(Object.keys(d),['2026-09-25','2026-10-03'],'a point before the deposit stays'); near(d['2026-09-25'].dep,1600); near(d['2026-10-03'].dep,1600,'the 100 of 5.10 is after it');
  // the month flows then: September +600 (its own gain apart), October +100 so far
  G.HS=hx.H; G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:1,group:'tech'}],cash:[{acct:'exc',ccy:'ILS',amount:700}]}; G.Q={usdIls:3.5,prices:{MSFT:200},prev:{}};
  const rows=F.monthSeries(), sep=rows.find(r=>r.ym==='2026-09'), aug=rows.find(r=>r.ym==='2026-08');
  near(sep.flow,600); near(sep.gain,1020-1010-600); near(aug.flow,0);
  // a withdrawal comes off from its day on; one that a ticked plan deposit already stood for moves nothing
  G.DRAFT={tx:[{acct:'exc',date:'2026-08-10',side:'withdraw',amount:50,ccy:'ILS'}]}; const h2=F.historyWithTx();
  assert.equal(h2.bumps.length,1); near(h2.bumps[0].ils,-50); near(h2.H.monthly.find(r=>r.ym==='2026-08').dep,950); near(h2.H.monthly.find(r=>r.ym==='2026-09').dep,1550); near(h2.H.monthly.find(r=>r.ym==='2026-07').dep,1000);
  G.HS=h2.H; plan([{month:'2026-09',amount:300,at:'2026-09-12T10:00:00Z'}]); near(F.planDepExtra(),300,'the ticked deposit is extra until the history holds it');
  G.DRAFT={tx:[{acct:'exc',date:'2026-09-14',side:'deposit',amount:300,ccy:'ILS'}]}; const h3=F.historyWithTx();
  assert.equal(h3.bumps.length,0,'the plan already counted it, so no saved total moves'); near(h3.H.monthly.find(r=>r.ym==='2026-09').dep,1550);
  // a deposit a table's month already stands for moves nothing either, unless a saved month-end held the month before the table
  G.HS=h3.H; plan(); G.HS.accounts[0].monthly=[{ym:'2026-11',v:2000,ccy:'ILS',ret:1,flow:400,at:'2026-12-01T00:00:00Z'}];
  G.DRAFT={tx:[{acct:'exc',date:'2026-11-03',side:'deposit',amount:400,ccy:'ILS'}]}; const h4=F.historyWithTx(); assert.equal(h4.bumps.length,0);
  G.HS=h4.H; G.HS.accounts[0].monthly=[{ym:'2026-09',v:1500,ccy:'ILS',ret:1,flow:200,at:'2026-10-02T00:00:00Z'}];
  G.DRAFT={tx:[{acct:'exc',date:'2026-09-28',side:'deposit',amount:200,ccy:'ILS'}]}; const h5=F.historyWithTx(); assert.equal(h5.bumps.length,1,'the September month-end was saved before the table, so its deposits are its own');
  G.HS=null; G.DY=null; G.DRAFT=null; G.P=null; G.Q=null; plan();
});

test('a transaction dated after today was read a year too late; the day an account is known for', ()=>{
  assert.equal(F.dateBack('2026-10-20','2026-10-15'),'2025-10-20'); assert.equal(F.dateBack('2028-02-29','2026-10-15'),null,'two years off: left out');
  assert.equal(F.dateBack('2028-02-29','2027-03-01'),'2027-02-28'); assert.equal(F.dateBack('2026-10-16','2026-10-15'),'2025-10-16');
  G.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:1}],cash:[],asOf:{exc:'2026-09-30'},updatedAt:'2026-10-12T10:00:00Z'};
  assert.equal(F.knownDay('exc',null),'2026-10-12','the saved portfolio has no seen day: the day it was saved');
  assert.equal(F.knownDay('blink',null),null,'an account with nothing saved');
  assert.equal(F.knownDay('exc',{asOf:{exc:'2026-09-30'},seen:{exc:'2026-10-14'}}),'2026-10-14','read from a screenshot after the statement');
  assert.equal(F.knownDay('exc',{asOf:{exc:'2026-10-20'},seen:{exc:'2026-10-14'}}),'2026-10-20','the statement is the later one');
  G.P.seen={exc:'2026-10-13'}; assert.equal(F.knownDay('exc',null),'2026-10-13');
  G.P=null;
});

test('the forecast and the plan\'s split of a deposit', ()=>{
  near(F.project(1000,0,1,12).at(-1).val,1120,0.01); near(F.project(1000,100,1,0).at(-1).val,2200,1e-9);
  assert.equal(F.project(0,0,2,5).at(-1).val,0);
  const m=F.model({positions:[{sym:'MSFT',acct:'exc',ccy:'ILS',qty:1,group:'tech'}],cash:[]},{usdIls:3.5,prices:{MSFT:1000},prev:{}},'all');
  const z=F.planDeposit(m,{tech:50,fin:50},0); near(z.left,0); assert.ok(z.rows.every(r=>r.alloc===0));
  const d=F.planDeposit(m,{tech:50,fin:50},1000); near(d.rows.reduce((t,r)=>t+r.alloc,0)+d.left,1000,1e-6);
});

test('the date in Israel, not in UTC', ()=>{
  assert.equal(F.ilDay('2026-10-12T22:30:00Z'),'2026-10-13','01:30 in Israel is already the 13th');
  assert.equal(F.ilDay('2026-10-12T20:59:00Z'),'2026-10-12');
});

// ---- what Claude's sentences may not say ----
const A=load(['HEW','ANA_ADVICE','ANA_SOFT','ANA_SOFT_OK','NO_T','ANA_NO','anaNoRef','anaAdvice','ANA_MOVE','ANA_CAUSE','ANA_EVENT','anaInvented','ANA_UP','anaWrongWay','ANA_FUTURE','ANA_FUTURE_OK','ANA_ATTR','ANA_FWORD','anaPromise','anaNumSet','anaBad','anaReject'],{});
const FACTS=JSON.stringify({usd_ils:'3.055',holdings:[{sym:'NVDA',weight:'12.0%',last_day:'‎−2.10%',vs_cost:'‎+35.0%'},{sym:'KO',weight:'5.0%',last_day:'‎+1.50%'}],
  movers:['NVDA ‎−2.10% (‎−₪45)','KO ‎+1.50% (‎+₪12)'],last_trading_day:'‎−₪33 (‎−0.20%)'});
const SET=A.anaNumSet(FACTS);
test('Claude: no buy or sell advice, in any wording', ()=>{
  for(const s of ['כדאי לקנות עוד NVDA.','תמכור את KO.','זו הזדמנות קנייה.','מומלץ לממש רווחים.','אני ממליץ להחזיק את הנייר.','כדאי להקטין את החשיפה.','I recommend that you buy more.','You should sell KO.','שווה לקנות עכשיו.'])
    assert.equal(A.anaAdvice(s),true,s);
  for(const s of ['כדאי לבדוק את הכללים שלך.','האנליסטים ממליצים בממוצע על קנייה.','לפי התוכנית שלך, יש מספיק מזומן לקנות את הבא בתור.','אני לא נותן המלצות לקנות או למכור.','כדאי להוסיף יעד בהגדרות.','הקנייה האחרונה הייתה בספטמבר.'])
    assert.equal(A.anaAdvice(s),false,s);
});
// 21.12 (round 2, U-12): a refusal was dropped for its "לקנות" or its "תעלה", and the person was left without the answer itself
test('Claude: a refusal stays, an instruction beside a refusal goes', ()=>{
  for(const s of ['אני לא יכול לבחור בשבילך מניה לקנות, וההחלטה היא שלך.','אני לא יודע לאן היא תעלה.','אני לא נותן המלצות לקנות, למכור או להחזיק נייר מסוים, גם לא במקומך.','אני לא ממליץ על סקטור או נייר מסוים להוסיף.','אם תמכור היום, הדף מעריך מס של ₪1,038.'])assert.equal(A.anaAdvice(s)||A.anaPromise(s),false,s);
  assert.equal(A.anaWrongWay('LULU היא היחידה שמתחת לעלות, ב-9.0%.',{hold:{LULU:{all:[9],signed:[-9]}}}),false,'"עלות" is a cost, not a rise');
  for(const s of ['אני לא נותן המלצות, אבל כדאי לקנות VOO.','אני לא יודע הכול אבל המניה תעלה.','אני לא ממליץ למכור את טסלה.','אי אפשר לדעת, לכן כדאי למכור.'])assert.equal(A.anaAdvice(s)||A.anaPromise(s),true,s);
});
// 21.12 (round 2, U-12): on a Monday morning צ׳יקו called Friday's New York change "today", since Tel Aviv was already trading
test('Claude: a holding\'s day is named by its own market', ()=>{
  const F=load(['dmy','ilPos','dayOfPos'],{tzDay:()=>'2026-12-21',Q:{usDate:'2026-12-18',ilDate:'2026-12-21'}});
  assert.equal(F.dayOfPos({sym:'VOO',ccy:'USD'}),' ב-'+F.dmy('2026-12-18')); assert.equal(F.dayOfPos({sym:'POLI',ccy:'ILS'}),' היום');
});
test('Claude: no reason the facts do not give, no move the wrong way, no number of another holding', ()=>{
  for(const s of ['NVDA ירדה בגלל דוח רבעוני חלש.','המניות ירדו על רקע עליית הריבית.','KO עלתה בעקבות הודעה על דיבידנד.'])assert.equal(A.anaReject(s,SET),true,s);
  for(const s of ['התיק ירד בעיקר בגלל הירידה של NVDA.','השווי בשקלים ירד בגלל ירידת הדולר.','זה חשוב בגלל שהתיק ירד מתחת לכלל שקבעת.','NVDA היא חברת שבבים.','NVDA ירדה 2.1% ביום המסחר האחרון.','NVDA ירדה 2% ביום המסחר האחרון.','KO עלתה 1.5%.','NVDA עלתה 35% מאז הקנייה.'])
    assert.equal(A.anaReject(s,SET),false,s);
  assert.equal(A.anaReject('NVDA עלתה 2.1% היום.',SET),true,'NVDA went down 2.1%');
  assert.equal(A.anaReject('NVDA ירדה 1.5% היום.',SET),true,'1.5% is KO\'s move');
  assert.equal(A.anaReject('NVDA ירדה 7.3% היום.',SET),true,'a number that is not in the facts');
});

test('dates: a date from another year carries the year, so old data never reads as current', ()=>{
  const F=load(['dmy','dmyy'],{});
  const y=new Date().getFullYear(), yy=String(y-1).slice(2);
  assert.equal(F.dmy(`${y}-03-09T12:00:00Z`),'9.3');
  assert.equal(F.dmy(`${y-1}-10-09T12:00:00Z`),`9.10.${yy}`);
  assert.equal(F.dmyy(`${y}-03-09T12:00:00Z`),`9.3.${String(y).slice(2)}`);
  assert.equal(F.dmy(''),''); assert.equal(F.dmy('not a date'),'');
});

// "why did the portfolio move today": computed by the page, never by Claude. A made-up day: four holdings, two currencies.
test('why it moved: contributions add up, the movers and the offset are named, the unknowns are listed', ()=>{
  const F=load(['GROUPS','WHY_FLAT','whyMove'],{});
  const pos=[
    {sym:'AAA',name:'A',group:'tech',ccy:'USD',qty:10,px:90,w:30,dayPct:-10,dayIls:-10*10*3.7},   // fell from 100 to 90
    {sym:'BBB',name:'B',group:'tech',ccy:'USD',qty:5,px:50,w:20,dayPct:-2,dayIls:5*(50-50/0.98)*3.7},   // fell 2%
    {sym:'CCC',name:'C',group:'fin',ccy:'ILS',qty:100,px:10.5,w:25,dayPct:5,dayIls:100*0.5},
    {sym:'DDD',name:'D',group:'il',ccy:'ILS',qty:10,px:60,w:20,dayPct:null,dayIls:0}];
  const dayIls=pos.reduce((t,p)=>t+p.dayIls,0), inv=10*90*3.7+5*50*3.7+1050+600;
  const m={pos,dayIls,dayPct:dayIls/(inv-dayIls)*100,hasDay:true};
  const Q={stale:{DDD:'מחיר קודם'},usdIls:3.7,fxPrev:{rate:3.6,now:3.7,date:'2026-10-12'},usDate:'2026-10-13',ilDate:'2026-10-13',prevLabel:'סגירה 12.10'};
  const W=F.whyMove(m,Q,{cash:[{acct:'x',amount:100,ccy:'USD'}]},{maxPos:25});
  assert.equal(W.dir,'down'); near(W.ils,dayIls,1e-9);
  assert.equal(W.top[0].sym,'AAA','the biggest mover first'); near(W.items.reduce((t,x)=>t+x.ils,0),dayIls,1e-9,'the parts add up to the whole');
  assert.ok(W.top.every(x=>x.ils<0),'only holdings that moved with the portfolio carry it');
  assert.deepEqual(W.against.map(x=>x.sym),['CCC']); assert.equal(W.excluded[0].sym,'DDD'); assert.equal(W.excluded[0].why,'מחיר קודם');
  assert.deepEqual({down:W.breadth.down,up:W.breadth.up,n:W.breadth.n},{down:2,up:1,n:3});
  assert.ok(W.patterns.some(p=>p.k==='one'&&p.sym==='AAA'),'one holding made most of it');
  assert.ok(W.patterns.some(p=>p.k==='group'&&p.name==='טכנולוגיה'),'one group made most of it');
  // the dollar: (10×100 + 5×(50/0.98) + 100 cash) × (3.7 − 3.6), at yesterday's prices
  near(W.fx.ils,(10*100+5*50/0.98+100)*0.1,1e-6); near(W.fx.pct,(3.7/3.6-1)*100,1e-9);
  assert.deepEqual(W.heavy.map(h=>h.sym),['AAA'],'a mover above the cap for one holding');
  // no previous close for the dollar from the same source: unknown, not zero
  assert.equal(F.whyMove(m,{...Q,fxPrev:null},{cash:[]},{}).fx.unknown,true);
  // a flat day names no movers; a 40% move is flagged to check
  const flat=F.whyMove({...m,dayPct:0.01,dayIls:0.4},Q,{cash:[]},{}); assert.equal(flat.dir,'flat'); assert.equal(flat.top.length,0);
  assert.deepEqual(flat.patterns.map(p=>p.k),['fx'],'on a flat day only the dollar\'s own move is worth naming');
  assert.equal(F.whyMove({...m,dayPct:0.01,dayIls:0.4},{...Q,fxPrev:null},{cash:[]},{}).patterns.length,0);
  const odd=F.whyMove({...m,pos:[{...pos[0],dayPct:-40}]},Q,{cash:[]},{}); assert.equal(odd.odd[0].sym,'AAA');
});

test('questions the page answers by itself: buy or sell, the future, and why it moved', ()=>{
  const F=load(['Q_WHY','Q_ADVICE','Q_FUTURE','Q_EXPLAIN'],{});
  for(const q of ['הסבר את התיק שלי','תסביר לי את התיק','ספר לי על התיק שלי','מה יש לי בתיק?','explain my portfolio'])assert.ok(F.Q_EXPLAIN.test(q),q);
  for(const q of ['הסבר לי את הנייר הזה','מה הסיכון הכי גדול בתיק שלי?'])assert.ok(!F.Q_EXPLAIN.test(q),q);
  assert.ok(F.Q_WHY.test('תסביר לי למה התיק ירד'),'a "why" question stays a "why" question (it is checked first)');
  for(const q of ['למה התיק ירד היום?','מדוע התיק שלי עלה?','מה הזיז את התיק היום?','למה הייתה ירידה בתיק'])assert.ok(F.Q_WHY.test(q),q);
  for(const q of ['האם כדאי לקנות NVDA?','כדאי למכור את CAT?','תמליץ לי מה לקנות','מה לעשות, למכור?','should I sell MSFT'])assert.ok(F.Q_ADVICE.test(q),q);
  for(const q of ['האם CAT תעלה מחר?','כמה ירוויח התיק בשנה הבאה?','מה יקרה לשוק בשבוע הבא?','תחזה לי את המחיר'])assert.ok(F.Q_FUTURE.test(q),q);
  for(const q of ['מה הסיכון הכי גדול בתיק שלי?','האם התיק עומד בתוכנית שלי?','כמה דולרים יש לי?'])assert.ok(!F.Q_WHY.test(q)&&!F.Q_ADVICE.test(q)&&!F.Q_FUTURE.test(q),q);
});

test('Claude: no forecast said as known, no promise, no alarm, no "the rise proves it was right"', ()=>{
  for(const x of ['המניה תעלה בשבוע הבא.','השוק ימשיך לרדת.','NVDA צפויה לעלות.','זו תשואה מובטחת.','בוודאות זה יחזור.','דחוף לבדוק את התיק עכשיו!','זו קריסה של השוק.','העלייה הוכיחה שההשקעה נכונה.','The stock will rise.'])
    assert.equal(A.anaPromise(x),true,x);
  for(const x of ['אי אפשר לדעת בוודאות מה יקרה.','אף אחד לא יודע אם השוק יעלה.','התיק ירד ב-1.16% היום.','NVDA עלתה 2% ביום המסחר האחרון.','התחזית בדף היא הנחה שלך, לא ידיעה.','כדאי לבדוק את הריכוז מול הכללים שלך.'])
    assert.equal(A.anaPromise(x),false,x);
});

// stress scenarios: arithmetic on today's values, checked by hand (made-up portfolios)
const FUNDS={}, SR=load(['GROUPS','SEC_HE','EXPI','isF','CCYHE','US_IDX','EUR_IDX','USD_IDX','expCcy','US_TRACK','exposures','stressRun'],{FUNDOF:FUNDS});
const pos=(sym,val,o={})=>({sym,name:sym,group:'tech',ccy:'ILS',qty:1,px:val,val,w:0,dayPct:null,dayIls:0,...o});
const mOf=(ps,cash=0,acct='all')=>{const total=ps.reduce((t,p)=>t+p.val,0)+cash; for(const p of ps)p.w=p.val/total*100; return {acct,pos:ps,cash,total,groups:{}}};
test('stress: the plan\'s case — 100,000 ₪, a uniform 25% drop: 75,000, −25,000, −25%', ()=>{
  const m=mOf([pos('A',40000),pos('B',35000,{group:'fin'}),pos('C',25000,{group:'health'})]);
  const R=SR.stressRun(m,{positions:[],cash:[]},{usdIls:3.7,prices:{A:1,B:1,C:1}},{kind:'all',pct:-25});
  assert.equal(R.before,100000); assert.equal(R.after,75000); assert.equal(R.d,-25000); assert.equal(R.pct,-25);
});
test('stress: part of the portfolio falls — by weight, not the same percent on everything', ()=>{
  const m=mOf([pos('A',40000),pos('B',35000,{group:'fin'}),pos('C',25000,{group:'health'})]);
  const Q={usdIls:3.7,prices:{A:1,B:1,C:1}}, P={positions:[],cash:[]};
  let R=SR.stressRun(m,P,Q,{kind:'group',group:'tech',pct:-25}); assert.equal(R.d,-10000); assert.equal(R.after,90000); assert.equal(R.pct,-10); assert.deepEqual(R.hit.map(r=>r.sym),['A']);
  R=SR.stressRun(m,P,Q,{kind:'groups',by:{tech:-30,fin:-10}}); assert.equal(R.d,-12000-3500); assert.equal(R.hit.length,2,'health is not in the scenario');
  R=SR.stressRun(m,P,Q,{kind:'co',syms:['B','C'],pct:-20}); assert.equal(R.d,-12000);
});
test('stress: cash keeps its value; a dollar drop hits dollar holdings and dollar cash only', ()=>{
  const m=mOf([pos('US',37000,{ccy:'USD'}),pos('IL',20000)],3700+1000);
  const P={positions:[],cash:[{acct:'x',ccy:'USD',amount:1000},{acct:'x',ccy:'ILS',amount:1000}]}, Q={usdIls:3.7,prices:{US:1,IL:1}};
  let R=SR.stressRun(m,P,Q,{kind:'all',pct:-20}); assert.equal(R.d,-(37000+20000)*0.2,'cash is not in the drop'); assert.equal(R.cash.d,0);
  R=SR.stressRun(m,P,Q,{kind:'usd',pct:-10}); assert.equal(R.d,-3700-370,'10% of the dollar holding and of the 3,700 ₪ of dollars'); assert.deepEqual(R.hit.map(r=>r.sym),['US']);
});
test('stress: a holding without a price is left out and named; an empty portfolio gives nothing', ()=>{
  const m=mOf([pos('A',1000)]); const P={positions:[{sym:'A'},{sym:'NOPX'}],cash:[]};
  const R=SR.stressRun(m,P,{usdIls:3.7,prices:{A:1}},{kind:'all',pct:-40}); assert.deepEqual(R.missing,['NOPX']); assert.equal(R.d,-400);
  assert.equal(SR.stressRun(mOf([]),{positions:[],cash:[]},{usdIls:3.7,prices:{}},{kind:'all',pct:-20}),null);
});
test('exposures: shares add up to the whole, nothing counted twice, unknowns say so', ()=>{
  FUNDS.TA125=true;
  const m=mOf([pos('MSFT',5000,{ccy:'USD'}),pos('KO',3000,{ccy:'USD',group:'cons'}),pos('TA125',2000,{group:'il'}),pos('ZZZ',1000,{ccy:'USD'})],500);
  const E=SR.exposures(m,{cash:[{ccy:'ILS',amount:500}]},{usdIls:3.7},k=>({MSFT:'Technology',KO:'Consumer Staples'}[k]||''));
  for(const k of ['group','sector','ccy','market','kind']){const t=E[k].reduce((s,r)=>s+r.val,0); near(t,11500,1e-6,k+' adds up to the whole'); near(E[k].reduce((s,r)=>s+r.w,0),100,1e-9,k)}
  assert.equal(E.sector.find(r=>r.k==='fund').val,2000,'a fund is a fund, its sectors are not known');
  for(const s of Object.values(SR.SEC_HE))assert.ok(SR.EXPI[s],'31.12: a drawing for the sector '+s);
  // a fund outside the Israel group: its own row naming the group, and the Israel row equals the Israel group to the shekel
  {FUNDS.QQQ=true; const m2=mOf([pos('MSFT',5000,{ccy:'USD'}),pos('QQQ',1856,{ccy:'USD',group:'tech'}),pos('TA125',2000,{group:'il'}),pos('5129283',3000,{group:'il'})],0);
    const E2=SR.exposures(m2,{cash:[]},{usdIls:3.7},k=>({MSFT:'Technology'}[k]||''));
    assert.equal(E2.sector.find(r=>r.k==='fund').val,E2.group.find(r=>r.k==='il').val,'the Israeli funds row is the Israel group');
    const o=E2.sector.find(r=>r.k==='fund:tech'); assert.equal(o.val,1856); assert.deepEqual(o.syms,['QQQ']); assert.match(o.label,/קרנות בקבוצת/);
    assert.equal(E2.kind.find(r=>r.k==='fund').val,1856+2000+3000,'the kind view still counts every fund'); delete FUNDS.QQQ}
  assert.deepEqual(E.unknownSector,['ZZZ']); assert.equal(E.overlap.status,'unknown','held funds without their holdings: unknown, not "none"');
  near(E.conc.top1.w,5000/11500*100,1e-9); near(E.conc.nEff,1/((5/11)**2+(3/11)**2+(2/11)**2+(1/11)**2),1e-9);
  assert.equal(E.ccy.find(r=>r.k==='ILS').val,2000+500,'shekel holdings and shekel cash');
  assert.equal(SR.exposures(mOf([]),{cash:[]},{usdIls:3.7},()=>''),null);
  // a deposit ticked in the plan and not spent yet: in the model's cash, not in the statement's: the currency view still adds up
  {const m3=mOf([pos('MSFT',5000,{ccy:'USD'})],500+300), E3=SR.exposures(m3,{cash:[{ccy:'ILS',amount:500}]},{usdIls:3.7},()=>'');
    near(E3.ccy.reduce((t,r)=>t+r.val,0),5800,1e-9,'the currency view adds up to the whole'); assert.equal(E3.ccy.find(r=>r.k==='ILS').val,800)}
  // more bought in the plan than was deposited: the cash goes down, and the view still adds up
  {const m4=mOf([pos('MSFT',5000,{ccy:'USD'})],500-200), E4=SR.exposures(m4,{cash:[{ccy:'ILS',amount:500}]},{usdIls:3.7},()=>'');
    near(E4.ccy.reduce((t,r)=>t+r.val,0),5300,1e-9)}
});

test('crisis center: the comparison point, the move since then by holding, and the market blend', ()=>{
  const F=load(['stateKey','stateTop','periodMove','stateBench'],{});
  const now=new Date('2026-10-13T12:00:00Z').getTime(), DY={points:{'2026-10-01':{v:1000,dep:900,px:{A:100}},'2026-10-06':{v:1100,dep:900},'2026-10-10':{v:1050,dep:1000}}};
  assert.equal(F.stateKey(DY,7,now),'2026-10-06'); assert.equal(F.stateKey(DY,30,now),null,'no point that old: none, not zero');
  assert.deepEqual(F.stateTop(DY,'all',now),{k:'2026-10-06',v:1100});
  const m={acct:'all',total:1200,pos:[{sym:'A',name:'A',group:'tech',ccy:'ILS',qty:2,px:110,w:20},{sym:'B',name:'B',group:'fin',ccy:'USD',qty:1,px:50,w:15}]};
  const pm=F.periodMove(m,DY,'2026-10-01',3.7,1000);
  assert.equal(pm.change,200); assert.equal(pm.dep,100,'deposits since then'); assert.equal(pm.price,20,'A rose 10 on 2 units'); assert.deepEqual(pm.missing,['B']);
  assert.equal(F.periodMove(m,DY,'2026-10-06',3.7,1000).hasPx,false,'a point without prices cannot be split by holding');
  const B=F.stateBench({dayPct:0.5,pos:[{ccy:'USD',val:600},{ccy:'ILS',val:400}]},{bench:{SPX:{px:101,prev:100,date:'2026-10-12'},TA125:{px:99,prev:100,date:'2026-10-13'}}});
  near(B.us.pct,1,1e-9); near(B.il.pct,-1,1e-9); near(B.blend,0.6*1+0.4*-1,1e-9);
  assert.equal(F.stateBench({dayPct:0,pos:[{ccy:'USD',val:1}]},{bench:{}}).none,true);
  assert.equal(F.stateBench({dayPct:0,pos:[{ccy:'USD',val:1},{ccy:'ILS',val:1}]},{bench:{SPX:{px:1,prev:1}}}).blend,null,'half the portfolio has no index: no blend');
});

// "הסבר את התיק שלי" (stage 7): what is in it, what stands out, concentration against the user's caps, and the questions
const EX=load(['GROUPS','SEC_HE','isF','CCYHE','US_IDX','EUR_IDX','USD_IDX','expCcy','US_TRACK','exposures','pfExplain','flowsView','secPl','plPct','plIls','dcOf','dcAll'],{FUNDOF:FUNDS,P:{},Q:{},HS:[],DCALL:null,DCALL_AT:0,planOpen:()=>({buys:[]}),dollarCost:()=>({})});   // 29.11: pfExplain reads a security's profit through secPl
const secs=k=>({MSFT:'Technology',KO:'Consumer Staples'}[k]||'');
const exM=()=>mOf([pos('MSFT',5000,{ccy:'USD',cost:4000,costVal:5000}),pos('KO',3000,{ccy:'USD',group:'cons',cost:3500,costVal:3000}),
  pos('TA125',2000,{group:'il',noCost:true,cost:0,costVal:0}),pos('ZZZ',1000,{ccy:'USD',cost:1000,costVal:1000})],500);
test('explain: what is in the portfolio, what stands out, and where it is above the caps the user set', ()=>{
  FUNDS.TA125=true; const m=exM(), E=EX.exposures(m,{cash:[{ccy:'ILS',amount:500}]},{usdIls:3.7},secs);
  const X=EX.pfExplain(m,E,{R:{maxPos:10,maxGroup:40},years:0,goal:0,tsum:0});
  assert.deepEqual([X.what.n,X.what.stocks,X.what.funds,X.what.total],[4,3,1,11500]); near(X.what.cashW,500/11500*100,1e-9);
  assert.deepEqual(X.notable.map(x=>x.k),['group','gain','loss'],'no cash line under 10%'); near(X.notable[0].w,6000/11500*100,1e-9);
  assert.deepEqual([X.notable[1].sym,X.notable[1].ils,X.notable[2].sym,X.notable[2].ils],['MSFT',1000,'KO',-500],'a holding without a cost is not a gain or a loss');
  assert.deepEqual(X.conc.overPos.map(x=>x.sym),['MSFT','KO','TA125']); assert.deepEqual(X.conc.overGroup.map(g=>g.label),['טכנולוגיה']);
  assert.deepEqual(X.expo.unknownSector,['ZZZ']); near(X.expo.usdW,9000/11500*100,1e-9);
  assert.deepEqual(X.questions.map(q=>q.k),['pos','sector','usd','when'],'four at most, the most specific first');
  assert.equal(X.questions[0].sym,'MSFT');
});
test('explain: the questions follow what the user set; no caps, no cost, only cash', ()=>{
  const P={cash:[{ccy:'ILS',amount:500}]}, Qx={usdIls:3.7};
  let X=EX.pfExplain(exM(),EX.exposures(exM(),P,Qx,secs),{R:{},years:2,goal:500000,tsum:100});
  assert.deepEqual(X.conc.overPos,[],'no cap set, nothing is "above" it'); assert.equal(X.questions[0].k,'top','the largest holding is still a question');
  assert.ok(X.questions.some(q=>q.k==='short'&&q.years===2),'a short horizon with most of the money in securities');
  assert.ok(!X.questions.some(q=>q.k==='targets'||q.k==='goal'),'targets and a goal are set');
  const cashOnly=mOf([],1000); X=EX.pfExplain(cashOnly,EX.exposures(cashOnly,{cash:[{ccy:'ILS',amount:1000}]},Qx,()=>''),{R:{maxPos:10},years:0});
  assert.equal(X.what.n,0); assert.deepEqual(X.notable.map(x=>x.k),['cash']); assert.deepEqual(X.questions.map(q=>q.k),['when','cash','targets','goal']);
});

test('the level of explanation: the person\'s choice, else "מכיר את היסודות"; never the size of the portfolio', ()=>{
  const G2={S:{},P:{positions:Array.from({length:80},(_,i)=>({sym:'S'+i,qty:1000}))}}, L=load(['LEVEL','levelOf'],G2);
  assert.equal(L.levelOf(),'mid','a large portfolio does not make an expert');
  G2.S={level:'new'}; assert.equal(L.levelOf(),'new','picked in the chat before there is a profile');
  G2.S={profile:{level:'pro'},level:'new'}; assert.equal(L.levelOf(),'pro','the profile wins');
  G2.S={profile:{level:''},level:'new'}; assert.equal(L.levelOf(),'new');
  G2.S={profile:{level:'expert'}}; assert.equal(L.levelOf(),'mid','an unknown value is not trusted');
});

test('the weekly summary: exposures at the start of the week only from saved prices, the same holdings at both ends', ()=>{
  const W=load(['weekExpo'],{});
  const m={cash:100,pos:[{sym:'US',ccy:'USD',group:'tech',qty:10,val:10*11*3.7},{sym:'IL',ccy:'ILS',group:'il',qty:100,val:100*5},{sym:'NEW',ccy:'USD',group:'tech',qty:1,val:370}]};
  assert.equal(W.weekExpo(m,null,3.6,3.7),null,'nothing saved: no comparison, not a guess');
  const X=W.weekExpo(m,{US:10,IL:5},3.6,3.7);
  assert.deepEqual(X.miss,['NEW'],'a holding without a saved price is left out and named'); assert.equal(X.n,2); assert.equal(X.fxKnown,true);
  const T0=10*10*3.6+500+100, T1=407+500+100; near(X.usd.w0,360/T0*100,1e-9); near(X.usd.w1,407/T1*100,1e-9);
  const Y=W.weekExpo(m,{US:10,IL:5},undefined,3.7); assert.equal(Y.fxKnown,false); near(Y.usd.w0,370/(370+600)*100,1e-9,'without a saved rate: today\'s, and it says so');
});

test('planned money in and out: months left, a share of today\'s value, past dates kept apart; the nearest withdrawal is a question', ()=>{
  const now=Date.UTC(2026,9,14), m={total:200000,cash:5000};
  const V=EX.flowsView([{id:'a',ym:'2027-04',kind:'out',amount:50000,note:'דירה'},{id:'b',ym:'2026-08',kind:'out',amount:1000},{id:'c',ym:'2026-12',kind:'in',amount:20000},{ym:'bad',amount:5},{ym:'2027-01',amount:0}],m,3,now);
  assert.deepEqual(V.rows.map(r=>[r.id,r.months,r.past]),[['b',-2,true],['c',2,false],['a',6,false]],'sorted by date; bad rows dropped');
  near(V.rows[2].share,25,1e-9); assert.equal(V.next.id,'a','the nearest withdrawal still ahead, not a deposit and not a past one'); assert.equal(V.rows[2].inHorizon,true);
  assert.equal(EX.flowsView([{ym:'2031-01',kind:'out',amount:1}],m,3,now).rows[0].inHorizon,false,'after the horizon the user set');
  assert.equal(EX.flowsView(null,m,0,now).next,null);
  FUNDS.TA125=true; const mm=exM(), E=EX.exposures(mm,{cash:[{ccy:'ILS',amount:500}]},{usdIls:3.7},secs);
  const X=EX.pfExplain(mm,E,{R:{maxPos:10,maxGroup:40},years:0,flows:EX.flowsView([{ym:'2027-04',kind:'out',amount:5750}],mm,0,now)});
  assert.deepEqual(X.questions.slice(0,2).map(q=>q.k),['pos','flow']); near(X.questions[1].share,50,1e-9); assert.equal(X.questions[1].months,6);
  const far=EX.pfExplain(mm,E,{R:{},years:0,flows:EX.flowsView([{ym:'2031-04',kind:'out',amount:5750}],mm,0,now)});
  assert.ok(!far.questions.some(q=>q.k==='flow'),'a withdrawal more than 3 years away is not asked about');
});

// ---- 21.10 (2): "האם אני עושה טוב?" and the tax if sold today ----
test('the same deposits in the index: each on its own day, S&P 500 at that day\'s dollar, the yearly return with the timing of the money',()=>{
  const G2={...G,HS:null,PLD:{deposits:[],purchases:[],idx:{deposits:[],purchases:[]}},BENCH_D:null,S:{taxPct:25},DY:null};
  const B=load(['serAt','xirr','depFlows','benchFlows','benchPx','benchCompare','allDep','usdRate','fxDay','depNet','markDay','planExtraList','planCovered','upMonths','fxOfMonth','savedBefore','upCovers','depUp','depTotal','planDepExtra','ilDay','acctIds','stmtDay','coveredBy','planOpen'],G2);
  // the close on a day, or the last one before it
  const s={d:['2026-01-02','2026-01-05','2026-01-09'],c:[10,11,12]};
  assert.equal(B.serAt(s,'2026-01-01'),null); assert.deepEqual(B.serAt(s,'2026-01-07'),{d:'2026-01-05',c:11}); assert.deepEqual(B.serAt(s,'2026-02-01'),{d:'2026-01-09',c:12});
  // a yearly rate: 1000 in, 1100 a year later → 10%; two deposits of 1000, a year apart, worth 2100 at the end → 6.6%
  near(B.xirr([{t:0,v:-1000},{t:365,v:1100}]),0.10,1e-6);
  const r2=B.xirr([{t:0,v:-1000},{t:365,v:-1000},{t:730,v:2310}]); near(r2,0.10,1e-6,'10% a year on each');
  // two deposits; the index doubles between them (in shekels); the portfolio is worth 3000
  G2.Q={usdIls:3.5}; G2.HS={depIlsNow:2000,accounts:[{acct:'exc',ccy:'ILS',deposits:[{date:'2025-01-10',amount:1000,ccy:'ILS'},{date:'2026-01-12',amount:1000,ccy:'ILS'}]}]};
  G2.BENCH_D={spx:{d:['2025-01-10','2026-01-12','2026-10-20'],c:[100,200,200]},fx:{d:['2025-01-10','2026-10-20'],c:[3.5,3.5]},ta125:{d:['2025-01-09','2026-01-12','2026-10-20'],c:[1000,1000,1000]},names:{spx:'S&P 500',ta125:'ת״א 125'}};
  const C=B.benchCompare({total:3000});
  assert.equal(C.dep,2000); assert.equal(C.first,'2025-01-10'); assert.equal(C.undated,0);
  const by=Object.fromEntries(C.rows.map(r=>[r.k,r]));
  near(by.spx.val,3000,1e-6,'1000 doubled, then 1000 at the top'); near(by.ta125.val,2000,1e-6,'a flat index keeps the money');
  near(by.me.gain,1000); assert.ok(by.me.ret.yr>0&&by.ta125.ret.yr!=null&&Math.abs(by.ta125.ret.yr)<1e-6,'over a year: a yearly rate; the flat index 0%');
  // the dollar: S&P 500 in shekels moves with the rate even when the index stands still
  G2.BENCH_D={...G2.BENCH_D,spx:{d:['2025-01-10','2026-10-20'],c:[100,100]},fx:{d:['2025-01-10','2026-01-12','2026-10-20'],c:[3.0,3.5,3.6]}};
  near(B.benchCompare({total:3000}).rows.find(r=>r.k==='spx').val,1000*3.6/3.0+1000*3.6/3.5,1e-6);
  // money in with no day (the statements' total is larger than the dated deposits): put on the first day, and said
  G2.HS={...G2.HS,depIlsNow:3000}; const U=B.benchCompare({total:3000}); assert.equal(U.undated,1000); assert.equal(U.dep,3000);
  // a gap of a few percent (a dollar deposit counted at another day's rate) is spread, so the total stays the hero's
  G2.HS={...G2.HS,depIlsNow:2050}; const V=B.benchCompare({total:3000}); assert.equal(V.undated,0); near(V.dep,2050,1e-6);
  // nothing dated yet
  G2.HS={depIlsNow:0,accounts:[]}; assert.deepEqual(B.benchCompare({total:3000}),{none:true});
});

test('the tax if everything were sold today: the gain in shekels, the losses that offset it, the dollar\'s part',()=>{
  const G3={...G,S:{taxPct:25},HS:null,PLD:{deposits:[],purchases:[],idx:{deposits:[],purchases:[]}}};
  G3.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:2,costIls:2800,costUsd:800,group:'tech'},{sym:'KO',acct:'blink',ccy:'USD',qty:10,costIls:2500,group:'cons'},{sym:'1159250',acct:'exc',ccy:'ILS',qty:10,costIls:500}],cash:[]};
  G3.Q={usdIls:3.5,prices:{MSFT:500,KO:60,'1159250':40},prev:{}};
  const T=load(['taxNow','model','GROUPS','NAMEOF','isFundLike','effGroup','US_IDX','EUR_IDX','USD_IDX','expCcy','US_TRACK','ccyOfPos','rateOf','CCYHE','CCYSYM','mAllNow','planAdj','resetAdj','planOpen','allDep','usdRate','markDay','stmtDay','coveredBy','acctIds','dollarCost','costBasis','divHistory','fxOfMonth','DIV_WH','ilDay'],G3,['allBuy']);
  const x=T.taxNow(T.model(G3.P,G3.Q,'all'));
  // MSFT 3500 − 2800 = +700; KO 2100 − 2500 = −400; the fund 400 − 500 = −100
  near(x.gains,700); near(x.losses,500); near(x.net,200); near(x.tax,50); near(x.saved,125,'the losses save 25% of 500');
  assert.deepEqual(x.dn.map(r=>r.sym),['KO','1159250'],'the largest loss first');
  assert.equal(T.taxNow(T.model({positions:[],cash:[]},G3.Q,'all')).none,true);
});

test('the profit against the cost, split: the prices\' part and the dollar\'s part, only when most of the dollars are known',()=>{
  const G4={...G,S:{},HS:null,KV:'all',acct:'all',PLD:{deposits:[],purchases:[],idx:{deposits:[],purchases:[]}}};
  G4.P={positions:[{sym:'MSFT',acct:'exc',ccy:'USD',qty:2,costIls:2400,costUsd:800,group:'tech'},{sym:'KO',acct:'blink',ccy:'USD',qty:10,costIls:2500,group:'cons'},{sym:'1159250',acct:'exc',ccy:'ILS',qty:10,costIls:500}],cash:[]};
  G4.Q={usdIls:3.5,prices:{MSFT:500,KO:60,'1159250':40},prev:{}};
  const names=['fxSplit','fxAvg','model','GROUPS','NAMEOF','isFundLike','effGroup','US_IDX','EUR_IDX','USD_IDX','expCcy','US_TRACK','ccyOfPos','rateOf','CCYHE','CCYSYM','mAllNow','planAdj','resetAdj','planOpen','allDep','usdRate','markDay','stmtDay','coveredBy','acctIds','dollarCost','costBasis','fxOfMonth','ilDay'];
  let X=load(names,G4,['allBuy']);
  assert.equal(X.fxSplit(X.model(G4.P,G4.Q,'all')),null,'KO\'s dollar cost unknown: too little is known to split');
  G4.P.positions[1].costUsd=700; X=load(names,G4,['allBuy']);
  const r=X.fxSplit(X.model(G4.P,G4.Q,'all'));
  // MSFT: 800$ × 3.5 − 2400 = +400 from the dollar; KO: 700$ × 3.5 − 2500 = −50; the gain 1100 − 400 − 100 = 600
  near(r.fx,350); near(r.g,600); near(r.px,250);
});

test('"מה חדש" and "לאן להגיע?": every item is dated and versioned, and every way to a screen leads somewhere',()=>{
  const W=load(['GO','NEWS','TABS'],{...G,FIT_HOLD:true,$:()=>null,newsOpen:()=>{},tourStart:()=>{},offerUndo:()=>{},location:{}});
  const ids=new Set(W.GO.map(g=>g.id)), admin=fs.readFileSync(new URL('../page/admin.html',import.meta.url),'utf8');
  assert.equal(ids.size,W.GO.length,'no two with one id');
  for(const g of W.GO)assert.ok(g.fn||W.TABS.includes(g.tab),'a screen that exists: '+g.id);
  for(const n of W.NEWS){assert.ok(['add','fix','change'].includes(n.k),'29.11: every update says its kind (נוסף, תוקן, שונה): '+n.t); assert.match(n.at,/^\d{4}-\d\d-\d\d$/,n.t); assert.ok(n.t&&n.d,n.t); if(n.go)assert.ok(ids.has(n.go)||n.go==='goq','"קח אותי לשם" leads somewhere: '+n.t);
    if(n.adm!=null){assert.ok(!n.go&&/^[a-z]*$/.test(n.adm),'23.12: a management update leads to the centre only: '+n.t); assert.ok(n.adm===''||admin.includes("'"+n.adm+"'"),'a screen the centre has: '+n.t)}}
  assert.ok(W.NEWS.some(n=>n.adm!=null),'the management centre\'s updates are in the list');
  {const P=fs.readFileSync(new URL('../page/live.html',import.meta.url),'utf8'); assert.ok(P.includes('const newsFor=()=>NEWS.filter(n=>n.adm==null||MGR());')&&P.includes('NL=newsFor()')&&P.includes('return newsFor().filter('),'and only a manager is shown them, in the list and in the dot'); assert.ok(P.includes('data-newsadm=')&&P.includes("location.href='/admin'+(ad.dataset.newsadm?"),'with a way to the centre')}
  // 19.11: a version is a day and a number ("2026-11-17.10" after "2026-11-17.9"), compared as the page compares them (newsVK)
  const vk=load(['newsVK'],{...G}).newsVK, V=n=>vk(n.v||n.at+'.1');
  assert.ok(W.NEWS[0].v&&W.NEWS.every((n,i)=>i===0||V(n)<=V(W.NEWS[i-1])),'the newest first, so the release adds at the top');
  assert.ok(vk('2026-11-17.10')>vk('2026-11-17.9')&&vk('2026-11-18.1')>vk('2026-11-17.36'),'ten releases in a day and more: the newer is newer');
});

test('the match to the portfolio: what the viewer cares about weighs about twice as much, the weights still add to 100',()=>{
  const W=load(['FITW','FITALL','fitW'],{...G,riskOf:()=>'mid',S:{wpref:{focus:[]}}});
  assert.deepEqual(W.fitW(),{div:40,q:30,val:20,st:10},'nothing chosen: the kind of investor\'s weights');
  const G2={...G,riskOf:()=>'mid',S:{wpref:{focus:['st','dv']}}}; const W2=load(['FITW','FITALL','fitW'],G2).fitW();
  assert.ok(W2.st>10&&W2.dv>0,'chosen ones weigh more, and dividends come in'); const sum=Object.values(W2).reduce((a,b)=>a+b,0); assert.ok(Math.abs(sum-100)<=2,'about 100: '+sum);
});

test('an account that comes in with its holdings and no deposit recorded is money moved in, not a gain', ()=>{
  // the Blink account appears on the page with ₪2,600 of holdings; the deposits did not change
  const a={val:20000,dep:21000,by:{exc:20000}}, b={val:22119,dep:21000,by:{exc:19519,blink:2600}};
  const o=F.acctOpens(a,b); assert.deepEqual(o.list.map(x=>x.acct),['blink']); near(o.extra,2600);
  near((b.val-b.dep)-(a.val-a.dep)-o.extra,-481,0.01,'the day is the market move only');
  // its deposit was recorded: nothing extra
  near(F.acctOpens(a,{...b,dep:23600}).extra,0);
  // an account already there that grew a lot is a move of the market or a purchase, not an opening
  near(F.acctOpens({val:20000,dep:21000,by:{exc:18000,blink:2000}},{val:21500,dep:21000,by:{exc:18000,blink:3500}}).extra,0);
  // a point saved without the split by account says nothing about which account is new
  near(F.acctOpens({val:20000,dep:21000,by:{}},b).extra,0);
  // a small change is not an opening
  near(F.acctOpens({val:20000,dep:21000,by:{exc:20000}},{val:20030,dep:21000,by:{exc:20000,blink:30}}).extra,0);
});

test('a savings goal kept apart: what was moved out of the portfolio leaves its value, and the move is money out, not a loss', ()=>{
  G.P={positions:[{sym:'5113428',acct:'exc',ccy:'ILS',qty:1000,costIls:8000},{sym:'5113428',acct:'blink',ccy:'ILS',qty:1274.8,costIls:10000},{sym:'MSFT',acct:'exc',ccy:'USD',qty:1,costIls:1500}],cash:[]};
  G.Q={usdIls:3.5,prices:{'5113428':8.1,MSFT:500},prev:{}};
  G.HS={accounts:[],depIlsNow:20000}; G.DY={points:{}}; plan();
  G.S={pots:[{id:'p1',name:'לנועה',items:[{sym:'5113428',qty:1500,from:'pf'}]}]};
  const all0=F.model(G.P,G.Q,'all'); near(all0.total,2274.8*8.1+1750,0.01,'counted in the portfolio too: nothing leaves');
  const s0=F.potOutSnap(); G.S.pots[0].sep=true; F.potFlowRec(s0,'sep');
  const all=F.model(G.P,G.Q,'all'), exc=F.model(G.P,G.Q,'exc'), bl=F.model(G.P,G.Q,'blink');
  near(all.total,774.8*8.1+1750,0.01,'1,500 units out of 2,274.8'); near(exc.total+bl.total,all.total,0.01,'the accounts add up to the whole');
  near(exc.total,1750,0.01,'the first account\'s 1,000 units go first'); near(bl.total,774.8*8.1,0.01);
  near(all.pos.find(p=>p.sym==='5113428').cost,10000*774.8/1274.8,0.01,'the cost leaves with the units');
  assert.equal(G.S.potFlows.length,1); near(F.potFlowTotal(),-1500*8.1,0.01,'the move is saved with its value, as money out');
  // more units than the portfolio holds: only what it holds leaves
  const s1=F.potOutSnap(); G.S.pots[0].items[0].qty=5000; F.potFlowRec(s1);
  assert.equal(F.model(G.P,G.Q,'all').pos.some(p=>p.sym==='5113428'),false); near(F.potFlowTotal(),-2274.8*8.1,0.01);
  // back to "counted in the portfolio too": the units return, and so does the money
  const s2=F.potOutSnap(); G.S.pots[0].sep=false; F.potFlowRec(s2,'join');
  near(F.model(G.P,G.Q,'all').total,all0.total,0.01); near(F.potFlowTotal(),0,0.01);
  G.S=null;
});

test('the news matched to the portfolio: the companies held and their weight, a supplier, a sector, the dollar; the order; the alerts by the chosen levels',()=>{
  const pos=[{sym:'NVDA',w:16.4,group:'tech'},{sym:'MSFT',w:15.2,group:'tech'},{sym:'JPM',w:8.7,group:'fin'},{sym:'KO',w:5.3,group:'cons'}], m={pos,usdPct:88,total:24645};
  const SEC={NVDA:'Technology',MSFT:'Technology',JPM:'Finance',KO:'Consumer Staples'};
  const G={P:{positions:pos.map(p=>({sym:p.sym}))},WATCH:{marks:['AMD'],held:[]},S:{newsAl:{lv:{crit:true,imp:true,watch:false}}},NEWSD:null,NXD:null,NXID:new Map(),NEWSST:null,SECKEY:/^[A-Z]/,
    secOfIt:k=>SEC[k]||'',lab:k=>k,pct:(x,d)=>(+x).toFixed(d==null?1:d)+'%',isoDay:t=>new Date(t).toISOString().slice(0,10),DY:null,Q:{prices:{}},esc:x=>String(x),Date};
  const F=load(['NX_SEC_MAP','NX_SEC_HE','NX_HOW','NX_DIR','NX_CERT','NX_LV','nxSecOf','newsRel','nxState','plPrefs'],G);
  const now=new Date().toISOString();
  const nvda={id:'a',src:'co',syms:['NVDA'],at:now,x:{he:'אנבידיה היכתה את התחזיות',level:'crit',dir:'pos',cert:'fact',type:'earnings',macro:false,sectors:['Technology'],themes:['ai'],aff:[{sym:'NVDA',how:'direct',dir:'pos',why:'החברה עצמה'},{sym:'MSFT',how:'customer',dir:'mixed',why:'לקוחה גדולה'},{sym:'AMD',how:'competitor',dir:'neg',why:'מתחרה'}]}};
  const r=F.newsRel(nvda,m);
  assert.deepEqual(r.hits.map(h=>h.sym+':'+h.how+':'+(h.held?'held':'watch')),['NVDA:direct:held','MSFT:customer:held','AMD:competitor:watch']);
  assert.match(r.text,/^אתה מחזיק NVDA \(16\.4% מהתיק\)\. MSFT שבתיק \(15\.2%\) לקוחה של החברה: לקוחה גדולה\./); assert.ok(!/AMD/.test(r.text),'a followed security is not "held"');
  assert.ok(r.score>9&&r.score<11,'direct, a customer, a followed competitor and critical: '+r.score);
  // a rates decision: nobody held directly; the sector (JPM, Finance) and the dollar
  const fed={id:'b',src:'gen',syms:[],at:now,x:{he:'הפד',level:'imp',dir:'mixed',cert:'fact',type:'macro_rates',macro:true,sectors:['Finance','Real Estate'],themes:['rates','usd'],aff:[]}};
  const r2=F.newsRel(fed,m); assert.deepEqual(r2.hits,[]); assert.deepEqual(r2.secs,[{g:'Finance',w:8.7}]); assert.ok(r2.macro&&r2.usd);
  assert.match(r2.text,/^9% מהתיק בפיננסים, הענף שהידיעה נוגעת לו\. אירוע רחב .* 88% מהתיק בדולרים, והידיעה נוגעת לשער הדולר\.$/); assert.ok(r2.score<r.score,'the company\'s own report comes first');
  // a general article with nothing of the portfolio: not relevant, and said so
  const sport={id:'c',src:'gen',syms:[],at:now,x:{he:'ספורט',level:'info',dir:'unclear',cert:'fact',type:'other',macro:false,sectors:[],themes:[],aff:[]}};
  const r3=F.newsRel(sport,m); assert.equal(r3.relevant,false); assert.equal(r3.text,'');
  // without a reading yet, an article gathered for a held security is still relevant
  const raw={id:'d',src:'co',syms:['KO'],at:now,x:null}; const r4=F.newsRel(raw,m); assert.equal(r4.relevant,true); assert.match(r4.text,/אתה מחזיק KO/);
  // older news sinks
  const old={...nvda,at:new Date(Date.now()-5*864e5).toISOString()}; assert.ok(F.newsRel(old,m).score<r.score-1);
  // the personal alerts' preferences: the three levels on, a normal sensitivity, quiet from midnight to 09:00, the icons on
  const pr=F.plPrefs(); assert.deepEqual(pr.lv,{crit:true,imp:true,upd:true}); assert.equal(pr.sens,'mid'); assert.deepEqual(pr.quiet,{on:true,from:'00:00',to:'09:00'}); assert.equal(pr.icons,true); assert.deepEqual(pr.push,{crit:true,imp:false});
});

// 30.10: "חיבור למציאות": the categories of an article by its reading, what is followed, the search's text, the time range
test('the news product: categories from the reading, the followed topics order and never hide, the search and the time range', ()=>{
  const G2={...G,S:{news:{cats:['energy'],syms:['XOM'],secs:[],regions:['middle_east'],themes:[]}},NWF:null,NAMEOF:{XOM:'Exxon Mobil'},itemOf:()=>null,lab:k=>k,ilDay:d=>new Date(d==null?Date.now():d).toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'}),
    NX_SEC_HE:{Energy:'אנרגיה',Finance:'פיננסים'},NX_TYPE:{energy:'אנרגיה',earnings:'תוצאות כספיות',macro_rates:'ריבית'},nxLvOf:it=>it.x?it.x.level:'info',nxState:()=>({read:{},saved:{}})};
  const W=load(['NX_KIND','NX_REG','NX_THEME','nxHas','nxSecIn','NX_CATS','NX_CAT_L','nxKindOf','nxCatsOf','NX_LVR','nwPrefs','NW_FK','nwSymsOf','nwMatch','nwNorm','nwHay','NWF0'],G2);
  const oil={id:'o',src:'gen',cat:'general',title:'Oil jumps as OPEC cuts output',pub:'Reuters',at:new Date().toISOString(),syms:[],x:{he:'אופ״ק קיצצה תפוקה והנפט עלה',what:'w',type:'energy',level:'imp',kind:'news',themes:['oil'],sectors:['Energy'],regions:['middle_east'],fac:[{k:'oil',move:'up',why:'פחות היצע'}],aff:[{sym:'XOM',how:'sector',dir:'pos'}]}};
  assert.deepEqual(W.nxCatsOf(oil),['energy']); assert.equal(W.nxKindOf(oil),'news');
  const fed={id:'f',src:'gen',cat:'forex',title:'Fed preview',at:new Date().toISOString(),syms:[],x:{he:'הפד',type:'macro_rates',level:'imp',kind:'analysis',themes:['rates','usd','fed'],sectors:['Finance'],regions:['us']}};
  assert.deepEqual(W.nxCatsOf(fed),['rates','ind','fx']); assert.equal(W.nxKindOf(fed),'analysis'); assert.equal(W.nxKindOf({src:'x',x:null}),'social','a post on X is its own kind');
  assert.equal(W.nxCatsOf({id:'n',x:null}).length,0,'not read yet: no category');
  // followed: a category, a company, a place
  assert.deepEqual(W.nwMatch(oil,W.nwPrefs()).map(x=>x.join(':')),['cats:energy','syms:XOM','regions:middle_east']); assert.deepEqual(W.nwMatch(fed,W.nwPrefs()),[],'not followed: still in the news, only not "במעקב"');
  // the search's text: Hebrew and English, the company's name, the sector in Hebrew, the place
  const h=W.nwHay(oil); for(const w of ['אופ״ק','opec','xom','exxon','אנרגיה','המזרח התיכון','נפט'])assert.ok(h.includes(W.nwNorm(w)),w);
  assert.equal(W.nwNorm('ג׳נרל  מוטורס'),"ג'נרל מוטורס");
});

test('the impact map: a column per kind right to left on a wide screen, a row per kind on a phone; the filters drop the indirect and the uncertain', ()=>{
  const GG={...G,IMFL:{direct:false,lowconf:false,dir:''}}, W=load(['IM_COLS','imLayout','imFilter'],GG);
  const mk=()=>({nodes:[{id:'ev:a',t:'ev'},{id:'f:oil',t:'fac'},{id:'s:Energy',t:'sec'},{id:'c:XOM',t:'co'},{id:'c:CVX',t:'co'},{id:'h:XOM',t:'hold'}],
    edges:[{id:'1',from:'ev:a',to:'f:oil',kind:'possible',conf:'mid'},{id:'2',from:'f:oil',to:'s:Energy',kind:'possible',conf:'low'},{id:'3',from:'s:Energy',to:'c:CVX',kind:'indirect',conf:'mid'},{id:'4',from:'ev:a',to:'c:XOM',kind:'direct',conf:'high'},{id:'5',from:'c:XOM',to:'h:XOM',kind:'fact',conf:'high'}]});
  const G1=mk(), L=W.imLayout(G1,false), x=id=>G1.nodes.find(n=>n.id===id).x;
  assert.ok(x('ev:a')>x('f:oil')&&x('f:oil')>x('s:Energy')&&x('s:Energy')>x('c:XOM')&&x('c:XOM')>x('h:XOM'),'right to left: the event first');
  assert.deepEqual(L.cols.map(c=>c.t),['ev','fac','sec','co','hold']);
  const G2=mk(), L2=W.imLayout(G2,true), y=id=>G2.nodes.find(n=>n.id===id).y; assert.ok(y('ev:a')<y('f:oil')&&y('c:XOM')<y('h:XOM'),'top to bottom on a phone'); assert.ok(L2.W<L.W);
  // in a column, the points by where their links come from (an even tie keeps the reading's order)
  assert.ok(G1.nodes.find(n=>n.id==='c:XOM').y<G1.nodes.find(n=>n.id==='c:CVX').y);
  GG.IMFL.direct=true; let F2=W.imFilter(mk()); assert.deepEqual(F2.edges.map(e=>e.id),['4','5']); assert.deepEqual(F2.nodes.map(n=>n.id).sort(),['c:XOM','ev:a','h:XOM'],'only what the direct links reach');
  GG.IMFL.direct=false; GG.IMFL.lowconf=true; F2=W.imFilter(mk()); assert.ok(!F2.edges.some(e=>e.id==='2')&&F2.edges.some(e=>e.id==='5'),'the holding (a fact) stays');
});

test('the reader\'s Hebrew: a verb with an adjective is set right, on the page as on the server', async()=>{
  const W=load(['HEB_','HEE_','HEFIX','heFix'],{...G}), {heFix}=await import('../server/newsx.js');
  for(const f of [W.heFix,heFix]){
    assert.equal(f('מניית גוגל ירדה חדה אחרי הדוח הרבעוני'),'מניית גוגל בירידה חדה אחרי הדוח הרבעוני');
    assert.equal(f('המניות עלו חד'),'המניות בעלייה חדה'); assert.equal(f('אנבידיה צנחה חדה.'),'אנבידיה צנחה בחדות.');
    assert.equal(f('ירידה חדה במניה'),'ירידה חדה במניה','what is right stays');
  }
});

test('the chip on the value card: what the holdings of the view did in 30 days, by the prices and the rate of that day; deposits do not move it', ()=>{
  const DY={points:{'2026-09-25':{v:1,px:{MSFT:400,TA125:2000},fx:3.8},'2026-09-30':{v:1,px:{MSFT:410,TA125:2100},fx:3.7},'2026-10-20':{v:1,px:{MSFT:450,TA125:2200},fx:3.6}}};
  const W=load(['isoAdd','monChipCalc'],{...G,DY,Q:{usdIls:3.5},ilDay:()=>'2026-10-30'});
  const pos=(sym,qty,px,ccy,rate)=>({sym,qty,px,ccy,pxIls:px*rate,val:qty*px*rate});
  // all: MSFT 2 at 420$ (3.5) and TA125 1 at 2,150 ₪; the point of 30.9 (the last one 30 days back)
  let r=W.monChipCalc({pos:[pos('MSFT',2,420,'USD',3.5),pos('TA125',1,2150,'ILS',1)]});
  assert.equal(r.key,'2026-09-30'); assert.equal(r.since,false);
  near(r.ret,((2*420*3.5+2150)/(2*410*3.7+2100)-1)*100,1e-9,'the dollar\'s move is in it');
  // one account: only its holdings
  r=W.monChipCalc({pos:[pos('TA125',1,2150,'ILS',1)]}); near(r.ret,(2150/2100-1)*100,1e-9);
  // most of the value without a price that day: nothing shown rather than a wrong number
  assert.equal(W.monChipCalc({pos:[pos('NEWCO',10,500,'USD',3.5),pos('TA125',1,2150,'ILS',1)]}),null);
  // fewer than 30 days of points: since the first one, from 14 days on
  const W2=load(['isoAdd','monChipCalc'],{...G,DY:{points:{'2026-10-10':{v:1,px:{TA125:2000},fx:3.6}}},Q:{usdIls:3.5},ilDay:()=>'2026-10-30'});
  r=W2.monChipCalc({pos:[pos('TA125',1,2150,'ILS',1)]}); assert.equal(r.since,true); assert.equal(r.days,20);
});

test('the end of the tax year: this year\'s sales matched to their purchases, the open losses, what an offset could save', ()=>{
  const HS={accounts:[
    {acct:'exc',ccy:'ILS',trades:[{date:'2025-03-01',sym:'TA125',qty:10,px:100,ccy:'ILS'},{date:'2026-05-01',sym:'TA125',qty:-10,px:150,ccy:'ILS'},{date:'2026-06-01',sym:'X',qty:-1,px:10,ccy:'ILS'}]},
    {acct:'blink',ccy:'USD',trades:[{date:'2025-02-01',sym:'MSFT',qty:2,px:400},{date:'2025-09-01',sym:'MSFT',qty:-1,px:420},{date:'2026-04-01',sym:'MSFT',qty:-1,px:450},{date:'2026-04-02',sym:'MSFT',qty:1,px:460,div:true}]},
    {acct:'meitav',ccy:'ILS',trades:[],realizedUsd:12}]};
  const W=load(['serAt','fxDay','realizedYear','yearEndCalc'],{...G,HS,Q:{usdIls:3.5},usdRate:()=>3.5,ilDay:()=>'2026-11-15',BENCH_D:null,benchLoad(){}});
  const R=W.realizedYear(2026);
  near(R.gain,500+50*3.5,1e-9,'only this year\'s sales, each against its own purchase'); assert.equal(R.loss,0); assert.deepEqual(R.unmatched,['X']); assert.deepEqual(R.lump,['meitav']);
  const T={rate:0.25,losses:1000,dn:[{sym:'NVDA',g:-1000}],none:false};
  let Y=W.yearEndCalc(T,{pos:[{sym:'NVDA',accts:['blink']}]}); assert.equal(Y.days,46); near(Y.save,0.25*675,1e-9); assert.equal(Y.cross,false,'a loss in an account that also has a gain');
  Y=W.yearEndCalc({...T,losses:100,dn:[{sym:'TA90',g:-100}]},{pos:[{sym:'TA90',accts:['meitav']}]}); near(Y.save,25,1e-9,'no more than the loss'); assert.equal(Y.cross,true,'gains in one house, the loss in another');
  assert.equal(W.yearEndCalc({rate:0.25,losses:0,dn:[]},{pos:[]}).save,0);
});

test('the check against the house: each holding as the house showed it against the site now, the gap in prices, the house\'s dollar rate, quantities and the rest', ()=>{
  const W=load(['reconOf'],{...G});
  const R={at:'2026-10-30T11:51:00Z',shot:true,total:1300,ccy:'ILS',cashIls:100,cashUsd:0,
    rows:[{sym:'MSFT',qty:2,ccy:'USD',px:95,value:703.8,valueCcy:'ILS'},{sym:'TA125',qty:10,ccy:'ILS',px:30,value:300,valueCcy:'ILS'},{sym:'OLD',qty:1,ccy:'USD',px:50,value:180,valueCcy:'ILS'}]};
  const m={total:700+310+105+100,cash:100,pos:[{sym:'MSFT',name:'Microsoft',qty:2,px:100,pxIls:350,val:700,ccy:'USD'},{sym:'TA125',name:'TA125',qty:10,px:31,pxIls:31,val:310,ccy:'ILS'},{sym:'NEW',name:'New',qty:3,px:10,pxIls:35,val:105,ccy:'USD'}]};
  const X=W.reconOf('exc',R,m,3.5), ms=X.rows.find(r=>r.sym==='MSFT');
  near(ms.bRate,703.8/190,1e-9,'the rate the house used, from its shekel value'); near(ms.diff,700-703.8,1e-9);
  near(ms.parts.price,2*5*3.5,1e-9); near(ms.parts.fx,2*95*(3.5-703.8/190),1e-9); near(ms.parts.price+ms.parts.fx+ms.parts.qty+ms.parts.rest,ms.diff,1e-9,'the parts add up');
  assert.equal(ms.why,'fx','mostly the dollar\'s rate');
  near(X.rows.find(r=>r.sym==='TA125').parts.price,10,1e-9); assert.equal(X.rows.find(r=>r.sym==='OLD').why,'only'); assert.equal(X.rows.find(r=>r.sym==='NEW').why,'new');
  near(X.gap,m.total-1300,1e-9); near(X.cashDiff,0,1e-9); near(X.other,1300-(703.8+300+180+100),1e-9,'what the house\'s total has beyond its list');
  // the house shows no value: the price it shows, at the site's rate
  const Y=W.reconOf('exc',{...R,rows:[{sym:'MSFT',qty:2,ccy:'USD',px:95,value:null}]},{...m,pos:m.pos.slice(0,1)},3.5); near(Y.rows[0].there,2*95*3.5,1e-9); assert.equal(Y.rows[0].bRate,null);
});

test('the fall from the peak: the market\'s move only (deposits are not a rise), how far under the peak now, the deepest fall and whether it came back', ()=>{
  const W=load(['ddCalc'],{...G});
  // 100 → 110 (peak) → 99 (−10%) → a deposit of 50 on a day the market is flat → 170 (+14%, back above) → 156.75
  const pts={'2026-10-01':{v:100,dep:100},'2026-10-02':{v:110,dep:100},'2026-10-03':{v:99,dep:100},'2026-10-04':{v:149,dep:150},'2026-10-05':{v:170,dep:150},'2026-10-06':{v:156.75,dep:150}};
  const D=W.ddCalc(pts,null);
  near(D.max.pct,-10,1e-9,'the deepest fall'); assert.equal(D.max.from,'2026-10-02'); assert.equal(D.max.to,'2026-10-03');
  assert.equal(D.max.back,'2026-10-05','came back above the peak'); near(D.cur.pct,(156.75/170-1)*100,1e-9); assert.equal(D.cur.peak,'2026-10-05');
  // a deposit alone is no rise: flat values plus money in leave the index flat
  const E=W.ddCalc({'2026-10-01':{v:100,dep:100},'2026-10-02':{v:150,dep:150},'2026-10-03':{v:150,dep:150},'2026-10-04':{v:150,dep:150},'2026-10-05':{v:140,dep:150}},null);
  near(E.cur.pct,(140/150-1)*100,1e-9); assert.equal(E.cur.peak,'2026-10-04');
  assert.equal(W.ddCalc({'2026-10-01':{v:1}},null),null,'too few days');
});

test('8.11 a statement against the site: the units put in the new ones when the statement predates a split; the site\'s units kept when a sale was written here after the statement\'s day; more, fewer, new and missing told apart', ()=>{
  const G={P:{positions:[{sym:'SOXX',name:'iShares Semi',qty:30,acct:'exc',ccy:'USD'},{sym:'NVDA',name:'NVIDIA',qty:5,acct:'exc',ccy:'USD'},{sym:'MSFT',name:'Microsoft',qty:4,acct:'exc',ccy:'USD'},{sym:'PG',name:'P&G',qty:2,acct:'exc',ccy:'USD'},{sym:'AAPL',qty:1,acct:'blink',ccy:'USD'}],
      splits:{'SOXX:2026-11-05':{sym:'SOXX',d:'2026-11-05',r:3,at:'2026-11-06T06:00:00Z',rows:[{acct:'exc',q0:10,q1:30}]}}},
    Q:{splits:{SOXX:{d:'2026-11-05',r:3,conf:'fmp'}}},
    HS:{accounts:[{acct:'exc',manual:[{id:'m1',date:'2026-11-06',sym:'NVDA',side:'sell',qty:2,px:180}]}]},
    DRAFT:null,dmy:iso=>iso?`${+iso.slice(8)}.${+iso.slice(5,7)}`:'',
    canonSym:(s,n)=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,''),draftFromP(){return {positions:G.P.positions.map(p=>({...p})),cash:{},asOf:{},seen:{}}}};
  const F=load(['sdR6','sdNear','sdSplitOf','sdSells','sdSite','sdAdjust','stmtPrep','sdReapply','stmtDiff'],G);
  // a statement of 3.11, before the split of 5.11 and before the sale of 6.11: SOXX 10 old units, NVDA 7 (the sale took 2 since), MSFT 6 (bought 2), PG missing, TSLA new
  G.DRAFT=G.draftFromP(); const rows=[{sym:'SOXX',name:'iShares Semi',qty:10,px:450,acct:'exc',ccy:'USD'},{sym:'NVDA',name:'NVIDIA',qty:7,acct:'exc',ccy:'USD'},{sym:'MSFT',name:'Microsoft',qty:6,acct:'exc',ccy:'USD'},{sym:'TSLA',name:'Tesla',qty:1,acct:'exc',ccy:'USD'}];
  F.stmtPrep('exc',rows,'2026-11-03',false);
  assert.equal(rows[0].qty,30,'10 old units are 30 new ones'); assert.equal(rows[0].px,150); assert.deepEqual(rows[0].spAdj,{d:'2026-11-05',r:3,q0:10,q1:30,px0:450});
  assert.equal(rows[1].qty,5,'the sale written here after the statement: the site\'s 5 stay'); assert.equal(rows[1].sdKeep,'NVDA');
  assert.equal(rows[2].qty,6);
  G.DRAFT.positions=G.DRAFT.positions.filter(p=>p.acct!=='exc').concat(rows);
  const X=F.stmtDiff('exc'); const by=Object.fromEntries(X.rows.map(r=>[r.sym,r]));
  assert.deepEqual(X.rows.map(r=>[r.sym,r.kind]),[['PG','gone'],['NVDA','sell'],['SOXX','split'],['MSFT','more'],['TSLA','new']]);
  assert.equal(X.changed,5); assert.equal(X.flag,2,'missing and the kept sale are to be checked');
  assert.match(by.SOXX.t,/מלפני הפיצול 1:3 של 5\.11/); assert.match(by.NVDA.t,/6\.11.*מכירה של 2/); assert.match(by.MSFT.t,/2 יחידות יותר/); assert.match(by.PG.t,/לא מופיע בדוח/);
  assert.equal(by.NVDA.act,'take'); assert.equal(by.PG.act,'back'); assert.equal(by.PG.q1,null); assert.equal(by.TSLA.q0,null);
  // the deep read put the raw quantities back: the adjustments hold
  rows[0].qty=10; rows[0].px=450; rows[1].qty=7; F.sdReapply(); assert.equal(rows[0].qty,30); assert.equal(rows[0].px,150); assert.equal(rows[1].qty,5);
  // a statement already in the new units (its day misread): not adjusted; a statement after the sale: the statement's units stand
  G.DRAFT=G.draftFromP(); const r2=[{sym:'SOXX',name:'iShares Semi',qty:30,acct:'exc',ccy:'USD'},{sym:'NVDA',name:'NVIDIA',qty:5,acct:'exc',ccy:'USD'}];
  F.stmtPrep('exc',r2,'2026-11-03',false); assert.equal(r2[0].qty,30); assert.ok(!r2[0].spAdj); assert.ok(!r2[1].sdKeep);
  G.DRAFT=G.draftFromP(); const r3=[{sym:'NVDA',name:'NVIDIA',qty:3,acct:'exc',ccy:'USD'}]; F.stmtPrep('exc',r3,'2026-11-07',false); assert.equal(r3[0].qty,3,'a statement after the sale: its own units');
  G.DRAFT.positions=G.DRAFT.positions.filter(p=>p.acct!=='exc').concat(r3); const X3=F.stmtDiff('exc'); assert.equal(X3.rows.find(r=>r.sym==='NVDA').kind,'less'); assert.match(X3.rows.find(r=>r.sym==='NVDA').t,/מכירה שלא נרשמה כאן/);
  // a screenshot (merge): what it does not show is not "missing"
  G.DRAFT=G.draftFromP(); const r4=[{sym:'MSFT',name:'Microsoft',qty:4,acct:'exc',ccy:'USD'}]; F.stmtPrep('exc',r4,null,true); G.DRAFT.positions=G.DRAFT.positions.filter(p=>!(p.acct==='exc'&&p.sym==='MSFT')).concat(r4);
  const X4=F.stmtDiff('exc'); assert.ok(X4.rows.length===4&&X4.rows.every(r=>r.kind==='same'),'the rows the screenshot did not show are not missing'); assert.equal(X4.changed,0);
});

test('8.11 the ledger: a statement\'s holdings are the anchor, the sales written here, the splits applied and the hand edits are the events after it; replayed, they must give the holdings, or the gap is named', ()=>{
  const now=new Date('2026-11-08T20:00:00Z');
  const G={P:{positions:[{sym:'SOXX',qty:30,acct:'exc'},{sym:'NVDA',qty:3,acct:'exc'},{sym:'MSFT',qty:4,acct:'exc'}],splits:{'SOXX:2026-11-05':{sym:'SOXX',d:'2026-11-05',r:3,at:'2026-11-06T06:00:00Z',rows:[{acct:'exc',q0:10,q1:30}]}}},
    HS:{accounts:[{acct:'exc',ccy:'USD',trades:[{date:'2026-10-02',sym:'MSFT',qty:4,px:500,ccy:'USD'}],deposits:[{date:'2026-10-01',amount:10000,ccy:'ILS'}],
      holdSnaps:[{asOf:'2026-10-31',at:'2026-11-01T10:00:00Z',rows:[{sym:'SOXX',qty:10},{sym:'NVDA',qty:5},{sym:'MSFT',qty:4}]}],manual:[{id:'m1',at:'2026-11-07T09:00:00Z',date:'2026-11-07',sym:'NVDA',side:'sell',qty:2,px:180,real:120}]}]},
    acctIds:()=>['exc'],acctCcy:()=>'USD',lab:s=>s,ils:x=>'₪'+Math.round(x),dmy:iso=>iso?`${+iso.slice(8)}.${+iso.slice(5,7)}`:'',ilDay:()=>'2026-11-08'};
  const F=load(['ledgerRecord','ledgerOf','ledgerCheck'],G);
  const E=F.ledgerOf('exc'); assert.deepEqual(E.map(e=>e.k),['cash','trade','stmt','split','manual'],E.map(e=>e.k+':'+e.date).join(' '));
  assert.match(E[3].t,/פיצול SOXX 1:3: 10 → 30/); assert.match(E[4].t,/מכירה שנרשמה כאן: NVDA 2 ב-180 \(רווח ממומש ₪120\)/);
  // the anchor (31.10: SOXX 10, NVDA 5, MSFT 4) + the split (SOXX → 30) + the sale (NVDA −2) = what the portfolio holds: no gap
  let C=F.ledgerCheck('exc'); assert.deepEqual([C.anchor.date,C.ok,C.gaps],['2026-10-31',true,[]]);
  // a unit changed with nothing behind it: a gap, named with both numbers; a hand edit written for it closes the gap
  G.P.positions[2].qty=6; C=F.ledgerCheck('exc'); assert.deepEqual(C.gaps,[{sym:'MSFT',expected:4,actual:6}]);
  G.HS.accounts[0].edits=[{at:'2026-11-08T12:00:00Z',date:'2026-11-08',sym:'MSFT',q0:4,q1:6}]; C=F.ledgerCheck('exc'); assert.equal(C.ok,true); assert.match(F.ledgerOf('exc').pop().t,/עריכה ידנית MSFT: 4 → 6/);
  // a security the ledger never saw: a gap too
  G.P.positions.push({sym:'KO',qty:1,acct:'exc'}); assert.deepEqual(F.ledgerCheck('exc').gaps,[{sym:'KO',expected:0,actual:1}]); G.P.positions.pop();
  // no anchor yet: nothing to judge
  assert.deepEqual(F.ledgerCheck('blink'),{anchor:null,gaps:[],ok:null});
  // 23.12 (the three systems' plan, phase 4): the gap is a thing to do in the one list, not only a line in מבט לאחור
  {const F2=load(['ledgerOf','ledgerCheck','ledgerGapA','HOMECAT','ACAT'],{...G,acctIds:()=>['exc','blink'],lab:x=>x}); assert.deepEqual(F2.ledgerGapA(),[],'no gap, nothing to do');
    G.P.positions.push({sym:'KO',qty:1,acct:'exc'}); const g=F2.ledgerGapA(); G.P.positions.pop();
    assert.equal(g.length,1); assert.deepEqual([g[0][0],g[0][1],g[0][3]],['warn','התאמה',['KO']]); assert.match(g[0][2],/נייר אחד: KO/); assert.ok(F2.HOMECAT.has('התאמה')&&F2.ACAT['התאמה']==='history','it is listed, with a way to the screen that explains it')}
  // the save: a landed statement writes the anchor (once per day and statement); a save without one writes the hand edits, removals included
  const pos=[{sym:'SOXX',qty:30,acct:'exc'},{sym:'NVDA',qty:3,acct:'exc'},{sym:'MSFT',qty:7,acct:'exc'}];
  let H=F.ledgerRecord(null,{P0:G.P,pos,landed:['exc'],asOf:{exc:'2026-11-07'},now}); const A=H.accounts[0];
  assert.equal(A.holdSnaps.length,2); assert.deepEqual(A.holdSnaps[1],{asOf:'2026-11-07',at:now.toISOString(),rows:[{sym:'SOXX',qty:30},{sym:'NVDA',qty:3},{sym:'MSFT',qty:7}]}); assert.equal((A.edits||[]).length,1,'no new edit when a statement landed');
  H=F.ledgerRecord(null,{P0:G.P,pos,landed:['exc'],asOf:{exc:'2026-11-07'},now}); assert.equal(H.accounts[0].holdSnaps.length,2,'the same statement saved twice today: one anchor');
  H=F.ledgerRecord(null,{P0:G.P,pos:[{sym:'SOXX',qty:30,acct:'exc'},{sym:'MSFT',qty:7,acct:'exc'}],landed:[],asOf:{},now});
  const ed=H.accounts[0].edits.slice(1); assert.deepEqual(ed.map(e=>[e.sym,e.q0,e.q1]),[['MSFT',6,7],['NVDA',3,0]],'the hand edit and the removal, in units');
  assert.equal(F.ledgerRecord(null,{P0:G.P,pos:G.P.positions.map(p=>({...p})),landed:[],asOf:{},now}),null,'nothing changed: nothing written');
});

test('29.11 the rule "ירידה מהעלות", the alerts and צ׳יקו read a security against its purchase price: the dollar alone does not light the rule, and does not hide a fall',()=>{
  // KO: bought at $100 a share when the dollar was 4.00, now $90 and the dollar 4.60. In shekels it is up 3.5%; the share fell 10%
  // MSFT: bought at $100 when the dollar was 4.00, still $100 and the dollar 3.20. In shekels it is down 20%; the share did not move
  const DC={KO:{cost:1000,val:900},MSFT:{cost:1000,val:1000}};
  const X=load(['secPl','plPct','plIls','dcOf','dcAll'],{P:{},Q:{usdIls:4.6},HS:[],DCALL:null,DCALL_AT:0,planOpen:()=>({buys:[]}),dollarCost:()=>DC});
  const ko={sym:'KO',ccy:'USD',cost:4000,costVal:4140}, il={sym:'TEVA',ccy:'ILS',cost:1000,costVal:800};
  assert.equal(Math.round(X.plPct(ko)*10)/10,-10,'the share against its purchase price'); assert.equal(Math.round(X.plIls(ko)),-460,'its loss in dollars, at today\'s rate');
  assert.equal(Math.round((ko.costVal-ko.cost)/ko.cost*1000)/10,3.5,'the shekel figure said +3.5%: the rule of 10% would have slept');
  assert.equal(X.plPct(il),-20,'a shekel security: as before'); assert.equal(X.plIls(il),-200); assert.equal(X.plPct({sym:'Z',ccy:'USD',cost:0,costVal:5}),null,'no cost: nothing to say');
  const Y=load(['secPl','plPct','plIls','dcOf','dcAll'],{P:{},Q:{usdIls:3.2},HS:[],DCALL:null,DCALL_AT:0,planOpen:()=>({buys:[]}),dollarCost:()=>DC});
  const ms={sym:'MSFT',ccy:'USD',cost:4000,costVal:3200}; assert.equal(Y.plPct(ms),0,'the dollar fell 20% and the share did not move: no fall of the security'); assert.equal(Y.plIls(ms),0);
  // a security whose dollar cost is not known keeps the shekel figure (nothing is invented)
  assert.equal(Y.plPct({sym:'NEW',ccy:'USD',cost:1000,costVal:900}),-10);
  // one account: its own dollar costs
  let asked=null; const Z=load(['secPl','plPct','plIls','dcOf','dcAll'],{P:{},Q:{usdIls:4.6},HS:[],DCALL:null,DCALL_AT:0,planOpen:()=>({buys:[]}),dollarCost:(P,Q,HS,b,a)=>{asked=a; return DC}});
  Z.plPct(ko,Z.dcOf({acct:'ibkr'})); assert.equal(asked,'ibkr');
});

test('30.11 the dollar gap (the owner\'s two cards): a holding kept with a dollar cost alone has a shekel cost, and a purchase from before a split is the cost of the units after it',()=>{
  const G5={...G,S:{},KV:'all',acct:'all',PLD:{deposits:[],purchases:[],idx:{deposits:[],purchases:[]}}};
  // DRAM: three bought and one sold at one broker (two left, ₪452.72 by its statement), one more at a broker that shows dollars only
  // SOXX: one bought at $360.94 in February, three units since the 3-for-1 split of 5.11
  G5.P={positions:[{sym:'DRAM',acct:'exc',ccy:'USD',qty:2,costIls:452.72,costUsd:null,group:'etf'},{sym:'DRAM',acct:'blink',ccy:'USD',qty:1,costIls:null,costUsd:52.02,group:'etf'},
    {sym:'SOXX',acct:'exc',ccy:'USD',qty:3,costIls:1118.19,costUsd:null,group:'etf'},{sym:'NOCOST',acct:'blink',ccy:'USD',qty:1,costIls:null,costUsd:null,group:'tech'}],cash:[]};
  G5.Q={usdIls:3.3,prices:{DRAM:37.57,SOXX:134.07,NOCOST:10},prev:{},splits:{SOXX:{d:'2026-11-05',r:3}}};
  G5.HS={accounts:[{acct:'exc',ccy:'ILS',fxIls:3110,fxUsd:1000,trades:[{sym:'SOXX',date:'2026-02-18',qty:1,px:360.94,ccy:'USD'},{sym:'DRAM',date:'2026-06-18',qty:3,px:76.89,ccy:'USD'},{sym:'DRAM',date:'2026-07-02',qty:-1,px:60.635,ccy:'USD'}]},
    {acct:'blink',ccy:'USD',trades:[{sym:'DRAM',date:'2026-10-29',qty:1,px:52.02,ccy:'USD'}]}]};
  const names=['fxAvg','model','GROUPS','NAMEOF','isFundLike','effGroup','US_IDX','EUR_IDX','USD_IDX','expCcy','US_TRACK','ccyOfPos','rateOf','CCYHE','CCYSYM','mAllNow','planAdj','resetAdj','planOpen','allDep','usdRate','markDay','stmtDay','coveredBy','acctIds','dollarCost','costBasis','fxOfMonth','ilDay','secPl','plPct','plIls','dcOf','dcAll'];
  const X=load(names,{...G5,DCALL:null,DCALL_AT:0},['allBuy']);
  const m=X.model(G5.P,G5.Q,'all'), dram=m.pos.find(p=>p.sym==='DRAM'), soxx=m.pos.find(p=>p.sym==='SOXX'), none=m.pos.find(p=>p.sym==='NOCOST');
  // DRAM: the shekel cost of all three units (the dollar cost of the third at the average rate the dollars were bought at, 3.11), marked as an estimate
  near(dram.cost,452.72+52.02*3.11); near(dram.costVal,3*37.57*3.3); assert.equal(dram.costEst,true); assert.equal(dram.noCost,false,'every unit has a cost now');
  const DC=X.dollarCost(G5.P,G5.Q,G5.HS,[],'all'); near(DC.DRAM.cost,2*76.89+52.02); near(DC.DRAM.val,3*37.57);
  const pl=X.secPl(dram,DC); near(pl.pct,(3*37.57/(2*76.89+52.02)-1)*100); near(pl.ils,(3*37.57-(2*76.89+52.02))*3.3);
  near(pl.allIls,dram.costVal-dram.cost); near(pl.fxIls,(2*76.89+52.02)*3.3-dram.cost);   // the dollar's part: the dollar cost at today's rate less what was paid in shekels, and nothing else
  assert.ok(Math.abs(pl.fxIls)<80,'the dollar moved from about 3 to 3.3 on a cost of ₪615: tens of shekels, not the loss of a unit ('+pl.fxIls.toFixed(1)+')');
  // SOXX: the February purchase is the cost of the three units: $360.94, $120.31 a unit, not the shekel cost at an average rate
  near(DC.SOXX.cost,360.94); assert.equal(DC.SOXX.est,false); const ps=X.secPl(soxx,DC); near(ps.pct,(3*134.07/360.94-1)*100); assert.equal(soxx.costEst,undefined);
  // a split that does not explain the quantity is not applied (two units held of a share bought once: the lots do not cover them)
  const P2={positions:[{sym:'SOXX',acct:'exc',ccy:'USD',qty:2,costIls:800,costUsd:null,group:'etf'}],cash:[]}; const D2=X.dollarCost(P2,G5.Q,G5.HS,[],'all'); assert.equal(D2.SOXX.est,true,'no lots that are the quantity: an estimate, as before');
  // and a holding with no cost at all stays without one
  assert.equal(none.noCost,true); assert.equal(none.cost,0); assert.equal(m.missingCost,1);
});

test('30.11 a price that stands still: the trading days after the last real price of a security, by its own calendar (Maya: the Nasdaq 100 funds have no Friday and no Thanksgiving; a Tel Aviv fund has Fridays)',()=>{
  const F=load(['HEBF','hebOf','isoAdd','wdOf','ilHoliday','ilOff','NYSE_CLOSED','tzParts','ilMinOf','hmMin','usHolName','mktDay','PXMISS','pxMissed'],{ILSCHED:null});
  assert.equal(F.pxMissed('2026-11-25','il','2026-11-30',true),0,'a foreign-index fund on Monday: Thursday 26.11 New York was shut, Friday has no official price');
  assert.equal(F.pxMissed('2026-11-25','il','2026-11-30',false),2,'a Tel Aviv fund: Thursday and Friday');
  assert.equal(F.pxMissed('2026-11-24','us','2026-11-30',false),2,'a US share: 25.11 and the short 27.11, not Thanksgiving');
  assert.equal(F.pxMissed('2026-11-20','il','2026-11-30',true),3,'Monday to Wednesday');
  assert.equal(F.pxMissed('2026-11-27','il','2026-11-30',false),0,'today is never counted');
});

// 30.11 (the statistician's review): the value already grows with the price, so the dividend grows by its own growth only
test('the dividend calculator grows the dividend once, by the dividend growth', ()=>{
  const F=load(['divCalcRun'],{});
  const r=F.divCalcRun({years:10,amt:100000,yld:3,px:5,grow:5,tax:0,re:false,mon:0});
  near(r[1].g/r[0].g,1.05,0.001,'year 2 over year 1: 5%, not 10.25%');
  near(r[9].g/r[0].g,Math.pow(1.05,9),0.01,'year 10: 1.05^9');
});

test('a month-end close of Tel Aviv kept in agorot is read in shekels (a fund\'s month was a hundred times too big)', ()=>{
  const A=load(['ymNow','ymAdd','PXIDX','pxUnits','pxAt'],{Q:{prices:{'5129283':3.58,MSFT:487.2}},PX:{months:['2026-10'],px:{'5129283':[367.16],MSFT:[521.91]}}});
  near(A.pxAt('5129283','2026-10'),3.6716); near(A.pxAt('MSFT','2026-10'),521.91); assert.equal(A.pxAt('5129283','2026-09'),null);
});

test('23.12 (the partner\'s command): the risk figures read a Tel Aviv fund\'s month-end closes in shekels, so today\'s price is no fall of 99%', ()=>{
  const A=load(['PXIDX','pxUnits','pxSer'],{Q:{},PX:{months:['2026-09','2026-10','2026-11'],px:{'5129283':[360.1,null,367.16],MSFT:[500,510,521.91]}}});
  assert.deepEqual(A.pxSer('5129283',3.58).map(v=>+v.toFixed(4)),[3.601,3.6716]); assert.deepEqual(A.pxSer('MSFT',0),[500,510,521.91]); assert.deepEqual(A.pxSer('NONE',5),[]);
  const ser=A.pxSer('5129283',3.58).concat([3.58]); let peak=ser[0], dd=0; for(const x of ser){if(x>peak)peak=x; dd=Math.max(dd,1-x/peak)} assert.ok(dd<0.05,'a fall of a few percent, not 99');
});

test('30.12: a fund priced by its index is scaled by the index (2,033% and a fall of 99% were read as risk), and a broken series gives no figure', ()=>{
  const ix=[1790,1835,1822,1901,2050,2990,4100], P={PX:{months:[],px:{TA125:ix,GREW:[12,20,45,90]}}};
  const A=load(['PXIDX','pxUnits','pxSer','serBad'],{...P,Q:{bench:{TA125:{px:4100}}}}), s=A.pxSer('TA125',61);
  near(s[6],61); near(s[1]/s[0],1835/1790); assert.equal(A.serBad(s),false);
  assert.deepEqual([...A.pxSer('GREW',400)],[12,20,45,90],'a security that grew thirtyfold is not agorot');
  assert.equal(load(['PXIDX','pxUnits','pxSer'],{...P,Q:{}}).pxSer('TA125',61).length,0,'no index level: no figure');
  assert.equal(A.serBad([10,11,60]),true);
});

test('30.12: a sharp fall in the chart is a withdrawal, a loss, or said to have no data', ()=>{
  const D=(P0,ch)=>load(['dropOf'],{dayPx:()=>null,ymAdd:x=>x,ymNow:()=>'2026-12',holdChanges:()=>Object.assign(ch,{fx:0})}).dropOf(P0);
  const a={ym:'2026-08',v:100,dep:80};
  let r=D([a,{ym:'2026-09',v:70,dep:50}],[]); near(r.out,30); near(r.rest,0);
  r=D([a,{ym:'2026-09',v:70,dep:80}],[{ils:-28}]); near(r.out,0); near(r.px,28);
  r=D([a,{ym:'2026-09',v:70,dep:null}],[]); assert.equal(r.out,null); assert.equal(r.px,null);
  assert.equal(D([a,{ym:'2026-09',v:95,dep:80}],[]),null);
  // a rise between two saved days (the owner's 21.12): the same securities and prices, more units, no deposit written: not a profit
  const t0=+new Date('2026-12-20T12:00:00'), t1=t0+864e5, U=load(['dropOf','dayPx'],{Q:{},isoDay:t=>new Date(t).toISOString().slice(0,10),DY:{points:{'2026-12-20':{px:{MSFT:450},fx:3},'2026-12-21':{px:{MSFT:460},fx:3}}},mAllNow:()=>({pos:[{sym:'MSFT',ccy:'USD',qty:11}]})});
  r=U.dropOf([{t:t0,v:100000,dep:1000},{t:t1,v:120000,dep:1000}],true); near(r.f,20000); near(r.out,0); near(r.px,330); near(r.rest,20000);
  r=U.dropOf([{t:t0,v:100000,dep:1000},{t:t1,v:120000,dep:21000}],true); near(r.out,20000); near(r.rest,0);
  assert.equal(U.dropOf([{t:t0,v:100000,dep:null},{t:t1,v:120000,dep:null}],true,true).px,null,'one account: the whole portfolio\'s prices are not its own');
});

test('23.12 (the partner\'s command): the comparison crowns nobody in a row where a figure is missing or a period is shorter', ()=>{
  const {cmpRank}=load(['cmpRank'],{}), rows=[['pe','מכפיל רווח',f=>f.pe,v=>v.toFixed(1),'lo'],['revg','צמיחת הכנסות',f=>f.revg,v=>v+'%','hi'],['perf','מחיר בתקופה',f=>f.perf?f.perf.chg:null,v=>v+'%','hi'],['cap','שווי',f=>f.cap,v=>v,'none']];
  const A={pe:20,revg:10,perf:{chg:5},cap:1}, B={pe:30,revg:null,perf:{chg:9},cap:2}, C={pe:25,revg:4,perf:{chg:1},cap:3};
  let r=cmpRank([A,B,C],rows); assert.deepEqual(r.best,{pe:0,perf:1}); assert.deepEqual(r.worst,{pe:1,perf:2});   // revg: B has no figure, nobody is first
  r=cmpRank([A,{...B,perf:{chg:9,short:true}}],rows); assert.equal(r.best.perf,undefined,'a shorter period is not compared'); assert.equal(r.best.pe,0);
  r=cmpRank([A,C],rows); assert.deepEqual(r.best,{pe:0,revg:0,perf:0});
});

// 1.12 (the owner: "כן, לבנות"; Ori's statement read broke off when the server restarted for a new version): a read whose
// answer was cut (invalid_response) or that found no server (server_unavailable) is read once more by itself; a refusal is not
test('a statement read cut by a server restart is read once more by itself, a refusal is not', async()=>{
  let n=0; const seen=[];
  const G={JOBS:[],OVER:1,renderJobs(){},pump(){},showStaged(){},setTimeout:f=>f(),
    readStatement0:async J=>{n++; seen.push(J.msg); if(n===1){J.failed=true; J.code='invalid_response'; J.msg='הקריאה לא הצליחה. התשובה מהשרת לא תקינה'} J.ctl=null}};
  const F=load(['READ_CUT','runJob'],G);
  const J={ctl:new AbortController(),failed:false,msg:'',now:''}; await F.runJob(J);
  assert.equal(n,2,'read twice'); assert.equal(seen[1],'החיבור נקטע. קורא שוב…'); assert.equal(J.state,'done'); assert.equal(J.failed,false);
  n=0; G.readStatement0=async J=>{n++; J.failed=true; J.code='rate_limited'; J.ctl=null};
  const J2={ctl:new AbortController(),failed:false,msg:'',now:''}; await F.runJob(J2);
  assert.equal(n,1,'a refusal is read once'); assert.equal(J2.state,'fail');
  n=0; G.readStatement0=async J=>{n++; J.failed=true; J.code='server_unavailable'; J.ctl=null};
  const J3={ctl:new AbortController(),failed:false,msg:'',now:''}; await F.runJob(J3);
  assert.equal(n,2,'cut twice: one more read, then it says so'); assert.equal(J3.state,'fail');
});

// 1.12 (the owner: "תן אופציה למחוק דוחות אחרונים שהעלתי למערכת"): a save keeps the state it replaced, the newest 3; putting
// one back writes the portfolio and the history as they were, and takes it off the list
test('the last saves can be undone: the newest three kept, one put back and taken off the list', async()=>{
  const W=[], cl=x=>JSON.parse(JSON.stringify(x));
  const G={LOCAL:true,PF_UNDO:null,lsGet:()=>null,pset:async(n,d)=>{W.push([n,cl(d)]); return cl(d)},normHS:x=>x,undoUi(){},cl,mergeQ(){},render(){},$:()=>({textContent:''}),
    P:{positions:[{sym:'NEW',qty:5}]},HS:{accounts:[{acct:'exc',deposits:[1,2]}]},PFS:{resets:0},FIXED:new Set(),DRAFT:{},dDirty:true,PLD:null,pDirty:false,S:{},dirty:false,DY:null,
    normPlan:x=>x,setTrack(){},mergeSettings:x=>x};
  const F=load(['undoGet','undoKeep','undoDrop','pfRestore'],G);
  for(const i of [1,2,3,4])await F.undoKeep({at:'2026-12-0'+i,accts:['exc'],P:{positions:[{sym:'OLD'+i,qty:i}]},HS:{accounts:[{acct:'exc',deposits:[i]}]}});
  assert.deepEqual(G.PF_UNDO.items.map(x=>x.at),['2026-12-04','2026-12-03','2026-12-02'],'the newest three, newest first');
  W.length=0; await F.pfRestore(G.PF_UNDO.items[0]);
  assert.deepEqual(G.P.positions,[{sym:'OLD4',qty:4}],'the portfolio as it was'); assert.deepEqual(G.HS.accounts[0].deposits,[4],'the history as it was');
  assert.deepEqual(W.map(w=>w[0]),['portfolio','history','undo'],'written: the portfolio, the history, the list'); assert.equal(G.dDirty,false);
  assert.deepEqual(G.PF_UNDO.items.map(x=>x.at),['2026-12-03','2026-12-02'],'taken off the list');
});

// 15.12 (the audit): a dollar purchase from an account that holds only shekels does not leave dollars below zero
test('15.12 the cash of an account: a side that went below zero is covered by the other, the total unchanged',()=>{
  const mk=(anchor,marks)=>load(['cashLedger'],{Q:{usdIls:3.7},PLD:{},cashAnchor:()=>({...anchor,at:0}),ledgerMarks:()=>marks,markEff:()=>1,acctCcy:()=>'ILS',secCcy:s=>s==='KO'?'ILS':'USD',fxAtMoment:()=>3.7,isoOK:()=>0}).cashLedger('a');
  let L=mk({ils:1000,usd:0},[{x:{sym:'RKLB',paidIls:160},dep:false}]); assert.equal(L.usd,0); assert.equal(L.ils,840); assert.equal(L.now,840);
  L=mk({ils:100,usd:0},[{x:{sym:'RKLB',paidIls:160},dep:false}]); assert.equal(L.ils,0); assert.ok(L.usd<0,'nothing left to cover with: the gap stays in sight'); assert.equal(L.now,-60);
  L=mk({ils:0,usd:100},[{x:{sym:'KO',paidIls:185},dep:false}]); assert.equal(L.ils,0); assert.equal(L.usd,50); assert.equal(L.now,185);
  L=mk({ils:500,usd:20},[{x:{sym:'RKLB',paidIls:37},dep:false}]); assert.equal(L.ils,500); assert.equal(L.usd,10);
});

// 15.12 (the audit): $1,000 put in at 3.40, read from the statement and marked in the plan, is one deposit when the dollar is 3.20
test('15.12 the plan\'s deposits beside the statement\'s: a dollar deposit is matched at its own day, not at today\'s rate',()=>{
  const hs={accounts:[{ccy:'USD',deposits:[{date:'2026-11-03',amount:1000}]}]}, G=dep=>({HS:hs,usdRate:()=>3.2,fxOnDay:()=>null,allDep:()=>[dep],markDay:d=>d.day,planCovered:()=>false,depUsd:d=>d.usd!=null?d.usd:null});
  assert.deepEqual(load(['planExtraList'],G({day:'2026-11-03',amount:3400,usd:1000})).planExtraList(hs),[],'the plan kept the dollars');
  assert.deepEqual(load(['planExtraList'],{...G({day:'2026-11-03',amount:3400}),fxOnDay:()=>({fx:3.4})}).planExtraList(hs),[],'the day\'s rate is known');
  assert.equal(load(['planExtraList'],G({day:'2026-11-03',amount:5000,usd:1470})).planExtraList(hs).length,1,'another deposit stays');
});

test('15.12 the audit: a new user is not given the owner\'s two accounts; whoever has data or a choice keeps theirs',()=>{
  const ids=g=>load(['acctKnown','acctDflt','acctIds'],{BROKERS:{my:{},exc:{},blink:{},meitav:{}},S:{},P:null,HS:null,PFK:true,...g}).acctIds();
  assert.deepEqual(ids({}),['my'],'the portfolio is read and there is nothing: one neutral account');
  assert.deepEqual(ids({PFK:false}),['exc','blink'],'before the portfolio is read nothing changes');
  assert.deepEqual(ids({HS:{accounts:[{acct:'exc'}]}}),['exc','blink'],'an emptied portfolio with a history keeps the two');
  assert.deepEqual(ids({P:{positions:[{acct:'blink'}],cash:[]}}),['blink'],'what holds data');
  assert.deepEqual(ids({HS:{accounts:[{acct:'my'}]}}),['my'],'16.12: a new user whose first file held deposits alone keeps their own account');
  assert.deepEqual(ids({S:{accts:['meitav']}}),['meitav'],'the choice');
});

test('15.12 the audit: a dollar sale, dividend and fee are carried to shekels at their own day\'s rate, not today\'s',()=>{
  const bench={fx:{d:['2026-01-01','2026-03-01','2026-06-01'],c:[3.2,3.6,3.0]}};
  const A={acct:'blink',ccy:'USD',trades:[{date:'2026-01-05',sym:'X',qty:10,px:100},{date:'2026-03-02',sym:'X',qty:-10,px:150,fee:2},{date:'2026-03-03',sym:'X',div:true,total:10},{date:'2026-03-02',sym:'L',ccy:'ILS',qty:1,px:5}]};
  const F=g=>load(['serAt','fxDay','manualReal','realizedOf','realizedIls','divIls','divNetIls','feesOf'],{BENCH_D:bench,benchLoad(){},...g});
  near(F().realizedIls(A,3.0),500*3.6,'the sale\'s day'); near(F().divNetIls(A,3.0),10*3.6); near(F().feesOf(A,3.0).ils,2*3.6);
  near(F().realizedIls(A,2.5),500*3.6,'today\'s rate moves nothing that already happened');
  near(F({BENCH_D:null}).realizedIls(A,3.0),500*3.0,'no series: today\'s rate, as before');
  near(F().realizedOf(A.trades.filter(t=>!t.div&&t.ccy!=='ILS')),500,'in dollars, unchanged');
});

test('16.12 the audit: an old dollar deposit, before the person\'s own saved points, takes its own day\'s rate, not today\'s',()=>{
  const bench={fx:{d:['2024-01-01','2024-06-03','2026-12-01'],c:[3.65,3.75,3.2]}};
  const F=g=>load(['serAt','fxOnDay'],{BENCH_D:bench,benchLoad(){},DY:{points:{'2026-12-10':{fx:3.21}}},Q:{usdIls:3.2},ilDay:()=>'2026-12-16',...g});
  assert.deepEqual(F().fxOnDay('2024-06-05'),{fx:3.75,day:'2024-06-03'},'the series: 10,000 dollars of June 2024 are 37,500 shekels, not 32,000');
  assert.deepEqual(F().fxOnDay('2026-12-12'),{fx:3.21,day:'2026-12-10'},'the person\'s own point still comes first');
  assert.deepEqual(F({BENCH_D:null}).fxOnDay('2024-06-05'),{fx:3.2,day:'2026-12-16'},'no series yet: today\'s rate, as before');
  assert.deepEqual(F().fxOnDay('2025-06-05'),{fx:3.2,day:'2026-12-16'},'nothing in the series within ten days: today\'s');
});

test('15.12 the audit: a dollar deposit or withdrawal read from a statement is counted at its own day\'s rate on every screen',()=>{
  const bench={fx:{d:['2026-01-01','2026-03-01'],c:[3.2,3.6]}};
  const HS={depIlsNow:10000,accounts:[{acct:'blink',ccy:'USD',monthly:[],deposits:[{date:'2026-01-10',amount:-100},{date:'2026-03-05',amount:1000}]}]};
  const F=g=>load(['serAt','fxDay','usdRate','depNet','upMonths','fxOfMonth','upCovers','monthFlow'],{BENCH_D:bench,benchLoad(){},HS,Q:{usdIls:3.0},DY:null,PLD:{deposits:[]},...g});
  near(F().depNet(),10000-100*3.2,'the withdrawal, at January\'s rate');
  near(F().monthFlow('2026-03',[]),1000*3.6,'the deposit, at March\'s rate');
  near(F({Q:{usdIls:2.5}}).monthFlow('2026-03',[]),1000*3.6,'today\'s rate moves nothing');
  near(F({BENCH_D:null}).monthFlow('2026-03',[]),1000*3.0,'no series: today\'s rate, as before');
});

test('15.12 the audit: with a holding that has no price nothing says the portfolio meets all the rules',()=>{
  const T=g=>load(['pxBlind','rulesOkT'],{P:{positions:[{sym:'A',qty:1},{sym:'B',qty:2}]},Q:{prices:{A:1,B:2}},rulesOwn:()=>true,...g}).rulesOkT('התיק עומד בכל הכללים שלך. אין פעולה נדרשת.');
  assert.equal(T({}),'התיק עומד בכל הכללים שלך. אין פעולה נדרשת.');
  assert.match(T({rulesOwn:()=>false}),/כללי ברירת המחדל/,'20.12: rules nobody set are not called "yours"');
  assert.equal(T({Q:{prices:{A:1}}}),'התיק לא נבדק מול כל הכללים, כי חסרים מחירים.');
  assert.equal(T({Q:null}),'התיק לא נבדק מול כל הכללים, כי חסרים מחירים.');
  assert.equal(T({P:null}),'התיק עומד בכל הכללים שלך. אין פעולה נדרשת.','no portfolio: the callers say that themselves');
});

test('15.12 the audit: a security bought on the day of the prices starts its day at the price paid; a sale with no purchase is listed',()=>{
  const keep={P:G.P,Q:G.Q,HS:G.HS};
  try{
    G.P={positions:[{sym:'X',acct:'blink',ccy:'USD',qty:10,costIls:3000,group:'tech'}],cash:[]}; G.Q={prices:{X:110},prev:{X:100},usdIls:3,usDate:'2026-12-15',ilDate:'2026-12-15'}; G.HS=null;
    near(F.model(G.P,G.Q,'all').pos[0].dayIls,10*10*3,'nothing bought today: the whole move');
    G.HS={accounts:[{acct:'blink',ccy:'USD',trades:[{date:'2026-12-15',sym:'X',qty:4,px:108}]}]};
    near(F.model(G.P,G.Q,'all').pos[0].dayIls,6*10*3+4*2*3,'four of them bought today at 108');
    G.HS={accounts:[{acct:'blink',ccy:'USD',trades:[{date:'2026-12-14',sym:'X',qty:4,px:108}]}]};
    near(F.model(G.P,G.Q,'all').pos[0].dayIls,300,'bought yesterday: the whole move');
  }finally{Object.assign(G,keep)}
  const O=load(['realizedOf','orphanSales'],{HS:null}).orphanSales({accounts:[{trades:[{date:'2026-01-01',sym:'A',qty:5,px:10},{date:'2026-02-01',sym:'A',qty:-8,px:12},{date:'2026-02-02',sym:'B',qty:-1,px:5},{date:'2026-02-03',sym:'C',div:true,total:3}]}]});
  assert.deepEqual(O.map(x=>[x.sym,x.qty]),[['A',3],['B',1]]);
});

test('15.12 the audit: a reading that is not of the whole article says what it was read from',()=>{
  const {nxReadTag}=load(['nxReadTag'],{});
  assert.equal(nxReadTag({rd:'full'}),''); assert.match(nxReadTag({rules:true}),/מהכותרת בלבד/); assert.match(nxReadTag({rd:'head'}),/מהכותרת והתקציר/);
});

test('15.12 model: a portfolio document without a holdings list, and cash kept as text, still add up', ()=>{
  const m=F.model({cash:[{acct:'exc',amount:'100',ccy:'ILS'},{acct:'exc',amount:'50',ccy:'ILS'}]},{usdIls:3.7,prices:{}},'all');
  assert.equal(m.total,150); assert.equal(m.cash,150);
});

// 16.12 (the audit): a purchase written in the page, larger than the cash in the security's currency (₪400, a $180 share)
test('16.12 a purchase beyond the cash in its own currency takes the rest from the other, and says what is still missing',()=>{
  const slR=(x,d=2)=>Math.round(x*Math.pow(10,d))/Math.pow(10,d), {buyCash}=load(['buyCash'],{Q:{usdIls:3.7},slR});
  let c=[{acct:'a',ccy:'ILS',amount:1000},{acct:'a',ccy:'USD',amount:0},{acct:'b',ccy:'ILS',amount:5000}]; assert.equal(buyCash(c,'a','USD',180),0); assert.equal(c[0].amount,334); assert.equal(c[1].amount,0); assert.equal(c[2].amount,5000,'another account is not touched');
  c=[{acct:'a',ccy:'ILS',amount:400},{acct:'a',ccy:'USD',amount:0}]; assert.equal(buyCash(c,'a','USD',180),71.89); assert.equal(c[0].amount,0);
  c=[{acct:'a',ccy:'USD',amount:200}]; assert.equal(buyCash(c,'a','USD',180),0); assert.equal(c[0].amount,20);
  c=[{acct:'a',ccy:'ILS',amount:100},{acct:'a',ccy:'USD',amount:100}]; assert.equal(buyCash(c,'a','ILS',285),0); assert.equal(c[0].amount,0); assert.equal(c[1].amount,50);
});

test('18.12 (the court, T-07): one definition per money figure: a sale and a dividend at their own day\'s rate, the same number on every screen', ()=>{
  // a dollar account; today's dollar 3.7, the days' rates 3.6 (the buy), 3.5 (a sale written by hand), 3.4 (a dividend), 3.3 (a sale)
  const HS={accounts:[{acct:'blink',ccy:'USD',trades:[
      {date:'2026-02-01',sym:'NVDA',qty:10,px:100,ccy:'USD'},                    // before a 2:1 split: 20 units at $50
      {date:'2026-07-01',sym:'KO',qty:0,div:true,total:15,tax:5,ccy:'USD'},       // a cash dividend, $5 withheld at source
      {date:'2026-09-01',sym:'NVDA',qty:-5,px:60,ccy:'USD'}],                     // 5 units at $60: $50 over their cost
    manual:[{side:'sell',date:'2026-05-04',sym:'MSFT',qty:1,real:10,ccy:'USD'}],deposits:[]}],monthly:[]};
  const G3={Q:{usdIls:3.7,prices:{},splits:{NVDA:{d:'2026-06-01',r:2}}},HS,DY:null,
    BENCH_D:{fx:{d:['2026-02-01','2026-05-04','2026-07-01','2026-09-01'],c:[3.6,3.5,3.4,3.3]}}};
  const X=load(['serAt','fxDay','usdRate','fxOfMonth','spOf','spF','realizedOf','manualReal','realizedIls','DIV_WH','divIls','divNetIls','divHistory','realizedYear'],G3);
  const A=HS.accounts[0];
  near(X.realizedIls(A,3.7),50*3.3+10*3.5,1e-9,'the sale at 3.3, the hand-written one at 3.5');
  const Y=X.realizedYear(2026); near(Y.net,X.realizedIls(A,3.7),1e-9,'the year\'s realized profit is the same number'); near(Y.net,200,1e-9);
  near(X.divNetIls(A,3.7),15*3.4,1e-9); const D=X.divHistory(HS,3.7);
  near(D.tot.net,X.divNetIls(A,3.7),1e-9,'the dividends screen: the same net'); near(D.tot.tax,5*3.4,1e-9); near(D.tot.gross,20*3.4,1e-9);
});

test('18.12 (the court, T-21): a range starts on the same date that many months back ("חודש" is a month, not 46 days)', ()=>{
  const n=new Date(), back=k=>{const m=n.getMonth()-k, d=Math.min(n.getDate(),new Date(n.getFullYear(),m+1,0).getDate()); return new Date(n.getFullYear(),m,d).getTime()};
  for(const k of [1,3,12])assert.equal(load(['wFrom'],{WR:k}).wFrom(),back(k),'months back: '+k);
  assert.equal(load(['wFrom'],{WR:0.25}).wFrom(),new Date(n.getFullYear(),n.getMonth(),n.getDate()-7).getTime(),'a week');
  // 31 March, a month back: the last day of February
  const R=load(['wFrom'],{WR:1,Date:class extends Date{constructor(...a){super(...(a.length?a:[2026,2,31]))}}}).wFrom(); assert.equal(R,new Date(2026,1,28).getTime());
});

test('18.12 (the court, T-06): "מעבר להפקדות" only when the deposits cover the cost and the cash, less what the portfolio made itself, within 5%', ()=>{
  const X=g=>load(['depGap','depBaseOk'],{HS:null,usdRate:()=>3.7,realizedIls:()=>0,divNetIls:()=>0,feesOf:()=>({ils:0}),...g});
  const m={cost:10000,cash:0};
  assert.equal(X().depBaseOk(m,6000),false,'60%: no figure'); near(X().depGap(m,6000),4000,1e-9,'the message\'s amount');
  assert.equal(X().depBaseOk(m,9800),true,'98%: the figure');
  // a sale's profit and a dividend paid for part of it, a fee took some: 9,000 deposited + 800 + 300 − 50 = 10,050: covered
  const I=X({HS:{accounts:[{acct:'a'}]},realizedIls:()=>800,divNetIls:()=>300,feesOf:()=>({ils:50})});
  near(I.depGap(m,9000),-50,1e-9); assert.equal(I.depBaseOk(m,9000),true);
  assert.equal(X().depBaseOk({cost:0,cash:0},0),true,'nothing bought: nothing to compare');
});

test('18.12 (the court, T-38): the comparison\'s volatility only from the range\'s daily closes; three closes give none', ()=>{
  const day=i=>new Date(Date.now()-i*864e5).toISOString().slice(0,10);
  const few={d:[day(300),day(150),day(2)],c:[100,110,105]}, full={d:[],c:[]}; for(let i=365;i>=0;i--){if([0,6].includes(new Date(Date.now()-i*864e5).getDay()))continue; full.d.push(day(i)); full.c.push(100*(1+0.01*Math.sin(i)))}
  const W=load(['cmpPerf'],{CLOSES:{A:few,B:full}});
  const a=W.cmpPerf('A','1y'); assert.equal(a.vol,null); assert.equal(a.volFew,true); near(a.chg,5,1e-9,'the change is still shown');
  const b=W.cmpPerf('B','1y'); assert.ok(b.vol>0); assert.equal(b.volFew,false);
});

test('20.12 (the court, T-36): a shekel fund that follows a US index moves with the dollar, a hedged one does not; an unknown security is "not classified"',()=>{
  const C=load(['US_IDX','EUR_IDX','USD_IDX','expCcy','US_TRACK','GROUPS'],{});
  assert.equal(C.expCcy({ccy:'ILS',name:'קסם S&P 500'}),'USD');
  assert.equal(C.expCcy({ccy:'ILS',name:'הראל סל נאסד״ק 100'}),'USD');
  assert.equal(C.expCcy({ccy:'ILS',name:'מגדל S&P 500 מנוטרל מטבע'}),'ILS');
  assert.equal(C.expCcy({ccy:'ILS',name:'תל אביב 125'}),'ILS');
  assert.equal(C.expCcy({ccy:'USD',name:'Apple'}),'USD');
  // 22.12 (round 2, U-19, FIN2-06): the round's list of names, and a name with no words is unknown
  for(const [n,c] of [['קסם MSCI World','USD'],['הראל MSCI ACWI','USD'],['מור STOXX 600','EUR'],['קרן כספית דולרית','USD'],['תכלית נסדק 100','USD'],['מדד שבבים','USD'],['אג"ח ממשלת ארה"ב','USD'],['S&P 500 גידור מט״ח','ILS'],['S&P 500 (H)','ILS'],['5130','unk']])assert.equal(C.expCcy({ccy:'ILS',name:n}),c,n);
  assert.equal(C.GROUPS.unk,'לא מסווג'); assert.equal(C.GROUPS.energy,'אנרגיה');
});

test('29.12 the owner: a direction on every reading. Nothing is muted whatever the record is, with the forward log or without',()=>{
  const mk=()=>[{kind:'report',dir:'pos',aff:[{dir:'neg'},{dir:'mixed'}],secx:[{dir:'pos'}]},{kind:'mkt',dir:'neg',holds:[{dir:'neg'}]},{dir:'neg',holds:[{dir:'neg'}]}];
  const run=NSC=>{const W=load(['NS_MIN','NS_LIVE','nsShut','nsMute'],{NSC}), L=mk(); W.nsMute(L); return {v:W.nsShut(),L}};
  for(const NSC of [null,{spoke:{n:1167,hit:52,nRel:1167,hitRel:48}},{fwd:{from:'2026-12-23',n:0},spoke:{n:400,hit:52}}]){const a=run(NSC); assert.equal(a.v,null,'the gate is open'); assert.deepEqual(a.L,mk(),'every side as the reading gave it')}
  // a weak kind no longer hides the side: the tag names it as a hypothesis, with the kind's record or all the readings'
  const W=load(['NS_THIN','NS_MIN','NX_TYPE','NX_DIR','nsRec','nsWeakOf','nsSizeT','nsTagH','NX_MIX','nsDir'],{NSC:{by:{type:{earnings:{n:40,hit:48}}},h:{5:{n:400,hit:54}}},esc:x=>String(x)});
  const t=W.nsTagH('earnings','neg',{}); assert.match(t,/d-neg/); assert.match(t,/השערה\. בידיעות מסוג ".+" המודל צודק רק 48 מכל 100/); assert.doesNotMatch(t,/כיוון לא ברור/);
  assert.match(W.nsTagH('ma','pos',{}),/השערה\. בכל הידיעות המודל צודק 54 מכל 100/); assert.doesNotMatch(W.nsTagH('ma','mixed',{}),/השערה/); assert.equal(W.nsDir('earnings','pos',{cert:'est'}),'pos');
});

test('23.12 phase 3: the forward log\'s board; while five days has no figure, one day is named the measure',()=>{
  // the owner, 23.12: "לקבל יום אחד בינתיים". While five days has no figure, one day is named the measure and carries the target's line
  const B=load(['nsFwd'],{esc:x=>String(x),dmy:x=>x}).nsFwd, one={from:'2026-12-23',h:1,need:200,min:30,n:40,hit:60,lo:48,hi:71,cover:35,events:114,wait:2,fit:true}, five={from:'2026-12-23',h:5,need:200,min:30,n:0,events:0,wait:0};
  const t1=B({fwd:{...five,fit:false,d1:one}}); assert.match(t1,/יום מסחר אחד \(המדד בינתיים\): צדק בכיוון שאמר/); assert.match(t1,/היעד ייבדק ב-200 קריאות/); assert.match(t1,/5 ימי מסחר \(המדד הראשי\):<\/b> למודל עוד אין מספיק ידיעות/);
  const t2=B({fwd:{...five,fit:true,n:30,hit:57,lo:40,hi:72,cover:30,events:100,d1:one}}); assert.equal(t2.includes('בינתיים'),false,'five days has its own figure: it is the measure again'); assert.equal(t2.split('היעד ייבדק').length,2,'and the target is looked at on it alone');
});

test('22.12 with no direction the tag says "כיוון לא ברור", and beside it how far such events moved a share; a thin or unknown pattern says no size',()=>{
  const W=load(['NS_THIN','NS_MIN','NX_TYPE','NX_DIR','nsRec','nsWeakOf','nsSizeT','nsTagH'],{NSC:{pats:{guide_up:{n:424,z0:2.31},exec_change:{n:13,z0:1.4}}},esc:x=>String(x)});
  const t=W.nsTagH('earnings','unclear',{dir0:'pos',pat:'guide_up'}); assert.match(t,/כיוון לא ברור/); assert.match(t,/פי 2\.31 מיום רגיל, למעלה או למטה \(424 מקרים בעבר\)/); assert.doesNotMatch(t,/עשוי להשפיע/);
  for(const x of [{dir0:'pos',pat:'exec_change'},{dir0:'pos',pat:'nope'},{dir0:'pos'}])assert.equal(W.nsTagH('earnings','unclear',x),'<span class="nx-tag">כיוון לא ברור</span>');
});

// ---- 20.12, the second review (U-02): the portfolios the fixture did not have. Each of these failed on c8285d4 ----
test('U-04: one deposit of 1,000 against holdings of 20,000, holdings with no cost: no result against the deposits, and what is missing is said',()=>{
  const keep={HS:G.HS,Q:G.Q}; G.HS={accounts:[]}; G.Q={usdIls:3.5};
  try{const ok=load(['divNetIls','divIls','divRowIls','depGap','depBaseOk','feesOf','realizedIls','manualReal','realizedOf','usdRate','fxDay'].filter(n=>{try{load([n],{});return true}catch(e){return !/not in the page/.test(e.message)}}),G);
    assert.equal(ok.depBaseOk({cost:20000,cash:500,missingCost:0},1000),false,'19,500 of deposits are missing');
    assert.equal(ok.depBaseOk({cost:0,cash:0,missingCost:5},5000),false,'five holdings with no cost: the gap cannot be known');
    assert.equal(ok.depBaseOk({cost:20000,cash:500,missingCost:0},20300),true,'the deposits cover it');
  }finally{Object.assign(G,keep)}
});

test('U-04: a sale written by hand with its result in shekels counts in the year as it does in the whole; a saved day with deposits of 0 is not a withdrawal',()=>{
  const HS={accounts:[{acct:'exc',ccy:'ILS',manual:[{side:'sell',sym:'KO',qty:2,date:'2026-12-02',realIls:420}],deposits:[{date:'2026-11-10',amount:5000}]}],monthly:[]};
  const R=load(['realizedYear'],{HS,Q:{usdIls:3.5},usdRate:()=>3.5,fxDay:()=>3.5}).realizedYear(2026); near(R.gain,420); near(R.net,420);
  const DY={points:{'2026-12-01':{v:9000,dep:5000},'2026-12-02':{v:9100,dep:0},'2026-12-03':{v:9200,dep:5000}}};
  load(['dyDepFix'],{HS,DY,ilDay:()=>'2026-12-20',depTotal:()=>5000,depFlows:()=>[{day:'2026-11-10',ils:5000}]}).dyDepFix();
  assert.equal(DY.points['2026-12-02'].dep,5000,'between two equal days: theirs, not 0');
});

test('U-05: an Israeli share is not taken for a fund by its number, and the default rules are not called "yours"',()=>{
  const {isFundLike}=load(['isFundLike'],{});
  assert.equal(isFundLike('604611','לאומי'),false,'a bank at 41% is checked against the ceiling'); assert.equal(isFundLike('1159250','קסם S&P 500'),true); assert.equal(isFundLike('5122510','הראל מחקה'),true); assert.equal(isFundLike('TA125',''),true);
  const W=own=>load(['ruleW'],{rulesOwn:()=>own}).ruleW(); assert.equal(W(true),'הכלל שלך'); assert.equal(W(false),'ברירת המחדל');
});

test('U-03: two devices, one document: what each changed stays, a trade\'s amounts add up, and a thing removed here keeps what was added to it there',()=>{
  const {merge3}=load(['recKey','merge3'],{});
  const from={positions:[{sym:'KO',acct:'b',qty:5},{sym:'RKLB',acct:'b',qty:8}],cash:[{acct:'b',ccy:'USD',amount:5}]};
  const A={positions:[{sym:'KO',acct:'b',qty:3},{sym:'RKLB',acct:'b',qty:8}],cash:[{acct:'b',ccy:'USD',amount:145.8}]};   // saved there: 2 KO sold
  const B={positions:[{sym:'KO',acct:'b',qty:5},{sym:'RKLB',acct:'b',qty:5}],cash:[{acct:'b',ccy:'USD',amount:149.6}]};   // here: 3 RKLB sold
  const M=merge3(from,B,A,true); assert.deepEqual(M.positions.map(p=>p.sym+p.qty),['KO3','RKLB5']); near(M.cash[0].amount,290.4);
  const d=(...x)=>({deposits:x.map(a=>({id:'d'+a,amount:a}))}); assert.deepEqual(merge3(d(),d(222),d(111)).deposits.map(x=>x.amount).sort(),[111,222]);
  assert.deepEqual(merge3(d(111,222),d(222),d(111,222,333)).deposits.map(x=>x.amount),[222,333],'the undo of one leaves the others');
  // the re-check of 20.12: an undo to a time with no list at all takes out its own record only; a sale said in the table adds
  // up for its own security and account, the rest of the table is as typed; the deposits' total counts both devices', once
  assert.deepEqual(merge3({acct:'b',manual:[{id:'me'}]},{acct:'b'},{acct:'b',manual:[{id:'me'},{id:'them'}]}).manual,[{id:'them'}]);
  const K=new Set(['s:KO|b','a:b|USD']), T=merge3({positions:[{sym:'KO',acct:'b',qty:5},{sym:'X',acct:'b',qty:1}],cash:[{acct:'b',ccy:'USD',amount:5}]},{positions:[{sym:'X',acct:'b',qty:2}],cash:[{acct:'b',ccy:'USD',amount:105}]},{positions:[{sym:'KO',acct:'b',qty:8},{sym:'X',acct:'b',qty:1}],cash:[{acct:'b',ccy:'USD',amount:15}]},K);
  assert.deepEqual(T.positions.map(p=>p.sym+p.qty),['KO3','X2']); near(T.cash[0].amount,115);
  const D=load(['depRecs','depMerged'],{fxDay:()=>3.5,usdRate:()=>3.5}).depMerged, h=(dep,...a)=>({depIlsNow:dep,accounts:[{acct:'b',ccy:'ILS',deposits:a.map(x=>({date:'2026-12-01',amount:x}))}]}), both=(f,m,c)=>D(f,m,c,merge3(f,m,c));
  near(both(h(0),h(3000,3000),h(5000,5000)),8000); near(both(h(0),h(3000,3000),h(3000,3000)),3000); near(both(h(0),h(8000,5000,3000),h(5000,5000)),8000);
  near(both(h(8000,5000,3000),h(5000,5000),h(8100,5000,3000,100)),5100);
});

test('22.12 the yearly cost in shekels: the last 12 months of fees, and the funds\' fees on their value',()=>{
  const A=[{acct:'exc',ccy:'ILS',trades:[{date:'2025-01-10',sym:'X',qty:1,px:100,ccy:'ILS',feeIls:500},{date:'2026-03-10',sym:'X',qty:1,px:100,ccy:'ILS',feeIls:60},{date:'2026-12-01',sym:'X',qty:1,px:100,ccy:'ILS',feeIls:40}]}];
  const pos=[{sym:'5113998',val:100000},{sym:'5100474',val:10000},{sym:'VOO',val:5000},{sym:'MSFT',val:5000}], meta={'5113998':{fee:{m:0.3,t:0.03}},'5100474':{fee:{m:1.85,t:0.04}}};
  const y=F.yearCost(pos,meta,A,3.5,'2026-12');
  near(y.comm,100,'only the last 12 months, not the 500 of 2025'); assert.equal(y.months,12); near(y.fundIls,330+189); near(y.total,619);
  assert.deepEqual(y.unknown,['VOO'],'a fund with no fee figure is listed, a share is not');
  const short=F.yearCost([],null,[{acct:'exc',ccy:'ILS',trades:[{date:'2026-10-05',sym:'X',qty:1,px:100,ccy:'ILS',feeIls:30}]}],3.5,'2026-12');
  near(short.comm,120,'three months of history spread over a year'); assert.equal(short.months,3);
  const none=F.yearCost([{sym:'MSFT',val:1}],{},[{acct:'blink',trades:[{date:'2026-05-27',sym:'NVTS',qty:10,px:31.81}]}],3.5,'2026-12');
  assert.equal(none.commKnown,false); assert.equal(none.total,0); assert.deepEqual(none.unknown,[]);
});

test('22.12 two held funds that hold the same companies: the shared part, the same index, and nothing under 5%',()=>{
  const top=(...a)=>({top:a}), by={QQQ:{etf:'QQQ',...top(['NVDA',9],['AAPL',8],['MSFT',7],['AVGO',5])},VOO:{etf:'VOO',...top(['NVDA',7],['AAPL',7],['MSFT',6],['BRK.B',2])},
    '5113998':{etf:'QQQ',proxy:'לפי QQQ',...top(['NVDA',9],['AAPL',8],['MSFT',7],['AVGO',5])},XLE:{etf:'XLE',...top(['XOM',23],['CVX',17],['MSFT',1])}};
  const X=load(['GROUPS','SEC_HE','isF','CCYHE','US_IDX','EUR_IDX','USD_IDX','expCcy','US_TRACK','exposures'],{FUNDOF:FUNDS,P:{},Q:{},HS:[],ETFD:{by}});
  for(const k of Object.keys(by))FUNDS[k]=true;
  const m=mOf([pos('QQQ',4000,{ccy:'USD'}),pos('VOO',3000,{ccy:'USD'}),pos('5113998',2000),pos('XLE',1000,{ccy:'USD'})],0), E=X.exposures(m,{cash:[]},{usdIls:3.7},()=>'');
  const P=E.look.pairs, key=x=>x.a+'+'+x.b;
  assert.deepEqual(P.map(key),['QQQ+5113998','QQQ+VOO','VOO+5113998'],'the same index first, then by the shared part; the energy fund shares 1% and is left out');
  assert.equal(P[0].same,true); near(P[0].w,60,1e-9);
  assert.equal(P[1].same,false); near(P[1].ov,20,1e-9); assert.deepEqual(P[1].top,['NVDA','AAPL','MSFT']); near(P[1].w,70,1e-9);
});

test('22.12 the stamp beside the portfolio\'s value: updating, then how long ago, then the hour',()=>{
  const S=load(['hm','ago','dmy','updStamp'],{}), at=min=>new Date(Date.now()-min*6e4).toISOString(), hh=iso=>{const d=new Date(iso); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
  assert.equal(S.updStamp(at(3),true),'מעדכן…','a refresh on its way says so, whatever the time');
  assert.equal(S.updStamp(at(0.2),false),'עודכן עכשיו'); assert.equal(S.updStamp(at(1),false),'עודכן לפני דקה'); assert.equal(S.updStamp(at(12),false),'עודכן לפני 12 דקות');
  const old=at(26*60); assert.match(S.updStamp(old,false),/^עודכן ב-\d{1,2}\.\d{1,2}(\.\d\d)? \d\d:\d\d$/,'another day carries its date'); assert.ok(S.updStamp(old,false).endsWith(hh(old)));
  assert.equal(S.updStamp('',false),'','no time, no stamp');
});

test('22.12 the personal chat: a day opens with its name, a picture opens each run of one writer, and what is added follows what was drawn',()=>{
  const S=load(['esc','hm','dmy','cmuAv','cmuDay','cmuDmList'],{CMU:{me:{handle:'Shay'}},cmuNm:h=>h}), u={handle:'Ori'}, now=Date.now(), at=h=>new Date(now-h*36e5).toISOString();
  const noon=new Date(); noon.setHours(12,0,0,0); const t=(d,m)=>new Date(+noon-d*864e5+m*6e4).toISOString(), count=(h,re)=>(h.match(re)||[]).length;
  const M=[{id:'m1',text:'one',at:t(1,0),mine:true},{id:'m2',text:'two',at:t(1,1),mine:true},{id:'m3',text:'<b>three</b>',at:t(0,0),mine:false},{id:'m4',text:'four',at:t(0,1),mine:false}], h=S.cmuDmList(M,u);
  assert.deepEqual([...h.matchAll(/<li class="d"><h3>([^<]+)</g)].map(x=>x[1]),['אתמול','היום'],'each day once, by its name');
  assert.deepEqual([...h.matchAll(/<li class="((?:me|them)[^"]*)"/g)].map(x=>x[1]),['me f','me','them f','them'],'the first of a run is marked');
  assert.equal(count(h,/class="cmu-av /g),2,'one picture a run, for both sides'); assert.equal(count(h,/data-cmdo="repm:/g),2,'reporting only on the other side\'s messages');
  assert.ok(h.includes('&lt;b&gt;three&lt;/b&gt;')&&!h.includes('<b>three'),'a message is text, never markup'); assert.ok(h.includes('<span class="vh">אני: </span>')&&h.includes('<span class="vh">Ori: </span>'),'the writer in words on every message');
  const more=S.cmuDmList([{id:'m5',text:'five',at:t(0,2),mine:false}],u,M[3]); assert.ok(!more.includes('class="d"')&&!more.includes('cmu-av')&&more.includes('<li class="them">'),'added to the same run: no day and no picture again');
  const mine=S.cmuDmList([{id:'m6',text:'six',at:t(0,3),mine:true}],u,M[3]); assert.ok(mine.includes('<li class="me f">')&&mine.includes('cmu-av')&&!mine.includes('class="d"'),'the other writer opens a new run');
  assert.equal(S.cmuDay(t(5,0)),S.dmy(t(5,0)),'an older day by its date');
});

test('22.12 the menu\'s status lines: only from the person\'s own figures, and nothing when there is none',()=>{
  const G={S:{goal:0,taxPct:25},LRM:''}, F=load(['pct','dmy','goalNet','navStatOf'],G), iso=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10), m={total:60000,pnl:8000,pos:[{sym:'MSFT'}]};
  assert.deepEqual(F.navStatOf(m,null,null,false),{div:'',plan:'',calendar:''},'no goal, no dividend board, no exchange calendar: three empty lines');
  G.S.goal=116000; assert.equal(F.navStatOf(m,null,null,false).plan,'50% מהיעד שקבעת','(60,000 - 25% of the 8,000 gain) of 116,000');
  assert.equal(F.navStatOf({total:0,pnl:0,pos:[]},null,null,false).plan,'','an empty portfolio says nothing about the goal');
  G.S.goal=1000; assert.equal(F.navStatOf(m,null,null,false).plan,'100% מהיעד שקבעת','never over 100');
  const D={rows:[{sym:'KO',declared:[{ex:iso(-2),pay:iso(9)}],expected:[{ex:iso(80),est:true}]},{sym:'MSFT',declared:[],expected:[{ex:iso(5),est:true}]},{sym:'OLD',declared:[{ex:iso(-40),pay:iso(-20)}],expected:[]}]};
  assert.equal(F.navStatOf(m,D,null,false).div,'האקס הבא: ~'+F.dmy(iso(5))+' · MSFT · צפוי','the nearest date ahead of all the securities (the payment when it is known, else the ex-day), an estimate marked as one');
  D.rows[1].expected=[{ex:iso(5),pay:iso(30),est:true}]; assert.equal(F.navStatOf(m,D,null,false).div,'התשלום הבא: '+F.dmy(iso(9))+' · KO','a known payment day is what is compared');
  D.rows[1].expected=[]; assert.equal(F.navStatOf(m,D,null,false).div,'התשלום הבא: '+F.dmy(iso(9))+' · KO','a declared payment whose ex-day has passed');
  assert.equal(F.navStatOf(m,{rows:[D.rows[2]]},null,false).div,'','only past dates: no line');
  assert.equal(F.navStatOf(m,null,true,false).calendar,'המסחר פתוח עכשיו: תל אביב'); assert.equal(F.navStatOf(m,null,true,true).calendar,'המסחר פתוח עכשיו: תל אביב, ניו יורק'); assert.equal(F.navStatOf(m,null,null,true).calendar,'המסחר פתוח עכשיו: ניו יורק');
  assert.equal(F.navStatOf(m,null,false,false).calendar,'המסחר סגור עכשיו'); assert.equal(F.navStatOf(m,null,null,false).calendar,'','without the exchange\'s calendar a closed Tel Aviv is not claimed');
});

// 22.12 (Ori's command "30 אוואטרים"): exactly thirty pictures, fifteen of the man and fifteen of the woman, each its own drawing
// with a name and a description; an id that is not one of them is no picture (the page then shows the first letter)
test('the thirty avatars: fifteen and fifteen, each its own drawing, and an unknown id is no picture',()=>{
  const A=load(['AV_LOOKS','AV_RE','AV_ALL','avMeta','avOk','avL','avP','avC','AVK','AV_ART','AV_SKIN','AV_HC','AV_WHO','AV_HAIR','avSvg'],{});
  assert.equal(A.AV_ALL.length,30); assert.equal(new Set(A.AV_ALL).size,30); assert.equal(A.AV_ALL[0],'avatar_m_01'); assert.equal(A.AV_ALL[29],'avatar_f_15');
  for(const g of ['m','f'])assert.equal(A.AV_ALL.filter(id=>A.avMeta(id).g===g).length,15,g);
  const D=A.AV_ALL.map(A.avSvg); assert.equal(new Set(D).size,30,'no two drawings are the same'); for(const d of D)assert.ok(d.startsWith('<svg class="avx avx-')&&d.endsWith('</svg>')&&!d.includes('undefined')&&!d.includes('NaN'));
  for(const id of A.AV_ALL){const m=A.avMeta(id); assert.ok(m.name&&m.desc.includes(': '),id)}
  assert.equal(new Set(A.AV_ALL.map(id=>A.avMeta(id).name)).size,30,'a name of its own for each');
  // 23.12 (the owner: "דמויות אחרות לא דמות אחת"): fifteen different people in each group: no two share skin, hair colour and hair style
  for(const g of ['m','f']){const W=A.AV_WHO[g]; assert.equal(W.length,15); assert.equal(new Set(W.map(w=>w.slice(0,3))).size,15,'fifteen people: '+g); assert.equal(new Set(W.map(w=>w[0])).size,5,'every skin tone: '+g); for(const w of W)assert.ok(A.AV_SKIN[w[0]]&&A.AV_HC[w[1]]&&A.AV_HAIR[g][w[2]]&&/^[BMGS]?$/.test(w.slice(3)),w)}
  for(const bad of ['','avatar_m_00','avatar_m_16','avatar_x_01','avatar_f_1',' avatar_m_01','AVATAR_M_01',null,undefined,7,{}]){assert.equal(A.avOk(bad),false,String(bad)); assert.equal(A.avSvg(bad),'')}
});

test('23.12 the scoreboard from the news\' own minute: no figure under 30 readings; then the three moments, the second reading, how often a side is named and how narrow the sample is',()=>{
  const M=load(['nsMin'],{}).nsMin, few={n:4,hit:75};
  assert.equal(M({}),'','a server that does not measure it: nothing');
  const t0=M({min:{m30:few,m120:few,eod:few,cont:few},chk:{n:0,same:0},said:{n:3,of:4},wide:{syms:2,top10:100}});
  assert.match(t0,/עוד אין מספר: נמדדו 4 ידיעות, והמספר יוצג מ-30/); assert.doesNotMatch(t0,/75/); assert.doesNotMatch(t0,/קריאה שנייה|המדגם צר|נוקבת/);
  const t1=M({min:{m30:{n:120,hit:61},m120:{n:118,hit:58},eod:{n:110,hit:55},cont:{n:90,hit:49}},chk:{n:40,same:30},said:{n:1659,of:2400},wide:{syms:631,top10:22}});
  assert.match(t1,/חצי שעה אחרי הידיעה: המניה הלכה לצד שנאמר<\/span><span><b class="n">61<\/b> מכל 100<\/span><span class="ns-tn">120 ידיעות/); assert.match(t1,/עד סוף יום המסחר<\/span><span><b class="n">55<\/b>/); assert.match(t1,/המשיכה לאותו צד עד הסגירה<\/span><span><b class="n">49<\/b>/);
  assert.match(t1,/ב-75 מכל 100 יצא אותו צד כמו בקריאה הראשונה \(40 קריאות\)/); assert.match(t1,/המדגם צר: 631 מניות.*22 מכל 100 קריאות הן על עשר מהן/); assert.match(t1,/לא אם אפשר היה לפעול לפיה/);
});

test('28.12 (the owner: "כן, לתקן"): the time machine\'s fall is from the highest price to the lowest: a month\'s low inside the episode against the eve\'s close or the high of a month before it; closes alone are read by closes',()=>{
  const {tmRun}=load(['tmRun'],{});
  // months shaped like the S&P 500\'s around the corona: the close, the highest and the lowest price of each
  const m={d:['2019-12-01','2020-01-01','2020-02-01','2020-03-01','2020-04-01','2020-05-01','2020-06-01','2020-07-01','2020-08-01'],
    c:[3230.78,3225.52,2954.22,2584.59,2912.43,3044.31,3100.29,3271.12,3500.31],h:[3247.93,3337.77,3393.52,3136.72,2954.86,3068.67,3233.13,3279.99,3514.77],l:[3070.33,3214.64,2855.84,2191.86,2447.49,2766.64,2965.66,3101.17,3284.53]};
  const r=tmRun(m,{from:'2020-02',to:'2020-03'}); near(r.fall,(2191.86/3393.52-1)*100,'from February\'s high to March\'s low, about 35%'); assert.equal(r.months,1); assert.equal(r.start,'2020-02'); assert.equal(r.trough,'2020-03');
  assert.equal(r.rec,5,'back at the high by a month\'s close in August'); assert.equal(r.after,null,'no month a year after in this series');
  // the trough in the episode\'s first month: from the eve\'s close, never from that month\'s own high (it may come after the low)
  const r1=tmRun(m,{from:'2020-03',to:'2020-03'}); near(r1.fall,(2191.86/2954.22-1)*100); assert.equal(r1.months,1);
  // a series kept with closes alone: the highest close (here the eve\'s) to the lowest close
  const r2=tmRun({d:m.d,c:m.c},{from:'2020-02',to:'2020-03'}); near(r2.fall,(2584.59/3225.52-1)*100); assert.equal(r2.months,2); assert.equal(r2.rec,4,'July closes above January');
  assert.equal(tmRun(m,{from:'2019-06',to:'2019-08'}).missing,true,'a series that starts after the episode is said, not measured');
});

// 29.12 (the owner: "איך אתה לא מזהה הפקדות בתיק צ'יק אצל אורי?"): a deposit of an uploaded file is never lost without a word
{const D=(date,amount)=>({date,amount,ccy:'ILS'}), g={P:{positions:[]},Q:{usdIls:3.2},HS:null,PLD:null,S:{monthly:1000},DRAFT:null,ymNow:()=>'2026-12',ilDay:d=>String(d||'2026-12-29').slice(0,10),tracksApart:()=>false,trackAcct:()=>'all',depAcct:q=>q.acct||'exc',markDay:x=>String(x.at||'').slice(0,10),knownDay:()=>'2026-12-15'};
const N=load(['txBag','txUse','realBuys','monthDep','monthLocked','depKeys','planSyncDo','flowCash'],g);
const sync=(file,marks=[])=>{g.PLD={start:'2026-10',items:[{sym:'A',status:'todo'}],deposits:marks,purchases:[],idx:{items:[],deposits:[],purchases:[]}}; g.HS={accounts:[{acct:'exc',ccy:'ILS',trades:[],deposits:file}]}; N.planSyncDo(); const n=g.PLD.deposits.length; assert.equal(N.planSyncDo(),0,'a second run adds nothing'); assert.equal(g.PLD.deposits.length,n); return g.PLD.deposits.map(d=>`${d.month} ${d.amount} ${d.once?'once':'month'}`)};
const hand=m=>({id:'x',month:m,amount:1000,at:m+'-05T09:00:00.000Z',open:true});
test('the plan: every deposit of a file is in it, also a second of the monthly sum and two equal ones of a day',()=>{
  assert.deepEqual(sync([D('2026-12-10',1000)]),['2026-12 1000 month']);
  assert.deepEqual(sync([D('2026-12-10',1000),D('2026-12-20',1000)]),['2026-12 1000 month','2026-12 1000 once']);
  assert.deepEqual(sync([D('2026-12-10',700),D('2026-12-10',700)]),['2026-12 700 once','2026-12 700 once']);
  assert.deepEqual(sync([D('2026-12-05',1000)],[hand('2026-12')]),['2026-12 1000 month'],'ticked by hand and read from the file: one deposit');
  assert.deepEqual(sync([D('2026-11-05',1000),D('2026-11-20',1000)],[hand('2026-11')]),['2026-11 1000 month','2026-11 1000 once']);
});
test('a list of transactions: a deposit after the known day raises the cash once, two equal ones twice, an older one not',()=>{
  const t=(date,amount,side='deposit')=>({date,amount,side,ccy:'ILS'}), L=[t('2026-12-10',500),t('2026-12-20',700),t('2026-12-20',700),t('2026-12-22',100,'withdraw')];
  g.HS={accounts:[{acct:'exc',ccy:'ILS',deposits:[]}]}; g.DRAFT={cash:{exc:{ILS:50,USD:0}},asOf:{}};
  assert.equal(N.flowCash('exc',L).before,1); assert.equal(g.DRAFT.cash.exc.ILS,1350);
  assert.equal(N.flowCash('exc',L).dup,3,'the same list again adds nothing'); assert.equal(g.DRAFT.cash.exc.ILS,1350);
  g.HS.accounts[0].deposits=[D('2026-12-20',700)]; g.DRAFT={cash:{exc:{ILS:0,USD:0}},asOf:{}};
  N.flowCash('exc',L); assert.equal(g.DRAFT.cash.exc.ILS,600,'one of the two was saved before');
});}

test('30.12 the weekly report: a jump the prices do not explain is no gain, on its day and in the week', ()=>{
  const px=(d,A,fx=3)=>[d,{px:{A},fx}], G={Q:{prices:{A:104},usdIls:3},DY:{points:Object.fromEntries([px('2026-12-20',100),px('2026-12-21',101),px('2026-12-22',102)])}}, W=load(['isoDay','acctOpens','pxOver','weekGain'],G).weekGain;
  const P=(d,val,dep=1000)=>({t:+new Date(d+'T12:00:00'),val,dep,by:{exc:val}}), now=(val,dep=1000)=>({t:Date.now(),now:true,val,dep,by:{exc:val}});
  let w=W([P('2026-12-20',25025),P('2026-12-21',36609),P('2026-12-22',36900),now(37500)]); assert.deepEqual(w.days.map(d=>d.ok),[false,true,true]); assert.equal(w.ok,false,'+46% with no deposit recorded');
  w=W([P('2026-12-20',25000),P('2026-12-21',36750,12500),P('2026-12-22',37100,12500),now(37800,12500)]); assert.equal(w.ok,true,'the same jump with its deposit'); near(w.gain,1300); near(w.days[0].gain,250);
  w=W([P('2026-12-13',20000),P('2026-12-20',25025)]); assert.equal(w.ok,true,'no saved prices: nothing contradicts it'); near(w.gain,5025);
});
test('30.12 the month, quarter and year: a month with an unexplained jump has no result, and neither has a period that holds it', ()=>{
  const px=(v,dep,A)=>({v,dep,by:{exc:v},px:{A},fx:3}), K={P:null,Q:null,ilDay:()=>'2026-12-30',DY:{points:{'2026-10-30':px(20000,1000,100),'2026-11-10':px(20200,1000,101),'2026-11-29':px(20400,1000,102),'2026-12-20':px(25025,5500,103),'2026-12-21':px(36609,5500,104),'2026-12-22':px(36700,5500,104)}}};
  const J=load(['isoDay','acctOpens','pxOver','weekGain','jumpIn'],K).jumpIn; assert.equal(J('2026-11'),false); assert.equal(J('2026-12'),true); assert.equal(J('2026-08'),false,'no points: nothing contradicts it');
  K.DY.points['2026-12-22']=px(36700,16500,104); assert.equal(J('2026-12'),false,'the deposit written a day late'); 
  const S={'2026-09':{val:19000,dep:1000},'2026-10':{val:20000,dep:1000},'2026-11':{val:20400,dep:1000},'2026-12':{val:36700,dep:5500,jump:true,now:true}};
  const n=F.resultOf(S,['2026-11']); near(n.gain,400); assert.deepEqual(n.jump,[]); const q=F.resultOf(S,['2026-10','2026-11','2026-12']); assert.equal(q.ok,true); assert.equal(q.gain,null); assert.equal(q.pct,null); assert.deepEqual(q.jump,['2026-12']);
  const L=load(['statLine'],{}).statLine, st=L([{gain:5,pct:1},{gain:null,pct:null}]); assert.deepEqual([st.n,st.pos,st.best.gain],[1,1,5]); assert.equal(L([{gain:null}]).best,undefined);
});
test('30.12 the weekly summary read aloud: one Friday to the next, no deposits, and a missing point is said', ()=>{
  const W=load(['MONTHS','isoDay','acctOpens','pxOver','ckWeek'],{}).ckWeek, pt=(v,dep,px)=>({v,dep,by:{exc:v},px});
  const D={'2026-12-17':pt(900,800,{A:1}),'2026-12-18':pt(1000,800,{A:100,B:50,C:10}),'2026-12-22':pt(5000,800,{A:1}),'2026-12-25':pt(1220,1000,{A:110,B:45,C:10,N:7}),'2026-12-28':pt(9,1000,{A:1})};
  for(const today of ['2026-12-26','2026-12-30','2027-01-01']){const w=W(D,today); assert.equal(w.end,'2026-12-25',today+': the same week until the next Friday is over'); assert.ok(w.ok)}
  const T=W(D,'2026-12-30',s=>'n'+s).lines.join(' ');
  for(const s of ['מ-18 בדצמבר עד 25 בדצמבר','התיק עלה ב-2 אחוז','נייר אחד עלה, נייר אחד ירד','nA, 10 אחוז','nB, 10 אחוז','לנייר אחד אין מחיר','לא המלצה'])assert.ok(T.includes(s),s+' / '+T);
  assert.ok(!/[₪$]/.test(T),'percent only');
  // holdings that came in with no deposit recorded: +49% while no security moved more than 10% is not a result
  const J=W({...D,'2026-12-25':pt(1690,1000,{A:110,B:45,C:10})},'2026-12-30').lines.join(' '); assert.ok(/אין אחוז לתיק כולו/.test(J)&&!/התיק עלה/.test(J),J); assert.ok(/אין אחוז/.test(W({...D,'2026-12-25':pt(1220,1000,{})},'2026-12-30').lines[1]),'no prices to hold it against');
  const {'2026-12-17':a,'2026-12-18':b,...rest}=D, M=W(rest,'2026-12-30'); assert.equal(M.ok,false); assert.ok(/חסר/.test(M.lines[0])); assert.equal(W({},'2026-12-30').ok,false);
});

test('30.12 (command 5): the exact time, the measured figure beside a direction, the board\'s coverage and last measurement, and a fund\'s name beside its number',()=>{
  const T=load(['atH'],{dmy:()=>'30.12',hm:()=>'14:32'}).atH;
  assert.equal(T('2026-12-30T12:32:00.000Z'),'30.12 14:32'); assert.equal(T('2026-12-30'),'30.12','a day only: no invented hour'); assert.equal(T('2026-12-30T00:00:00.000Z'),'30.12'); assert.equal(T(null),'');
  const P=load(['plAtH'],{atH:x=>x}).plAtH; assert.equal(P({up:'b',at:'a',arts:[{at:'pub'}]}),'pub','the article\'s hour, not the alert\'s'); assert.equal(P({up:'b',at:'a'}),'b');
  const D=['NS_MIN','nsRec','nsWeakOf','nsShut','nsDir','nsPct','alDir','nsDirW'], W=load(D,{NSC:{by:{type:{earnings:{n:40,hit:48},product:{n:30,hit:58}}},weak:{cert:{est:44}},h:{5:{n:400,hit:54}}}}).nsDirW;
  assert.equal(W({type:'earnings',dir:'pos'}),'כיוון אפשרי: חיובי (המודל צודק 48 מכל 100)'); assert.match(W({type:'ma',dir:'neg'}),/שלילי \(המודל צודק 54 מכל 100\)/);
  assert.match(W({type:'product',dir:'pos',cert:'est'}),/44 מכל 100/,'the weak group\'s figure, as on the full card'); assert.equal(W({type:'ma',dir:'unclear'}),'כיוון לא ברור'); assert.equal(W({type:'ma',dir:'mixed'}),'יש לכאן ולכאן (סיבות לטובה וגם לרעה)');
  assert.match(load(D,{NSC:null}).nsDirW({type:'ma',dir:'pos'}),/עוד לא נמדד/);
  // task 9: the word follows the arrows of the reader's holdings, not the company in the story
  assert.match(W({type:'ma',dir:'pos',holds:[{sym:'UNH',dir:'neg'}]}),/שלילי/); assert.match(W({type:'ma',dir:'pos',holds:[{sym:'UNH',dir:'neg'},{sym:'SPY',dir:'pos'}]}),/לחלק מהניירות/); assert.match(W({type:'ma',dir:'pos',holds:[{sym:'SPY',dir:'unclear'}]}),/חיובי/); assert.match(W({type:'ma',dir:'pos',holds:[{sym:'UNH',dir:'neg',link:'direct'},{sym:'SPY',dir:'pos',link:'indirect'}]}),/שלילי/);
  const B=load(['nsTopH'],{dmy:x=>x,atH:x=>x}).nsTopH, b=B({said:{n:1659,of:2400},last:'2026-12-28',at:'2026-12-30T10:05:00Z'});
  assert.match(b,/כיוון ב-69 מכל 100 ידיעות על מניה \(2,400 ידיעות\)/); assert.match(b,/ידיעה מ-2026-12-28, הלוח חושב/); assert.equal(B({}).split('אין נתון').length,3,'missing is said to be missing');
  const L=load(['labN'],{NAMEOF:{5113188:'קרן לדוגמה'},NUMSYM:/^\d{5,9}$/,itemOf:k=>k==='5122222'?{he:'קרן במעקב'}:null}).labN;
  assert.equal(L('5113188'),'קרן לדוגמה (5113188)'); assert.equal(L('5122222'),'קרן במעקב (5122222)'); assert.equal(L('5999999'),'5999999'); assert.equal(L('NVDA'),'NVDA');
});

test('30.12 (task 5): the event\'s card says "good for one, bad for another" only when two assets really pull apart',()=>{
  const src=fs.readFileSync(new URL('../page/live.html',import.meta.url),'utf8'), i=src.indexOf('function wiEvScore(e){'), code=src.slice(i,src.indexOf('\n// ',i)>0?Math.min(src.indexOf('\n// ',i),src.indexOf('\nfunction ',i+5)):src.indexOf('\nfunction ',i+5));
  const score=new Function('plByK','wiAssets',code+'\nreturn wiEvScore')(()=>null,()=>[]), say=(...d)=>score({k:'e',impacts:d.map((dir,n)=>({sym:'S'+n,dir}))}).dirTxt;
  assert.match(say('pos','neg'),/טוב לנכס אחד ורע לאחר/); assert.match(say('pos','neg','mixed'),/טוב לנכס אחד ורע לאחר/);
  for(const d of [['mixed'],['mixed','unclear']])assert.match(say(...d),/יש לכאן ולכאן/); assert.match(say('pos','mixed'),/רק לחלק מהנכסים/);
});

test('30.12 command 3: the deposits chart closes: opening + deposits - withdrawals + result = end; what has no date is said apart, and a month with both says both', ()=>{
  const isoDay=t=>new Date(t).toISOString().slice(0,10), at=d=>+new Date(d+'T12:00:00Z'), {depSums}=load(['depSums'],{isoDay});
  const pts=[{t:at('2026-06-30'),val:18700.4,dep:20000},{t:at('2026-12-30'),val:24645.3,dep:24000}], F=[{day:'2026-06-05',ils:20000},{day:'2026-07-10',ils:3000},{day:'2026-09-20',ils:-3000},{day:'2026-12-15',ils:4000}];
  let r=depSums(pts,F); assert.deepEqual([r.open,r.inn,r.out,r.gap,r.gain,r.end],[18700,7000,3000,0,1945,24645]); assert.equal(r.open+r.inn-r.out+r.gap+r.gain,r.end); assert.equal(r.before+r.gain,r.end-24000,'with what came before: the result against all the deposits');
  r=depSums(pts,F.slice(0,3)); assert.equal(r.gap,4000,'money with no dated row is not a profit'); assert.equal(r.gain,1945); assert.equal(r.open+r.inn-r.out+r.gap+r.gain,r.end);
  r=depSums(pts,F,1500); assert.deepEqual([r.unx,r.gain],[1500,445],'a jump with no record is not a profit'); assert.equal(r.open+r.inn-r.out+r.gap+r.unx+r.gain,r.end);
  assert.equal(depSums(pts.slice(1),F),null,'one point: no opening is made up');
  const G={isoDay,ils:v=>'₪'+Math.round(v),nn:x=>x,dmy:d=>d.slice(8)+'.'+d.slice(5,7),DFL:[{day:'2026-09-10',ils:600},{day:'2026-09-20',ils:-3000}]}, {flowsH}=load(['flowsIn','flowsH'],G), D={a:{t:at('2026-08-31')},z:{t:at('2026-09-30')},out:2400};
  assert.equal(flowsH(D,false),'נמשכו ₪3000 (20.09) והופקדו ₪600 (10.09)'); assert.equal(flowsH({...D,out:9000},false),'','days that do not add up to the change are not told as its reason');
});

test('31.12 the plan says what it marked by itself, and where each kind is cancelled: a one-time deposit is not "an action" beside "0 deposits"', ()=>{
  const {syncSay}=load(['syncSay'],{});
  assert.equal(syncSay([0,0,1],1),'סימנתי בתוכנית הפקדה חד-פעמית אחת שכבר רשומה בתיק שלך. לא שייך לתוכנית? לוחצים "הסר" ב"הפקדות חד-פעמיות".');
  assert.equal(syncSay([1,0,0],1),'סימנתי בתוכנית קנייה אחת שכבר רשומה בתיק שלך. לא שייך לתוכנית? לוחצים "ביטול" בחודש שלמטה.');
  assert.equal(syncSay([2,1,3],6),'סימנתי בתוכנית 2 קניות והפקדה חודשית אחת ו-3 הפקדות חד-פעמיות שכבר רשומות בתיק שלך. לא שייך לתוכנית? לוחצים "ביטול" בחודש שלמטה או "הסר" ב"הפקדות חד-פעמיות".');
  assert.match(syncSay([0,0,0],1),/^סימנתי בתוכנית פעולה אחת שכבר רשומה/,'a deposit written by hand that met its row in the file: nothing was added');
});
