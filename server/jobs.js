// The schedule, in Israel time, checked every 20 seconds inside the server. One job at a time (the headless page is
// heavy); a job that is due while another runs waits its turn. 25.10: the prices (and the check that they are flowing)
// have a lane of their own (lane:'px'), so a long run of company figures never holds the live prices back. A missed run (the server was down) is not made up.
import {ilParts, pxDue} from '../shared/market.js';
import {pricesTask, nightlyTask, morningTask, monthlyTask, reportTask, newsClosesTask, comoveBigTask, bigKeys} from './tasks.js';
import {backupTask} from './backup.js';
import {researchTask, earningsTask, takeQueued} from './research.js';
import {benchTask} from './bench.js';
import {ilSymsTask} from './ilsyms.js';
import {pxWatchTask} from './pxwatch.js';
import {newsTask} from './newsfeed.js';
import {newsxTask} from './newsx.js';
import {consistTask} from './consist.js';
import {pressureTask} from './pressure.js';
import {smokeTask, restoreTest} from './control.js';
import {offsiteDrill} from './offsite.js';
import {xTask} from './xfeed.js';
import {liveTask} from './livealert.js';
import {pulseTask} from './pulse.js';
import {impactTask, impactRelRun} from './impact.js';
import {ecocalTask} from './ecocal.js';
import {insidersTask} from './insiders.js';
import {etfTask} from './etf.js';
import {newsSyms} from './newsfeed.js';
import {worldTask} from './worldnews.js';
import {jobNote, healthCheck, pullOff, PULLS} from './health.js';
export {pullOff, PULLS};
import {ipoTask} from './ipos.js';
import {intraTask} from './intraday.js';
import {evhistTask} from './evhist.js';
import {communityTask} from './community.js';
import {earnReadTask} from './earnread.js';
import {ilhistTask} from './ilhist.js';
import {agentRun} from './agents.js';
import {spineTask} from './spine.js';
import {labWork} from './lab.js';
import {fwdTask} from './fwd.js';
import {quietTask} from './quiet.js';
import {billingTask} from './billing.js';

