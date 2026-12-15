// The risk and scenario calculator: the page's stressRun() against the lab's own arithmetic, on every synthetic
// portfolio: a fall and a rise of everything, a fall of the largest group, of the largest holding, of the dollar.
import {pageFns, oracle, close} from '../financial-calculations/index.mjs';
const r2=v=>Math.round(v*100)/100;

// what a scenario does to a portfolio, written from the calculator's own description: a holding moves by its percent,
// cash keeps its value, except dollars when the scenario is the dollar
export function stressOracle(P,Q,sc){
  const o=oracle(P,Q), f=p=>sc.kind==='all'?sc.pct:sc.kind==='group'?(p.group===sc.group?sc.pct:0):sc.kind==='co'?(sc.syms.includes(p.sym)?sc.pct:0):sc.kind==='usd'?(p.ccy==='USD'?sc.pct:0):0;
  const d=o.pos.reduce((t,p)=>t+p.val*f(p)/100,0)+(sc.kind==='usd'?o.usdCash*sc.pct/100:0);
  return {before:o.total,d,after:o.total+d,pct:o.total?d/o.total*100:0,o};
}

export default {
  id:'risk-analysis', title:'מחשבון סיכונים ותרחישים',
  async user(ctx,u){
    const c=(id,ok,o)=>ctx.check('risk-analysis',id,ok,{persona:u.persona,component:'page/live.html: stressRun()',severity:'High',...o});
    const pg=await pageFns(); if(!pg.ok)return ctx.check('risk-analysis','page-functions-load',false,{status:'blocked',severity:'High',title:'פונקציות הדף לא נטענו',actual:pg.why});
    const R=await u.client.docs([u.paths.portfolio,'quotes/latest'],'risk-read'), P=R.json.docs[u.paths.portfolio].b.data, Q=R.json.docs['quotes/latest'].b.data, o=oracle(P,Q), m=pg.model(P,Q,'all');
    if(!(o.total>0)){let r; try{r=pg.stress(P,Q,{kind:'all',pct:-20})}catch(e){r='threw: '+e.message}
      return c('empty-portfolio-no-scenario',r===null,{title:'תיק ריק: המחשבון לא מציג תרחיש (ולא מחלק באפס)',expected:'null',actual:String(r)})}
    const bySym={}; for(const p of o.pos)bySym[p.sym]=(bySym[p.sym]||0)+p.val;
    const top=Object.entries(bySym).map(([sym,val])=>({sym,val})).sort((a,b)=>b.val-a.val)[0], g=Object.entries(o.groups).sort((a,b)=>b[1]-a[1])[0];
    // exposure and concentration, as the page's model reports them
    if(top&&top.val>0){const pm=m.pos.find(p=>p.sym===top.sym); c('largest-holding-weight',!!pm&&Math.abs(pm.w-top.val/o.total*100)<0.01,{title:'ריכוזיות: משקל ההחזקה הגדולה',expected:r2(top.val/o.total*100)+'%',actual:pm?r2(pm.w)+'%':'חסר'})}
    if(g){const pgw=(m.groups[g[0]]||{}).w; c('largest-group-exposure',pgw!=null&&Math.abs(pgw-g[1]/o.total*100)<0.01,{title:'חשיפה: משקל הקבוצה הגדולה',expected:`${g[0]} ${r2(g[1]/o.total*100)}%`,actual:pgw==null?'חסר':r2(pgw)+'%'})}
    const cases=[['fall-20',{kind:'all',pct:-20}],['rise-10',{kind:'all',pct:10}],['dollar-fall-10',{kind:'usd',pct:-10}],['no-move',{kind:'all',pct:0}],['total-loss',{kind:'all',pct:-100}]];
    if(g)cases.push(['largest-group-fall-30',{kind:'group',group:g[0],pct:-30}]); if(top)cases.push(['largest-holding-fall-50',{kind:'co',syms:[top.sym],pct:-50}]);
    for(const [id,sc] of cases){let r=null, err=''; try{r=pg.stress(P,Q,sc)}catch(e){err=e.message} const x=stressOracle(P,Q,sc);
      c('scenario-'+id,!!r&&close(r.after,x.after)&&close(r.d,x.d)&&close(r.before,x.before),{severity:'Critical',title:'תרחיש: '+({'fall-20':'ירידה של 20% בכל התיק','rise-10':'עלייה של 10%','dollar-fall-10':'ירידה של 10% בדולר','no-move':'בלי שינוי','total-loss':'אובדן מלא של ההחזקות','largest-group-fall-30':'ירידה של 30% בקבוצה הגדולה','largest-holding-fall-50':'ירידה של 50% בהחזקה הגדולה'}[id]),
        expected:`אחרי: ${r2(x.after)} (שינוי ${r2(x.d)})`,actual:r?`אחרי: ${r2(r.after)} (שינוי ${r2(r.d)})`:'שגיאה: '+err,evidence:{sc,before:r2(x.before)}})}
    // the sanity of the results themselves
    const all=pg.stress(P,Q,{kind:'all',pct:-100}); c('total-loss-leaves-cash',!!all&&close(all.after,o.cash),{title:'אחרי אובדן מלא של ההחזקות נשאר בדיוק המזומן',expected:r2(o.cash),actual:all?r2(all.after):'null'});
    const up=pg.stress(P,Q,{kind:'all',pct:10}), dn=pg.stress(P,Q,{kind:'all',pct:-10}); c('rise-and-fall-mirror',!!up&&!!dn&&close(up.d,-dn.d),{severity:'Medium',title:'עלייה וירידה באותו אחוז סימטריות בשקלים',expected:'d(+10) = -d(-10)',actual:up&&dn?`${r2(up.d)} / ${r2(dn.d)}`:'null'});
    if(o.missing.length){const r=pg.stress(P,Q,{kind:'all',pct:-20}); c('missing-price-named',!!r&&o.missing.every(s=>r.missing.includes(s)),{title:'נייר בלי מחיר נקרא בשמו בתרחיש (ולא נעלם בשקט)',expected:o.missing.join(','),actual:r?r.missing.join(','):'null'})}
    // strange inputs: the calculator answers with numbers, not with NaN
    for(const [id,sc] of [['unknown-group',{kind:'group',group:'no-such-group',pct:-30}],['beyond-100',{kind:'all',pct:-250}]]){let r=null, err=''; try{r=pg.stress(P,Q,sc)}catch(e){err=e.message}
      c('odd-input-'+id,!!r&&Number.isFinite(r.after)&&(id!=='unknown-group'||r.d===0),{severity:'Low',title:'קלט חריג למחשבון: '+(id==='unknown-group'?'קבוצה שלא קיימת לא משנה דבר':'אחוז מעבר ל-100 נותן מספר, לא קריסה'),expected:'תשובה מספרית',actual:r?String(r2(r.after)):'שגיאה: '+err})}
  },
};
