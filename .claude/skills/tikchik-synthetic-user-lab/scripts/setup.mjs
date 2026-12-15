#!/usr/bin/env node
// Is the lab ready to run here? Starts nothing and writes nothing.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadPopulation, SKILL} from '../personas/persona-generator.mjs';
import {ROOT, RUNS, LAB, assertSafe} from '../engines/lab-server.mjs';
import {history} from '../engines/regression-engine.mjs';
import {SCENARIOS} from '../engines/test-runner.mjs';

export async function readiness(){
  const out={ready:true,problems:[],node:process.version}, bad=m=>{out.ready=false; out.problems.push(m)};
  const [maj,min]=process.versions.node.split('.').map(Number); if(maj<22||(maj===22&&min<5))bad('Node 22.5 or newer is needed (node:sqlite)');
  for(const f of ['server/index.js','server/store.js','tests/page-src.js','page/live.html','tools/build.js'])if(!fs.existsSync(path.join(ROOT,f)))bad('not a TikChik checkout: '+f+' is missing');
  if(!fs.existsSync(path.join(ROOT,'node_modules','express')))bad('node_modules is missing: run npm ci');
  const {pop,valid,savedMatches,saved}=loadPopulation(); out.population={count:pop.users.length,distribution:pop.meta.distribution,valid:valid.ok,problems:valid.problems,file:saved?(savedMatches?'matches the seed':'differs from the seed: run generate'):'not written (optional: run generate)'}; if(!valid.ok)bad('the population is not valid');
  try{assertSafe(path.join(RUNS,'x','lab.sqlite')); out.safety='the gate is open: no production marks in this environment'}catch(e){out.safety=e.message; bad(e.message)}
  out.scenarios=SCENARIOS.map(s=>({id:s,present:fs.existsSync(path.join(SKILL,'scenarios',s,'index.mjs'))})); if(out.scenarios.some(s=>!s.present))bad('a scenario file is missing');
  try{const pw=await import('playwright'); const exe=pw.chromium.executablePath(); out.browser=fs.existsSync(exe)?'chromium is installed':'no bundled chromium; the lab will try Edge or Chrome (PW_CHANNEL=msedge)'}catch(e){out.browser='playwright is missing: the browser scenario will be marked not run'}
  out.siteBuilt=fs.existsSync(path.join(ROOT,'site','index.html'));
  const H=history(); out.history={runs:H.length,last:H.length?{runId:H[H.length-1].runId,level:H[H.length-1].level,verdict:H[H.length-1].verdict&&H[H.length-1].verdict.code}:null};
  out.levels=Object.fromEntries(Object.entries(LAB.levels).map(([k,v])=>[k,v.about]));
  return out;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){const r=await readiness(); console.log(JSON.stringify(r,null,1)); process.exit(r.ready?0:3)}