// 19.11 TikChik WORLD IMPACT: the event graph after every reading (server/impact.js); a failure there never stops the alerts
const impactSafe=(s,o)=>{try{impactTask(s,o)}catch(e){(o&&o.log||console.log)('impact failed:',e&&e.message||e)}};
// 22.11: then the relation of each event to each asset, examined one asset at a time (server/impactrel.js: Claude, a few
// events a run, a daily cap); a failure there leaves what stood before and never stops the alerts
const impactRelSafe=async(s,o)=>{try{await impactRelRun(s,o)}catch(e){(o&&o.log||console.log)('impact relations failed:',e&&e.message||e)}};
// 6.12 (the owner: "תכבה גם את משיכת הנתונים של השרת"): PULL_OFF=1 on the server and it asks no outside source on its own.
// These jobs are not started by the clock or by the server itself (the management center's "run now" still starts one, by
// name); the night keeps its daily point without the series; the page's requests for fresh figures are answered from what
// is kept (server/index.js). What is saved stays as it is; the health of the data says "off" for them, not "bad"
// (pullOff and PULLS are in server/health.js)
export const SCHEDULE=[
  // prices: every 5 minutes while Tel Aviv or New York trades, every 15 minutes at all other hours (fund prices come out at
  // night), on the hour's :40 from 10:40 to 23:40 (closing prices), and four
  // catch-up runs on Saturday and Sunday (a close the source delivered late, PXRUN in shared/market.js)
  {name:'prices',  lane:'px', when:(p,d)=>pxDue(p,d), run:(s,o)=>pricesTask(s,o)},
  {name:'nightly', when:p=>p.wd>=1&&p.wd<=5&&p.h===23&&p.min===50, run:(s,o)=>nightlyTask(s,{...o,pull:!pullOff()})},
  // 29.12: the held companies nobody wrote about for a month (server/quiet.js)
  {name:'quiet',   when:p=>p.h===6&&p.min===30, run:(s,o)=>quietTask(s,o)},
  // 30.12: the plans' monthly renewals, and payment pages whose answer did not arrive (server/billing.js)
  {name:'billing', when:p=>p.h===9&&p.min===10, run:(s,o)=>billingTask(s,o)},
  {name:'morning', when:p=>p.h===7&&p.min===50, run:(s,o)=>morningTask(s,o)},
  // 8.11: the same figures by every path, compared, after the night's daily point and series (server/consist.js)
  {name:'consist', when:p=>p.h===0&&p.min===30, run:(s,o)=>consistTask(s,o)},
  // 8.11: the pressure gauge: after the night's series (and the record's outcomes), and again in the afternoon with the day's news and the US open
  {name:'pressure',when:p=>(p.h===0&&p.min===50)||(p.h===18&&p.min===5), run:(s,o)=>pressureTask(s,o)},
  {name:'monthly', when:p=>p.d===1&&p.h===8&&p.min===50, run:async(s,o)=>{await monthlyTask(s,o); await reportTask(s,{...o,kind:'month'})}},
  {name:'weekly',  when:p=>p.wd===5&&p.h===13&&p.min===50, run:(s,o)=>reportTask(s,{...o,kind:'week'})},
  {name:'backup',  when:p=>p.h===2&&p.min===30, run:(s,o)=>backupTask(s,o)},
  // 8.11: the newest backup copy opened the way a restore would, once a week; the smoke test, by name from the management center
  {name:'restore', when:p=>p.wd===6&&p.h===3&&p.min===10, run:async(s,o)=>{restoreTest(s,o); await offsiteDrill(s,o)}},
  {name:'smoke',   when:()=>false, run:(s,o)=>smokeTask(s,{...o,port:process.env.PORT||3000,version:o.version||''})},
  // analysts' views and company figures, after the US close: Tuesday to Saturday at 01:15
  {name:'research',when:p=>p.wd>=2&&p.wd<=6&&p.h===1&&p.min===15, run:async(s,o)=>{const r=await researchTask(s,o); try{await ecocalTask(s,o)}catch(e){} return r}},
  // 31.10: the economic calendar (reports, the Fed, the agencies' releases), every morning, from what the research keeps
  {name:'ecocal',  when:p=>p.h===6&&p.min===40, run:(s,o)=>ecocalTask(s,o)},
  // 17.11 (the owner): the insiders' filings are no longer read; "בעלי עניין" is off the site
  // 4.11: what is inside the funds that are held (their largest holdings), once a night; a fund is read again after a week
  {name:'etf',when:p=>p.h===2&&p.min===50, run:(s,o)=>etfTask(s,o)},
  // a company's report soon after it is out: only the securities whose report date has come (and the reports of the last
  // days still waiting for their revenue, the e-mail or the share's move). Every 20 minutes when the US reports come out
  // (before the open: 13:00-16:40, after the close: 22:00-01:40, Israel time), and in the morning and the evening
  {name:'earnings',when:p=>(p.min%20===0&&((p.h>=13&&p.h<=16)||p.h>=22||p.h<=1))||([7,10,19].includes(p.h)&&p.min===20), run:(s,o)=>earningsTask(s,o)},
  // the indices for "האם אני עושה טוב?", after New York's close
  // 20.12: the community's theses: where each stands against its index, and the result of each whose time is over
  {name:'community', when:p=>p.h===0&&p.min===50, run:(s,o)=>communityTask(s,o)},
  {name:'bench',   when:p=>p.h===0&&p.min===35, run:(s,o)=>benchTask(s,o)},
  // the Israeli securities for the search (with a TASE key), before the morning
  {name:'ilsyms',  when:p=>p.h===5&&p.min===10, run:(s,o)=>ilSymsTask(s,o)},
  // 24.11 (the owner: "every new listing"): the securities that started trading after the page's list was built
  // (server/ipos.js): in the morning, before New York opens and while it trades (an offering's first trade is around
  // noon there). What is new reaches everyone's alerts at once, as one update a week
  {name:'ipos',    when:p=>(p.h===6&&p.min===20)||(p.h===16&&p.min===40)||(p.h===21&&p.min===40), run:async(s,o)=>{const r=await ipoTask(s,o); try{pulseTask(s,o)}catch(e){} return r}},
  // something stopped: every half hour from 09:05 to 23:35, an e-mail to the owner (with consent) about a new problem
  // 30.10: the owner's live alerts (prices set, a big day, the dollar, a critical reading), every 10 minutes by day
  // 30.10: all day: each person's quiet hours decide what may go out (server/pulse.js, settings → "חדשות והתראות")
  {name:'live',    lane:'px', when:p=>p.min%10===3, run:(s,o)=>liveTask(s,o)},
  {name:'pxwatch', lane:'px', when:p=>p.h>=9&&p.h<=23&&(p.min===5||p.min===35), run:(s,o)=>pxWatchTask(s,o)},
  // the articles about everybody's securities, every half hour by day (research/news, the "חדשות" tab)
  // 29.10: ...and read right after they are gathered (what happened, whom it may touch, how sure); 'newsx' alone is the
  // owner's "read now" and a catch-up a quarter of an hour later
  // 30.10: and after each reading, everyone's personal alerts (server/pulse.js), so the alert center is current
  {name:'news',    when:p=>p.h>=7&&p.h<=23&&p.min%30===10, run:async(s,o)=>{await newsTask(s,o); await newsxTask(s,o); impactSafe(s,o); pulseTask(s,o); await impactRelSafe(s,o)}},
  {name:'newsx',   when:p=>p.h>=7&&p.h<=23&&p.min%10===5, run:async(s,o)=>{await newsxTask(s,o); impactSafe(s,o); pulseTask(s,o); await impactRelSafe(s,o)}},
  // 24.11 TikChik WORLD: the world's news (server/worldnews.js): the publishers' feeds that are due, the day's share of
  // readings; around the clock, every twenty minutes, in a lane of its own (it never holds the securities' news back)
  {name:'world',   lane:'world', when:p=>p.min%20===8, run:async(s,o)=>{const r=await worldTask(s,o); if(r&&r.read)impactSafe(s,o); return r}},
  // 5.12: the assets' moves from the news' own minute (server/intraday.js): a few pairs every half hour, in a lane of its own
  {name:'intra',   lane:'intra', when:p=>p.min===22||p.min===52, run:(s,o)=>intraTask(s,o)},
  // 7.12: the history of events (server/evhist.js): eighty companies a run from the SEC and the closes, five runs a night (the
  // 400 first, then the smaller companies with a rare event; each again once a month or a quarter), in a lane of its own
  {name:'evhist',  lane:'hist', when:p=>p.h<=4&&p.min===40, run:(s,o)=>evhistTask(s,o)},
  // 14.12: Tel Aviv's history of events (server/ilhist.js): the companies' reports on Maya and the closes, in the same lane, five
  // short runs a night (a hundred and twenty questions to Maya a run at most; after the first sweep, once a week)
  {name:'ilhist',  lane:'hist', when:p=>p.h<=4&&p.min===10, run:(s,o)=>ilhistTask(s,o)},
  // 22.12: a year of closes for every share a reading named with a side (server/tasks.js newsClosesTask), so the trained news
  // model can measure it: 120 a run, three runs before the night's history runs train the model
  {name:'newscl',  lane:'hist', when:p=>p.h>=21&&p.h<=23&&p.min===25, run:async(s,o)=>{const big=bigKeys(s), r=await newsClosesTask(s,{...o,big}); comoveBigTask(s,{...o,big}); return r}},   // 27.12: and who moves with whom among the largest
  // 16.12: the reports' press releases read by AI, a pilot a year back (server/earnread.js): every hour at :25 in the same lane
  // until all are read; after that a run only tests what was read (no request to the SEC or to Claude)
  {name:'earnread', lane:'hist', when:p=>p.min===25, run:(s,o)=>earnReadTask(s,o)},
  // 29.10: what investors post on X about the securities (with a token that may read), twice a day, before the readings
  {name:'x',       when:p=>(p.h===9||p.h===17)&&p.min===15, run:(s,o)=>xTask(s,{...o,newsSyms})},
  // 23.12: the three core agents (server/agents.js), in a lane of their own: the news agent after the morning's and the
  // evening's readings, the QA agent after the night's consistency check, the manager after both. One that is switched off
  // answers "off" and does nothing
  // 23.12 (the three systems' plan, phase 2): the shared spine's foundations, in the shade (server/spine.js): after the
  // night's closes, the community's measuring and the research. It reads what is saved and asks no source, so PULL_OFF
  // does not pause it; a lane of its own
  {name:'spine', lane:'spine', when:p=>p.h===3&&p.min===40, run:(s,o)=>spineTask(s,o)},
  // 23.12 (phase 3): the forward log (server/fwd.js): what the trained news model would say about each share before its
  // session opens, written once; every twenty minutes around the clock (a call after the close must be in before the open)
  {name:'fwd', lane:'fwd', when:p=>p.min%20===17, run:(s,o)=>fwdTask(s,o)},
  {name:'agent-news', lane:'agents', when:p=>(p.h===7||p.h===19)&&p.min===45, run:(s,o)=>agentRun(s,'news',o)},
  {name:'agent-qa',   lane:'agents', when:p=>p.h===1&&p.min===5, run:(s,o)=>agentRun(s,'qa',o)},
  {name:'agent-admin',lane:'agents', when:p=>p.h===8&&p.min===20, run:(s,o)=>agentRun(s,'admin',o)},
  // 23.12: the research lab (server/lab.js). Never on the clock: it runs when a manager starts or continues an inquiry
  {name:'lab', lane:'agents', when:()=>false, run:(s,o)=>labWork(s,o)},
  {name:'quarterly',when:p=>p.d===1&&[1,4,7,10].includes(p.m)&&p.h===9&&p.min===25, run:(s,o)=>reportTask(s,{...o,kind:'quarter'})},
  // never on the clock: the securities of a portfolio just saved, so their figures do not wait for the night
  {name:'research-new',when:()=>false, run:(s,o)=>{const only=takeQueued(); return only.length?researchTask(s,{...o,only,budgetMs:6*60e3}):Promise.resolve(null)}}
];

