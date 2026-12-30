// The page itself, in a real browser, signed in as a synthetic user: at the width of a phone (or a desktop, by the
// persona's device), every main screen opened in turn. What is checked is what a script can check honestly: the screen
// opens, nothing throws, the server does not fail, Hebrew runs right to left, nothing spills past the screen's width,
// the total on the home is the total the lab computed, and an empty portfolio gets its empty state.
// Looks, wording and a real accessibility audit are a person's (or the design agents') job, not this file's.
import path from 'node:path';
import {pageFns, oracle} from '../financial-calculations/index.mjs';
import {stat} from '../../engines/test-runner.mjs';

const SCREENS=['overview','mine','risk','news','alerts','plan','history','settings'];
async function launch(){
  let pw; try{pw=await import('playwright')}catch(e){return {why:'playwright is not installed: '+e.message}}
  const errs=[]; for(const channel of [process.env.PW_CHANNEL||null,'msedge','chrome'].filter((x,i,a)=>a.indexOf(x)===i)){
    try{return {browser:await pw.chromium.launch({args:['--no-sandbox','--disable-dev-shm-usage'],...(channel?{channel}:{})}),channel:channel||'chromium'}}catch(e){errs.push((channel||'chromium')+': '+String(e.message).split('\n')[0])}}
  return {why:errs.join(' | ')};
}

