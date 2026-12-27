// The lab's own TikChik: the real server code, started in this process on 127.0.0.1 with a database file of its own.
// Nothing here can reach the live site: there is no address to set, the environment is stripped of every key before the
// server is loaded, and a connection to anything but this machine is refused and counted (config/safety-policy.json).
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import {randomBytes, createHash} from 'node:crypto';
import {SKILL, CFG} from '../personas/persona-generator.mjs';

export const ROOT=path.resolve(SKILL,'..','..','..');
export const RUNS=path.join(SKILL,'data','runs');
export const HISTORY=path.join(SKILL,'reports','history');
export const LAB=JSON.parse(fs.readFileSync(path.join(SKILL,'config','lab-config.json'),'utf8'));
export const repo=p=>pathToFileURL(path.join(ROOT,p)).href;
export const newRunId=()=>{const d=new Date(), z=n=>String(n).padStart(2,'0'); return `lab-${d.getFullYear()}${z(d.getMonth()+1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}-${randomBytes(2).toString('hex')}`};

// S2: never where production's marks are, never on a database outside the lab's folder
export function assertSafe(dbFile,env=process.env){
  const why=[];
  for(const k of ['RAILWAY_ENVIRONMENT','RAILWAY_VOLUME_MOUNT_PATH','RAILWAY_PROJECT_ID','RAILWAY_SERVICE_ID'])if(env[k])why.push(`${k} is set: this looks like the production host`);
  if(env.NODE_ENV==='production')why.push('NODE_ENV is production');
  if(!path.resolve(dbFile).startsWith(RUNS+path.sep))why.push('the database file is outside the lab\'s own folder: '+dbFile);
  if(why.length){const e=new Error('the lab refuses to start: '+why.join('; ')); e.safety=why; throw e}
  return true;
}
// S5: no key, token, password or mail setting survives into the server; AI, price pulls and jobs are off
export function cleanEnv(runDir,env=process.env){
  const removed=[]; for(const k of Object.keys(env))if(/KEY|TOKEN|SECRET|PASSWORD|SMTP|MAIL|VAPID|RESEND|DATABASE|DB_FILE|SITE_URL|ANTHROPIC|FINNHUB|FMP|TASE|MARKETAUX|OWNER_|WEBHOOK/i.test(k)){delete env[k]; removed.push(k)}
  Object.assign(env,{AI_OFF:'1',PULL_OFF:'1',JOBS:'0',RT:'0',NEWS_AI:'0',PILOT_MAX:'400',DATA_DIR:runDir,OWNER_EMAIL:'lab-owner@example.test',OWNER_PASSWORD:'Lab-'+randomBytes(9).toString('base64url')});
  return removed;
}
export const blocked=[];
const local=h=>!h||h==='localhost'||h==='127.0.0.1'||h==='::1'||h==='[::1]';
let guarded=false;
export function guards(){
  if(guarded)return; guarded=true;
  const real=globalThis.fetch;
  globalThis.fetch=async(u,o)=>{let h=''; try{h=new URL(typeof u==='string'?u:u.url||String(u)).hostname}catch(e){} if(local(h))return real(u,o);
    blocked.push({via:'fetch',host:h,at:new Date().toISOString()}); return new Response('{"error":"blocked by the lab"}',{status:503,headers:{'content-type':'application/json'}})};
  const connect=net.Socket.prototype.connect;
  net.Socket.prototype.connect=function(...a){let o=a[0]; if(Array.isArray(o))o=o[0];
    const host=o&&typeof o==='object'?(o.path?null:o.host):typeof o==='number'?(typeof a[1]==='string'?a[1]:null):null;
    if(local(host))return connect.apply(this,a);
    blocked.push({via:'socket',host:String(host),at:new Date().toISOString()}); process.nextTick(()=>this.destroy(new Error('blocked by the lab: '+host))); return this};
}