// the longest a job may hold the queue: after that the next job starts (the late one may still finish in the background)
export const LIMIT={lab:25*60e3,'agent-qa':6*60e3,'agent-news':2*60e3,'agent-admin':2*60e3,newscl:6*60e3,community:6*60e3,evhist:9*60e3,earnread:9*60e3,ilhist:8*60e3,intra:3*60e3,ipos:3*60e3,consist:6*60e3,pressure:2*60e3,ilsyms:3*60e3,bench:3*60e3,pxwatch:60e3,prices:4*60e3,nightly:25*60e3,research:30*60e3,earnings:8*60e3,news:11*60e3,newsx:6*60e3,x:3*60e3,live:60e3};
// 9.11: onRun(entry) hears every step of every run (server/admin/runs.js, "יומן ביצועים"): queued by hand, started, done,
// failed, still running past its limit (and its end after that), and a due run dropped because the same job already waited
export function startJobs(store,{log=console.log,every=20000,dataDir,limits=LIMIT,fallback=12*60e3,schedule=SCHEDULE,onRun=()=>{},paused=pullOff()?PULLS:null}={}){
  const done=new Set(), alive=new Set(), L={}, lane=n=>L[n]||(L[n]={queue:[],busy:false,cur:null}); let RID=0;
  const note=e=>{try{onRun({kind:'job',...e})}catch(x){}};
  const brief=v=>{if(!v||typeof v!=='object')return null; const k=Object.entries(v).filter(([,x])=>typeof x==='number'||typeof x==='string'&&x.length<40).slice(0,4).map(([a,b])=>`${a}: ${b}`); return k.length?k.join(' · '):null};
  const pumpLane=async ln=>{const Q=lane(ln);
    if(Q.busy||!Q.queue.length)return;
    // 15.12 (the audit, P1-10): a job that ran past its limit is still running; its next turn is dropped, not started beside it
    if(alive.has(Q.queue[0].name)){const d=Q.queue.shift(); log(`job ${d.name} is still running from its last turn; this turn is dropped`); note({name:d.name,state:'skipped',note:'הריצה הקודמת עדיין רצה'}); return pumpLane(ln)}
    Q.busy=true; const j=Q.queue.shift(); const t0=Date.now(), ms=limits[j.name]||fallback; let to; const run=(++RID).toString(36)+t0.toString(36);
    Q.cur=j.name; note({name:j.name,state:'started',run,by:j.by||null});
    try{log(`job ${j.name} started`);
      const p=Promise.resolve().then(()=>j.run(store,{dataDir,log:(...a)=>log(`[${j.name}]`,...a)})); alive.add(j.name); p.then(()=>alive.delete(j.name),()=>alive.delete(j.name));   // a job that answers at once (the restore test) is a run like any
      const r=await Promise.race([p.then(v=>({v})),new Promise(ok=>{to=setTimeout(()=>ok('late'),ms)})]);
      log(r==='late'?`job ${j.name} still running after ${Math.round(ms/60e3)} minutes; the queue goes on`:`job ${j.name} done in ${Math.round((Date.now()-t0)/1000)}s`);
      if(r!=='late'){jobNote(store,j.name,{ok:true,ms:Date.now()-t0}); note({name:j.name,state:'done',run,ms:Date.now()-t0,note:brief(r.v),by:j.by||null})}
      else{note({name:j.name,state:'late',run,ms:Date.now()-t0,note:`רץ יותר מ-${Math.round(ms/60e3)} דקות; התור ממשיך`,by:j.by||null});
        p.then(v=>note({name:j.name,state:'done',run,ms:Date.now()-t0,note:'הסתיים באיחור'+(brief(v)?' · '+brief(v):''),by:j.by||null}),e=>note({name:j.name,state:'failed',run,ms:Date.now()-t0,note:String(e&&e.message||e).slice(0,200),by:j.by||null}))}}
    catch(e){log(`job ${j.name} failed:`,e&&e.stack||e); jobNote(store,j.name,{ok:false,ms:Date.now()-t0,err:e&&e.message||e}); note({name:j.name,state:'failed',run,ms:Date.now()-t0,note:String(e&&e.message||e).slice(0,200),by:j.by||null})}
    Q.cur=null;
    // 30.10: what each source last did, read right after the job wrote it (the health of the data, server/health.js)
    try{healthCheck(store)}catch(e){}
    clearTimeout(to); Q.busy=false; setTimeout(()=>pumpLane(ln),0);
  };
  const pump=()=>{for(const ln of Object.keys(L))pumpLane(ln)};
  const queue=lane('main').queue;
  // a job already waiting is not queued twice (prices every 5 minutes behind a slow job)
  const enqueue=(j,by)=>{const q=lane(j.lane||'main').queue; if(q.some(x=>x.name===j.name)){if(!by)note({name:j.name,state:'skipped',note:'המשימה כבר חיכתה בתור מהפעם הקודמת'}); return false} q.push(by?{...j,by}:j); if(by)note({name:j.name,state:'queued',by}); return true};
  const tick=()=>{const now=new Date(), p=ilParts(now); const slot=`${p.iso} ${p.h}:${p.min}`;
    for(const j of schedule){if(paused&&paused.has(j.name))continue; const k=j.name+'@'+slot; if(!done.has(k)&&j.when(p,now)){done.add(k);enqueue(j)}}
    if(done.size>500)for(const k of [...done].slice(0,250))done.delete(k);
    pump()};
  const iv=setInterval(tick,every); tick();
  log('scheduler on: '+schedule.map(j=>j.name).join(', ')+' (Israel time)'+(paused?'; paused (PULL_OFF): '+schedule.filter(j=>paused.has(j.name)).map(j=>j.name).join(', '):''));
  return {stop:()=>clearInterval(iv),run:(name,by)=>{const j=schedule.find(x=>x.name===name);if(!j||(paused&&paused.has(name)&&!by))return false;enqueue(j,by);pump();return true},queue,
    state:()=>({running:Object.values(L).map(q=>q.cur).filter(Boolean),queued:Object.values(L).flatMap(q=>q.queue.map(x=>x.name))})};
}
