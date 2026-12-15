// The load ladder: 1, 5, 20, 50, 100, 200 users at once, each step only after the one before it passed the gate
// (config/lab-config.json). Each virtual user is one of the run's synthetic users, with their own session and address,
// doing what an open page does: who am I, my documents, the prices, the news, a small save, the impact map now and then.
// shortcut: the load generator and the server share one Node process, so the times are pessimistic and the ceiling found
// here is lower than the server's own; run the server in a child process if the real ceiling is ever needed.
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {sleep} from './client.mjs';
import {LAB} from './lab-server.mjs';

const pct=(a,p)=>{if(!a.length)return 0; const s=[...a].sort((x,y)=>x-y); return Math.round(s[Math.min(s.length-1,Math.floor(s.length*p))]*10)/10};
export async function runLoad(ctx,steps,seconds){
  const gate=LAB.load.gate, out={steps:[],max:0,stoppedAt:null,why:'',gate,note:'מחולל העומס והשרת רצים באותו תהליך Node, ולכן הזמנים כאן פסימיים; המדידה משווה גרסאות ומוצאת נקודת כשל, היא לא התקרה של האתר החי.'};
  for(const N of steps){
    if(ctx.stopped())break;
    if(N>ctx.users.length){ctx.check('load','step-'+N,false,{status:'not_run',severity:'Informational',component:'server',title:`עומס של ${N} במקביל`,actual:`ברמה הזו נרשמו רק ${ctx.users.length} משתמשים; ${N} במקביל רץ ברמה 3`}); continue}
    const users=ctx.users.slice(0,N), lat=[], st={ok:0,e5:0,r429:0,net:0,other:0}, by={}, until=Date.now()+seconds*1000, lag=monitorEventLoopDelay({resolution:10}); lag.enable();
    const rec=(R,k)=>{lat.push(R.ms); (by[k]||(by[k]=[])).push(R.ms); if(R.err)st.net++; else if(R.status>=500)st.e5++; else if(R.status===429)st.r429++; else if(R.status>=200&&R.status<300)st.ok++; else st.other++};
    // somebody who is not part of the load, asking the cheapest question: does the load reach the others?
    const by0=[], other=ctx.users[N]||ctx.users[ctx.users.length-1]; let watching=true;
    const watch=(async()=>{while(watching&&Date.now()<until){const R=await other.client.get('/api/me',{action:'load-bystander'}); by0.push(R.ms); await sleep(250)}})();
    const t0=Date.now();
    await Promise.all(users.map(async(u,i)=>{const c=u.client; await sleep((i*37)%400); let k=0;
      while(Date.now()<until&&!ctx.stopped()){const turn=k++%5;
        if(turn===0)rec(await c.get('/api/me',{action:'load-me'}),'me');
        else if(turn===1)rec(await c.docs([u.paths.portfolio,u.paths.settings,u.paths.history,u.paths.plan,'quotes/latest','research/news'],'load-docs'),'docs');
        else if(turn===2)rec(await c.doc('quotes/latest','load-prices'),'prices');
        else if(turn===3)rec(await c.patch(u.paths.settings,{ui:{lab:k}},'load-save'),'save');
        else if(Date.now()-(u.lastImpact||0)>2000){u.lastImpact=Date.now(); rec(await c.get('/api/impact',{action:'load-impact'}),'impact')}
        await sleep(200+((i*13+k*7)%400))}}));
    watching=false; await watch; lag.disable();
    const secs=(Date.now()-t0)/1000, total=lat.length, errRate=total?(st.e5+st.net)/total:1, p95=pct(lat,0.95);
    const fail=[]; if(errRate>gate.maxErrorRate)fail.push(`${Math.round(errRate*1000)/10}% שגיאות (מותר ${gate.maxErrorRate*100}%)`); if(st.e5>gate.max5xx)fail.push(`${st.e5} שגיאות שרת`); if(p95>gate.maxP95Ms)fail.push(`p95 ${p95}ms (מותר ${gate.maxP95Ms}ms)`);
    const step={concurrent:N,seconds:Math.round(secs*10)/10,requests:total,rps:Math.round(total/secs*10)/10,p50:pct(lat,0.5),p95,max:pct(lat,1),errors5xx:st.e5,r429:st.r429,network:st.net,other:st.other,successPct:total?Math.round(st.ok/total*1000)/10:0,
      loopLagP95:Math.round(lag.percentile(95)/1e5)/10,rssMb:Math.round(process.memoryUsage().rss/1048576),bystanderP95:pct(by0,0.95),byKind:Object.fromEntries(Object.entries(by).map(([k,a])=>[k,{n:a.length,p50:pct(a,0.5),p95:pct(a,0.95)}])),passed:!fail.length};
    out.steps.push(step); ctx.say(`  ${N} at once: ${total} requests, p95 ${p95}ms, 5xx ${st.e5}, 429 ${st.r429}, ${step.passed?'passed':'missed the gate'}`);
    ctx.check('load','step-'+N,step.passed,{severity:N<=20?'High':'Medium',component:'server',title:`עומס של ${N} משתמשים במקביל עומד בסף`,expected:`שגיאות עד ${gate.maxErrorRate*100}%, בלי שגיאות שרת, p95 עד ${gate.maxP95Ms}ms`,actual:fail.join('; ')||`p95 ${p95}ms, ${st.e5} שגיאות שרת`,evidence:step,
      fix:'לראות ב-timings.load איזה סוג קריאה איטי (byKind) ואם הלולאה חסומה (loopLagP95): scrypt בכניסה, JSON גדול, או קריאת מסד סינכרונית'});
    ctx.check('load','others-unaffected-'+N,step.bystanderP95<=gate.maxP95Ms,{severity:'Medium',component:'server',title:`משתמש שאינו חלק מהעומס (${N} במקביל) מקבל תשובה בזמן`,expected:`עד ${gate.maxP95Ms}ms`,actual:step.bystanderP95+'ms'});
    if(st.r429)ctx.notes.push(`עומס ${N}: ${st.r429} תשובות 429 (מגבלת הקצב של השרת לכתובת); לא נספרו ככשל`);
    if(!step.passed){out.stoppedAt=N; out.why=fail.join('; '); break}
    out.max=N;
  }
  return out;
}
