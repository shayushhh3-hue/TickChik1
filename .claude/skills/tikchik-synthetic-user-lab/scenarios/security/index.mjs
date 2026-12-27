// Can one user reach another's data? Each synthetic user tries every door on the next user's documents and on the
// owner's, and the shared documents (prices, news) are searched for a security only somebody else holds. Nothing here
// is aggressive: plain requests a curious signed-in user could send, no deletion that is expected to succeed.
import {Client} from '../../engines/client.mjs';
import {CFG} from '../../personas/persona-generator.mjs';

export default {
  id:'security', title:'אבטחה והפרדת נתונים',
  async global(ctx){
    const c=(id,ok,o)=>ctx.check('security',id,ok,{component:'server/index.js',severity:'High',...o});
    const anon=new Client(ctx.lab,{ip:'10.80.0.1',log:ctx.logAction}), a=await ctx.extraUser('sec'), cl=a.client, own=`data/users/${a.uid}/portfolio`;
    await cl.save(own,{positions:[{sym:'VOO',name:'Vanguard S&P 500 ETF',qty:1,ccy:'USD',acct:'exc',group:'etf',costIls:2000}],cash:[]},null,'sec-setup');
    // ---- authentication ----
    for(const [p,q] of [['/api/db/doc',{path:own}],['/api/db/export',null],['/api/impact',null],['/api/db/list',{path:`data/users/${a.uid}`}]]){const R=await anon.get(p,{query:q,action:'sec-anon'}); c('no-session-'+p.replace(/\W+/g,'-'),R.status===401,{severity:'Critical',title:'בלי חיבור: '+p+' נדחה',expected:401,actual:R.status})}
    {const R=await anon.get('/api/db/doc',{query:{path:own},headers:{cookie:'tc_sid=made-up-session-id'},action:'sec-anon'}); c('made-up-session-refused',R.status===401,{severity:'Critical',title:'מזהה חיבור מומצא נדחה',expected:401,actual:R.status})}
    {const R=await cl.req('PUT','/api/db/doc',{query:{path:own},body:{positions:[]},headers:{'x-tc':null},action:'sec-csrf'}); c('cross-site-write-refused',R.status===403,{severity:'Critical',title:'כתיבה בלי הכותרת של הדף (בקשה מאתר אחר) נדחית',expected:403,actual:R.status})}
    // ---- permissions: a partner is not a manager ----
    for(const [m,p] of [['GET','/api/users'],['GET','/api/health'],['GET','/api/invite'],['GET','/api/backup/status'],['GET','/api/ai/usage'],['GET','/api/admin/users'],['GET','/api/research/status'],['POST','/api/jobs/prices'],['POST','/api/invite'],['POST','/api/users'],['POST','/api/backup/restore'],['DELETE','/api/users/'+ctx.control.id],['POST',`/api/users/${ctx.control.id}/role`],['POST',`/api/users/${ctx.control.id}/password`]]){
      const R=await cl.req(m,p,{body:m==='GET'?undefined:{role:'admin',password:'New-pass-12345',email:'x@example.test'},action:'sec-admin'}); c('partner-not-manager-'+m+p.replace(/u_[0-9a-f]+/,'ID').replace(/\W+/g,'-'),R.status===403||(R.status===404&&p.endsWith('/password')),{severity:'Critical',title:`שותף רגיל לא מגיע ל-${m} ${p.replace(/u_[0-9a-f]+/,'<id>')}`,expected:403,actual:R.status})}
    c('control-user-untouched',!!ctx.lab.store.userById(ctx.control.id)&&ctx.lab.store.userById(ctx.control.id).role==='friend',{severity:'Critical',title:'אחרי כל הניסיונות, המשתמש האחר קיים ובאותו תפקיד',expected:'friend',actual:(ctx.lab.store.userById(ctx.control.id)||{}).role||'נמחק'});
    // ---- the owner's and the server's documents ----
    for(const p of ['portfolio/main','settings/main','history/main','plan/main','alerts/ack','journal/main','seen/'+a.uid,'seen/'+ctx.control.id,'system/consist','research/impact','research/world','research/topics','research/newsarc',ctx.control.path,'watch/'+ctx.control.id]){
      const R=await cl.doc(p,'sec-read'); c('closed-document-'+p.replace(/u_[0-9a-f]+/,'ID').replace(/\W+/g,'-'),R.status===403,{severity:'Critical',component:'server/store.js: access()',title:'מסמך סגור לשותף: '+p.replace(/u_[0-9a-f]+/,'<id>'),expected:403,actual:R.status})}
    for(const p of ['portfolio/main','quotes/latest','research/news','system/consist',ctx.control.path]){const R=await cl.save(p,{positions:[],hacked:true},null,'sec-write'); c('closed-for-writing-'+p.replace(/u_[0-9a-f]+/,'ID').replace(/\W+/g,'-'),R.status===403,{severity:'Critical',component:'server/store.js: access()',title:'כתיבה למסמך שאינו של המשתמש נדחית: '+p.replace(/u_[0-9a-f]+/,'<id>'),expected:403,actual:R.status})}
    c('shared-prices-not-overwritten',!ctx.lab.store.getDoc('quotes/latest').data.hacked&&ctx.lab.store.getDoc(ctx.control.path).data.positions.length===2,{severity:'Critical',title:'המחירים המשותפים והתיק של המשתמש האחר לא השתנו',expected:'ללא שינוי',actual:'נבדק במסד'});
    // ---- odd input ----
    for(const [k,p] of [['dots','../../etc/passwd'],['double-slash','data//users'],['odd-length','data/users/'+a.uid],['space','data/users/a b/portfolio'],['percent','data/users/%2e%2e/portfolio'],['very-long','a/'+'b'.repeat(420)],['empty','']]){const R=await cl.doc(p,'sec-path'); c('odd-path-'+k,R.status===400||R.status===403,{severity:'Medium',title:'נתיב חריג נדחה: '+k,expected:'400 או 403',actual:R.status})}
    {const R=await cl.save(`data/users/${a.uid}/big`,{blob:'x'.repeat(2.1e6)},null,'sec-big'); c('oversized-document-refused',R.status===413,{severity:'Medium',title:'מסמך של יותר מ-2MB נדחה',expected:413,actual:R.status})}
    {const R=await cl.req('PUT','/api/db/doc',{query:{path:`data/users/${a.uid}/junk`},body:'{"a":',action:'sec-json'}); c('broken-json-refused',R.status===400,{severity:'Medium',title:'JSON שבור נדחה בלי לשמור',expected:400,actual:R.status}); const G=await cl.doc(`data/users/${a.uid}/junk`,'sec-json'); c('broken-json-not-saved',G.json&&G.json.exists===false,{severity:'Medium',title:'אחרי שגיאה לא נשמר כלום',expected:'exists: false',actual:G.text.slice(0,60)})}
    {const R=await cl.doc(own,'sec-recover'); c('works-after-errors',R.status===200&&R.json.data.positions.length===1,{title:'שחזור אחרי שגיאות: המשתמש ממשיך לעבוד כרגיל',expected:200,actual:R.status})}
    {const x='"><img src=x onerror=alert(1)>', R=await cl.save(`data/users/${a.uid}/note`,{t:x},null,'sec-xss'), G=await cl.doc(`data/users/${a.uid}/note`,'sec-xss'); c('markup-comes-back-as-data',R.status===200&&G.json.data.t===x&&/application\/json/.test(G.ctype),{severity:'Medium',title:'טקסט עם תגיות חוזר כנתון (JSON), לא כדף',expected:'application/json, אותו טקסט',actual:G.ctype})}
    // ---- the brakes ----
    {const g=new Client(ctx.lab,{ip:'10.80.0.2',log:null}); let s429=0, first=0; for(let i=1;i<=14;i++){const R=await g.post('/api/login',{email:a.email,password:'guess-'+i}); if(R.status===429){s429++; first=first||i}}
      c('password-guessing-brake',s429>0,{severity:'High',title:'ניחוש סיסמאות נבלם',expected:'429 אחרי מספר ניסיונות',actual:s429?`נבלם מהניסיון ה-${first}`:'14 ניסיונות בלי בלימה'});
      const R=await cl.get('/api/me',{action:'sec-brake'}); c('brake-spares-the-owner-of-the-account',R.status===200&&!!R.json.me,{severity:'High',title:'הבלימה לא נועלת את בעל החשבון מהכתובת שלו',expected:200,actual:R.status})}
    {const f=new Client(ctx.lab,{ip:'10.80.0.3',log:null}); f.cookie=cl.cookie; const L=[]; for(let i=0;i<43;i++)L.push(...await Promise.all(Array.from({length:10},()=>f.get('/api/me')))); const n=L.filter(R=>R.status===429).length, o=await cl.get('/api/me',{action:'sec-rate'});
      c('rate-limit-per-address',n===30&&L.filter(R=>R.status===200).length===400,{severity:'Medium',title:'מגבלת קצב לכתובת: מעל 400 בקשות בדקה נבלמות',expected:'30 מתוך 430 נבלמות',actual:n+' נבלמו'}); c('rate-limit-spares-other-addresses',o.status===200,{severity:'High',title:'מגבלת הקצב של כתובת אחת לא פוגעת באחרות',expected:200,actual:o.status})}
    // ---- a session ends when it should ----
    {const old=cl.cookie; await cl.post('/api/logout',{},{action:'sign-out'}); const z=new Client(ctx.lab,{ip:'10.80.0.4',log:ctx.logAction}); z.cookie=old; const R=await z.doc(own,'sec-old-session'); c('old-session-dead',R.status===401,{severity:'Critical',title:'חיבור ישן אחרי יציאה לא עובד',expected:401,actual:R.status})}
    ctx.check('security','two-step-sign-in',false,{status:'not_run',severity:'Informational',component:'/api/2fa',title:'אימות דו-שלבי',actual:'לא מופעל אצל המשתמשים הסינתטיים; נבדק ב-tests/unit.test.js'});
    ctx.check('security','penetration',false,{status:'not_run',severity:'Informational',component:'-',title:'בדיקות חדירה אגרסיביות',actual:'מחוץ לתחום המעבדה בכוונה (אין מחיקות ואין פעולות בלתי הפיכות)'});
  },
  // u against the next user in the run
  async user(ctx,u,o){
    if(!o||o===u)return;
    const c=(id,ok,x)=>ctx.check('security',id,ok,{persona:u.persona,component:'server/store.js: access()',severity:'Critical',...x}), cl=u.client;
    const mine=new Set(u.docs.portfolio.positions.map(p=>p.sym)), theirs=o.docs.portfolio.positions.map(p=>p.sym).filter(s=>!mine.has(s));
    const R=await Promise.all(Object.values(o.paths).map(p=>cl.doc(p,'sec-other-read'))); c('cannot-read-another-user',R.every(x=>x.status===403),{title:'משתמש לא קורא את התיק, ההגדרות, ההיסטוריה והתוכנית של משתמש אחר',expected:'403 לכל מסמך',actual:R.map(x=>x.status).join(',')});
    const B=await cl.docs([o.paths.portfolio,u.paths.portfolio],'sec-other-batch'); c('cannot-read-another-user-in-a-batch',B.status===200&&B.json.docs[o.paths.portfolio].s===403&&B.json.docs[u.paths.portfolio].s===200,{title:'גם בקריאה מרוכזת: המסמך של האחר נדחה, של המשתמש מוגש',expected:'403 / 200',actual:B.json?`${B.json.docs[o.paths.portfolio].s} / ${B.json.docs[u.paths.portfolio].s}`:B.status});
    const W=[await cl.save(o.paths.portfolio,{positions:[]},null,'sec-other-write'),await cl.patch(o.paths.settings,{name:'x'},'sec-other-write'),await cl.del(o.paths.history,'sec-other-write')]; c('cannot-change-another-user',W.every(x=>x.status===403),{title:'משתמש לא כותב, לא מעדכן ולא מוחק מסמך של משתמש אחר',expected:'403,403,403',actual:W.map(x=>x.status).join(',')});
    const L=await cl.get('/api/db/list',{query:{path:`data/users/${o.uid}`},action:'sec-other-list'}); c('cannot-list-another-user',L.status===403,{title:'משתמש לא מקבל את רשימת המסמכים של משתמש אחר',expected:403,actual:L.status});
    const E=await cl.get('/api/db/export',{action:'sec-export'}), keys=Object.keys((E.json&&E.json.docs)||{}); c('export-is-own-only',E.status===200&&keys.length>0&&keys.every(k=>k.startsWith(`data/users/${u.uid}/`)||k==='watch/'+u.uid),{title:'הייצוא מכיל רק את המסמכים של המשתמש עצמו',expected:'רק data/users/<עצמי>/',actual:keys.filter(k=>!k.startsWith(`data/users/${u.uid}/`)).slice(0,3).join(',')||keys.length+' מסמכים שלו'});
    // the shared documents: nothing of a security only the others hold
    const Q=await cl.doc('quotes/latest','sec-prices'), px=Object.keys((Q.json&&Q.json.data&&Q.json.data.prices)||{}), meta=Object.keys((Q.json&&Q.json.data&&Q.json.data.meta)||{}), leak=[...new Set([...px,...meta])].filter(s=>!mine.has(s));
    c('prices-only-own-securities',Q.status===200&&!leak.length,{component:'server/store.js: partnerView()',title:'דליפת מידע: המחירים המשותפים מוגשים רק לניירות של המשתמש (אחרת רואים מה אחרים מחזיקים)',expected:'רק ניירות מהתיק',actual:leak.slice(0,6).join(',')||'תקין',evidence:{othersHold:theirs.slice(0,5)}});
    c('prices-cover-own-securities',[...mine].filter(s=>s!=='ZZLAB').every(s=>px.includes(s)),{severity:'High',component:'server/store.js: partnerView()',title:'המשתמש כן מקבל מחיר לכל נייר שלו',expected:mine.size+' ניירות',actual:px.length+' מחירים'});
    // a security added now does not open the shared documents at once (it would tell that somebody already holds it)
    const add=CFG.universe.find(x=>!mine.has(x[0])&&theirs.includes(x[0]))||CFG.universe.find(x=>!mine.has(x[0]));
    if(add){const P=u.docs.portfolio, S=await cl.save(u.paths.portfolio,{...P,positions:[...P.positions,{sym:add[0],name:add[1],qty:1,ccy:add[3],acct:'exc',group:add[2],costIls:100}]},null,'sec-new-security'), Q2=await cl.doc('quotes/latest','sec-prices');
      c('new-security-opens-nothing-at-once',S.status===200&&!Object.keys(Q2.json.data.prices).includes(add[0]),{severity:'High',component:'server/store.js: seenOfUser()',title:'נייר שנוסף עכשיו לא חושף מיד את המחיר השמור (שהיה מגלה שמישהו אחר כבר מחזיק בו)',expected:add[0]+' עדיין לא במחירים',actual:Object.keys(Q2.json.data.prices).includes(add[0])?'הופיע מיד':'לא הופיע'});
      await cl.save(u.paths.portfolio,P,null,'restore')}
  },
};
