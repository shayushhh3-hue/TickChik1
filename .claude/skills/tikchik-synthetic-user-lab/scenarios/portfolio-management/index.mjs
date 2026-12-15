// Keeping a portfolio: what was saved is what comes back, a holding can be added, changed and removed, a save from an old
// copy is refused instead of written over a newer one, and the history keeps what was written into it.
import {CFG} from '../../personas/persona-generator.mjs';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export default {
  id:'portfolio-management', title:'ניהול תיק',
  async user(ctx,u){
    const c=(id,ok,o)=>ctx.check('portfolio-management',id,ok,{persona:u.persona,component:'/api/db/doc',severity:'High',...o}), cl=u.client, path=u.paths.portfolio, orig=u.docs.portfolio;
    let G=await cl.doc(path,'pm-read');
    c('saved-comes-back',G.status===200&&same(G.json.data,orig),{severity:'Critical',title:'התיק שנשמר הוא התיק שחוזר (כמויות, עלויות, מזומן, שמות)',expected:`${orig.positions.length} החזקות כפי שנשמרו`,actual:G.status===200?(same(G.json.data,orig)?'זהה':'שונה'):G.status});
    for(const k of ['settings','history','plan']){const D=await cl.doc(u.paths[k],'pm-read'); c('saved-comes-back-'+k,D.status===200&&same(D.json.data,u.docs[k]),{title:`המסמך ${k} חוזר כפי שנשמר`,expected:'זהה',actual:D.status===200?(same(D.json.data,u.docs[k])?'זהה':'שונה'):D.status})}
    // add a holding nobody in this portfolio has
    const U=CFG.universe.find(x=>!orig.positions.some(p=>p.sym===x[0])), add=U&&{sym:U[0],name:U[1],qty:3,ccy:U[3],acct:'exc',group:U[2],costIls:Math.round(3*U[4]*(U[3]==='USD'?CFG.usdIls:1))};
    let base=G.json.updatedAt;
    if(add){
      let S=await cl.save(path,{...orig,positions:[...orig.positions,add]},base,'pm-add'); c('add-holding',S.status===200,{title:'הוספת נכס',expected:200,actual:S.status}); const stale=base; base=S.json&&S.json.updatedAt;
      G=await cl.doc(path,'pm-read'); c('add-holding-kept',same(G.json.data.positions[G.json.data.positions.length-1],add),{title:'הנכס שנוסף נשמר',expected:add.sym,actual:(G.json.data.positions.slice(-1)[0]||{}).sym});
      // change the quantity and what was paid
      const ch={...add,qty:7.5,costIls:add.costIls*2+1}; S=await cl.save(path,{...orig,positions:[...orig.positions,ch]},base,'pm-change'); base=S.json&&S.json.updatedAt;
      G=await cl.doc(path,'pm-read'); const got=G.json.data.positions.slice(-1)[0]||{}; c('change-quantity-and-cost',S.status===200&&got.qty===7.5&&got.costIls===ch.costIls,{title:'שינוי כמות ומחיר רכישה',expected:`qty 7.5, cost ${ch.costIls}`,actual:`qty ${got.qty}, cost ${got.costIls}`});
      // another device still holds the first copy: its save must not write over the newer one
      const old=await cl.save(path,{...orig,positions:[]},stale,'pm-stale'); G=await cl.doc(path,'pm-read');
      c('old-copy-refused',old.status===409&&G.json.data.positions.length===orig.positions.length+1,{severity:'Critical',title:'שמירה מעותק ישן נדחית (409) ולא דורסת את החדש',expected:'409, התיק לא השתנה',actual:`${old.status}, ${G.json.data.positions.length} החזקות`,fix:'server/index.js: PUT /api/db/doc עם base'});
      // remove it again: the portfolio is what it was
      S=await cl.save(path,orig,base,'pm-remove'); base=S.json&&S.json.updatedAt; G=await cl.doc(path,'pm-read'); c('remove-holding',S.status===200&&same(G.json.data,orig),{title:'הסרת נכס מחזירה את התיק למה שהיה',expected:'זהה למקור',actual:same(G.json.data,orig)?'זהה':'שונה'});
    }
    // cash in another currency, then back
    {const S=await cl.save(path,{...orig,cash:[...orig.cash,{acct:'blink',amount:12.34,ccy:'USD'}]},base,'pm-cash'); G=await cl.doc(path,'pm-read'); const last=G.json.data.cash.slice(-1)[0]||{};
      c('cash-in-dollars',S.status===200&&last.amount===12.34&&last.ccy==='USD',{title:'מזומן בדולר נשמר במטבע שלו',expected:'12.34 USD',actual:`${last.amount} ${last.ccy}`}); await cl.save(path,orig,null,'pm-restore')}
    // the history: a purchase written by hand stays, the deposits before it too
    {const H=u.docs.history, tr={date:CFG.baseDate,sym:'VOO',qty:1,px:621,is_synthetic:true}, next={...H,accounts:H.accounts.map((a,i)=>i?a:{...a,manual:[tr]})};
      const S=await cl.save(u.paths.history,next,null,'pm-history'); G=await cl.doc(u.paths.history,'pm-read'); const A=G.json.data.accounts[0];
      c('history-keeps-entries',S.status===200&&same(A.manual,[tr])&&same(A.deposits,H.accounts[0].deposits),{title:'היסטוריית הפעולות: רישום ידני נשמר, וההפקדות שלפניו נשארות',expected:`${H.accounts[0].deposits.length} הפקדות + רישום אחד`,actual:`${(A.deposits||[]).length} הפקדות + ${(A.manual||[]).length} רישומים`});
      await cl.save(u.paths.history,H,null,'pm-restore')}
    G=await cl.doc(path,'pm-read'); c('left-as-found',same(G.json.data,orig),{severity:'Critical',title:'עקביות: בסוף התרחיש התיק זהה למה שנשמר בהתחלה',expected:'זהה',actual:same(G.json.data,orig)?'זהה':'שונה'});
  },
};
