// Two jobs. (1) After a run: what changed since the run before it (new failures, fixed ones, a money figure that moved
// for the same synthetic portfolio, a slower server). (2) Before a run: which level a set of changed files calls for.
import fs from 'node:fs';
import path from 'node:path';
import {HISTORY, LAB} from './lab-server.mjs';

export function history(){
  if(!fs.existsSync(HISTORY))return [];
  return fs.readdirSync(HISTORY).filter(d=>/^lab-/.test(d)).map(d=>{try{return JSON.parse(fs.readFileSync(path.join(HISTORY,d,'report.json'),'utf8'))}catch(e){return null}}).filter(Boolean).sort((a,b)=>a.startedAt<b.startedAt?-1:1);
}
export const keyOf=c=>c.scenario+'|'+c.id;
export function compareWithPrevious(summary,checks){
  const H=history().filter(r=>r.runId!==summary.runId&&!r.stopped&&!r.partial), prev=[...H].reverse().find(r=>r.level===summary.level)||H[H.length-1]||null;
  if(!prev)return {previous:null,note:'הרצה ראשונה: אין למה להשוות'};
  const now=new Set(checks.filter(c=>c.status==='fail').map(keyOf)), was=new Set(prev.failing||[]), ran=new Set(checks.map(keyOf));
  const drift=[]; for(const [id,f] of Object.entries(summary.fingerprints||{})){const g=(prev.fingerprints||{})[id]; if(g&&['total','cash','cost','pnl'].some(k=>f[k]!==g[k]))drift.push({persona:id,was:g,now:f})}
  const p0=prev.timings&&prev.timings.api?prev.timings.api.p95:0, p1=summary.timings.api.p95, worse=!summary.partial&&prev.level===summary.level&&p0>0&&p1>p0*(1+LAB.regression.p95WorseBy)&&p1-p0>100;   // times of different levels are not comparable; under 100ms is this machine's noise
  return {previous:prev.runId,previousLevel:prev.level,previousCommit:prev.environment&&prev.environment.commit,sameLevel:prev.level===summary.level,
    newFailures:[...now].filter(k=>!was.has(k)),fixed:[...was].filter(k=>!now.has(k)&&ran.has(k)),stillFailing:[...now].filter(k=>was.has(k)),
    calcDrift:{count:drift.length,compared:Object.keys(summary.fingerprints||{}).filter(id=>(prev.fingerprints||{})[id]).length,sample:drift.slice(0,5)},
    p95:{was:p0,now:p1,worse},successRate:{was:prev.successRate,now:summary.successRate}};
}
// the quality's line over time, for the report and for the court
export function trend(n=10){return history().slice(-n).map(r=>({runId:r.runId,at:r.startedAt,level:r.level,commit:r.environment&&r.environment.commit,verdict:r.verdict&&r.verdict.code,users:r.users&&r.users.count,successRate:r.successRate,findings:(r.failing||[]).length,p95:r.timings&&r.timings.api&&r.timings.api.p95}))}

// which level a change calls for: 0 nothing to run, 1 quick, 2 extended, 3 the full lab (recommended only; never started by itself)
export function classify(files,lines=0){
  const R=LAB.regression, code=files.filter(f=>/^(server|shared|page|tools|tests)\//.test(f)||/^(package(-lock)?\.json|Dockerfile)$/.test(f));
  if(!code.length)return {level:0,why:'רק מסמכים או קבצים שהאתר לא מריץ',tests:[],full:false};
  const tests=new Set(); for(const f of code)for(const [pre,T] of Object.entries(R.unitTests))if(f.startsWith(pre))for(const t of T)tests.add(t);
  for(const f of code)if(/^tests\/.+\.test\.js$/.test(f)&&f!=='tests/browser.test.js')tests.add(f);
  const full=code.some(f=>R.fullWhen.includes(f))||lines>R.fullAboveLines;
  const onlyTests=code.every(f=>f.startsWith('tests/'));
  return {level:onlyTests?1:2,full,tests:[...tests],why:onlyTests?'רק בדיקות השתנו':full?'שינוי בליבה (הרשאות, שרת, תלויות) או שינוי גדול: מומלצת גם מעבדה מלאה':'שינוי בקוד שהאתר מריץ'};
}
