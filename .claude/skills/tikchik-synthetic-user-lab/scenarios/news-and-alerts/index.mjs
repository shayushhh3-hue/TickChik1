// The news a user is served and the alert rules they keep. The lab seeds six invented company headlines and two world
// headlines (engines/lab-server.mjs, seedMarket); each user must get exactly the headlines of what they hold, once each.
// The gathering of news from outside and the sending of alerts are scheduled jobs, which the lab keeps off (safety).
export default {
  id:'news-and-alerts', title:'חדשות אישיות והתראות',
  async user(ctx,u){
    const c=(id,ok,o)=>ctx.check('news-and-alerts',id,ok,{persona:u.persona,component:'server/store.js: partnerView()',severity:'High',...o}), cl=u.client;
    const mine=new Set(u.docs.portfolio.positions.map(p=>p.sym)), want=ctx.lab.market.newsSyms.filter(s=>mine.has(s));
    const N=await cl.doc('research/news','news'), items=(N.json&&N.json.data&&N.json.data.items)||[];
    c('news-served',N.status===200,{title:'מסך החדשות מקבל תשובה',expected:200,actual:N.status});
    c('news-only-own-holdings',items.every(it=>it.syms.length&&it.syms.every(s=>mine.has(s))),{severity:'Critical',title:'חדשות אישיות: רק על ניירות שבתיק של המשתמש',expected:'כל ידיעה על נייר מהתיק',actual:items.filter(it=>!it.syms.every(s=>mine.has(s))).map(it=>it.syms.join('+')).join(', ')||'תקין'});
    c('news-count',items.length===want.length,{title:'מספר הכתבות: ידיעה אחת לכל נייר שבתיק ושיש עליו ידיעה',expected:`${want.length} (${want.join(',')||'אין'})`,actual:`${items.length} (${items.map(i=>i.syms[0]).join(',')})`});
    c('news-no-duplicates',new Set(items.map(i=>i.link)).size===items.length&&new Set(items.map(i=>i.title)).size===items.length,{title:'אין כתבה כפולה',expected:'כל קישור פעם אחת',actual:`${items.length} כתבות, ${new Set(items.map(i=>i.link)).size} קישורים`});
    c('news-fresh',items.every(i=>Date.now()-Date.parse(i.at)<48*3600e3)&&(!N.json.data||Date.now()-Date.parse(N.json.data.updatedAt)<3600e3),{severity:'Medium',title:'עדכניות: לכל ידיעה שעה, והמסמך מעודכן',expected:'ידיעות מהיומיים האחרונים',actual:items.map(i=>i.at.slice(0,16)).join(', ')||'אין ידיעות'});
    const X=await cl.doc('research/newsx','news'), by=(X.json&&X.json.data&&X.json.data.by)||{}, gen=(X.json&&X.json.data&&X.json.data.gen)||[];
    c('readings-only-own-and-general',Object.keys(by).length===want.length+gen.length,{severity:'Critical',title:'הקריאות של הכתבות: רק של הכתבות של המשתמש ושל החדשות הכלליות',expected:want.length+gen.length,actual:Object.keys(by).length});
    c('general-news-for-everyone',gen.length===2,{severity:'Medium',title:'החדשות הכלליות (מאקרו) מגיעות לכל משתמש',expected:2,actual:gen.length});
    // an alert rule of the user's own: kept, and kept apart from the rest of the settings
    const sym=[...mine][0]||'VOO', S=await cl.patch(u.paths.settings,{pxAlerts:{[sym]:{above:123.45,below:1.5}},rules:{maxPos:17}},'alert-rule'), G=await cl.doc(u.paths.settings,'alert-rule'), d=(G.json&&G.json.data)||{};
    c('alert-rule-kept',S.status===200&&d.pxAlerts&&d.pxAlerts[sym]&&d.pxAlerts[sym].above===123.45&&d.rules.maxPos===17&&d.rules.stopLoss===u.docs.settings.rules.stopLoss&&d.name===u.docs.settings.name,{component:'/api/db/doc (PATCH)',title:'הגדרות התראה נשמרות, ושאר ההגדרות לא נפגעות',expected:'הכלל החדש + ההגדרות הקודמות',actual:JSON.stringify({px:d.pxAlerts&&d.pxAlerts[sym],rules:d.rules}).slice(0,160)});
    await cl.save(u.paths.settings,u.docs.settings,null,'restore');
    // no device is registered and no mail is set up: a test push reaches nobody
    const before=ctx.lab.blocked.length, T=await cl.post('/api/push/test',{},{action:'push-test'});
    c('no-alert-leaves-the-lab',T.status===200&&T.json.sent===0&&ctx.lab.blocked.length===before,{component:'server/push.js',title:'אין שליחת התראה אמיתית: למשתמש סינתטי אין מכשיר רשום',expected:'sent: 0',actual:T.text.slice(0,60)});
  },
  async global(ctx){
    const n=(id,title,why,status='not_run')=>ctx.check('news-and-alerts',id,false,{status,severity:'Informational',component:'server/jobs.js',title,actual:why});
    n('news-gathering','איסוף חדשות ממקורות חיצוניים ומניעת כפילויות באיסוף','משימה מתוזמנת שפונה החוצה; כבויה במעבדה. נבדק ב-tests/newspick.test.js ו-tests/unit.test.js');
    n('alert-sending','שליחת התראות (מייל/Push) וסיווג חומרה בזמן אמת','משימה מתוזמנת ששולחת הודעות; כבויה במעבדה. הכללים עצמם נבדקים ב-tests/unit.test.js');
    n('alert-screen','מסך ההתראות (רשימה, חומרה, כפילויות)','נבדק בדפדפן בתרחיש חוויית המשתמש: המסך נפתח בלי שגיאות');
  },
};
