// The strange portfolios and the strange moments: an empty portfolio, a holding of zero, a security without a price, a
// holding whose cost is unknown, a billion units, a name full of markup, forty holdings at once, two saves at the same
// instant, a document that is not a portfolio at all. Each user is checked for the edge cases their persona carries.
import {pageFns, oracle, close} from '../financial-calculations/index.mjs';
const r2=v=>Math.round(v*100)/100;

export default {
  id:'edge-cases', title:'מקרי קצה',
  async user(ctx,u){
    const p=u.persona, E=new Set(p.edgeCases), c=(id,ok,o)=>ctx.check('edge-cases',id,ok,{persona:p,component:'page/live.html: model()',severity:'High',...o}), cl=u.client;
    const pg=await pageFns(); if(!pg.ok)return;
    const R=await cl.docs([u.paths.portfolio,'quotes/latest'],'edge-read'), P=R.json.docs[u.paths.portfolio].b.data, Q=R.json.docs['quotes/latest'].b.data, o=oracle(P,Q); let m=null; try{m=pg.model(P,Q,'all')}catch(e){}
    if(E.has('empty_portfolio')){c('empty-portfolio',!!m&&m.total===0&&m.pos.length===0&&[m.cost,m.pnl,m.dayIls].every(v=>v==null||Number.isFinite(v)),{title:'תיק ריק: שווי 0, בלי NaN ובלי קריסה',expected:'total 0',actual:m?JSON.stringify({total:m.total,pnl:m.pnl}):'קריסה'})}
    if(E.has('cash_only')){c('cash-only',!!m&&close(m.total,o.cash)&&m.pos.length===0,{title:'תיק של מזומן בלבד: השווי הוא המזומן',expected:r2(o.cash),actual:m?r2(m.total):'קריסה'})}
    if(E.has('zero_qty')){const z=m&&m.pos.find(x=>x.qty===0); c('zero-quantity',!!m&&close(m.total,o.total)&&(!z||(z.val===0&&(z.w===0||z.w==null))),{title:'החזקה בכמות 0: שווה 0, לא שוברת משקלים',expected:r2(o.total),actual:m?r2(m.total):'קריסה'})}
    if(E.has('missing_price')){c('missing-price',!!m&&close(m.total,o.total)&&Number.isFinite(m.total),{title:'נייר בלי מחיר: לא נספר בשווי, והשאר מחושב נכון',expected:r2(o.total),actual:m?r2(m.total):'קריסה',fix:'נייר בלי מחיר צריך להיאמר, לא להיספר כ-0 בשקט ולא להפיל את הסכום'});
      c('missing-price-not-invented',!Object.keys(Q.prices).includes('ZZLAB'),{component:'server',title:'השרת לא ממציא מחיר לנייר שאין לו מקור',expected:'אין מחיר ל-ZZLAB',actual:Q.prices.ZZLAB==null?'אין':String(Q.prices.ZZLAB)})}
    if(E.has('null_cost')){c('unknown-cost',!!m&&m.missingCost>=1&&Number.isFinite(m.pnl||0)&&close(m.pnl||0,o.pnl),{title:'החזקה בלי עלות ידועה: נספרת כחסרה, והרווח מחושב רק על מה שידוע',expected:`pnl ${r2(o.pnl)}, missingCost ≥ 1`,actual:m?`pnl ${r2(m.pnl||0)}, missingCost ${m.missingCost}`:'קריסה'})}
    if(E.has('huge_qty')){c('huge-quantity',!!m&&close(m.total,o.total)&&Number.isSafeInteger(Math.round(m.total)),{title:'מיליארד יחידות: השווי מדויק ולא גולש',expected:r2(o.total),actual:m?r2(m.total):'קריסה'})}
    if(E.has('fractional_qty')){c('fractional-quantity',!!m&&close(m.total,o.total),{title:'כמויות שבריות (4 ספרות): השווי מדויק',expected:r2(o.total),actual:m?r2(m.total):'קריסה'})}
    if(E.has('many_positions')){c('many-holdings',!!m&&m.pos.length===P.positions.length&&close(m.total,o.total),{title:`${P.positions.length} החזקות בתיק אחד: כולן נספרות`,expected:P.positions.length,actual:m?m.pos.length:'קריסה'})}
    if(E.has('unicode_name')){const G=await cl.doc(u.paths.portfolio,'edge-name'); c('odd-name-kept-as-is',G.json.data.positions[0].name===p.positions[0].name&&/application\/json/.test(G.ctype),{component:'/api/db/doc',title:'שם עם מירכאות, תגיות, אימוג׳י וסימן כיוון נשמר וחוזר כמות שהוא',expected:p.positions[0].name,actual:G.json.data.positions[0].name})}
    if(E.has('single_position')&&o.total>0){c('single-holding-is-everything',!!m&&Math.abs(m.pos[0].w+o.cash/o.total*100-100)<0.01,{title:'החזקה אחת: המשקל שלה והמזומן הם 100%',expected:'100%',actual:m?r2(m.pos[0].w+o.cash/o.total*100)+'%':'קריסה'})}
    // ---- for everyone: the moments ----
    // two saves at the same instant from one copy: one wins, the other is told
    {const G=await cl.doc(u.paths.portfolio,'edge-race'), base=G.json.updatedAt, [a,b]=await Promise.all([cl.save(u.paths.portfolio,P,base,'edge-race'),cl.save(u.paths.portfolio,P,base,'edge-race')]), st=[a.status,b.status].sort().join(',');
      c('two-saves-at-once',st==='200,409',{component:'/api/db/doc',severity:'High',title:'שתי שמירות באותו רגע מאותו עותק: אחת נשמרת, השנייה מקבלת 409',expected:'200,409',actual:st})}
    // after being refused, the user reads again and saves: nothing is stuck
    {const G=await cl.doc(u.paths.portfolio,'edge-recover'), S=await cl.save(u.paths.portfolio,P,G.json.updatedAt,'edge-recover'); c('recovers-after-refusal',S.status===200,{component:'/api/db/doc',title:'שחזור אחרי שגיאה: אחרי 409 קוראים שוב ושומרים',expected:200,actual:S.status})}
    // a document that is not a portfolio: the page's arithmetic must not crash on what the server will happily keep
    {let r=null, err=''; try{r=pg.model({cash:[{acct:'exc',amount:100,ccy:'ILS'}]},Q,'all')}catch(e){err=e.message}
      c('portfolio-without-a-holdings-list',!!r&&r.total===100,{severity:'Low',title:'מסמך תיק בלי רשימת החזקות (רק מזומן) לא מפיל את model()',expected:'שווי 100',actual:r?String(r.total):'קריסה: '+err.slice(0,80),fix:'model() קוראת P.positions בלי ברירת מחדל, בעוד שאר הפונקציות כותבות P.positions||[]. לבדוק אם הדף מנרמל את המסמך לפני; אם לא, להוסיף ||[]'})}
    {let r=null, err=''; try{r=pg.model({positions:[],cash:[{acct:'exc',amount:'100',ccy:'ILS'},{acct:'exc',amount:'50',ccy:'ILS'}]},Q,'all')}catch(e){err=e.message}
      c('amounts-kept-as-text',!!r&&r.total===150,{severity:'Low',title:'סכומי מזומן שנשמרו כטקסט ("100") מסתכמים כמספרים',expected:150,actual:r?JSON.stringify(r.total):'קריסה: '+err.slice(0,80),fix:'model() מחברת את סכומי המזומן בלי להמיר למספר; סכום שנשמר כטקסט משרשר ספרות. לבדוק שכל קליטה (קובץ, AI, הקלדה) שומרת מספר, או להמיר ב-model()'})}
    // a negative quantity: the house has no short positions, so what does the page make of one?
    if(P.positions.length){const neg={...P,positions:P.positions.map((x,i)=>i?x:{...x,qty:-Math.abs(x.qty||1)})}; let r=null; try{r=pg.model(neg,Q,'all')}catch(e){}
      const counted=!!r&&r.total<o.total-0.01&&Q.prices[P.positions[0].sym]!=null&&P.positions[0].qty>0;
      c('negative-quantity',!counted,{severity:'Low',title:'כמות שלילית מורידה את שווי התיק בלי שנאמר דבר',expected:'כמות שלילית נדחית, מתעלמים ממנה, או שנאמר שהיא חריגה',actual:counted?`השווי ירד מ-${r2(o.total)} ל-${r2(r.total)}`:'לא נספרה',fix:'להחליט מה הדף עושה עם כמות שלילית (אין באתר מכירה בחסר): לסנן בקליטה או להציג אזהרה'})}
  },
};
