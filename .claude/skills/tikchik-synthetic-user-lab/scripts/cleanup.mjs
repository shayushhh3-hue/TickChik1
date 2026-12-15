#!/usr/bin/env node
// Remove one run's synthetic users, and nothing else. A user goes only when the address ends with @example.test AND the
// user's own lab document says is_synthetic with this run's id. Shared documents, the owner and anyone else stay.
// usage: node cleanup.mjs <run id> [--purge]     (--purge also deletes the run's database file)
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export function cleanupRun(store,runId,domain='example.test'){
  const mine=u=>{if(u.role==='owner'||!u.email.endsWith('@'+domain))return false; const d=store.getDoc(`data/users/${u.id}/lab`); return d.exists&&d.data&&d.data.is_synthetic===true&&d.data.synthetic_run_id===runId};
  let users=0, docs=0;
  for(const u of store.users().filter(mine)){
    for(const p of [...store.pathsUnder('data/users/'+u.id),'watch/'+u.id,'seen/'+u.id]){if(store.getDoc(p).exists){store.deleteDoc(p); docs++}}
    store.removeUser(u.id); users++}
  return {runId,users,docs,left:store.users().filter(mine).length};
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
  const {RUNS,assertSafe,repo}=await import('../engines/lab-server.mjs');
  const runId=process.argv[2], purge=process.argv.includes('--purge');
  if(!runId||!/^lab-[0-9a-f-]+$/.test(runId)){console.error('usage: cleanup.mjs <run id> [--purge]   (the id is in the report: lab-YYYYMMDD-HHMMSS-xxxx)'); process.exit(2)}
  const dir=path.join(RUNS,runId), db=path.join(dir,'lab.sqlite'); assertSafe(db);
  if(!fs.existsSync(db)){console.log(`nothing to clean: ${runId} has no database (a run deletes its own unless it was started with --keep)`); process.exit(0)}
  const {Store}=await import(repo('server/store.js')), store=new Store(db), r=cleanupRun(store,runId); store.close();
  if(purge)for(const f of fs.readdirSync(dir))if(/^lab\.sqlite/.test(f))fs.rmSync(path.join(dir,f));
  console.log(JSON.stringify({...r,purged:purge},null,1));
}
