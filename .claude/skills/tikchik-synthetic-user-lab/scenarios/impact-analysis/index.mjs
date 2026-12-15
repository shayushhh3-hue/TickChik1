// TikChik Impact: an event, the economy, the sectors, the assets, and which of the user's own holdings it reaches.
// The lab seeds one company event for each of six tickers and two macro events, and runs the site's own impact engine
// on them (rules only: AI is off). Each user must see the company events of what they hold, and nobody else's.
import {sleep} from '../../engines/client.mjs';
const CO={NVDA:'ev:nvda-lab-report',AAPL:'ev:apple-lab-fine',XOM:'ev:xom-lab-output',JPM:'ev:jpm-lab-head',KO:'ev:ko-lab-recall',RKLB:'ev:rklb-lab-slip'};

export default {
  id:'impact-analysis', title:'TikChik Impact', concurrency:16,
  async global(ctx){ctx.check('impact-analysis','engine-ran',ctx.lab.impact.ran,{severity:'High',component:'server/impact.js: impactTask()',title:'מנוע ההשפעה רץ על האירועים של המעבדה',expected:'רץ',actual:ctx.lab.impact.ran?'רץ':ctx.lab.impact.why});
    ctx.check('impact-analysis','ai-relations',false,{status:'not_run',severity:'Informational',component:'server/impactrel.js',title:'קשרים עקיפים שנקבעים בעזרת AI (ספק, לקוח, מתחרה)',actual:'ה-AI כבוי במעבדה (בטיחות, עלות); המנוע רץ לפי כללים בלבד. נבדק ב-tests/impact.test.js'})},
  async user(ctx,u){
    const c=(id,ok,o)=>ctx.check('impact-analysis',id,ok,{persona:u.persona,component:'server/impact.js: impactForUser()',severity:'High',...o}), cl=u.client;
    const mine=new Set(u.docs.portfolio.positions.map(p=>p.sym));
    const wait=1600-(Date.now()-(u.lastImpact||0)); if(wait>0)await sleep(wait);
    const I=await cl.get('/api/impact',{action:'impact'}); u.lastImpact=Date.now();
    if(!c('view-served',I.status===200&&!!I.json&&Array.isArray(I.json.events),{severity:'Critical',title:'מפת ההשפעה מוגשת',expected:200,actual:I.status+' '+I.text.slice(0,100)}))return;
    const J=I.json, ev=new Set(J.events.map(e=>e.k));
    c('assets-are-own',J.assets.every(a=>mine.has(a.sym)),{severity:'Critical',title:'הנכסים במפה הם רק ההחזקות של המשתמש',expected:'רק ניירות מהתיק',actual:J.assets.filter(a=>!mine.has(a.sym)).map(a=>a.sym).join(',')||'תקין'});
    const held=Object.keys(CO).filter(s=>mine.has(s)&&u.docs.portfolio.positions.find(p=>p.sym===s).qty>0), lost=held.filter(s=>!ev.has(CO[s]));
    c('own-events-found',!lost.length,{title:'זיהוי החזקות רלוונטיות: אירוע על חברה שבתיק מופיע אצל מי שמחזיק בה',expected:held.join(',')||'אין החזקה עם אירוע',actual:lost.length?'חסר: '+lost.join(','):'כולם הופיעו'});
    const foreign=Object.keys(CO).filter(s=>!mine.has(s)&&ev.has(CO[s]));
    c('no-foreign-company-events',!foreign.length,{severity:'Critical',title:'קשרים שגויים: אירוע על חברה שאינה בתיק לא מוצג כנוגע לתיק',expected:'אין',actual:foreign.join(',')||'אין'});
    const touches=J.events.flatMap(e=>e.touches||[]);
    c('touches-are-own',touches.every(s=>mine.has(s)),{severity:'Critical',title:'כל אירוע מצביע רק על נכסים של המשתמש',expected:'רק ניירות מהתיק',actual:[...new Set(touches.filter(s=>!mine.has(s)))].join(',')||'תקין'});
    c('events-have-a-chain',J.events.every(e=>e.he&&e.what&&e.cat&&e.level),{severity:'Medium',title:'הצגת ההשפעה: לכל אירוע כותרת, מה קרה, קטגוריה ורמה',expected:'שדות מלאים',actual:J.events.filter(e=>!(e.he&&e.what&&e.cat&&e.level)).map(e=>e.k).join(',')||'תקין'});
    c('events-unique',ev.size===J.events.length,{severity:'Medium',title:'אין אירוע כפול במפה',expected:J.events.length,actual:ev.size});
    c('no-live-claim-on-fixed-prices',J.assets.every(a=>!a.fresh||a.fresh.state!=='live'),{severity:'Medium',title:'מחיר שאינו חי לא מוצג כ"חי"',expected:'סגירה / מעוכב',actual:[...new Set(J.assets.map(a=>a.fresh&&a.fresh.state))].join(',')});
    // the brake on the heavy view, as the server documents it
    const again=await cl.get('/api/impact',{action:'impact-again'}); c('view-has-a-brake',again.status===429,{severity:'Low',component:'/api/impact',title:'בקשה שנייה מיידית למפה נבלמת (429)',expected:429,actual:again.status});
    // an asset's history: one's own yes, somebody else's no
    const other=Object.keys(CO).find(s=>!mine.has(s)); if(other){const H=await cl.get('/api/impact/history',{query:{sym:other},action:'impact-history'}); c('history-of-unheld-refused',H.status===403,{severity:'Critical',component:'/api/impact/history',title:'היסטוריית השפעה של נייר שאינו בתיק נדחית',expected:403,actual:H.status})}
    if(held[0]){const H=await cl.get('/api/impact/history',{query:{sym:held[0]},action:'impact-history'}); c('history-of-held-served',H.status===200&&H.json.sym===held[0],{component:'/api/impact/history',title:'היסטוריית השפעה של נייר מהתיק מוגשת',expected:200,actual:H.status})}
    const bad=await cl.get('/api/impact/history',{query:{sym:'<script>'},action:'impact-history'}); c('history-odd-symbol-refused',bad.status===400,{severity:'Medium',component:'/api/impact/history',title:'סימול לא תקין נדחה',expected:400,actual:bad.status});
    // the world's view: the macro events for everyone, and still nobody else's companies
    await sleep(1600); const W=await cl.get('/api/impact',{query:{scope:'world'},action:'impact-world'}); u.lastImpact=Date.now();
    if(c('world-served',W.status===200&&Array.isArray(W.json.events),{title:'מדד החדשות העולמי מוגש',expected:200,actual:W.status})){const wk=W.json.events.map(e=>e.k);
      c('world-has-macro',['ev:fed-lab-hold','ev:opec-lab-cut'].every(k=>wk.includes(k)),{title:'האירועים העולמיים (ריבית, נפט) מופיעים לכל משתמש',expected:'fed, opec',actual:wk.join(',')});
      c('world-unique',new Set(wk).size===wk.length,{severity:'Medium',title:'אין אירוע עולמי כפול',expected:wk.length,actual:new Set(wk).size});
      c('world-sorted-into-categories',W.json.events.every(e=>e.cat&&e.catHe),{severity:'Medium',title:'חלוקה לענפים ולאירועים: לכל אירוע קטגוריה',expected:'קטגוריה לכל אירוע',actual:W.json.events.filter(e=>!e.cat).map(e=>e.k).join(',')||'תקין'});
      const leak=Object.keys(CO).filter(s=>!mine.has(s)&&wk.includes(CO[s]));
      c('world-hides-others-company-events',!leak.length,{severity:'High',title:'גם במבט העולמי: אירוע על חברה שרק אחרים מחזיקים לא מגלה שמישהו מחזיק בה',expected:'אין',actual:leak.join(',')||'אין'})}
  },
};
