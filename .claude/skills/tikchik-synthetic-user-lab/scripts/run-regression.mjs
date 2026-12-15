#!/usr/bin/env node
// Testing after a change. Looks at what changed (this branch against origin/main, plus what is not committed; when
// there is nothing, the last commit), decides the level, runs the unit tests of what changed and then the lab.
//   node run-regression.mjs              the level the change calls for (1 or 2); the full lab is recommended, not started
//   node run-regression.mjs --level 2    a level by choice
//   node run-regression.mjs --full       the full lab (level 3): all 200 users and the whole load ladder
//   node run-regression.mjs --base <ref> compare with another commit       --dry  say what would run, run nothing
// exit code: 0 passed, 1 failed, 2 not tested enough, 3 could not run
import {spawnSync, execSync} from 'node:child_process';
import path from 'node:path';
import {ROOT, LAB} from '../engines/lab-server.mjs';
import {classify} from '../engines/regression-engine.mjs';

const A=process.argv.slice(2), opt=k=>{const i=A.indexOf('--'+k); return i<0?null:(A[i+1]&&!A[i+1].startsWith('--')?A[i+1]:true)};
const git=c=>{try{return execSync('git '+c,{cwd:ROOT,stdio:['ignore','pipe','ignore']}).toString().trim()}catch(e){return ''}};
let base=opt('base')&&opt('base')!==true?opt('base'):git('merge-base HEAD origin/main')||'HEAD~1';
let files=[...new Set([...git(`diff --name-only ${base} HEAD`).split('\n'),...git('status --porcelain').split('\n').map(l=>l.slice(3).trim())].filter(Boolean))];
if(!files.length){base='HEAD~1'; files=git('diff --name-only HEAD~1 HEAD').split('\n').filter(Boolean)}
const lines=git(`diff --shortstat ${base}`).match(/(\d+) insertion|(\d+) deletion/g)?.reduce((t,s)=>t+parseInt(s),0)||0;
const C=classify(files,lines), level=opt('full')?3:opt('level')&&opt('level')!==true?+opt('level'):C.level;
console.log(JSON.stringify({comparedWith:base,changedFiles:files.length,changedLines:lines,decision:C,running:level?`level ${level}: ${LAB.levels[String(level)].about}`:'nothing'},null,1));
if(C.full&&level<3)console.log('\nהשינוי נוגע בליבה או גדול: מומלץ להריץ גם מעבדה מלאה (run-regression.mjs --full). היא לא מתחילה מעצמה.');
if(opt('dry')||!level)process.exit(0);
// the unit tests of what changed (level 1), or all of them (level 2 and up), as npm test runs them
const tests=level>=2?null:C.tests;
if(tests===null||tests.length){const r=tests===null?spawnSync('npm',['test'],{cwd:ROOT,stdio:'inherit',shell:true}):spawnSync(process.execPath,['--disable-warning=ExperimentalWarning','--test',...tests],{cwd:ROOT,stdio:'inherit'});
  if(r.status!==0){console.error('\nבדיקות היחידה נכשלו: המעבדה לא רצה על קוד שבדיקות היחידה שלו אדומות.'); process.exit(1)}}
const {runLab}=await import('../engines/test-runner.mjs'), r=await runLab({level:String(level)});
console.log('\n'+(await import('node:fs')).readFileSync(r.md,'utf8').split('\n## תרחישים')[0].trim()+'\n\nהדוח המלא: '+path.relative(process.cwd(),r.md));
process.exit(r.verdict.code==='pass'?0:r.verdict.code==='fail'?1:2);
