#!/usr/bin/env node
// The lab's one entry: node scripts/run-lab.mjs <command>
//   (none) | check     is the lab ready: Node, the population, the browser, the safety gate, past runs
//   generate           write personas/population.json (200 users from the seed)
//   smoke              six users, every scenario, a short load step (a few minutes)
//   run [--level 1|2|3] [--users N] [--only a,b] [--no-ux] [--keep]     default level 2; level 3 is the full lab
//   load [--steps 1,5,20,50,100,200]                                     the load ladder alone
//   regression [...]   the level the changed files call for (scripts/run-regression.mjs)
//   report [run id] [--court]      where the latest report is, and its summary
//   cleanup <run id> [--purge]     remove one run's synthetic users from a kept database
//   stop               ask the run in progress to end at its next action
// exit code: 0 passed, 1 failed, 2 not tested enough, 3 the lab itself could not run
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE=path.dirname(fileURLToPath(import.meta.url)), A=process.argv.slice(2), cmd=A[0]&&!A[0].startsWith('--')?A[0]:'check';
const opt=k=>{const i=A.indexOf('--'+k); return i<0?null:(A[i+1]&&!A[i+1].startsWith('--')?A[i+1]:true)};
const code=v=>v.code==='pass'?0:v.code==='fail'?1:2;
try{
  if(cmd==='check'){const {readiness}=await import('./setup.mjs'); const r=await readiness(); console.log(JSON.stringify(r,null,1)); process.exit(r.ready?0:3)}
  else if(cmd==='generate'){process.exit(spawnSync(process.execPath,[path.join(HERE,'generate-users.mjs'),...A.slice(1)],{stdio:'inherit'}).status)}
  else if(cmd==='regression'){process.exit(spawnSync(process.execPath,['--disable-warning=ExperimentalWarning',path.join(HERE,'run-regression.mjs'),...A.slice(1)],{stdio:'inherit'}).status)}
  else if(cmd==='cleanup'){process.exit(spawnSync(process.execPath,['--disable-warning=ExperimentalWarning',path.join(HERE,'cleanup.mjs'),...A.slice(1)],{stdio:'inherit'}).status)}
  else if(cmd==='smoke'||cmd==='run'||cmd==='load'){
    const {runLab}=await import('../engines/test-runner.mjs'), steps=opt('steps')?String(opt('steps')).split(',').map(Number).filter(n=>n>0):null;
    const o=cmd==='smoke'?{level:'smoke'}:cmd==='load'?{level:'3',loadOnly:true,load:steps||[1,5,20,50,100,200],users:Math.max(...(steps||[200]))}:{level:String(opt('level')||'2')};
    if(opt('users'))o.users=+opt('users'); if(opt('only'))o.only=String(opt('only')).split(','); if(opt('no-ux'))o.ux=0; if(opt('keep'))o.keep=true;
    const r=await runLab(o);
    console.log('\n'+fs.readFileSync(r.md,'utf8').split('\n## תרחישים')[0].trim()+'\n\nהדוח המלא: '+r.md); process.exit(code(r.verdict))}
  else if(cmd==='report'){const {HISTORY}=await import('../engines/lab-server.mjs'); const id=A[1]&&!A[1].startsWith('--')?A[1]:(fs.existsSync(path.join(HISTORY,'LATEST'))?fs.readFileSync(path.join(HISTORY,'LATEST'),'utf8').trim():null);
    if(!id||!fs.existsSync(path.join(HISTORY,id,'report.md'))){console.log('אין עדיין דוח. להריץ: node '+path.relative(process.cwd(),path.join(HERE,'run-lab.mjs'))+' smoke'); process.exit(3)}
    const f=path.join(HISTORY,id,opt('court')?'court-brief.md':'report.md'); console.log(fs.readFileSync(f,'utf8')+'\n\n'+f); const {trend}=await import('../engines/regression-engine.mjs'); console.log('\nמגמה:'); console.table(trend(10)); process.exit(0)}
  else if(cmd==='stop'){const {RUNS}=await import('../engines/lab-server.mjs'); const d=fs.existsSync(RUNS)?fs.readdirSync(RUNS).filter(x=>fs.existsSync(path.join(RUNS,x,'lab.sqlite'))).sort().pop():null;
    if(!d){console.log('no run in progress'); process.exit(0)} fs.writeFileSync(path.join(RUNS,d,'STOP'),new Date().toISOString()); console.log('asked '+d+' to stop at its next action'); process.exit(0)}
  else{console.log(fs.readFileSync(fileURLToPath(import.meta.url),'utf8').split('\n').slice(1,13).join('\n')); process.exit(3)}
}catch(e){console.error(e&&e.safety?'SAFETY: '+e.message:e&&e.stack||e); process.exit(3)}
