// The page's own money functions (taken out of page/live.html by tests/page-src.js, exactly what runs in the browser)
// against an oracle written here from the house rules: a holding is its quantity at its latest price, a dollar holding
// at the dollar's rate of now, and the portfolio is every holding plus the cash of every account.
import {repo} from '../../engines/lab-server.mjs';

// the same list tests/page-math.test.js loads for model(), and the stress calculator
const NAMES=['GROUPS','NAMEOF','isFundLike','effGroup','allDep','ilDay','usdRate','depNet','stmtDay','markDay','coveredBy','planOpen','planDepExtra','depTotal','feesOf',
  'planAdj','resetAdj','mAllNow','model','planDeposit','project','ymAdd','entered','resultOf','realizedOf','CR_DAY','crisisInfo','historyWithTx',
  'numOr','ymNow','upMonths','fxOfMonth','savedBefore','upCovers','planCovered','planExtraList','depUp','monthSeries','acctOpens','pots','potOutQ','potOutSnap','potFlowRec','potFlowList','potFlowTotal','monRows','seriesMap','depBumps','dailyBumped','dateBack','knownDay','ccyOfPos','rateOf','CCYHE','CCYSYM','fmtPx','pxLag','pxLagInfo','dayOfIso','HDAY',
  'US_IDX','EUR_IDX','USD_IDX','expCcy','fxAvg','costBasis','fxDay','realizedIls','divNetIls','decompOf','dollarCost','monthFlow','planActual','DIV_WH','divHistory','stressRun'];
let PAGE=null;
export async function pageFns(){
  if(PAGE)return PAGE;
  try{const {load}=await import(repo('tests/page-src.js'));
    const G={P:null,Q:null,HS:null,DY:null,DRAFT:null,PLD:{deposits:[],purchases:[],idx:{deposits:[],purchases:[]}},S:null,NAMEOF:{},FUNDOF:{},acctIds:()=>['exc','blink'],acctCcy:a=>a==='blink'?'USD':'ILS'};
    const F=load(NAMES,G,['allBuy']);
    // one portfolio at a time: the page's functions read the globals
    const model=(P,Q,acct='all')=>{G.P=P; G.Q=Q; G.HS=null; G.S=null; return F.model(P,Q,acct)};
    PAGE={ok:true,F,G,model,stress:(P,Q,sc,acct='all')=>{const m=model(P,Q,acct); return F.stressRun(m,P,Q,sc)}};
  }catch(e){PAGE={ok:false,why:String(e&&e.message||e)}}
  return PAGE;
}
// the oracle. Q.prices is what this user was served; a holding without a price is left out of the value and named
export function oracle(P,Q,acct='all'){
  const fx=+Q.usdIls, px=Q.prices||{}, rate=c=>c==='USD'?fx:1, inA=x=>acct==='all'||x.acct===acct;
  const pos=(P.positions||[]).filter(inA).map(p=>({...p,priced:px[p.sym]!=null,val:px[p.sym]!=null?(+p.qty||0)*px[p.sym]*rate(p.ccy):0}));
  const cash=(P.cash||[]).filter(inA).reduce((t,c)=>t+(+c.amount||0)*rate(c.ccy),0), hold=pos.reduce((t,p)=>t+p.val,0), total=hold+cash;
  const withCost=pos.filter(p=>p.priced&&p.costIls!=null), cost=withCost.reduce((t,p)=>t+(+p.costIls||0),0), pnl=withCost.reduce((t,p)=>t+p.val,0)-cost;
  const groups={}; for(const p of pos)groups[p.group]=(groups[p.group]||0)+p.val;
  return {pos,cash,hold,total,cost,pnl,groups,missing:pos.filter(p=>!p.priced).map(p=>p.sym),usdCash:(P.cash||[]).filter(inA).filter(c=>c.ccy==='USD').reduce((t,c)=>t+(+c.amount||0)*fx,0)};
}
export const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(0.01,Math.abs(b)*1e-9);
const r2=v=>Math.round(v*100)/100;

