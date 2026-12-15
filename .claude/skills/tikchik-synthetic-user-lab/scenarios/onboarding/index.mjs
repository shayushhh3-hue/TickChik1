// Sign-up, sign-in and the first minutes of a new user, through the real API. The sign-up of each of the run's users is
// itself part of this scenario (engines/test-runner.mjs, seedUser): the checks "sign-up" and "first-documents".
import {Client} from '../../engines/client.mjs';

export default {
  id:'onboarding', title:'הרשמה וכניסה',
  async global(ctx){
    const c=(id,ok,o)=>ctx.check('onboarding',id,ok,{component:'/api/register, /api/login',severity:'High',...o});
    const fresh=n=>new Client(ctx.lab,{ip:'10.79.0.'+n,log:ctx.logAction}), reg=(cl,b)=>cl.post('/api/register',{email:`syn-onb-x-${ctx.runId.slice(-11)}@example.test`,password:'Onb-pass-123',name:'בדיקה',code:ctx.lab.invite,agree:true,...b},{action:'sign-up-check'});
    let R=await reg(fresh(1),{agree:false}); c('no-consent-refused',R.status===400&&R.json.error.code==='no_consent',{title:'אין הרשמה בלי הסכמה לתנאים',expected:'400 no_consent',actual:R.status+' '+R.text.slice(0,80)});
    R=await reg(fresh(2),{code:'WRONGCODE1'}); c('wrong-invite-refused',R.status===403,{title:'קוד הזמנה שגוי נדחה',expected:403,actual:R.status});
    R=await reg(fresh(3),{email:'not-an-address'}); c('bad-email-refused',R.status===400&&R.json.error.code==='bad_email',{title:'כתובת מייל לא תקינה נדחית',expected:'400 bad_email',actual:R.status+' '+R.text.slice(0,80)});
    R=await reg(fresh(4),{password:'short'}); c('short-password-refused',R.status===400&&R.json.error.code==='short_password',{title:'סיסמה קצרה נדחית',expected:'400 short_password',actual:R.status+' '+R.text.slice(0,80)});
    // a new user, start to finish
    const n=await ctx.extraUser('onb'); c('new-user-signs-up',n.status===200&&!!n.uid,{severity:'Critical',title:'משתמש חדש נרשם',expected:200,actual:n.status}); if(!n.uid)return;
    const me=await n.client.get('/api/me',{action:'me'}); c('new-user-is-a-partner',!!me.json.me&&me.json.me.email===n.email&&me.json.me.owner===false&&me.json.me.admin===false&&me.json.me.manage===false,{severity:'Critical',title:'משתמש חדש הוא שותף רגיל, בלי הרשאות ניהול',expected:'owner/admin/manage: false',actual:JSON.stringify(me.json.me)});
    const P=await n.client.doc(`data/users/${n.uid}/portfolio`,'first-look'); c('new-user-starts-empty',P.status===200&&P.json.exists===false,{title:'משתמש חדש מתחיל בלי תיק (ולא עם תיק של מישהו אחר)',expected:'exists: false',actual:P.status+' '+P.text.slice(0,80)});
    const O=await n.client.doc('portfolio/main','first-look'); c('new-user-no-owner-portfolio',O.status===403,{severity:'Critical',title:'משתמש חדש לא רואה את התיק של הבעלים',expected:403,actual:O.status});
    R=await fresh(5).post('/api/register',{email:n.email,password:'Another-pass-1',name:'כפול',code:ctx.lab.invite,agree:true},{action:'sign-up-check'}); c('duplicate-refused',R.status===400&&R.json.error.code==='exists',{title:'כתובת שכבר רשומה נדחית',expected:'400 exists',actual:R.status+' '+R.text.slice(0,80)});
    await n.client.post('/api/logout',{},{action:'sign-out'}); const out=await n.client.get('/api/me',{action:'me'}); c('sign-out-ends-session',out.json.me===null,{title:'יציאה מסיימת את החיבור',expected:'me: null',actual:JSON.stringify(out.json.me)});
    const d=await n.client.doc(`data/users/${n.uid}/portfolio`,'after-sign-out'); c('signed-out-reads-nothing',d.status===401,{severity:'Critical',title:'בלי חיבור אין קריאת מסמכים',expected:401,actual:d.status});
    const bad=await n.client.post('/api/login',{email:n.email,password:'wrong-password-1'},{action:'sign-in-wrong'}); c('wrong-password-refused',bad.status===401,{severity:'Critical',title:'סיסמה שגויה נדחית',expected:401,actual:bad.status});
    const nobody=await fresh(6).post('/api/login',{email:'nobody-'+ctx.runId.slice(-6)+'@example.test',password:'wrong-password-1'},{action:'sign-in-wrong'}); c('unknown-address-same-answer',nobody.status===401&&nobody.json.error.message===bad.json.error.message,{title:'כתובת לא רשומה מקבלת אותה תשובה כמו סיסמה שגויה (לא מגלים מי רשום)',expected:'אותה הודעה',actual:nobody.status+' '+nobody.text.slice(0,80)});
    const ok=await n.client.post('/api/login',{email:n.email,password:n.password},{action:'sign-in'}); c('sign-in-works',ok.status===200&&ok.json.me.id===n.uid,{severity:'Critical',title:'כניסה עם הסיסמה הנכונה',expected:200,actual:ok.status});
    ctx.check('onboarding','forgot-password-mail',false,{status:'not_run',severity:'Informational',component:'/api/forgot',title:'שחזור סיסמה במייל',actual:'שליחת מייל כבויה במעבדה (בטיחות); נבדק ב-tests/unit.test.js'});
  },
  async user(ctx,u){
    const me=await u.client.get('/api/me',{action:'me'});
    ctx.check('onboarding','session-is-own',me.status===200&&!!me.json.me&&me.json.me.id===u.uid&&me.json.me.email===u.persona.email,{persona:u.persona,severity:'Critical',component:'/api/me',title:'החיבור שייך למשתמש שנרשם',expected:u.persona.email,actual:me.json&&me.json.me&&me.json.me.email});
  },
};