export default {
  id:'user-experience', title:'חוויית משתמש (דפדפן)',
  async browser(ctx,users){
    const L=await launch();
    if(!L.browser){ctx.check('user-experience','browser-run',false,{status:'not_run',severity:'Informational',component:'page',title:'בדיקות הדפדפן',actual:'אין דפדפן זמין: '+L.why+'. להתקין: npx playwright install chromium, או PW_CHANNEL=msedge'}); return null}
    const pg0=await pageFns(), login=[], nav=[]; let screens=0;
    try{for(const u of users){
      if(ctx.stopped())break;
      const p=u.persona, phone=p.usage.device==='phone', W=phone?390:1280, c=(id,ok,o)=>ctx.check('user-experience',id,ok,{persona:p,component:'page/live.html',severity:'Medium',...o});
      const bc=await L.browser.newContext({viewport:{width:W,height:phone?844:900},locale:'he-IL',timezoneId:'Asia/Jerusalem',extraHTTPHeaders:{'x-forwarded-for':u.client.ip,'x-synthetic-run':ctx.runId}});
      await bc.addInitScript(()=>{try{localStorage.setItem('tr_prof_later',new Date().toISOString()); localStorage.setItem('tr_bot_tip','x')}catch(e){}});
      const outside=[]; await bc.route('**/*',r=>{const x=r.request().url(); if(x.startsWith(ctx.lab.base)||x.startsWith('data:')||x.startsWith('blob:'))r.continue(); else{outside.push(x.split('/')[2]); r.abort()}});
      const pg=await bc.newPage(), errs=[], e5=[]; pg.on('pageerror',e=>errs.push(String(e.message).slice(0,160))); pg.on('response',r=>{if(r.status()>=500)e5.push(r.status()+' '+r.url().replace(ctx.lab.base,'').slice(0,80))});
      try{
        const t0=Date.now(); await pg.goto(ctx.lab.base+'/index.html'); await pg.waitForSelector('#tcLogin',{timeout:30000});
        const gate=await pg.evaluate(()=>({dir:document.documentElement.dir,lang:document.documentElement.lang,over:document.documentElement.scrollWidth-window.innerWidth}));
        c('sign-in-screen-hebrew-rtl',gate.dir==='rtl'&&/^he/.test(gate.lang)&&gate.over<=1,{title:'מסך הכניסה: עברית, מימין לשמאל, בלי גלישה לרוחב',expected:'rtl, he, בלי גלישה',actual:JSON.stringify(gate)});
        await pg.fill('#tcEmail',p.email); await pg.fill('#tcPass',u.password); const t1=Date.now(); await pg.click('#tcLogin button');
        const empty=!p.positions.length&&!p.cash.length;
        const state=await pg.waitForFunction(()=>document.querySelector('.wrap.nopf')?'empty':/[₪$]\s?\d/.test((document.getElementById('kTotal')||{}).textContent||'')?'total':false,null,{timeout:60000}).then(h=>h.jsonValue()).catch(()=>null);
        const ms=Date.now()-t1; if(state)login.push(ms);
        if(!c('signed-in-page-opens',!!state,{severity:'Critical',title:'אחרי כניסה הדף נפתח ומציג את התיק (או מצב ריק)',expected:'התיק מוצג',actual:state?`${state} אחרי ${ms}ms`:'הדף לא נפתח תוך 60 שניות: '+errs.slice(0,2).join(' | '),evidence:{loadMs:Date.now()-t0}}))continue;
        c('empty-state',empty?state==='empty':state==='total',{title:empty?'מצב ללא נתונים: משתמש בלי תיק מקבל מסך פתיחה, לא מספרים ריקים':'משתמש עם תיק רואה את השווי',expected:empty?'empty':'total',actual:state});
        await pg.waitForTimeout(700); await pg.evaluate(()=>{const t=document.getElementById('botTip'); if(t)t.hidden=true});
        if(state==='total'&&pg0.ok){   // the page against the server: the big number on the home is the portfolio's value
          const R=await u.client.docs([u.paths.portfolio,'quotes/latest'],'ux-read'), o=oracle(R.json.docs[u.paths.portfolio].b.data,R.json.docs['quotes/latest'].b.data);
          const txt=await pg.evaluate(()=>document.getElementById('kTotal').textContent.trim()), usd=/\$/.test(txt), n=parseFloat(txt.replace(/[^\d.]/g,'')), want=usd?o.total/R.json.docs['quotes/latest'].b.data.usdIls:o.total;
          const abbreviated=/[KMkmאמ]/.test(txt.replace(/[₪$\d.,\s]/g,''));
          if(abbreviated||!Number.isFinite(n))ctx.notes.push(`${p.id}: השווי בבית מוצג מקוצר (${txt}); לא הושווה לחישוב`);
          else c('home-total-is-the-portfolio-value',Math.abs(n-want)<=Math.max(1,want*0.001),{severity:'Critical',title:'עקביות דף-שרת: השווי במסך הבית הוא שווי התיק שחושב מהמסמכים בשרת',expected:Math.round(want),actual:txt})}
        await pg.screenshot({path:path.join(ctx.outDir,`ux-${p.id}-overview.png`)}).catch(()=>{});
        if(state==='total')for(const s of SCREENS){
          const t=Date.now(), went=await pg.evaluate(id=>{const b=document.getElementById('tab_'+id)||document.querySelector('[data-tab="'+id+'"]'); if(!b)return false; b.click(); return true},s);
          if(!went){c('screen-'+s,false,{status:'not_implemented',severity:'Informational',title:'מסך '+s,actual:'אין כפתור למסך הזה בדף'}); continue}
          const shown=await pg.waitForFunction(id=>{const e=document.querySelector('[data-pane="'+id+'"]'); return !!e&&!e.hidden&&e.getBoundingClientRect().height>0},s,{timeout:10000}).then(()=>true).catch(()=>false); const took=Date.now()-t; await pg.waitForTimeout(350);
          const m=await pg.evaluate(id=>{const e=document.querySelector('[data-pane="'+id+'"]'), vis=x=>{const r=x.getBoundingClientRect(); return r.width>0&&r.height>0&&getComputedStyle(x).visibility!=='hidden'};
            const btn=e?[...e.querySelectorAll('button,a[href],[role=button]')].filter(vis):[], named=x=>(x.textContent||'').trim()||x.getAttribute('aria-label')||x.getAttribute('title')||x.getAttribute('aria-labelledby');
            const inp=e?[...e.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(vis):[], lab=x=>x.getAttribute('aria-label')||x.getAttribute('aria-labelledby')||(x.id&&document.querySelector('label[for="'+CSS.escape(x.id)+'"]'))||x.closest('label')||x.getAttribute('title')||x.getAttribute('placeholder');
            return {over:document.documentElement.scrollWidth-window.innerWidth,text:e?(e.innerText||'').trim().length:0,unnamed:btn.filter(x=>!named(x)).length,buttons:btn.length,unlabelled:inp.filter(x=>!lab(x)).map(x=>x.id||x.name||x.type).slice(0,5),nan:e?/\bNaN\b|undefined|Infinity/.test(e.innerText||''):false,dir:e?getComputedStyle(e).direction:''}},s);
          screens++; if(shown)nav.push(took);
          c('screen-opens-'+s,shown&&m.text>0,{severity:'High',title:'ניווט: המסך נפתח ויש בו תוכן ('+s+')',expected:'מסך עם תוכן',actual:shown?m.text+' תווים, '+took+'ms':'לא נפתח תוך 10 שניות'});
          c('screen-fits-width-'+s,m.over<=1,{title:`התאמה ל${phone?'מובייל (390)':'מסך רחב'}: בלי גלישה לרוחב (${s})`,expected:'בלי גלישה',actual:m.over>1?m.over+'px מעבר לרוחב המסך':'תקין',evidence:{width:W}});
          c('screen-rtl-'+s,m.dir==='rtl',{title:'מימין לשמאל ('+s+')',expected:'rtl',actual:m.dir});
          c('screen-no-raw-values-'+s,!m.nan,{severity:'High',title:'אין NaN / undefined / Infinity על המסך ('+s+')',expected:'מספרים ומילים',actual:m.nan?'נמצא ערך גולמי':'תקין'});
          c('screen-buttons-named-'+s,m.unnamed===0,{severity:'Low',title:'נגישות: לכל כפתור יש שם ('+s+')',expected:'0 כפתורים בלי שם',actual:`${m.unnamed} מתוך ${m.buttons}`});
          c('screen-fields-labelled-'+s,m.unlabelled.length===0,{severity:'Low',title:'נגישות: לכל שדה יש תווית ('+s+')',expected:'0 שדות בלי תווית',actual:m.unlabelled.join(',')||'תקין'});
        }
        // a sale made through the page: a unit taken off the table, the question answered "I sold". The house rule: a sale is
        // money that came in, not a loss: the proceeds go to that account's cash in the security's currency and the value stays
        if(state==='total'&&pg0.ok){const R0=await u.client.docs([u.paths.portfolio,u.paths.history,'quotes/latest'],'ux-sale-before'), D=R0.json.docs, P0=D[u.paths.portfolio].b.data, H0=D[u.paths.history].b.data, Qd=D['quotes/latest'].b.data;
          const x=(P0.positions||[]).find(q=>q.qty>=2&&q.qty<1e6&&Qd.prices[q.sym]!=null&&(q.ccy==='USD'||q.ccy==='ILS')&&P0.positions.filter(z=>z.sym===q.sym).length===1);
          if(x){let asked=''; pg.on('dialog',d=>{asked=d.message(); d.accept().catch(()=>{})});
            await pg.evaluate(()=>{const b=document.getElementById('tab_mine')||document.querySelector('[data-tab="mine"]'); b&&b.click()}); await pg.waitForTimeout(600);
            const typed=await pg.evaluate(([sym,q])=>{const tr=[...document.querySelectorAll('#pfRows tr')].find(t=>(t.querySelector('input[data-pf="sym"]')||{}).value===sym), i=tr&&tr.querySelector('input[data-pf="qty"]'); if(!i)return false; i.value=String(q); i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); return true},[x.sym,x.qty-1]);
            if(!typed)c('sale-through-the-page',false,{status:'not_run',severity:'Informational',title:'מכירה דרך הדף',actual:'השורה של '+x.sym+' לא נמצאה בטבלת התיק'});
            else{await pg.waitForTimeout(200); await pg.evaluate(()=>document.getElementById('btnPfSave').click()); await pg.waitForFunction(()=>/נשמר/.test((document.getElementById('pfSaved')||{}).textContent||''),null,{timeout:15000}).catch(()=>{}); await pg.waitForTimeout(800);
              const R1=await u.client.docs([u.paths.portfolio,u.paths.history],'ux-sale-after'), P1=R1.json.docs[u.paths.portfolio].b.data, H1=R1.json.docs[u.paths.history].b.data, cashOf=(P,cy)=>(P.cash||[]).filter(z=>z.acct===x.acct&&(z.ccy==='USD'?'USD':'ILS')===cy).reduce((t,z)=>t+(+z.amount||0),0);
              const px=Qd.prices[x.sym], got=cashOf(P1,x.ccy)-cashOf(P0,x.ccy), q1=((P1.positions||[]).find(z=>z.sym===x.sym)||{}).qty, v0=oracle(P0,Qd).total, v1=oracle(P1,Qd).total, rec=((H1.accounts||[]).find(z=>z.acct===x.acct)||{}).manual||[], kept=rec.some(z=>z.sym===x.sym&&z.side==='sell'&&Math.abs(z.qty-1)<1e-6);
              const bad=[]; if(!/ירדו יחידות בתיק/.test(asked))bad.push('הדף לא שאל אם זו מכירה'); if(Math.abs(q1-(x.qty-1))>1e-6)bad.push('הכמות שנשמרה: '+q1); if(Math.abs(got-px)>0.011)bad.push(`המזומן ב-${x.ccy} עלה ב-${Math.round(got*100)/100} (צפוי ${px})`); if(Math.abs(v1-v0)>Math.max(0.5,v0*1e-6))bad.push(`שווי התיק: ${Math.round(v0)} ← ${Math.round(v1)}`); if(!kept)bad.push('המכירה לא נרשמה בהיסטוריה');
              c('sale-through-the-page',!bad.length,{severity:'Critical',title:'מכירה דרך הדף: התמורה נכנסת למזומן של החשבון, שווי התיק לא יורד, והמכירה נרשמת בהיסטוריה',expected:`${x.sym}: יחידה אחת פחות, מזומן +${px} ${x.ccy}, אותו שווי, רשומת מכירה`,actual:bad.join('; ')||'תואם',evidence:{sym:x.sym,account:x.acct,asked:asked.slice(0,120)},fix:'savePf ב-page/live.html (השאלה "ירדו יחידות בתיק")'});
              await u.client.save(u.paths.portfolio,P0,null,'ux-sale-restore'); await u.client.save(u.paths.history,H0,null,'ux-sale-restore')}}}
        c('no-script-errors',errs.length===0,{severity:'High',title:'אין שגיאות JavaScript בדף',expected:0,actual:errs.slice(0,3).join(' | ')||0});
        c('no-server-errors',e5.length===0,{severity:'High',component:'server',title:'אין שגיאות שרת (5xx) בזמן השימוש בדף',expected:0,actual:e5.slice(0,3).join(' | ')||0});
        if(outside.length)ctx.notes.push(`${p.id}: הדף ביקש ${outside.length} משאבים מחוץ לשרת (${[...new Set(outside)].slice(0,4).join(', ')}); נחסמו`);
      }catch(e){c('browser-visit-crashed',false,{severity:'High',title:'הביקור בדפדפן נפל',actual:String(e&&e.message||e).slice(0,300)})}
      finally{await bc.close().catch(()=>{})}
    }}finally{await L.browser.close().catch(()=>{})}
    ctx.check('user-experience','deep-accessibility',false,{status:'not_run',severity:'Informational',component:'page',title:'ביקורת נגישות מלאה (קורא מסך, ניגודיות, גודל מטרות מגע) ובהירות הניסוח',actual:'דורשת עין אנושית או את סוכני העיצוב; כאן נבדקים רק שמות לכפתורים ותוויות לשדות'});
    return {users:users.length,screens,channel:L.channel,login:stat(login),nav:stat(nav)};
  },
};