export default {
  id:'financial-calculations', title:'חישובים פיננסיים', component:'model() בדף',
  async user(ctx,u){
    const c=(id,ok,o)=>ctx.check('financial-calculations',id,ok,{persona:u.persona,component:'page/live.html: model()',...o});
    const pg=await pageFns();
    if(!pg.ok){ctx.check('financial-calculations','page-functions-load',false,{severity:'High',status:'blocked',component:'tests/page-src.js',title:'פונקציות החישוב של הדף לא נטענו',expected:'model() וחבריה נטענות מתוך page/live.html',actual:pg.why,fix:'לעדכן את רשימת השמות ב-scenarios/financial-calculations/index.mjs לפי tests/page-math.test.js'}); return}
    // what this user is served, not what the lab wrote: the server's answer is the input (frontend against backend)
    const R=await u.client.docs([u.paths.portfolio,'quotes/latest'],'calc-read'), P=R.json&&R.json.docs[u.paths.portfolio].b.data, Q=R.json&&R.json.docs['quotes/latest'].b.data;
    if(!c('served-portfolio-and-prices',!!P&&!!Q,{severity:'High',title:'התיק והמחירים מוגשים למשתמש',expected:'שני המסמכים חוזרים',actual:`status ${R.status}`}))return;
    let m; try{m=pg.model(P,Q,'all')}catch(e){c('model-runs',false,{severity:'Critical',title:'model() נכשלת על התיק',expected:'תוצאה',actual:String(e&&e.message||e),evidence:{positions:P.positions.length}}); return}
    const o=oracle(P,Q), ev={total:r2(o.total),page:r2(m.total)};
    c('total-value',close(m.total,o.total),{severity:'Critical',title:'שווי התיק = כל ההחזקות במחיר האחרון + המזומן',expected:r2(o.total),actual:r2(m.total),evidence:ev,fix:'לבדוק את model(): שווי, שער הדולר של עכשיו, מזומן'});
    c('cash',close(m.cash,o.cash),{severity:'Critical',title:'המזומן: כל החשבונות, דולר בשער של עכשיו',expected:r2(o.cash),actual:r2(m.cash)});
    c('no-nan',[m.total,m.cash,m.cost,m.pnl].every(v=>v==null||Number.isFinite(v))&&m.pos.every(p=>Number.isFinite(p.val)&&(p.w==null||Number.isFinite(p.w))),{severity:'High',title:'אין NaN או אינסוף במספרים',expected:'מספרים סופיים',actual:JSON.stringify({total:m.total,cash:m.cash,cost:m.cost,pnl:m.pnl})});
    // the page keeps one row per security (a security held in two accounts is one row)
    const want={}; for(const p of o.pos)if(p.priced)want[p.sym]=(want[p.sym]||0)+p.val;
    const bad=[...m.pos.filter(p=>!close(p.val,want[p.sym]??NaN)),...Object.keys(want).filter(s=>!m.pos.some(p=>p.sym===s)).map(s=>({sym:s,val:0}))];
    c('position-values',!bad.length,{severity:'Critical',title:'שווי כל החזקה = כמות × מחיר × שער',expected:'התאמה בכל החזקה',actual:bad.slice(0,3).map(p=>`${p.sym}: ${r2(p.val)} (צפוי ${r2(want[p.sym]??0)})`).join(', ')||'תואם'});
    if(o.total>0){const ws=m.pos.reduce((t,p)=>t+(p.w||0),0)+o.cash/o.total*100;
      c('weights-sum',Math.abs(ws-100)<0.01,{severity:'High',title:'המשקלים (כולל מזומן) מסתכמים ל-100%',expected:100,actual:r2(ws)});
      const gs=Object.values(m.groups||{}).reduce((t,g)=>t+(g.w||0),0); c('group-weights-sum',Math.abs(gs-100)<0.01,{severity:'High',title:'משקלי הקבוצות מסתכמים ל-100%',expected:100,actual:r2(gs)})}
    c('cost',close(m.cost||0,o.cost),{severity:'High',title:'העלות: סכום העלויות של ההחזקות שיש להן עלות ומחיר',expected:r2(o.cost),actual:r2(m.cost||0)});
    c('profit',close(m.pnl||0,o.pnl),{severity:'Critical',title:'רווח/הפסד מול עלות',expected:r2(o.pnl),actual:r2(m.pnl||0),fix:'לבדוק אילו החזקות נכנסות לרווח: רק מי שיש לה גם עלות וגם מחיר'});
    // an account's own view: the two accounts add up to the whole
    try{const parts=u.persona.accounts.map(a=>pg.model(P,Q,a).total).reduce((a,b)=>a+b,0); c('accounts-add-up',close(parts,pg.model(P,Q,'all').total),{severity:'High',title:'סכום החשבונות = כל התיק',expected:r2(o.total),actual:r2(parts)})}catch(e){c('accounts-add-up',false,{severity:'High',title:'סכום החשבונות = כל התיק',expected:'חישוב',actual:String(e.message)})}
    // dollars: the same holding at another rate moves by exactly the rate
    {const Q2={...Q,usdIls:Q.usdIls*1.1}, o2=oracle(P,Q2); let m2=null; try{m2=pg.model(P,Q2,'all')}catch(e){} c('dollar-rate',!!m2&&close(m2.total,o2.total),{severity:'Critical',title:'המרת מטבע: שינוי שער הדולר משנה רק את מה שבדולרים',expected:r2(o2.total),actual:m2?r2(m2.total):'שגיאה'})}
    ctx.fingerprints[u.persona.id]={total:r2(m.total),cash:r2(m.cash),cost:r2(m.cost||0),pnl:r2(m.pnl||0),positions:P.positions.length};
  },
};
