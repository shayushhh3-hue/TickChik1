// TEMPORARY (28.12, removed after one reading of the log): the facts behind "can the headless Chromium run with its
// sandbox on and not as root on Railway". It changes nothing: it reads who the server runs as and who owns the data
// folder, and a child process, as the image's user "node" (uid 1000) with none of the server's keys in its environment,
// launches Chromium once with the sandbox on and once without it, opens an empty page and closes.
import fs from 'node:fs';
import {execFile} from 'node:child_process';

const child=sandbox=>`import('playwright').then(async({chromium})=>{const b=await chromium.launch({chromiumSandbox:${sandbox},args:['--disable-dev-shm-usage']});const p=await b.newPage();await p.goto('data:text/html,<title>ok</title>');console.log('launched Chromium '+b.version()+', title '+await p.title()+', uid '+process.getuid());await b.close()}).catch(e=>{console.log('FAILED '+String(e&&e.message||e).replace(/\\s+/g,' ').slice(0,700));process.exit(1)})`;
const run=(sandbox,who)=>new Promise(done=>{
  const env={PATH:process.env.PATH,PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH||'',HOME:'/tmp',TZ:process.env.TZ||''};
  try{execFile(process.execPath,['-e',child(sandbox)],{cwd:process.cwd(),timeout:60e3,env,...who},(e,out,err)=>done(String(out||'').trim().slice(0,800)||('no output: '+String(e&&e.message||err||'').replace(/\s+/g,' ').slice(0,500))))}
  catch(e){done('could not start the child: '+String(e&&e.message||e))}
});
export async function sandboxProbe({log=()=>{},dataDir='/data',dbFile=''}={}){
  const rd=p=>{try{return fs.readFileSync(p,'utf8').trim()}catch(e){return 'none'}};
  const st=p=>{try{const s=fs.statSync(p); return `${s.uid}:${s.gid} ${(s.mode&0o7777).toString(8)}`}catch(e){return 'none'}};
  const S=rd('/proc/self/status'), of=k=>(S.match(new RegExp(k+':\\s*(\\S+)'))||[])[1]||'?';
  log(`sandbox probe: the server is uid ${process.getuid?process.getuid():'?'}, CapEff ${of('CapEff')}, CapBnd ${of('CapBnd')}, Seccomp ${of('Seccomp')}, NoNewPrivs ${of('NoNewPrivs')}, kernel ${rd('/proc/sys/kernel/osrelease')}, unprivileged_userns_clone ${rd('/proc/sys/kernel/unprivileged_userns_clone')}, max_user_namespaces ${rd('/proc/sys/user/max_user_namespaces')}, ${dataDir} is ${st(dataDir)}, the database file is ${st(dbFile)}`);
  const node={uid:1000,gid:1000};
  log('sandbox probe, as uid 1000 with the sandbox on: '+await run(true,node));
  log('sandbox probe, as uid 1000 without the sandbox: '+await run(false,node));
}