export const newsId=link=>createHash('sha1').update(String(link||'')).digest('hex').slice(0,12);
// the market the lab's users see: fixed prices (config/population-config.json), a fixed dollar, a few invented headlines
export function seedMarket(store,now=new Date()){
  const iso=now.toISOString(), day=iso.slice(0,10), U=CFG.universe, at=now.getTime()-5*60e3;
  store.setDoc('quotes/latest',{prices:Object.fromEntries(U.map(u=>[u[0],u[4]])),prev:Object.fromEntries(U.map(u=>[u[0],u[5]])),stale:{},usdIls:CFG.usdIls,
    meta:Object.fromEntries(U.map(u=>[u[0],{date:day,at,name:u[1],ccy:u[3]}])),fxLabel:'שער קבוע של המעבדה',prevLabel:'סגירה קודמת',priceLabel:'מחירים קבועים של המעבדה',
    source:'מעבדה סינתטית',updatedAt:iso,attemptAt:iso,live:false,bench:{SPX:{name:'S&P 500',px:5790,prev:5840,date:day,at},TA125:{name:'ת״א 125',px:2960,prev:2950,date:day,at}}},{silent:true});
  const h=n=>new Date(now.getTime()-n*3600e3).toISOString();
  const X=o=>({what:'w',type:'other',level:'imp',dir:'unclear',cert:'fact',kind:'news',aff:[],sectors:[],themes:[],regions:[],fac:[],secx:[],macro:false,unknown:'',more:'',st:'unknown',at:iso,...o});
  const co=[['NVDA','Nvidia beats estimates (lab)','earnings','pos','אנבידיה עקפה את התחזיות','nvda-lab-report'],['AAPL','Apple faces EU fine (lab)','regulation','neg','קנס לאפל באיחוד האירופי','apple-lab-fine'],
    ['XOM','Exxon raises output guidance (lab)','company','pos','אקסון מעלה את תחזית התפוקה','xom-lab-output'],['JPM','JPMorgan names new payments head (lab)','management','pos','ג׳יי.פי מורגן מינתה ראש חדש לתשלומים','jpm-lab-head'],
    ['KO','Coca-Cola recalls a product line (lab)','company','neg','קוקה קולה מחזירה מוצר מהמדפים','ko-lab-recall'],['RKLB','Rocket Lab launch slips (lab)','company','neg','שיגור של רוקט לאב נדחה','rklb-lab-slip']];
  const items=co.map(([sym,title],i)=>({title,link:'https://lab.example.test/news/'+sym.toLowerCase(),pub:'Lab Wire',at:h(2+i),syms:[sym]}));
  const gen=[['Fed holds rates steady (lab)','fed'],['OPEC+ agrees deeper output cut (lab)','opec']].map(([title,k],i)=>{const link='https://lab.example.test/world/'+k; return {title,link,pub:'Lab Wire',at:h(1+i),id:newsId(link),seen:h(1+i),src:'gen',syms:[]}});
  store.setDoc('research/news',{updatedAt:iso,items},{silent:true});
  store.setDoc('research/newsx',{updatedAt:iso,gen,by:{
    ...Object.fromEntries(co.map(([sym,,type,dir,he,ev],i)=>[newsId(items[i].link),X({he,what:he+'.',type,dir,ev,aff:[{sym,how:'direct',dir,why:'הידיעה על החברה עצמה'}],cc:['US']})])),
    [gen[0].id]:X({he:'הפד הותיר את הריבית',what:'הפד הותיר את הריבית ללא שינוי.',type:'macro_rates',level:'crit',dir:'mixed',ev:'fed-lab-hold',regions:['us'],themes:['rates','fed'],macro:true,fac:[{k:'rates',move:'unclear',why:'הריבית נשארה'}],sectors:['Finance'],secx:[{g:'Finance',via:'rates',dir:'mixed',why:'מרווחי הבנקים'}]}),
    [gen[1].id]:X({he:'אופ״ק+ מקצצת תפוקה',what:'אופ״ק+ הסכימה על קיצוץ.',type:'energy',level:'imp',dir:'pos',ev:'opec-lab-cut',cc:['SA'],regions:['middle_east'],themes:['oil'],fac:[{k:'oil',move:'up',why:'פחות היצע'}],sectors:['Energy'],secx:[{g:'Energy',via:'oil',dir:'pos',why:'מחיר נפט גבוה'}]})}},{silent:true});
  return {newsSyms:co.map(c=>c[0]),events:[...co.map(c=>c[5]),'fed-lab-hold','opec-lab-cut']};
}

export async function startLab({runId,build=false}){
  const runDir=path.join(RUNS,runId), dbFile=path.join(runDir,'lab.sqlite');
  assertSafe(dbFile); fs.mkdirSync(runDir,{recursive:true}); const removed=cleanEnv(runDir); guards();
  const {Store}=await import(repo('server/store.js')), {createApp,bootstrap}=await import(repo('server/index.js'));
  const siteDir=path.join(ROOT,'site');
  if(build||!fs.existsSync(path.join(siteDir,'index.html'))){const uni=path.join(ROOT,'shared','universe.json'), was=fs.existsSync(uni)?fs.readFileSync(uni):null;
    const {buildSite}=await import(repo('tools/build.js')); buildSite(ROOT); if(was)fs.writeFileSync(uni,was)}   // the build rewrites shared/universe.json, which is never committed
  const store=new Store(dbFile); bootstrap(store);
  // how long the database's calls take (the store's own methods, timed from outside; no change to the server's code)
  const db={}; for(const m of ['getDoc','setDoc','updateDoc','deleteDoc','listDocs','pathsUnder','allDocs','session','userByEmail','addUser']){const f=store[m].bind(store); db[m]=[];
    store[m]=(...a)=>{const t=performance.now(); try{return f(...a)}finally{if(db[m].length<60000)db[m].push(performance.now()-t)}}}
  const mails=[]; const app=createApp({store,siteDir,jobs:false,dataDir:runDir,mail:async m=>{mails.push({subject:m&&m.subject,at:new Date().toISOString()}); return {ok:false,lab:true}}});
  app.set('env','test');   // Express then keeps a refused request's stack out of the console; the answers are the same
  const invite='LAB'+randomBytes(6).toString('hex').toUpperCase(); store.setMeta('invite',JSON.stringify({code:invite,setAt:new Date().toISOString()}));
  const market=seedMarket(store);
  let impact={ran:false,why:''}; try{const {impactTask}=await import(repo('server/impact.js')); await impactTask(store,{now:new Date(),log:()=>{}}); impact={ran:true,why:''}}catch(e){impact={ran:false,why:String(e&&e.message||e).slice(0,200)}}
  const srv=await new Promise(r=>{const s=http.createServer(app); s.listen(0,'127.0.0.1',()=>r(s))});
  return {runId,runDir,dbFile,store,app,invite,market,impact,mails,removed,blocked,db,base:'http://127.0.0.1:'+srv.address().port,
    close:async()=>{await new Promise(r=>{srv.closeAllConnections&&srv.closeAllConnections(); srv.close(()=>r())}); try{store.close()}catch(e){}}};
}
