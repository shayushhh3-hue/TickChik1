// תיק צ׳יק – the server. One Node process on Railway: serves the site, keeps the documents in SQLite, signs people in
// with e-mail and password, answers the page's data calls, forwards צ׳יקו to צ׳יקו with the server's key, refreshes
// prices on demand, and runs the scheduled jobs in-process. Nothing secret reaches the browser.
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {randomBytes, createHash, timingSafeEqual} from 'node:crypto';
import {sendMail, sendMailR, mailNote, esc as mesc, mailReady, mailFromOwnDomain, kindsOf} from './mail.js';
import {weakPw, WEAK} from './weakpw.js';
import {Store, canRead, canWrite, isShared, partnerView, ownerLike, isOwner, symsOfUser, symSince, symDocOk, seenOfUser} from './store.js';
import {newsxReadNow} from './newsx.js';
import {storyOf} from './story.js';
import {ecocalTask, MACRO_KEYS} from './ecocal.js';
import {insidersTask,INS_DOC} from './insiders.js';
import {pulseTask} from './pulse.js';
import {impactTask, impactForUser, impactHistory, impactPast, impactRelRun} from './impact.js';
import {refreshQuotes} from '../shared/pxjob.js';
import {reconcileSplits} from '../shared/splits.js';
import {confirmSplits} from './fmp.js';
import {yahooSearch, yahooChart, nasdaqQuote, tickerFor, mayaFund, mayaFundSeries} from '../shared/quotes.js';
import {ipoTask, ipoStale} from './ipos.js';
import {ilSymsFresh, ilSchedLoad, ilxOf} from './ilsyms.js';
import {startJobs, pullOff} from './jobs.js';
import {runsSetup, runLog, deployOnStart} from './admin/runs.js';
import {cspState, cspReport} from './csp.js';
import {smokeOnStart, recheckOnStart, restoreOnStart} from './control.js';
import {qaOnStart} from './agents.js';
import {boardOnDeploy, boardPast} from './admin/board.js';
import {startRt} from './rt.js';
import {spineForget} from './spine.js';
import {closesFor,longClosesFor} from './tasks.js';
import {logoStore} from './logos.js';
import {researchTask, newsFor, tick as rsTick, usable as rsUsable, queueResearch, defaultUniverse} from './research.js';
import {buildSite} from '../tools/build.js';
import {ilParts} from '../shared/market.js';
import {backupStatus, backupNow, backupPeek, backupRestore} from './backup.js';
import {benchFresh} from './bench.js';
import {selfCheckNote} from './pxwatch.js';
import {healthCheck} from './health.js';
import {vapid, devices, addDevice, dropDevice, pushTo, putDevices} from './push.js';
import {waiting, challengeOf, checkNew, checkUse, deviceName} from './passkey.js';
import {totpMatch, newSecret, otpUri, newBackupCodes, codeHash} from './totp.js';
import {communityRoutes} from './community.js';
import {billSchema, billingHook, billingRoutes, billOpen, credit} from './billing.js';
import {adminSchema, audit, authEvent, touch, backfillActive, can as canMc, coOwner} from './admin/core.js';
import {adminRoutes} from './admin/routes.js';
import {reqMeter, startOps} from './admin/ops.js';
import {startRadar} from './admin/intel.js';
import {catalog as mcCatalog, LEAVE} from './admin/metrics.js';
import {setCounterStore, bump, aiMeter} from './admin/counter.js';
import {meterYahoo} from './admin/yahoo.js';
import {etfTask} from './etf.js';
import {scrubAnswer} from './advice.js';

const HERE=path.dirname(fileURLToPath(import.meta.url));
const ROOT=path.resolve(HERE,'..');
const env=process.env;
// Railway tells the service where its Volume is mounted; use that, whatever path was typed when it was added
const DATA_DIR=env.RAILWAY_VOLUME_MOUNT_PATH||env.DATA_DIR||'/data';
// on Railway without a Volume, everything written is lost at the next deploy
const PERSIST=!env.RAILWAY_ENVIRONMENT||!!env.RAILWAY_VOLUME_MOUNT_PATH;
const PORT=+env.PORT||3000;
const OWNER_EMAIL=String(env.OWNER_EMAIL||'').trim().toLowerCase();
const ALLOWED_MODELS=String(env.ALLOWED_MODELS||'claude-haiku-5-5,claude-sonnet-5-5').split(',').map(s=>s.trim()).filter(Boolean);
// Reading uploaded files (statements, screenshots, pasted reports) uses the strongest model there is, in this order: when
// the first is not open to the key, is overloaded, has reached its rate limit, or declines, the next one reads (the
// owner's choice, 14.10.2026).
// Only file reading may use these; צ׳יקו's chat stays on ALLOWED_MODELS.
const FILE_MODELS=String(env.FILE_MODELS||'claude-fable-5-1,claude-opus-5-5').split(',').map(s=>s.trim()).filter(Boolean);
// the quick read of a file, which the strongest model checks: it streams the same way, with no next model
const FILE_QUICK_MODELS=String(env.FILE_QUICK_MODELS||'claude-haiku-5-5').split(',').map(s=>s.trim()).filter(Boolean);
const ANTHROPIC=(env.ANTHROPIC_BASE_URL||'https://api.anthropic.com')+'/v1/messages';
// Claude limits: what one partner may use per day (the owner is not limited), and the shape of one request. A statement
// counts once: the quick read that runs next to the strongest model's read has a cap of its own, of the same size.
const AI_DAILY=Math.max(0,Math.floor(+(env.AI_DAILY_LIMIT??40)));
// a partner's calls at once, as the owner's: five files read at once (each a quick read and a check), and room for the
// chat and for a translation of the page (two calls at once)
const AI_MAX_TOKENS=8192, AI_MAX_TURNS=12, AI_MAX_IMAGES=12, AI_MAX_SYSTEM=4000, AI_MAX_INFLIGHT=16;
// these models think before they answer (always on), and the thinking counts in the answer's length: more room, more time
// Railway keeps a request open up to 15 minutes while data flows: one read gets 12 minutes, and all the models together 14
const AI_MAX_TOKENS_FILES=32000, AI_FILE_TIMEOUT=12*60*1000, AI_FILE_BUDGET=14*60*1000;
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);

// 6.12 (the owner: "תכבה גם את צ'יקו"): AI_OFF=1 on the server and nothing here asks Claude at all. Every caller already
// has its way without a key (צ׳יקו says it is off, the readings go by rules), so the key is dropped once, before any of them
export const aiOff=(e=process.env)=>/^(1|on|true|yes)$/i.test(String(e.AI_OFF||'').trim());
// 15.12 (the audit, P1-7): one IPv6 customer holds a whole /64, so the brakes count it as one address (a new address for
// every guess used to pass them); an IPv4 address, also written inside IPv6, is itself
export const ipKey=ip=>{ip=String(ip||'?'); if(!ip.includes(':')||/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip))return ip; const [a,b='']=ip.split('::'), h=a?a.split(':'):[], t=b?b.split(':'):[];
  return [...h,...Array(Math.max(0,8-h.length-t.length)).fill('0'),...t].slice(0,4).join(':').toLowerCase()+'::/64'};
const USER_ROOM=10*1024*1024;   // 31.12 (task 20): see noRoom
export function createApp({store,siteDir,jobs=true,dataDir=DATA_DIR,mail=sendMail}={}){
  if(aiOff())delete env.ANTHROPIC_API_KEY;
  const app=express();
  // 1.11: the management center's tables (audit, sign-ins, activity, counters) and the counters' store
  adminSchema(store); billSchema(store); setCounterStore(store); meterYahoo(store); if(!store.getMeta('countersSince'))store.setMeta('countersSince',JSON.stringify(new Date().toISOString()));
  app.disable('x-powered-by');
  app.set('trust proxy',1);
  // 8.11: the security headers on every answer (the plan's security review): HSTS in production, no sniffing, no framing,
  // a strict referrer, no camera or location (the microphone is the site's own alone, for the community's live voice room), and a content-security policy. The page is one file with
  // inline scripts and bundled libraries, so the policy runs in report-only mode first: the browsers send what an
  // enforced policy would have blocked to /api/csp-report, the security screen shows it, and CSP_ENFORCE=1 enforces it.
  const PROD=env.NODE_ENV==='production'||!!env.RAILWAY_ENVIRONMENT;
  const CSP="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; report-uri /api/csp-report";
  // 9.11: enforced or report-only by itself (server/csp.js), looked at once a minute
  let CSPM={mode:'report',at:0}; const cspMode=()=>{const t=Date.now(); if(t-CSPM.at>60e3){try{CSPM={mode:cspState(store,{env}).mode,at:t}}catch(e){CSPM.at=t}} return CSPM.mode};
  app.use((req,res,next)=>{res.setHeader('x-content-type-options','nosniff'); res.setHeader('x-frame-options','DENY'); res.setHeader('referrer-policy','strict-origin-when-cross-origin'); res.setHeader('permissions-policy','camera=(), microphone=(self), geolocation=(), payment=(), usb=()');
    if(PROD)res.setHeader('strict-transport-security','max-age=15552000; includeSubDomains'); res.setHeader(cspMode()==='enforce'?'content-security-policy':'content-security-policy-report-only',CSP); next()});
  // 15.12 (the audit, P1-8): this address answers before the limiter of /api (a browser's report carries no header of ours), so it has its own: 20 a minute an address
  const CR=new Map();
  app.post('/api/csp-report',(req,res,next)=>{const k=ipKey(req.ip), t=Date.now(); if(CR.size>5000)CR.clear(); let c=CR.get(k); if(!c||t-c.t>60e3){c={t,n:0}; CR.set(k,c)} if(++c.n>20)return res.status(204).end(); next()},express.json({type:()=>true,limit:'20kb'}),(req,res)=>{try{const r=(req.body&&(req.body['csp-report']||req.body))||{}; const L=JSON.parse(store.getMeta('cspReports')||'[]');
    const item={at:new Date().toISOString(),directive:String(r['violated-directive']||r['effective-directive']||r.effectiveDirective||'').slice(0,80),blocked:String(r['blocked-uri']||r.blockedURL||'').slice(0,160),doc:String(r['document-uri']||r.documentURL||'').replace(/^https?:\/\/[^/]+/,'').slice(0,80),ua:String(req.headers['user-agent']||'').slice(0,60)};
    item.who=createHash('sha256').update(String(ipKey(req.ip)||'?')).digest('hex').slice(0,12);   /* 28.12 (the security pass): two addresses of one IPv6 network counted as two senders */ void L; if(cspReport(store,item,{env,onRevert:it=>{CSPM.at=0; runLog(store,{kind:'incident',state:'failed',name:'csp',he:'מדיניות תוכן (CSP)',note:`הדפדפן חסם ${it.directive} ← ${it.blocked||'inline'} בדף ${it.doc||'/'}; המדיניות חזרה למצב דיווח בלבד ל-7 ימים`,link:'/admin#security'})}}))CSPM.at=0}catch(e){} res.status(204).end()});
  // 2.12 (the security review): 14MB was read on every route before any check; now only where files and backups come
  const jBig=express.json({limit:'14mb'}), jDoc=express.json({limit:'3mb'}), jSmall=express.json({limit:'300kb'});
  app.use((req,res,next)=>(/^\/api\/(ask|db\/import|backup\/restore|support)(\/|$)/.test(req.path)?jBig:/^\/api\/(db\/docs?|admin)(\/|$)/.test(req.path)?jDoc:jSmall)(req,res,next));

  // ---- sessions ----
  const COOKIE='tc_sid';
  const parseCookies=req=>Object.fromEntries((req.headers.cookie||'').split(';').map(s=>s.trim()).filter(Boolean).map(s=>{const i=s.indexOf('='); let v=s.slice(i+1); try{v=decodeURIComponent(v)}catch(e){} return [s.slice(0,i),v]}));   // 31.12: a broken cookie ("%zz") is read as it is; it used to answer 500 to every request
  const setCookie=(res,sid,maxAge)=>res.setHeader('Set-Cookie',`${COOKIE}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${env.NODE_ENV==='production'||env.RAILWAY_ENVIRONMENT?'; Secure':''}`);
  // 1.11: a suspended account is signed out everywhere (its sessions end when it is suspended, and an old one is refused
  // here too); each signed-in request marks the person's day of activity (once a minute at most)
  app.use((req,res,next)=>{req.sid=parseCookies(req)[COOKIE]||null; req.user=req.sid?store.session(req.sid):null; if(req.user&&req.user.status==='suspended'&&req.user.role!=='owner')req.user=null; if(req.user)touch(store,req.user); next()});
  // 30.12 (command 14 of 19): the fictional test user sees every screen, and nothing of it reaches a person: no writing in the
  // community, no inquiry, no device for messages, no payment. Its screens' counts are not kept either
  app.use('/api',(req,res,next)=>{if(!req.user||!req.user.test||req.method==='GET')return next(); if(req.path==='/ev')return res.json({ok:true,n:0});
    if(/^\/(community|support|push|pay)(\/|$)/i.test(req.path)&&req.path!=='/community/prefs')return res.status(403).json({error:{code:'test_user',message:'זה משתמש בדיקה פיקטיבי: הוא רואה הכול, אבל לא מפרסם, לא שולח הודעות ולא משלם.'}}); next()});
  const needUser=(req,res,next)=>req.user?next():res.status(401).json({error:{code:'not_granted',message:'not signed in'}});
  const needOwner=(req,res,next)=>ownerLike(req.user)?next():res.status(403).json({error:{code:'not_granted',message:'owner only'}});
  // 11.11 (the owners, Shay and Ori): the old routes check the management center's permissions (before, any admin had
  // them all, even with them taken away), and an account is touched only by whom it may be: the owner's by the owner
  // alone; an admin's, and a partner's password, by an owner (the owner, or a co-owner: an admin the owner gave
  // "sensitive", which only the owner gives). Before, any admin could reset the owner's password and sign in as the owner
  const needP=p=>(req,res,next)=>canMc(req.user,p)?next():res.status(403).json({error:{code:'permission_denied',message:'אין הרשאה לפעולה הזו.'}});
  const mayTouch=(actor,t)=>!!actor&&!!t&&(t.role==='owner'?actor.role==='owner'&&actor.id===t.id:t.role==='admin'?coOwner(actor):canMc(actor,'users'));
  const noTouch=res=>res.status(403).json({error:{code:'permission_denied',message:'רק הבעלים יכולים לשנות את החשבון הזה.'}});
  // 31.12 (task 20): a password a manager gave has to be changed first. Only the page asked for it; the server answered everything
  const FIRST=new Set(['/me','/password','/logout','/version']);
  app.use('/api',(req,res,next)=>{if(!req.user||!req.user.must_change||FIRST.has(req.path))return next(); res.status(403).json({error:{code:'must_change',message:'צריך לבחור סיסמה משלך לפני שממשיכים. רענן את הדף.'}})});
  billingHook(app,store,{log});   // 30.12: Cardcom's server has no header of ours
  // state-changing calls must come from the page itself (a custom header no cross-site form can send)
  app.use('/api',(req,res,next)=>{if(req.method!=='GET'&&req.headers['x-tc']!=='1')return res.status(403).json({error:{code:'invalid_argument',message:'missing header'}});next()});
  app.use('/api',(req,res,next)=>{res.setHeader('cache-control','no-store');next()});
  // 8.11: a ceiling per address on the API (the page itself needs a few dozen requests a minute; the stream is one
  // connection): 400 a minute, then 429 until the minute passes. The sign-in has its own, tighter brake above.
  const RPM=+env.API_RPM>0?+env.API_RPM:400, RL=new Map(); setInterval(()=>{const t=Date.now(); for(const [k,v] of RL)if(t-v.t0>60e3)RL.delete(k)},30e3).unref();
  app.use('/api',(req,res,next)=>{if(req.path==='/db/stream')return next(); const ip=req.ip||'?', t=Date.now(); let v=RL.get(ip); if(!v||t-v.t0>60e3){v={t0:t,n:0}; RL.set(ip,v)} v.n++;
    if(v.n>RPM){if(v.n===RPM+1)bump('rt_429','api',1); return res.status(429).json({error:{code:'rate_limited',message:'יותר מדי בקשות מהכתובת הזו. נסה שוב בעוד דקה.'}})} next()});
  reqMeter(app);   // 1.11: the time and the server errors of every request, per area (the management center's health)

  // ---- sign in / out ----
  const tries=new Map(); // ip -> [timestamps], a soft brake on guessing passwords and invite codes
  // 1.12 (the security review): a success used to clear the address's count, so 11 guesses at one account and a sign-in to
  // one's own started over, without end. Now the address's count only runs out with time, and each account has its own:
  // 8 misses in 15 minutes stop guessing at that account from anywhere (its own success clears it)
  const brake=req=>{const ip=ipKey(req.ip), now=Date.now(), L=(tries.get(ip)||[]).filter(t=>now-t<10*60*1000); tries.set(ip,L); return {over:L.length>=12,miss:()=>L.push(now),clear:()=>{}}};
  // 2.12 (the security review): 8 misses at an account from anywhere locked its owner out too (anyone who knew the address
  // could keep the owner away). Now 8 misses stop that account from that address; the account as a whole stops only after
  // 60 misses in 15 minutes (from many addresses), and its own success from an address clears that address's count
  const acctTries=new Map(), win=(k,n,ms=15*60*1000)=>{const now=Date.now(), L=(acctTries.get(k)||[]).filter(t=>now-t<ms); if(L.length)acctTries.set(k,L); else acctTries.delete(k); return {L,now,over:L.length>=n}};
  const acctBrake=(email,ip)=>{const e=String(email||'').trim().toLowerCase(), k1='e:'+e+'|'+(ip||'?'), k2='e:'+e, a=win(k1,8), b=win(k2,60);
    return {over:a.over||b.over,miss:()=>{a.L.push(a.now); acctTries.set(k1,a.L); b.L.push(b.now); acctTries.set(k2,b.L)},clear:()=>acctTries.delete(k1)}};
  const TOO_MANY={error:{code:'rate_limited',message:'יותר מדי ניסיונות. נסה שוב בעוד כמה דקות.'}};
  app.post('/api/login',(req,res)=>{
    const b0=brake(req); if(b0.over)return res.status(429).json(TOO_MANY);
    const {email,password}=req.body||{}; const ab=acctBrake(email,ipKey(req.ip)); if(ab.over)return res.status(429).json(TOO_MANY); const u=store.userByEmail(email);
    const b={miss:()=>{b0.miss();ab.miss()},clear:()=>ab.clear()};
    const ev={email,ip:req.ip,ua:req.headers['user-agent']};
    if(!u||!store.checkPassword(u,password)){b.miss(); authEvent(store,{...ev,user:u,ok:false,reason:u?'bad_password':'unknown_email'}); return res.status(401).json({error:{code:'bad_login',message:'המייל או הסיסמה לא נכונים.'}})}
    enter(req,res,u,b,ev,'password');
  });
  // 30.12: what follows a right password or a right fingerprint is one: a suspended account, the two-step code, the session
  function enter(req,res,u,b,ev,how,ticket){
    if(u.status==='suspended'&&u.role!=='owner'){authEvent(store,{...ev,user:u,ok:false,reason:'suspended'}); return res.status(403).json({error:{code:'suspended',message:'החשבון מושעה. אפשר לפנות למנהל האתר.'}})}
    const tf=store.totpOf(u.id);
    // 20.12 (round 2, U-10): "on" alone decides. A secret that does not open (TOTP_KEY missing or changed) used to let the
    // password in by itself; now only a backup code opens such an account
    if(tf&&tf.on&&env.TWOFA_OFF!=='1'){const code=String((req.body||{}).code||'').trim();
      if(!code){authEvent(store,{...ev,user:u,ok:false,reason:'need_code'}); return res.status(401).json({error:{code:'need_code',message:'הקלד את הקוד מאפליקציית האימות.',...(ticket?{ticket:ticket()}:{})}})}
      // 18.12 (the court, T-18, SEC-05): 10 wrong codes an hour per account, from any address (the password is already known
      // to whoever is here, so the limit cannot lock out someone who does not have it)
      // 22.12 (round 2, U-23, SEC2-08): a backup code has a limit of its own, so 10 wrong app codes do not lock out a person who
      // still has one; and the 10th wrong app code sends the account's owner a mail: somebody has the password
      const six=/^\d{6}$/.test(code.replace(/\s/g,'')), twk=(six?'t:':'tb:')+u.id, tw=win(twk,10,36e5); if(tw.over){authEvent(store,{...ev,user:u,ok:false,reason:'code_limit'}); return res.status(429).json(TOO_MANY)}
      const k=tf.secret&&six?totpMatch(tf.secret,code,{after:tf.last}):-1;
      if(!tf.secret)log('two-step: the secret of '+u.id+' does not open (is TOTP_KEY missing or changed?); only a backup code is accepted');
      if(k>=0)store.totpUsed(u.id,k); else if(!store.totpBackupUse(u.id,codeHash(code))){b.miss(); tw.L.push(tw.now); acctTries.set(twk,tw.L); authEvent(store,{...ev,user:u,ok:false,reason:'bad_code'});
        if(six&&tw.L.length===10)sendMailR({to:u.email,subject:'תיק צ׳יק – ניסיונות כניסה לחשבון שלך',text:'בשעה האחרונה הוקלדו 10 קודים שגויים של האימות הדו-שלבי בכניסה לחשבון שלך, אחרי סיסמה נכונה. אם זה לא היית אתה, כדאי להחליף סיסמה עכשיו. קוד גיבוי עדיין מכניס.',html:'<p dir="rtl">בשעה האחרונה הוקלדו 10 קודים שגויים של האימות הדו-שלבי בכניסה לחשבון שלך, אחרי סיסמה נכונה.</p><p dir="rtl">אם זה לא היית אתה, כדאי להחליף סיסמה עכשיו. קוד גיבוי עדיין מכניס.</p>'}).then(r=>log('two-step: 10 wrong codes, mail '+(r.ok?'sent':r.reason)),()=>{}); return res.status(401).json({error:{code:'bad_code',message:'הקוד לא נכון, או שכבר השתמשו בו. נסה את הקוד הבא באפליקציה.'}})}}
    b.clear(); const sid=store.newSession(u.id,req.headers['user-agent']); setCookie(res,sid,30*86400); authEvent(store,{...ev,user:u,ok:true,reason:tf&&tf.on?'2fa':how});
    res.json({ok:true,me:me(u)}); return true;
  }
  // 30.12 (the command "טביעת אצבע בכניסה"): sign-in with a fingerprint, a face or the device's PIN. It stands in for the
  // password alone: the two-step code is still asked. A failure here is not counted against the password's tries (a
  // signature cannot be guessed), so a finger that does not work never locks the person out
  const PK=waiting(), PKT=waiting(), pkSite=req=>{try{return new URL(siteBase(req)).origin}catch(e){return ''}}, NO_SITE={error:{code:'no_site',message:'הכניסה בטביעת אצבע לא זמינה בכתובת הזו.'}};
  const PK_OLD={error:{code:'expired',message:'עבר הזמן. נסה שוב, או היכנס עם מייל וסיסמה.'}};
  app.post('/api/passkey/ask',(req,res)=>{const o=pkSite(req); if(!o)return res.status(503).json(NO_SITE); res.json({challenge:PK.add({}),rpId:new URL(o).hostname})});
  app.post('/api/passkey/login',(req,res)=>{const B=req.body||{}, ev={ip:req.ip,ua:req.headers['user-agent']};
    if(B.ticket){const b0=brake(req); if(b0.over)return res.status(429).json(TOO_MANY); const t=PKT.get(B.ticket), u=t&&store.userById(t.uid); if(!u||!store.passkey(t.id))return res.status(401).json(PK_OLD);
      if(enter(req,res,u,b0,{...ev,email:u.email},'passkey',()=>B.ticket)===true)PKT.take(B.ticket); return}
    const w=PK.take(challengeOf(B.clientData)); if(!w||w.uid)return res.status(401).json(PK_OLD);
    const k=store.passkey(B.id), u=k&&store.userById(k.uid);
    if(!u)return res.status(401).json({error:{code:'unknown_key',message:'טביעת האצבע הזו כבר לא מחוברת לחשבון. היכנס עם מייל וסיסמה, ואפשר להפעיל אותה מחדש.'}});
    try{const r=checkUse(B,k,pkSite(req)); store.passkeyUsed(k.id,r.count)}
    catch(e){log('passkey refused:',u.id,e.message); authEvent(store,{...ev,email:u.email,user:u,ok:false,reason:'bad_passkey'}); return res.status(401).json({error:{code:'bad_passkey',message:'הזיהוי לא התקבל. היכנס עם מייל וסיסמה.'}})}
    enter(req,res,u,{miss(){},clear(){}},{...ev,email:u.email},'passkey',()=>PKT.add({uid:u.id,id:k.id}))});
  // on and off, by the person alone: adding a device needs the password, removing one does not
  app.get('/api/passkeys',needUser,(req,res)=>res.json({items:store.passkeys(req.user.id)}));
  app.post('/api/passkeys/ask',needUser,(req,res)=>{const b=brake(req); if(b.over)return res.status(429).json(TOO_MANY); const o=pkSite(req); if(!o)return res.status(503).json(NO_SITE);
    if(!store.checkPassword(req.user,String((req.body||{}).password||''))){b.miss(); return res.status(400).json({error:{code:'bad_login',message:'הסיסמה לא נכונה.'}})}
    const L=store.passkeys(req.user.id); if(L.length>=10)return res.status(400).json({error:{code:'full',message:'כבר מחוברים 10 מכשירים. הסר אחד כדי להוסיף.'}});
    res.json({challenge:PK.add({uid:req.user.id}),rpId:new URL(o).hostname,user:{id:req.user.id,email:req.user.email},have:L.map(x=>x.id)})});
  app.post('/api/passkeys',needUser,(req,res)=>{const B=req.body||{}, w=PK.take(challengeOf(B.clientData)); if(!w||w.uid!==req.user.id)return res.status(400).json(PK_OLD);
    try{const r=checkNew(B,pkSite(req)); store.passkeyAdd(req.user.id,{id:String(B.id),pub:String(B.pub),count:r.count,name:deviceName(req.headers['user-agent'])})}
    catch(e){log('passkey not added:',req.user.id,e.message); return res.status(400).json({error:{code:'bad_passkey',message:'ההפעלה לא הצליחה במכשיר הזה. הכניסה עם סיסמה ממשיכה לעבוד.'}})}
    audit(store,{user:req.user,action:'passkey.on',target:req.user.id,ip:req.ip}); res.json({ok:true,items:store.passkeys(req.user.id)})});
  app.delete('/api/passkeys/:id',needUser,(req,res)=>{if(store.passkeyDrop(req.user.id,req.params.id))audit(store,{user:req.user,action:'passkey.off',target:req.user.id,ip:req.ip}); res.json({ok:true,items:store.passkeys(req.user.id)})});
  // ---- sign-up with the owner's invite code (no code set = sign-up closed) ----
  const invite=()=>{try{const v=JSON.parse(store.getMeta('invite')||'null');return v&&v.code?v:null}catch(e){return null}};
  const norm=c=>String(c||'').trim().toUpperCase().replace(/[\s-]/g,'');
  const sameCode=(a,b)=>{const x=createHash('sha256').update(norm(a)).digest(), y=createHash('sha256').update(norm(b)).digest(); return timingSafeEqual(x,y)};
  const TERMS_V='pilot-2026-12-31';   // the text of site/terms.html and the pilot's limits in the sign-up form (site/runtime.js, 20.12) that a sign-up agrees to; change it when that text changes
  app.post('/api/register',(req,res)=>{
    {const j=res.json.bind(res); res.json=o=>{bump('signup',(o&&o.error&&o.error.code)||'ok'); return j(o)}}   // 18.12 (the court, T-29): each try and its outcome, no person
    const b=brake(req); if(b.over)return res.status(429).json(TOO_MANY);
    const inv=invite(); if(!inv)return res.status(403).json({error:{code:'closed',message:'ההרשמה סגורה כרגע. בקש מבעל הדף קוד הזמנה.'}});
    const {email,password,code,name,agree}=req.body||{};
    // 15.12 (the audit, P0-11): no account without agreeing to the terms; which text was agreed to is kept with the sign-up's record
    if(agree!==true)return res.status(400).json({error:{code:'no_consent',message:'כדי להירשם צריך לאשר את תנאי השימוש והפרטיות.'}});
    // 29.12: a person's own invitation code opens the sign-up too, while the owner keeps it open (the pilot's limit below holds)
    const by=sameCode(code,inv.code)?null:store.refOwner(norm(code));
    if(!sameCode(code,inv.code)&&(!by||by.status==='suspended')){b.miss();return res.status(403).json({error:{code:'bad_code',message:'קוד ההזמנה לא נכון.'}})}
    // 18.12 (the court, T-02; the owner: up to 20 at first): a closed pilot. The owner's own account is not counted, and the
    // partners he adds himself are his choice; PILOT_MAX in Railway changes the number
    if(store.users().filter(x=>x.role!=='owner').length>=(env.PILOT_MAX!=null&&String(env.PILOT_MAX).trim()!==''?+env.PILOT_MAX:20))return res.status(403).json({error:{code:'full',message:'הפיילוט מלא כרגע. אין מקום פנוי להרשמה.'}});
    if(weakPw(password,email))return res.status(400).json(WEAK);
    let u; try{u=store.addUser({email,name:String(name||'').slice(0,60),password,role:'friend',mustChange:false})}
    catch(e){if(e.message!=='exists')b.miss(); return res.status(400).json({error:{code:e.message,message:{bad_email:'כתובת מייל לא תקינה.',short_password:'סיסמה של 8 תווים לפחות.',exists:'הכתובת כבר רשומה. אפשר להיכנס איתה.'}[e.message]||e.message}})}
    // 16.12 (the court, T-14): an account opened with the invite code starts with its own empty seen list. Without it, the
    // symbols it listed before its first look were counted from 1970 and opened what had been written about them before:
    // that somebody else holds them. (The partners the owner adds himself keep the first-look rule of 2.12.)
    store.setDoc('seen/'+u.id,{at:{}},{silent:true}); if(by)store.refSet(u.id,by.id);
    b.clear(); const sid=store.newSession(u.id,req.headers['user-agent']); setCookie(res,sid,30*86400);
    log('new sign-up:',u.id); audit(store,{user:u,action:'user.register',target:u.id,detail:{via:by?'friend':'invite',terms:TERMS_V},ip:req.ip});
    // 21.12 (audit F03): the owner's note of a sign-up was thrown away when it failed; now its result is on the page's
    // mail record (system/mail, kind "signup") and in the log
    sendMailR({subject:'תיק צ׳יק – נרשם משתמש חדש',text:`${u.email} נרשם לאתר עם קוד ההזמנה.\nאפשר לראות ולהסיר משתמשים בעמוד "משתמשים ושותפים".`,html:`<p dir="rtl"><b>${mesc(u.email)}</b> נרשם לאתר עם קוד ההזמנה.</p><p dir="rtl">אפשר לראות ולהסיר משתמשים בעמוד "משתמשים ושותפים".</p>`}).then(r=>{mailNote(store,'signup',r.ok?'sent':r.reason)},e=>{log('sign-up mail failed:',e.message); mailNote(store,'signup','failed')});
    res.json({ok:true,me:me(u)});
  });
  // the owner sets, replaces or closes the invite code
  const CODE_ABC='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const newCode=()=>[...randomBytes(8)].map(x=>CODE_ABC[x%CODE_ABC.length]).join('');
  app.get('/api/ref',needUser,(req,res)=>{const n=store.refCount(req.user.id); res.json({code:store.refCode(req.user.id,newCode),n,reward:n>=2?'month':n?'half':null,open:!!invite(),...(billOpen()?{left:Math.min(100,credit(store,req.user.id))}:{})})});
  app.get('/api/invite',needP('users'),(req,res)=>{const v=invite(); res.json({code:v?v.code:null,setAt:v?v.setAt:null})});
  app.post('/api/invite',needP('users'),(req,res)=>{let c=norm((req.body||{}).code); if(c&&!/^[A-Z0-9]{6,24}$/.test(c))return res.status(400).json({error:{code:'invalid_argument',message:'קוד של 6 עד 24 אותיות באנגלית וספרות.'}});
    if(!c)c=newCode(); const v={code:c,setAt:new Date().toISOString()}; store.setMeta('invite',JSON.stringify(v)); audit(store,{user:req.user,action:'invite.set',target:'invite',ip:req.ip}); res.json(v)});
  app.delete('/api/invite',needP('users'),(req,res)=>{store.setMeta('invite','null'); audit(store,{user:req.user,action:'invite.close',target:'invite',ip:req.ip}); res.json({ok:true})});
  // 25.11 (the owner: "תוסיף אופציה של שכחתי את הסיסמה"): a forgotten password is chosen anew through the account's own
  // e-mail. /api/forgot sends a link of one use, good for 30 minutes (its token is kept hashed, in meta reset:<id>); the
  // answer is the same whether the address is known or not, so nobody learns who has an account, and one letter goes
  // out in two minutes. The link is built from the site's own address (SITE_URL, or Railway's domain), never from the
  // request's Host. /api/reset takes the token and a password: every session of that account ends, the two-step
  // sign-in stays as it was, and nobody is signed in by it. Both sit behind the sign-in's brake and are audited
  const RESET_MIN=30, canMail=()=>mail!==sendMail||(mailReady()&&mailFromOwnDomain());   // 2.12: Resend's own sender reaches the account's owner only: no "sent" to anyone else
  const siteBase=req=>{const s=String(env.SITE_URL||'').trim().replace(/\/+$/,''); if(/^https?:\/\/[^\s/]+/.test(s))return s; const d=String(env.RAILWAY_PUBLIC_DOMAIN||'').trim(); if(/^[a-z0-9.-]+$/i.test(d))return 'https://'+d;
    const h=String(req.headers.host||''); return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h)?'http://'+h:''};
  app.post('/api/forgot',async(req,res)=>{
    const b=brake(req); if(b.over)return res.status(429).json(TOO_MANY); b.miss();
    const base=siteBase(req); if(!canMail()||!base)return res.status(503).json({error:{code:'no_mail',message:'האתר לא מוגדר לשליחת מיילים, ולכן אי אפשר לשלוח קישור. פנה לבעל האתר כדי לקבל סיסמה חדשה.'}});
    const email=String((req.body||{}).email||'').trim().toLowerCase(), u=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?store.userByEmail(email):null, OK={ok:true,minutes:RESET_MIN}, ev={email,ip:req.ip,ua:req.headers['user-agent']};
    if(!u||u.test||(u.status==='suspended'&&u.role!=='owner')){authEvent(store,{...ev,user:u,ok:false,reason:u?'reset_suspended':'reset_unknown'}); return res.json(OK)}
    let cur=null; try{cur=JSON.parse(store.getMeta('reset:'+u.id)||'null')}catch(e){}
    if(cur&&cur.at&&Date.now()-Date.parse(cur.at)<2*60*1000)return res.json(OK);
    const tok=randomBytes(32).toString('hex'), link=`${base}/?reset=${u.id}.${tok}`;
    store.setMeta('reset:'+u.id,JSON.stringify({h:createHash('sha256').update(tok).digest('hex'),at:new Date().toISOString(),exp:Date.now()+RESET_MIN*60*1000}));
    audit(store,{user:u,action:'password.reset_ask',target:u.id,ip:req.ip});
    let sent=false; try{sent=await mail({to:[u.email],subject:'תיק צ׳יק – בחירת סיסמה חדשה',
      text:`ביקשת לבחור סיסמה חדשה לחשבון שלך בתיק צ׳יק.\nהקישור תקף ל-${RESET_MIN} דקות ולשימוש אחד:\n${link}\n\nלא ביקשת? אפשר להתעלם מהמייל הזה. הסיסמה לא השתנתה.`,
      html:`<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#14122E"><p>ביקשת לבחור סיסמה חדשה לחשבון שלך בתיק צ׳יק.</p><p><a href="${link}" style="display:inline-block;background:#7C3AED;color:#fff;padding:11px 20px;border-radius:10px;text-decoration:none;font-weight:bold">לבחירת סיסמה חדשה</a></p><p>הקישור תקף ל-${RESET_MIN} דקות ולשימוש אחד.</p><p style="color:#5F5D7C">לא ביקשת? אפשר להתעלם מהמייל הזה. הסיסמה לא השתנתה.</p></div>`})}catch(e){log('reset mail failed:',e.message)}
    // 2.12: a letter that did not go out is on the record (the answer stays the same, so nobody learns who has an account)
    if(sent===false){log('reset mail not sent'); audit(store,{user:u,action:'password.reset_mail_failed',target:u.id,ip:req.ip})}
    res.json(OK)});
  app.post('/api/reset',(req,res)=>{
    const b=brake(req); if(b.over)return res.status(429).json(TOO_MANY);
    const {token,password}=req.body||{}, m=/^([A-Za-z0-9_]{1,64})\.([0-9a-f]{64})$/.exec(String(token||'')), BAD={error:{code:'bad_token',message:'הקישור לא תקף, או שעבר זמנו. אפשר לבקש קישור חדש.'}};
    if(!m){b.miss(); return res.status(400).json(BAD)}
    let cur=null; try{cur=JSON.parse(store.getMeta('reset:'+m[1])||'null')}catch(e){}
    const hb=Buffer.from(String((cur&&cur.h)||''),'hex'), good=!!cur&&cur.exp>Date.now()&&hb.length===32&&timingSafeEqual(createHash('sha256').update(m[2]).digest(),hb), u=good?store.userById(m[1]):null;
    if(!u||(u.status==='suspended'&&u.role!=='owner')){b.miss(); return res.status(400).json(BAD)}
    if(weakPw(password,u.email))return res.status(400).json(WEAK);
    try{store.setPassword(u.id,password)}catch(e){return res.status(400).json({error:{code:e.message,message:'סיסמה של 8 תווים לפחות.'}})}
    store.setMeta('reset:'+u.id,'null'); store.endSessions(u.id); store.passkeyDrop(u.id);   // 30.12: a new password starts clean: a device somebody else added does not stay
    b.clear();
    audit(store,{user:u,action:'password.reset',target:u.id,ip:req.ip}); authEvent(store,{user:u,email:u.email,ok:true,reason:'reset',ip:req.ip,ua:req.headers['user-agent']});
    res.json({ok:true,email:u.email})});
  app.post('/api/logout',(req,res)=>{if(req.sid)store.endSession(req.sid);setCookie(res,'',0);res.json({ok:true})});
  // 31.12 (task 20): a lost phone, a computer left signed in: every session of this person ends, this one too, and no
  // device gets their alerts until it is switched on again. The password and the fingerprint devices stay
  app.post('/api/logout/all',needUser,(req,res)=>{store.endSessions(req.user.id); putDevices(store,req.user.id,[]); audit(store,{user:req.user,action:'session.end_all',target:req.user.id,ip:req.ip}); setCookie(res,'',0); res.json({ok:true})});
  // 8.11: a partner or an admin deletes their own account: their documents, their watch list, their devices, their
  // sessions and the user row, after their password; the owner cannot (the site is theirs). Audited by e-mail only.
  app.post('/api/me/delete',needUser,(req,res)=>{const b=brake(req); if(b.over)return res.status(429).json(TOO_MANY);
    const u=store.userById(req.user.id); if(!u)return res.status(401).json({error:{code:'not_granted',message:'not signed in'}});
    if(u.role==='owner')return res.status(403).json({error:{code:'owner',message:'בעל האתר לא יכול למחוק את החשבון שלו מכאן'}});
    if(!store.checkPassword(u,String((req.body||{}).password||''))){b.miss(); return res.status(401).json({error:{code:'bad_password',message:'הסיסמה לא נכונה'}})}
    if(!u.test){const w=String((req.body||{}).why||''); bump('leave',LEAVE[w]&&w!=='none'?w:'none')}   // 18.12 (the court, T-29): one reason, from a fixed list, no person
    try{for(const p of store.pathsUnder('data/users/'+u.id))store.deleteDoc(p); store.deleteDoc('watch/'+u.id); try{putDevices(store,u.id,[])}catch(e){}
      audit(store,{user:{id:u.id,email:u.email},action:'user.selfdelete',target:u.email,detail:{note:'המשתמש מחק את החשבון שלו'},ip:req.ip}); store.removeUser(u.id); setCookie(res,'',0); res.json({ok:true})}
    catch(e){log('self delete failed:',e&&e.message||e); res.status(500).json({error:{code:'failed',message:'המחיקה לא הושלמה'}})}});
  // 31.12 (task 18): the end of "מחק את כל הנתונים שלי": what the page may not delete itself, asked for after its own documents
  // are gone. seen/<id> is emptied as at a sign-up, not deleted: with no list at all, the next security added opens what was written before it
  // The page calls it first too: data/users/<id>/wiped marks the moment, and a page that was opened before it (another device, still
  // holding the old portfolio) may not save any more: the save was accepted, since a deleted document has no version to compare
  const wipedOf=id=>store.getDoc('data/users/'+id+'/wiped').updatedAt||'';
  const notWiped=(req,res,next)=>wipedOf(req.user.id)===String(req.get('x-tc-w')||'')?next():res.status(409).json({error:{code:'wiped',message:'הנתונים נמחקו במכשיר אחר'}});
  app.post('/api/me/wipe',needUser,(req,res)=>{const id=req.user.id; store.setDoc('data/users/'+id+'/wiped',{});
    store.setDoc('seen/'+id,{at:{}},{silent:true}); spineForget(store,id); if(isOwner(req.user))store.deleteDoc('alerts/live'); else store.db.prepare('delete from meta where k=?').run('live:'+id);
    res.json({ok:true})});
  // 31.10: owner is the one person whose documents are portfolio/main and the rest; an admin manages the site (manage)
  // but invests apart, in their own area, like a partner
  const me=u=>({id:u.id,email:u.email,name:u.name||'',owner:isOwner(u),admin:u.role==='admin',manage:ownerLike(u),mc:canMc(u,'view'),mustChange:!!u.must_change,...(wipedOf(u.id)?{wiped:wipedOf(u.id)}:{}),
    ...(u.test?{test:true}:{}),...(()=>{const d=u.role==='friend'&&!u.test?Math.ceil((Date.parse(u.created_at)+7*864e5-Date.now())/864e5):0; return d>0?{trial:d}:{}})()});   // 29.12 (the owner): a week's trial, counted from the sign-up. Nothing closes after it until there are plans
  // 30.10: the page's version (the built page's hash), so a page left open (a phone's tab, the icon on the home screen)
  // learns that a new one is out and reloads instead of running the old one for days
  let VER={m:0,v:''}; const verOf=()=>{try{const f=path.join(siteDir,'index.html'), st=fs.statSync(f); if(st.mtimeMs!==VER.m)VER={m:st.mtimeMs,v:createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0,12)}}catch(e){} return VER.v};
  app.get('/api/version',(req,res)=>res.json({v:verOf()})); app.locals.verOf=verOf;
  // 30.10: notifications to the phone: the public key, this person's devices (how many), switch a device on or off, a test
  // 30.10: a partner's own e-mails: whether sending works for them, the kinds they may have, what happened last
  app.get('/api/mail/me',needUser,(req,res)=>{let last={}; try{last=(JSON.parse(store.getMeta('mail:'+req.user.id)||'{}').last)||{}}catch(e){}
    res.json({ready:mailReady(),ownDomain:mailFromOwnDomain(),kinds:req.user.role==='owner'?null:kindsOf(req.user),last,to:req.user.role==='owner'?null:String(req.user.email||'').replace(/^(.).*(@.*)$/,'$1…$2')})});
  app.get('/api/push',needUser,(req,res)=>res.json({key:vapid(store).publicKey,n:devices(store,req.user.id).length}));
  app.post('/api/push/sub',needUser,(req,res)=>addDevice(store,req.user.id,req.body&&req.body.sub,{ua:req.headers['user-agent']})?res.json({ok:true,n:devices(store,req.user.id).length}):res.status(400).json({error:{code:'invalid_argument',message:'bad subscription'}}));
  app.post('/api/push/unsub',needUser,(req,res)=>res.json({ok:true,removed:dropDevice(store,req.user.id,String(req.body&&req.body.endpoint||''))}));
  app.post('/api/push/test',needUser,async(req,res)=>{const n=await pushTo(store,req.user.id,{title:'תיק צ׳יק',body:'בדיקה: ההתראות לטלפון עובדות. כך תיראה התראה על מחיר שנחצה, יום חריג או ידיעה קריטית.',url:'./',tag:'test'},{log}).catch(()=>0); res.json({sent:n})});
  app.get('/api/me',(req,res)=>res.json(req.user?{me:me(req.user),...(ownerLike(req.user)?{persist:PERSIST}:{})}:{me:null,signup:!!invite()}));
  app.post('/api/password',needUser,(req,res)=>{const {old,password}=req.body||{}; if(!store.checkPassword(req.user,old))return res.status(400).json({error:{code:'bad_login',message:'הסיסמה הנוכחית לא נכונה.'}});
    if(req.user.must_change&&store.checkPassword(req.user,password))return res.status(400).json({error:{code:'same_password',message:'זו הסיסמה שקיבלת. בחר סיסמה אחרת.'}});
    if(weakPw(password,req.user.email))return res.status(400).json(WEAK);
    try{store.setPassword(req.user.id,password)}catch(e){return res.status(400).json({error:{code:e.message,message:'סיסמה של 8 תווים לפחות.'}})} store.endSessionsBut(req.user.id,req.sid); store.passkeyDrop(req.user.id); audit(store,{user:req.user,action:'password.change',target:req.user.id,ip:req.ip}); /* 28.12 (the security pass): a changed password, two-step on and off and a restore are on the record */ res.json({ok:true})});

  // ---- two-step sign-in, for each user on their own: set up (a new secret, not on yet), switch on with a first code
  // (the backup codes come back once), switch off with the password and a code ----
  app.get('/api/2fa',needUser,(req,res)=>{const t=store.totpOf(req.user.id)||{}; res.json({on:!!t.on,backupLeft:(t.backup||[]).length,override:env.TWOFA_OFF==='1'})});
  app.post('/api/2fa/setup',needUser,(req,res)=>{const t=store.totpOf(req.user.id); if(t&&t.on)return res.status(400).json({error:{code:'already_on',message:'האימות הדו-שלבי כבר פועל.'}});
    const secret=newSecret(); store.totpPending(req.user.id,secret); res.json({secret,uri:otpUri(secret,req.user.email)})});
  app.post('/api/2fa/enable',needUser,(req,res)=>{const b=brake(req); if(b.over)return res.status(429).json(TOO_MANY); const t=store.totpOf(req.user.id);
    if(!t||!t.secret)return res.status(400).json({error:{code:'no_setup',message:'צריך להתחיל מההתחלה: "להפעיל".'}});
    const k=totpMatch(t.secret,(req.body||{}).code); if(k<0){b.miss();return res.status(400).json({error:{code:'bad_code',message:'הקוד לא נכון. בדוק שהשעה בטלפון נכונה, והקלד את הקוד שמופיע עכשיו.'}})}
    const codes=newBackupCodes(); store.totpEnable(req.user.id,codes.map(codeHash),k); store.endSessionsBut(req.user.id,req.sid); b.clear(); log('two-step sign-in on:',req.user.id); audit(store,{user:req.user,action:'2fa.on',target:req.user.id,ip:req.ip}); res.json({ok:true,codes})});
  app.post('/api/2fa/disable',needUser,(req,res)=>{const b=brake(req); if(b.over)return res.status(429).json(TOO_MANY); const {password,code}=req.body||{}, t=store.totpOf(req.user.id);
    if(!t||!t.on){store.totpOff(req.user.id);return res.json({ok:true})}
    if(!store.checkPassword(req.user,password)){b.miss();return res.status(400).json({error:{code:'bad_login',message:'הסיסמה לא נכונה.'}})}
    const k=totpMatch(t.secret,code,{after:t.last}); if(k<0&&!store.totpBackupUse(req.user.id,codeHash(code))){b.miss();return res.status(400).json({error:{code:'bad_code',message:'הקוד לא נכון.'}})}
    store.totpOff(req.user.id); b.clear(); log('two-step sign-in off:',req.user.id); audit(store,{user:req.user,action:'2fa.off',target:req.user.id,ip:req.ip}); res.json({ok:true})});
  app.post('/api/2fa/backup',needUser,(req,res)=>{const b=brake(req); if(b.over)return res.status(429).json(TOO_MANY); const t=store.totpOf(req.user.id); if(!t||!t.on)return res.status(400).json({error:{code:'off',message:'האימות הדו-שלבי לא פועל.'}});
    const k=totpMatch(t.secret,(req.body||{}).code,{after:t.last}); if(k<0){b.miss();return res.status(400).json({error:{code:'bad_code',message:'הקוד לא נכון.'}})}
    const codes=newBackupCodes(); store.totpEnable(req.user.id,codes.map(codeHash),k); res.json({ok:true,codes})});

  // ---- users (the owner opens the door) ----
  app.get('/api/users',needP('users'),(req,res)=>res.json({users:store.users({test:true})}));   // 31.12 (task 20): the test user is shown here too, marked
  app.post('/api/users',needP('users'),(req,res)=>{try{const {email,name,password}=req.body||{}; /* 31.12 (task 20): these only: "test" in the request hid the account from the list */ if(weakPw(password,email))return res.status(400).json(WEAK);
    const u=store.addUser({email,name,password,role:'friend',mustChange:true}); store.setDoc('seen/'+u.id,{at:{}},{silent:true}); /* 20.12 (round 2, U-09): as a sign-up with the code */ audit(store,{user:req.user,action:'user.add',target:u.id,detail:{email:u.email},ip:req.ip}); res.json({user:me(u)})}catch(e){res.status(400).json({error:{code:e.message,message:{bad_email:'כתובת מייל לא תקינה.',short_password:'סיסמה של 8 תווים לפחות.',exists:'הכתובת כבר רשומה.'}[e.message]||e.message}})}});
  // 16.12 (the audit): no one sets another person's password, the owner neither: that was a way to sign in as a partner
  // and read his portfolio, against the terms ("התיק שלך גלוי רק לך"). A forgotten password is reset by its owner, by e-mail
  // (/api/forgot); one's own is changed with the old one (/api/password)
  // 31.10: an admin runs the site as the owner does: roles too. There is still one owner, whose role nobody changes
  app.post('/api/users/:id/role',needP('users'),(req,res)=>{
    {const t=store.userById(req.params.id); if(t&&t.role!=='owner'&&(!mayTouch(req.user,t)||((req.body||{}).role==='admin'&&!coOwner(req.user))))return noTouch(res)}   // 11.11: an admin is made by an owner
    try{const before=(store.userById(req.params.id)||{}).role, u=store.setRole(req.params.id,(req.body||{}).role); store.endSessions(u.id); audit(store,{user:req.user,action:'user.role',target:u.id,detail:{before,after:u.role},ip:req.ip}); res.json({ok:true,role:u.role})}catch(e){res.status(400).json({error:{code:e.message,message:e.message}})}});
  app.delete('/api/users/:id',needP('users'),(req,res)=>{const u=store.userById(req.params.id); if(!u)return res.status(404).json({error:{code:'not_found'}}); if(u.role==='owner')return res.status(400).json({error:{code:'invalid_argument',message:'אי אפשר להסיר את בעל הדף.'}}); if(u.id===req.user.id)return res.status(400).json({error:{code:'invalid_argument',message:'אי אפשר להסיר את עצמך.'}});
    if(!mayTouch(req.user,u))return noTouch(res);
    store.removeUser(u.id); for(const p of store.pathsUnder('data/users/'+u.id))store.deleteDoc(p); store.deleteDoc('watch/'+u.id); audit(store,{user:req.user,action:'user.remove',target:u.id,detail:{email:u.email,role:u.role},ip:req.ip}); res.json({ok:true})});

  // 1.11: the moves between the screens and the time on each, sent by the page every minute or so: counted per day and
  // cohort (an account younger than 30 days or not), never per person. Only known shapes, capped
  app.post('/api/ev',needUser,(req,res)=>{const b=req.body||{}, ok=k=>/^[a-z0-9_-]{1,24}$/.test(k), cohort=Date.now()-Date.parse(req.user.created_at)<30*864e5?'new':'vet'; let n=0;
    for(const [k,v] of Object.entries(b.nav||{}).slice(0,40)){const [a,c]=k.split('>'); if(ok(a)&&ok(c)&&a!==c&&+v>0){bump('nav',a+'>'+c,Math.min(50,+v|0),{cohort}); n++}}
    for(const [k,v] of Object.entries(b.dwell||{}).slice(0,40))if(ok(k)&&+v>0){bump('dwell',k,Math.min(3600,Math.round(+v)),{cohort}); n++}
    // 18.12 (the court, T-29): the screens' errors, counted and in the log; digits and anything like a ticker are cut out
    for(const x of (Array.isArray(b.err)?b.err:[]).slice(0,5)){const sc=ok(String(x&&x.s||''))?x.s:'?', m=String(x&&x.m||'').replace(/[0-9][0-9.,]*/g,'#').replace(/\b[A-Z]{1,5}(\.[A-Z]{1,2})?\b/g,'X').replace(/[^\x20-\x7E\u0590-\u05FF]/g,'').slice(0,120); if(!m)continue;
      bump('jserr',sc+'|'+m,1,{cohort}); log(`page error (${sc}, ${cohort}): ${m}`); n++}
    res.json({ok:true,n})});

  // ---- documents ----
  const badPath=p=>!p||p.length>400||!/^[A-Za-z0-9_.\-@:]+(\/[A-Za-z0-9_.\-@:]+)*$/.test(p);
  // 5.12 (speed): one read, for /api/db/doc and for /api/db/docs (many in one request). quick: a document that needs a slow
  // step first (the bench, the Israeli list, a chart fetched from outside) answers {later:true} instead, so one slow document
  // does not hold the rest; the page then asks for it alone. Answers [status, body]
  const readDoc=async(user,p,quick=false)=>{if(badPath(p)||p.split('/').length%2)return [400,{error:{code:'invalid_argument',message:'bad path'}}];
    if(!canRead(user,p))return [403,{error:{code:'permission_denied',message:'no access'}}];
    if(quick&&(p==='research/bench'||p==='research/ilsyms'))return [200,{later:true}];
    if(p==='research/bench'){try{await Promise.race([benchFresh(store),new Promise(r=>setTimeout(r,15000))])}catch(e){}}
    if(p==='research/ilsyms'){try{await Promise.race([ilSymsFresh(store),new Promise(r=>setTimeout(r,20000))])}catch(e){}}
    let d=store.getDoc(p), hid;
    // 2.12 (the security review, high): a security's own documents say that someone holds or follows it. Anyone but the
    // owner gets them for their own securities (and the public list) only; any other gets the answer of a security no one
    // holds: no research, and a chart fetched now
    {const sk=/^(research\/s_|quotes\/c_)(.+)$/.exec(p); if(sk&&d.exists&&!isOwner(user)){let uni=null; try{uni=new Set(((store.getDoc('research/universe').data||{}).keys||defaultUniverse()).map(s=>String(s).replace(':','_').replace(/[^A-Za-z0-9_.\-]/g,'_')))}catch(e){}
      if(!symDocOk(store,user,sk[2],d.updatedAt,uni)){if(sk[1]==='research/s_')return [200,{exists:false,data:null,id:p.slice(p.lastIndexOf('/')+1)}]; hid=d.data||{}; d={exists:false,data:null,id:p.slice(p.lastIndexOf('/')+1)}}}}
    // a chart nobody has asked for yet: fetched now, kept for next time (the nightly run keeps the followed ones fresh)
    const m=p.match(/^quotes\/c_((?:TLV_|IDX_)?[A-Z0-9.\-]{1,12})$/);
    // 24.11: a security of another exchange whose symbol the night's series do not cover (0700.HK, RELIANCE.NS) is fetched
    // again when its saved chart is 20 hours old
    const far=m&&d.exists&&d.data&&!d.data.missing&&/^[A-Z0-9][A-Z0-9\-]{0,8}\.[A-Z]{1,3}$/.test(m[1])&&!/^[A-Z][A-Z.\-]{0,5}$/.test(m[1])&&Date.now()-new Date(d.data.updatedAt)>20*36e5;
    if(m&&(!d.exists||far||(d.data&&d.data.missing&&Date.now()-new Date(d.data.updatedAt)>(d.data.soft?36e5:7*864e5)))){
      if(quick)return [200,{later:true}];
      const key=m[1].replace(/^TLV_/,'TLV:').replace(/^IDX_/,'IDX:'); try{const doc=await chartOnce(key); if(hid&&doc.updatedAt===hid.updatedAt)return [200,d]; /* the kept copy, not one fetched now: it would say that somebody follows it */ return [200,{exists:true,data:doc,id:'c_'+m[1]}]}catch(e){}}
    return [200,d.exists?{...d,data:partnerView(store,user,p,d.data)}:d]};
  app.get('/api/db/doc',needUser,async(req,res)=>{const [s,b]=await readDoc(req.user,String(req.query.path||'')); res.status(s).json(b)});
  // the page's reads of one moment together (paths=a,b,c; a path holds no comma), each answered as /api/db/doc would: {docs:{path:{s,b}}}
  app.get('/api/db/docs',needUser,async(req,res)=>{const L=[...new Set(String(req.query.paths||'').split(','))].filter(Boolean);
    if(!L.length||L.length>60)return res.status(400).json({error:{code:'invalid_argument',message:'1 to 60 paths'}});
    const docs={}; for(const p of L){const [s,b]=await readDoc(req.user,p,true); docs[p]={s,b}} res.json({docs})});
  const CHARTS=new Map();
  const chartOnce=key=>{if(CHARTS.has(key))return CHARTS.get(key); const pr=(async()=>{
      const map=(store.getDoc('settings/main').data||{}).symMap||{};
      let doc; try{doc=await closesFor(key,map)}catch(e){const was=store.getDoc('quotes/c_'+key.replace(':','_')); if(was.exists&&was.data&&!was.data.missing)return was.data; const why=String(e&&e.message||e).slice(0,120);
        // 24.11: only the source's own "no such symbol" keeps the page without a chart for a week; a failure of the moment
        // (a timeout, a 403/5xx, Maya not answering) is asked again within the hour (RKLB was kept missing after one timeout)
        doc={key,missing:true,why,updatedAt:new Date().toISOString(),...(/HTTP 404|no result|^empty$|unknown index/.test(why)?{}:{soft:true})};
        if(e&&(e.paused||e.rate))return doc}   // 24.11: the source paused for a minute is not "no chart for a week": not kept, asked again on the next visit
      store.setDoc('quotes/c_'+key.replace(':','_'),doc,{silent:true}); return doc})().finally(()=>setTimeout(()=>CHARTS.delete(key),60000).unref());
    CHARTS.set(key,pr); return pr};
  // 20.12 (round 2, U-09): a security's time on a person's lists is the moment it was saved, not the next time somebody read:
  // the prices brought for it right after the save are then theirs to see, and what was written before stays hidden
  const noteSeen=u=>{if(!isOwner(u))try{seenOfUser(store,u.id,symsOfUser(store,u.id))}catch(e){log('seen after a save failed: '+(e&&e.message||e))}};
  // 31.12 (task 20): a shared document changed by hand is on the record (the server's own jobs do not pass here)
  const noteShared=(req,op,paths)=>{const L=paths.filter(isShared); if(L.length)audit(store,{user:req.user,action:'docs.'+op,target:L.length===1?L[0]:L.length+' מסמכים',detail:{paths:L.slice(0,60)},ip:req.ip})};
  // 31.12 (task 20): the room of one account, so that one person cannot fill the disk of all: 20 accounts of the pilot and
  // the 14 nightly copies fit in the 5 GB. A save that makes an account smaller always passes; the owner has no ceiling
  const FULL={error:{code:'too_large',message:'אין יותר מקום בחשבון, ולכן השינוי לא נשמר. אפשר למחוק דוחות ישנים מהארכיון, או לפנות לתמיכה.'}};
  const noRoom=(user,ws)=>{if(isOwner(user))return false; let add=0; for(const {path:p,data} of ws)if(!isShared(p))add+=Buffer.byteLength(JSON.stringify(data)||'')-store.docBytes(p); return add>0&&store.userBytes(user.id)+add>USER_ROOM};
  app.put('/api/db/doc',needUser,notWiped,(req,res)=>{const p=String(req.query.path||''); if(badPath(p)||p.split('/').length%2)return res.status(400).json({error:{code:'invalid_argument',message:'bad path'}});
    if(!canWrite(req.user,p))return res.status(403).json({error:{code:'permission_denied',message:'no access'}}); const s=JSON.stringify(req.body); if(s.length>2e6)return res.status(413).json({error:{code:'too_large',message:'document too large'}});
    // 15.12 (the audit): a save that names the version it was made from is refused when the document has changed since (another device), not written over it
    const base=String(req.query.base||''); if(base){const cur=store.getDoc(p); if(cur.exists&&cur.updatedAt!==base)return res.status(409).json({error:{code:'conflict',message:'הנתונים השתנו במכשיר אחר'}})}
    if(noRoom(req.user,[{path:p,data:req.body}]))return res.status(413).json(FULL);
    const updatedAt=store.setDoc(p,req.body); noteShared(req,'save',[p]); noteSeen(req.user); res.json({ok:true,updatedAt}); if(/(^|\/)portfolio(\/main)?$/.test(p))researchSoon(p)});
  // 20.12 (round 2, U-03): several documents in one save, all of them or none (a sale is the portfolio and the history
  // together): {docs:[{path,data,base}]}, each checked as a save of it alone
  app.put('/api/db/docs',needUser,notWiped,(req,res)=>{const L=Array.isArray(req.body&&req.body.docs)?req.body.docs:[], bad=(s,code,message)=>res.status(s).json({error:{code,message}});
    if(!L.length||L.length>6||L.some(x=>!x||typeof x.path!=='string'||badPath(x.path)||x.path.split('/').length%2||!x.data||typeof x.data!=='object'))return bad(400,'invalid_argument','1 to 6 documents');
    for(const x of L){if(!canWrite(req.user,x.path))return bad(403,'permission_denied','no access'); if(JSON.stringify(x.data).length>2e6)return bad(413,'too_large','document too large');
      if(x.base){const cur=store.getDoc(x.path); if(cur.exists&&cur.updatedAt!==x.base)return bad(409,'conflict','הנתונים השתנו במכשיר אחר')}}
    if(noRoom(req.user,L))return res.status(413).json(FULL);
    const updatedAt=store.batch(L.map(x=>({path:x.path,data:x.data}))); noteShared(req,'save',L.map(x=>x.path)); noteSeen(req.user); res.json({ok:true,updatedAt}); for(const x of L)if(/(^|\/)portfolio(\/main)?$/.test(x.path))researchSoon(x.path)});
  // a portfolio saved: the figures for its securities (reports, analysts, the dates of reports and dividends) come within
  // minutes, not tomorrow night; the first portfolio on the server also starts the ranking's universe
  let rsTimer=null;
  function researchSoon(p){const J=app.locals.jobs; if(!J)return; clearTimeout(rsTimer); rsTimer=setTimeout(()=>{try{
    const fit=store.getDoc('research/fit'), rows=fit.exists?Object.keys((fit.data||{}).rows||{}).length:0, have=new Set(Object.keys((store.getDoc('research/latest').data||{}).companies||{}));
    const held=new Set(); for(const x of ((store.getDoc('portfolio/main').data||{}).positions||[]))if(x&&x.sym)held.add(x.sym);
    for(const q of store.pathsUnder('data/users'))if(/\/portfolio$/.test(q))for(const x of ((store.getDoc(q).data||{}).positions||[]))if(x&&x.sym)held.add(x.sym);
    const missing=[...held].filter(k=>rsUsable(k)&&!have.has(k));
    // 18.12 (the court, T-57, SEC-08): the log says how many, never whose portfolio or which securities (it outlives a deleted account)
    if(rows<50){log(`portfolio saved; the ranking has ${rows} rows: a full research run is queued`); J.run('research')}
    else if(missing.length){queueResearch(missing); log(`portfolio saved; research queued for ${missing.length} new securit${missing.length===1?'y':'ies'}`); J.run('research-new')}
  }catch(e){log('research after save failed:',e&&e.message||e)}},20000)}
  app.patch('/api/db/doc',needUser,notWiped,(req,res)=>{const p=String(req.query.path||''); if(badPath(p)||p.split('/').length%2)return res.status(400).json({error:{code:'invalid_argument',message:'bad path'}});
    if(!canWrite(req.user,p))return res.status(403).json({error:{code:'permission_denied',message:'no access'}});
    if(!isOwner(req.user)&&!isShared(p)&&store.userBytes(req.user.id)+Buffer.byteLength(JSON.stringify(req.body)||'')>USER_ROOM)return res.status(413).json(FULL);
    const updatedAt=store.updateDoc(p,req.body); noteShared(req,'save',[p]); res.json({ok:true,updatedAt})});
  app.delete('/api/db/doc',needUser,(req,res)=>{const p=String(req.query.path||''); if(badPath(p)||p.split('/').length%2)return res.status(400).json({error:{code:'invalid_argument',message:'bad path'}});
    if(!canWrite(req.user,p))return res.status(403).json({error:{code:'permission_denied',message:'no access'}}); store.deleteDoc(p); noteShared(req,'delete',[p]); res.json({ok:true})});
  app.get('/api/db/list',needUser,(req,res)=>{const p=String(req.query.path||''); if(badPath(p)||p.split('/').length%2===0)return res.status(400).json({error:{code:'invalid_argument',message:'bad collection'}});
    if(!canRead(req.user,p+'/x')||(!isOwner(req.user)&&!(p+'/').startsWith('data/users/'+req.user.id+'/')))return res.status(403).json({error:{code:'permission_denied',message:'no access'}});
    let where=null; if(req.query.wf){where={f:String(req.query.wf),op:String(req.query.wo||'=='),v:req.query.wv===undefined?null:JSON.parse(String(req.query.wv))}}
    res.json({docs:store.listDocs(p,{orderBy:req.query.orderBy?String(req.query.orderBy):null,dir:req.query.dir==='desc'?'desc':'asc',limit:+req.query.limit||0,where})})});
  // one import or export at a time: what the viewer may write. The owner: the owner's documents and the site's; an admin:
  // their own and the site's; a partner: their own. Never another user's
  app.post('/api/db/import',needUser,(req,res)=>{const docs=(req.body&&req.body.docs)||{}; const ws=[]; for(const [p,d] of Object.entries(docs)){if(badPath(p)||p.split('/').length%2||!d||typeof d!=='object')continue; if(!canWrite(req.user,p))continue; ws.push({path:p,data:d})}
    if(noRoom(req.user,ws))return res.status(413).json(FULL);
    store.batch(ws); noteShared(req,'import',ws.map(w=>w.path)); noteSeen(req.user); res.json({ok:true,n:ws.length})});
  // 2.12: anyone but the owner exports their own documents only (the site's shared ones name everybody's securities)
  app.get('/api/db/export',needUser,(req,res)=>{const out={}; for(const [p,d] of store.allDocs()){if(!canWrite(req.user,p))continue; if(!isOwner(req.user)&&!p.startsWith('data/users/'+req.user.id+'/')&&p!=='watch/'+req.user.id)continue; out[p]=d} res.setHeader('content-disposition',`attachment; filename="tikchik-backup-${new Date().toISOString().slice(0,10)}.json"`); res.json({exportedAt:new Date().toISOString(),source:'tik-chik site',docs:out})});
  // live changes: an event per written path the viewer may read
  // 22.12 (round 2, U-16): the day a person's first portfolio was saved, kept once for the pilot's table
  store.onChange(ev=>{const m=/^data\/users\/([^/]+)\/portfolio$/.exec(ev&&ev.path||''); if(m&&!store.getMeta('pf1:'+m[1]))try{const d=store.getDoc(ev.path).data; if(d&&(d.positions||[]).some(p=>p&&p.sym&&+p.qty>0))store.setMeta('pf1:'+m[1],new Date().toISOString())}catch(e){}});
  app.locals.streams=new Set();   // 20.12 (round 2, U-14): closed first at a deploy, or they hold the closing for five seconds
  app.get('/api/db/stream',needUser,(req,res)=>{
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store',connection:'keep-alive','x-accel-buffering':'no'}); res.write(':ok\n\n');
    {const at=wipedOf(req.user.id); if(at)res.write(`data: ${JSON.stringify({path:'data/users/'+req.user.id+'/wiped',at})}\n\n`)}   // a phone that slept through the wipe hears of it when it is back
    // 11.11: a partner hears of a security's own documents (its research, its closes) only for their own securities: the
    // path alone says that someone holds or follows it (before, research/s_<SYM> reached everybody)
    const user=req.user, mgr=isOwner(user), symOf=p=>{const m=/^(?:research\/s_|quotes\/[ch]_)(.+)$/.exec(p); return m?m[1]:null}, keyOf=s=>String(s).replace(':','_').replace(/[^A-Za-z0-9_.\-]/g,'_');
    let mine=null, mineAt=0; const isMine=k=>{if(!mine||Date.now()-mineAt>60e3){mine=new Set([...symsOfUser(store,user.id)].flatMap(s=>[keyOf(s),keyOf('TLV:'+s)])); mineAt=Date.now()} return mine.has(k)};
    // 22.12 (round 2, U-23, SEC2-09): a suspended or removed account hears nothing more on a stream it opened before
    const off=store.onChange(ev=>{if(!canRead(user,ev.path))return;
      {const cur=store.session(req.sid); /* 31.12 (task 20): nor a session that ended (signed out everywhere) */ if(!cur||(cur.status==='suspended'&&cur.role!=='owner')){try{res.end()}catch(e){} return}}
      const k=mgr?null:symOf(ev.path); if(k&&!isMine(k))return; res.write(`data: ${JSON.stringify(ev)}\n\n`)});
    const ping=setInterval(()=>{try{res.write(':ping\n\n')}catch(e){}},25000); app.locals.streams.add(res);
    req.on('close',()=>{off();clearInterval(ping);app.locals.streams.delete(res)});
  });

  // ---- צ׳יקו: the page's צ׳יקו request, with the server's key ----
  // Claude's errors in plain Hebrew, so the page can say what is wrong (and the owner can fix it in Railway)
  const NOKEY=aiOff()?'צ׳יקו כבוי כרגע (AI_OFF ב-Railway).':'צ׳יקו לא מחובר: חסר המשתנה ANTHROPIC_API_KEY ב-Railway.';
  // a problem in the site's own set-up (no key, no credit, a key or a model that Anthropic refuses): the owner gets the
  // details, a partner a plain line, since nothing in their own account can fix it (marked site:true until it is sent)
  const SITE_ERR='צ׳יקו לא זמין באתר כרגע, בגלל הגדרה בצד של האתר. כדאי לספר לבעל האתר.';
  const forUser=(u,j)=>{const e=j&&j.error; if(!e||!e.site)return j; const {site,...rest}=e; return {...j,error:u&&ownerLike(u)?rest:{...rest,message:SITE_ERR}}};
  const askErr=(status,type,msg)=>{const m=String(msg||'');
    if(/credit balance|billing|purchase credits/i.test(m))return [402,'sampling_disabled','אין יתרה בחשבון ספק המודל. צריך להטעין קרדיט ב-console.anthropic.com (Billing).',true];
    if(status===401||status===403||type==='authentication_error'||type==='permission_error')return [502,'sampling_disabled','מפתח ה-API נדחה. בדוק שהמפתח ב-Railway (ANTHROPIC_API_KEY) הועתק במלואו ושהוא לא בוטל.',true];
    if(status===404||type==='not_found_error')return [502,'upstream_error','המודל שנבחר לא זמין בחשבון הזה ('+m.slice(0,80)+').',true];
    if(status===429||type==='rate_limit_error')return [429,'rate_limited','צ׳יקו ביקש להאט: האתר הגיע למגבלת הקצב שלו. נסה שוב בעוד דקה.'];
    if(status===529||type==='overloaded_error')return [503,'upstream_error','צ׳יקו עמוס כרגע. נסה שוב בעוד כמה דקות.'];
    if(status===413||/too large|too long|prompt is too long/i.test(m))return [413,'prompt_too_large','הקובץ גדול מדי בשביל צ׳יקו. נסה פחות עמודים.'];
    if(status===400)return [400,'invalid_argument','צ׳יקו דחה את הבקשה: '+m.slice(0,200)];
    return [502,'upstream_error','צ׳יקו לא ענה'+(status?' (HTTP '+status+')':'')+'. נסה שוב.']};
  // nobill: Anthropic answered with an error before any work (or no call was made), so nothing was billed
  async function askClaude(body,signal){
    if(!env.ANTHROPIC_API_KEY)return {status:503,nobill:true,json:{error:{code:'sampling_disabled',message:NOKEY,site:true}}};
    const sig=signal?AbortSignal.any([signal,AbortSignal.timeout(280000)]):AbortSignal.timeout(280000);
    let r; try{r=await fetch(ANTHROPIC,{method:'POST',headers:{'x-api-key':env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','content-type':'application/json'},body:JSON.stringify(body),signal:sig})}
    catch(e){if(signal&&signal.aborted)return {status:499,aborted:true,json:{error:{code:'cancelled',message:'cancelled'}}};
      const to=e&&(e.name==='TimeoutError'||e.name==='AbortError'); log('ask failed:',to?'timeout':String(e&&e.message||e)); return {status:504,json:{error:{code:'upstream_error',message:to?'צ׳יקו לא סיים לענות בזמן (יותר מ-4 דקות). נסה קובץ קצר יותר או שוב בעוד רגע.':'אין חיבור לצ׳יקו מהשרת. נסה שוב.'}}}}
    let text; try{text=await r.text()}catch(e){if(signal&&signal.aborted)return {status:499,aborted:true,json:{error:{code:'cancelled',message:'cancelled'}}}; throw e}
    if(r.ok)return {status:200,text};
    let type='',msg=''; try{const e=JSON.parse(text).error||{};type=e.type||'';msg=e.message||''}catch(e){}
    const [st,code,message,site]=askErr(r.status,type,msg); log('ask failed:',r.status,type,msg.slice(0,160));
    return {status:st,nobill:true,json:{error:{code,message,...(site?{site}:{})}}};
  }
  // ---- reading files: streamed from Claude (an answer can take minutes, and nothing would arrive until its end), put
  // together here into one ordinary answer. A model that is not open to the key, is overloaded, has reached its rate limit
  // (each model has its own; several statements read at once can reach the strongest model's), or declines (stop_reason
  // "refusal") hands over to the next one on FILE_MODELS; the answer says which model read and which could not.
  const retryable=(st,type,msg)=>st===404||st===403||st===429||st===529||type==='not_found_error'||type==='permission_error'||type==='rate_limit_error'||type==='overloaded_error'||(st===400&&/model/i.test(msg||''));
  async function claudeStream(body,signal,ms=AI_FILE_TIMEOUT){
    if(!env.ANTHROPIC_API_KEY)return {status:503,nobill:true,json:{error:{code:'sampling_disabled',message:NOKEY,site:true}}};
    const sig=AbortSignal.any([signal,AbortSignal.timeout(ms)].filter(Boolean)), late='צ׳יקו לא סיים לקרוא בזמן (יותר מ-'+Math.max(1,Math.round(ms/60000))+' דקות). נסה פחות עמודים או צילומים.';
    let r; try{r=await fetch(ANTHROPIC,{method:'POST',headers:{'x-api-key':env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','content-type':'application/json'},body:JSON.stringify({...body,stream:true}),signal:sig})}
    catch(e){if(signal&&signal.aborted)return {aborted:true}; const to=e&&(e.name==='TimeoutError'||e.name==='AbortError'); log('read failed:',to?'timeout':String(e&&e.message||e));
      return {status:504,json:{error:{code:'upstream_error',message:to?late:'אין חיבור לצ׳יקו כרגע. נסה שוב.'}}}}
    if(!r.ok){let type='',msg=''; try{const e=JSON.parse(await r.text()).error||{};type=e.type||'';msg=e.message||''}catch(e){}
      const [st,code,message,site]=askErr(r.status,type,msg); return {status:st,nobill:true,retry:retryable(r.status,type,msg),why:type||('HTTP '+r.status),json:{error:{code,message,...(site?{site}:{})}}}}
    const dec=new TextDecoder(); let buf='', text='', stop=null, why=null, usage={}, model=body.model, id='', err=null, out=false;
    try{for await(const chunk of r.body){buf+=dec.decode(chunk,{stream:true}); let i;
      while((i=buf.indexOf('\n\n'))>=0){const ev=buf.slice(0,i); buf=buf.slice(i+2); const data=ev.split('\n').filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trim()).join(''); if(!data)continue;
        let j; try{j=JSON.parse(data)}catch(e){continue}
        if(j.type==='message_start'&&j.message){usage={...(j.message.usage||{})}; model=j.message.model||model; id=j.message.id||''}
        else if(j.type==='content_block_delta'&&j.delta){out=true; if(j.delta.type==='text_delta')text+=j.delta.text||''}
        else if(j.type==='message_delta'){if(j.delta&&j.delta.stop_reason)stop=j.delta.stop_reason; why=(j.delta&&j.delta.stop_details)||j.stop_details||why; if(j.usage)usage={...usage,...j.usage}}
        else if(j.type==='error')err=j.error||{type:'api_error',message:'stream error'}}}}
    catch(e){if(signal&&signal.aborted)return {aborted:true}; const to=e&&(e.name==='TimeoutError'||e.name==='AbortError'); log('read stream failed:',to?'timeout':String(e&&e.message||e));
      return {status:504,json:{error:{code:'upstream_error',message:to?late:'החיבור לצ׳יקו נקטע באמצע הקריאה. נסה שוב.'}}}}
    if(err){const st=err.type==='overloaded_error'?529:502, [s2,code,message,site]=askErr(st,err.type,err.message); return {status:s2,retry:retryable(st,err.type,err.message),why:err.type,json:{error:{code,message,...(site?{site}:{})}}}}
    // Claude declined (an ordinary answer with stop_reason "refusal"; what it wrote so far is dropped). Anthropic's guide
    // "Refusals and fallback" (September 2026): the next model is the way to go, except for "reasoning_extraction", which
    // has no fallback. Billed, and so counted here: a decline after some output, or one in the bio, frontier_llm or
    // reasoning_extraction categories.
    if(stop==='refusal'){const cat=why&&why.category||null, billed=out||['bio','frontier_llm','reasoning_extraction'].includes(cat);
      return {status:502,retry:cat!=='reasoning_extraction',why:'refusal'+(cat?' ('+cat+')':''),spent:billed?{model,usage}:null,json:{error:{code:'refused',message:'צ׳יקו סירב לקרוא את הקובץ הזה.'}}}}
    return {message:{id,type:'message',role:'assistant',model,content:[{type:'text',text}],stop_reason:stop,usage}};
  }
  async function readFiles(req,res,body,u,day,quick){
    const ctl=new AbortController(); res.on('close',()=>{if(!res.writableEnded)ctl.abort()});
    // Railway closes a request that sends nothing for 5 minutes: after a while, the answer starts with spaces (valid JSON
    // whitespace) until it is ready; an error after that point is sent as {"error":...} with the status already 200
    let started=false; const beat=setInterval(()=>{try{if(!started){res.status(200).type('application/json'); started=true} res.write(' ')}catch(e){}},Math.max(20,+env.AI_KEEPALIVE_MS||15000));
    const tried=[], att=[], t0=Date.now(), feat=quick?'files_quick':'files'; let out=null, free=true;
    const count=(model,us={},calls=1)=>{const inp=(us.input_tokens||0)+(us.cache_read_input_tokens||0)+(us.cache_creation_input_tokens||0);
      store.aiAdd(u.id,day,{input:inp,output:us.output_tokens||0}); store.aiModelAdd(day,model,{calls,input:inp,output:us.output_tokens||0})};
    // the next model starts only while there is time left for it in Railway's 15 minutes
    const end=Date.now()+(+env.AI_FILE_BUDGET_MS||AI_FILE_BUDGET);
    const chain=FILE_MODELS.includes(body.model)?FILE_MODELS.slice(FILE_MODELS.indexOf(body.model)):[body.model];
    try{for(const m of chain){const left=end-Date.now(); if(att.length&&left<2*60*1000)break;
        att.push(m); out=await claudeStream({...body,model:m},ctl.signal,Math.min(AI_FILE_TIMEOUT,left)); if(!out.nobill)free=false;
        if(out.spent)count(out.spent.model||m,out.spent.usage);
        if(out.aborted||out.message||!out.retry)break; tried.push(m); log('read: '+m+' did not read ('+out.why+')'+(m!==chain[chain.length-1]?', the next model reads':''))}}
    finally{clearInterval(beat)}
    if(out.aborted){log('read cancelled by the page'); aiMeter({feature:feat,model:body.model,ms:Date.now()-t0,ok:false,code:'cancelled'}); return}
    aiMeter({feature:feat,model:out.message?out.message.model:att[att.length-1],usage:out.message&&out.message.usage,ms:Date.now()-t0,ok:!!out.message,code:out.message?'':(out.why||out.status)});
    if(out.message){count(out.message.model,out.message.usage||{});
      try{for(const x of out.message.content||[])if(x&&x.type==='text'&&typeof x.text==='string')x.text=scrubAnswer(x.text).text}catch(e){}   // 22.12 (U-23, SEC2-03)
      {const us=out.message.usage||{}; log(`read: ${feat} ${out.message.model}, ${(us.input_tokens||0)+(us.cache_read_input_tokens||0)+(us.cache_creation_input_tokens||0)} tokens in, ${us.output_tokens||0} out, ${Math.round((Date.now()-t0)/1000)}s`)}   // 18.12 (the court, T-17): each upload's cost in the log
      const txt=JSON.stringify({...out.message,fallbackFrom:tried}); return started?res.end(txt):res.status(200).type('application/json').send(txt)}
    // nothing was read and nothing was billed (every model answered with an error at once): the read does not count
    if(free)store.aiAdd(u.id,day,quick?{quick:-1}:{calls:-1});
    if(att.length>1&&ownerLike(u))out.json.error.message+=` (נוסו: ${att.join(', ')})`;
    const j=forUser(u,out.json); return started?res.end(JSON.stringify(j)):res.status(out.status).json(j);
  }
  // only the kinds of request the page makes: a model from the list, a capped answer length, plain text and image turns,
  // an optional system line. Anything else (tools, other settings) is dropped or refused.
  const AI_RULE='כלל של האתר: מידע והסבר בלבד, לא ייעוץ השקעות. אין להמליץ לקנות, למכור או להחזיק נייר ערך מסוים, ואין לחזות מחירים או תשואות.', AI_JSON_LINE='Reply with a single JSON value and nothing else: no prose, no code fences.';
  function cleanAsk(b){
    if(!b||typeof b!=='object')return {err:'bad request'};
    const files=b.purpose==='files';
    if(!(files?[...FILE_MODELS,...FILE_QUICK_MODELS]:ALLOWED_MODELS).includes(b.model))return {err:'model not allowed'};
    // 22.12 (round 2, U-23, SEC2-03): the page reads a statement only as JSON; a "file" asked as free text was a way around the chat's filter
    if(files&&b.system!==AI_JSON_LINE)return {err:'files are read as JSON'};
    const msgs=Array.isArray(b.messages)?b.messages:null; if(!msgs||!msgs.length||msgs.length>AI_MAX_TURNS)return {err:'bad messages'};
    let imgs=0; const out=[];
    for(const m of msgs){
      if(!m||(m.role!=='user'&&m.role!=='assistant'))return {err:'bad role'};
      if(typeof m.content==='string'){out.push({role:m.role,content:m.content});continue}
      if(!Array.isArray(m.content)||!m.content.length)return {err:'bad content'};
      const parts=[];
      for(const c of m.content){
        if(c&&c.type==='text'&&typeof c.text==='string')parts.push({type:'text',text:c.text});
        else if(c&&c.type==='image'&&c.source&&c.source.type==='base64'&&/^image\/(jpeg|png|webp|gif)$/.test(c.source.media_type)&&typeof c.source.data==='string'){
          if(++imgs>AI_MAX_IMAGES)return {err:'too many images'}; parts.push({type:'image',source:{type:'base64',media_type:c.source.media_type,data:c.source.data}})}
        else return {err:'bad content block'};
      }
      out.push({role:m.role,content:parts});
    }
    const body={model:b.model,max_tokens:Math.max(1,Math.min(files?AI_MAX_TOKENS_FILES:AI_MAX_TOKENS,Math.floor(+b.max_tokens||1024))),messages:out};
    // 16.12 (the audit): the rules against advice are the server's line. 18.12 (the court, T-13): the system is the server's alone,
    // on both paths (the reading of files had none): the page asks only for JSON, and that one line is the only one taken
    body.system=AI_RULE+(b.system===AI_JSON_LINE?'\n\n'+AI_JSON_LINE:'');
    // 3.11: the part of צ׳יקו that asks, for the AI meter only (never sent on to Anthropic)
    const feature=typeof b.feature==='string'&&/^chico_[a-z]{1,12}$/.test(b.feature)?b.feature:null;
    return {body,files,feature};
  }
  const inflight=new Map(); // user id -> requests running now
  app.post('/api/ask',needUser,async(req,res)=>{
    const c=cleanAsk(req.body); if(c.err)return res.status(400).json({error:{code:'invalid_argument',message:c.err}});
    const u=req.user, owner=ownerLike(u), day=ilParts(new Date()).iso;
    // the quick read of a statement: counted apart, so that a statement is one call of the daily quota
    const quick=c.files&&FILE_QUICK_MODELS.includes(c.body.model)&&!FILE_MODELS.includes(c.body.model);
    if(!owner){
      const use=store.aiUsage(u.id,day);
      if(quick?use.quick>=AI_DAILY:use.calls>=AI_DAILY)return res.status(429).json({error:{code:'quota_exceeded',message:quick?`הגעת למכסה היומית של הקריאות המהירות (${AI_DAILY} ביום). המכסה מתחדשת בחצות.`:`הגעת למכסה היומית: ${AI_DAILY} פניות ביום לצ׳יקו ולקריאת דוחות. המכסה מתחדשת בחצות.`}});
      if((inflight.get(u.id)||0)>=AI_MAX_INFLIGHT)return res.status(429).json({error:{code:'rate_limited',message:'יותר מדי בקשות לצ׳יקו רצות עכשיו. נסה שוב בעוד רגע.'}});
    }
    // 2.12 (the security review): the quota counted calls, not their size: a partner's question is at most 200,000 characters of
    // text, and a chat answer at most 4,000 tokens (the files' reading keeps its own ceiling)
    if(!owner){const tl=c.body.messages.reduce((t,m)=>t+(typeof m.content==='string'?m.content.length:m.content.reduce((a,x)=>a+(x.type==='text'?x.text.length:0),0)),0)+String(c.body.system||'').length;
      if(tl>200000)return res.status(413).json({error:{code:'too_large',message:'השאלה ארוכה מדי. נסה לקצר אותה.'}}); if(!c.files)c.body.max_tokens=Math.min(c.body.max_tokens,4000)}
    store.aiAdd(u.id,day,quick?{quick:1}:{calls:1}); inflight.set(u.id,(inflight.get(u.id)||0)+1);
    if(c.files){try{return await readFiles(req,res,c.body,u,day,quick)}finally{const n=(inflight.get(u.id)||1)-1; if(n>0)inflight.set(u.id,n); else inflight.delete(u.id)}}
    // the page's "stop" closes the request: the call to Claude stops too, instead of running (and being billed) to the end
    const ctl=new AbortController(); res.on('close',()=>{if(!res.writableEnded)ctl.abort()});
    const t0=Date.now(); let out; try{out=await askClaude(c.body,ctl.signal)}finally{const n=(inflight.get(u.id)||1)-1; if(n>0)inflight.set(u.id,n); else inflight.delete(u.id)}
    if(out.aborted){log('ask cancelled by the page'); aiMeter({feature:c.feature||'chat',model:c.body.model,ms:Date.now()-t0,ok:false,code:'cancelled'}); return}
    {let us=null, mdl=c.body.model; if(out.text!=null)try{const J=JSON.parse(out.text); us=J.usage; mdl=J.model||mdl}catch(e){}
      aiMeter({feature:c.feature||'chat',model:mdl,usage:us,ms:Date.now()-t0,ok:out.text!=null,code:(out.json&&out.json.error&&out.json.error.code)||out.status})}
    if(out.nobill)store.aiAdd(u.id,day,{calls:-1});   // Anthropic answered with an error at once: nothing billed, so it does not count
    if(out.text!=null){
      try{const J=JSON.parse(out.text), us=J.usage||{}, inp=(us.input_tokens||0)+(us.cache_read_input_tokens||0)+(us.cache_creation_input_tokens||0);
        store.aiAdd(u.id,day,{input:inp,output:us.output_tokens||0}); store.aiModelAdd(day,J.model||c.body.model,{calls:1,input:inp,output:us.output_tokens||0})}catch(e){}
      // 18.12 (the court, T-13): a chat answer loses any sentence that tells what to do with a security or forecasts its price
      let txt=out.text; try{const J=JSON.parse(txt); let n=0; for(const x of J.content||[])if(x&&x.type==='text'&&typeof x.text==='string'){const r=scrubAnswer(x.text); n+=r.dropped; x.text=r.text}
        if(n){log(`ask: ${n} advice sentence(s) dropped (${c.feature||'chat'})`); txt=JSON.stringify(J)}}catch(e){}
      res.status(200).type('application/json').send(txt);return}
    res.status(out.status).json(forUser(u,out.json));
  });
  // the owner sees who used Claude how much (calls and tokens, today and the last 30 days)
  app.get('/api/ai/usage',needP('sensitive'),(req,res)=>{ audit(store,{user:req.user,action:'sensitive.view',target:'ai',detail:{what:'AI use per person, 30 days'},ip:req.ip});
    const today=ilParts(new Date()).iso, from=ilParts(new Date(Date.now()-29*864e5)).iso;
    const users=store.users(), byId=Object.fromEntries(users.map(x=>[x.id,x])), month=store.aiSince(from), day=store.aiSince(today);
    const rows=users.map(x=>{const m=month.find(r=>r.uid===x.id)||{}, d=day.find(r=>r.uid===x.id)||{}; return {email:x.email,owner:x.role==='owner',today:d.calls||0,quickToday:d.quick||0,calls30:m.calls||0,quick30:m.quick||0,input30:m.input||0,output30:m.output||0}});
    for(const m of month)if(!byId[m.uid])rows.push({email:'(משתמש שהוסר)',owner:false,today:0,quickToday:0,calls30:m.calls,quick30:m.quick||0,input30:m.input,output30:m.output});
    res.json({limit:AI_DAILY,models:ALLOWED_MODELS,fileModels:FILE_MODELS,fileQuick:FILE_QUICK_MODELS,rows:req.user.role==='owner'?rows:rows.filter(r=>!r.owner) /* 28.12 (the owner: "כן, להסתיר"): the owner's own use is the owner's to see */,byModel:store.aiModelsSince(from)});
  });
  app.get('/api/backup/status',needP('system'),(req,res)=>res.json(backupStatus(store,{dataDir})));
  // 1.11: what a daily copy holds of the asker's own documents, and a restore of them (the settings and the plans, or the
  // portfolio with its history) from that copy. The asker's own documents only: the owner's, or an admin's own area
  app.get('/api/backup/peek',needP('system'),(req,res)=>{try{res.json({file:String(req.query.file||''),docs:backupPeek(req.user,{dataDir,file:req.query.file})})}catch(e){res.status(400).json({error:{code:'invalid_argument',message:String(e&&e.message||e)}})}});
  app.post('/api/backup/restore',needP('system'),(req,res)=>{try{const done=backupRestore(store,req.user,{dataDir,file:(req.body||{}).file,set:(req.body||{}).set}); log(`restore from ${(req.body||{}).file} (${(req.body||{}).set}) by ${req.user.id}: ${done.join(', ')||'nothing'}`); audit(store,{user:req.user,action:'backup.restore',target:String((req.body||{}).file||'').slice(0,60),detail:{set:String((req.body||{}).set||''),n:done.length},ip:req.ip}); res.json({ok:true,restored:done})}catch(e){res.status(400).json({error:{code:'invalid_argument',message:String(e&&e.message||e)}})}});
  // 30.10: the health of the data: every source, the last time it worked (server/health.js)
  app.get('/api/health',needP('system'),(req,res)=>res.json({...healthCheck(store),jobs:!!app.locals.jobs}));
  // the analysts' data: when it last ran and how it went, and how old each document is
  app.get('/api/research/status',needP('system'),(req,res)=>{let last=null; try{last=JSON.parse(store.getMeta('researchStatus')||'null')}catch(e){}
    const at=p=>{const d=store.getDoc(p); return d.exists?{updatedAt:d.data.updatedAt||null,source:d.data.source||null}:null};
    let news=null, newsx=null, x=null; try{news=JSON.parse(store.getMeta('newsStatus')||'null'); newsx=JSON.parse(store.getMeta('newsxStatus')||'null'); x=JSON.parse(store.getMeta('xStatus')||'null')}catch(e){}
    res.json({last,latest:at('research/latest'),fit:at('research/fit'),candidates:at('research/candidates'),news,newsx,x})});
  // 22.12 (the owner's command "צ׳יקו הבוט"): a question צ׳יקו had no answer to, kept so that he can be taught it. Without who
  // asked: the question (cut), the screen and the day only. At most 20 a day from one user, the last 300 in all
  const missBy=new Map();
  app.post('/api/chico/miss',needUser,(req,res)=>{const b=req.body||{}, q=String(b.q||'').replace(/\s+/g,' ').trim().slice(0,200), day=ilParts(new Date()).iso;
    if(!q)return res.status(400).json({error:{code:'invalid_argument',message:'אין שאלה'}});
    if(missBy.day!==day){missBy.clear(); missBy.day=day}
    const n=(missBy.get(req.user.id)||0)+1; if(n>20)return res.status(429).json({error:{code:'rate_limited',message:'נרשמו מספיק שאלות להיום.'}}); missBy.set(req.user.id,n);
    let L=[]; try{L=JSON.parse(store.getMeta('chicoMiss')||'[]')}catch(e){} if(!Array.isArray(L))L=[];
    L.unshift({q,screen:String(b.screen||'').replace(/[^a-z]/g,'').slice(0,24),day}); store.setMeta('chicoMiss',JSON.stringify(L.slice(0,300))); res.json({ok:true})});
  // the owner checks the connection to Claude with one tiny question
  app.post('/api/ask/check',needP('system'),async(req,res)=>{
    const t0=Date.now(); const out=await askClaude({model:ALLOWED_MODELS.find(m=>/haiku/.test(m))||ALLOWED_MODELS[0],max_tokens:16,messages:[{role:'user',content:'Reply with the single word: ok'}]});
    if(out.text!=null)return res.json({ok:true,ms:Date.now()-t0});
    res.json({ok:false,message:out.json.error.message});
  });

  // ---- prices now ----
  let pxLast={at:0,from:0,res:null}, pxBusy=null, pxFrom=0;
  // 20.12 (round 2, U-07): the asker's portfolio was saved after that run began, and a holding of it has no price they may see
  const pxNeeds=(u,from)=>{try{const own=isOwner(u), d=store.getDoc(own?'portfolio/main':`data/users/${u.id}/portfolio`); if(!d.exists||!(Date.parse(d.updatedAt)>from))return false;
    const px=(partnerView(store,u,'quotes/latest',store.getDoc('quotes/latest').data)||{}).prices||{}; return (d.data.positions||[]).some(p=>p&&p.sym&&px[p.sym]==null)}catch(e){return false}};
  // a symbol search across markets, through the server (the browser cannot call Yahoo). Cached an hour per query
  const SYMQ=new Map();
  app.get('/api/symsearch',needUser,async(req,res)=>{const q=String(req.query.q||'').trim().slice(0,40); if(q.length<1)return res.json({items:[]});
    const c=SYMQ.get(q.toLowerCase()); if(c&&Date.now()-c.at<36e5)return res.json({items:c.items,cached:true});
    try{const items=await yahooSearch(q); SYMQ.set(q.toLowerCase(),{at:Date.now(),items}); if(SYMQ.size>500)SYMQ.delete(SYMQ.keys().next().value); res.json({items})}
    catch(e){res.status(502).json({error:'החיפוש לא זמין כרגע: '+(e&&e.message||e)})}});
  // 24.11: a security the page's list does not have (found by the search across markets, or listed this week): its name,
  // kind, exchange, currency, delayed price and first day of trading, from the price source's chart. Public market data
  // for any signed-in user; ten minutes per symbol (an unknown one: two), one lookup at a time per symbol. A field the
  // source does not give is sent empty, never guessed
  const SECI=new Map(), SECQ=new Map(), SECT={EQUITY:'stock',ETF:'etf',MUTUALFUND:'fund',INDEX:'index'};
  app.get('/api/secinfo',needUser,async(req,res)=>{const k=String(req.query.sym||'').trim().toUpperCase();
    if(k.length>12||!/^[A-Z0-9][A-Z0-9\-]{0,8}(\.[A-Z]{1,3})?$/.test(k)||/^\d+$/.test(k))return res.status(400).json({error:{code:'invalid_argument',message:'סימול לא תקין.'}});
    const c=SECI.get(k); if(c&&Date.now()-c.at<(c.v?10:2)*60e3)return c.v?res.json({...c.v,cached:true}):res.status(404).json({error:{code:'not_found',message:c.msg}});
    // a US security when the first source does not answer (it pauses for a minute after a refusal): Nasdaq's own quote, the
    // price only (its answer has no name and no first day, and none is made up)
    const look=async()=>{const t=tickerFor(k,null,{}); try{return await (app.locals.secChart||yahooChart)(t)}catch(e){if(!/^[A-Z]{1,5}(-[A-Z])?$/.test(t))throw e; return await (app.locals.secQuote||nasdaqQuote)(t)}};
    try{if(!SECQ.has(k))SECQ.set(k,look().finally(()=>SECQ.delete(k)));
      const q=await SECQ.get(k), v={sym:k,name:q.name||'',type:SECT[q.type]||'',exch:q.xname||q.exch||'',ccy:q.ccy||'',px:q.px,prev:q.prev,date:q.closeDate||'',at:q.time||null,first:q.first||null,src:q.src==='nasdaq'?'Nasdaq':'Yahoo Finance',delayed:true};
      SECI.set(k,{at:Date.now(),v}); if(SECI.size>600)SECI.delete(SECI.keys().next().value); res.json(v)}
    catch(e){const msg='לא מצאתי נתוני מסחר לסימול הזה במקור המחירים.'; SECI.set(k,{at:Date.now(),v:null,msg}); if(SECI.size>600)SECI.delete(SECI.keys().next().value); res.status(404).json({error:{code:'not_found',message:msg}})}});
  // 25.11: what the exchange's own lists say about one Tel Aviv security (a share's ISIN, sub-sector and indices; a fund's
  // kind, classification and exposures; a main index's components): public market data, read from the morning's documents
  // (a security the lists do not have is answered {kind:''}, not an error: the page asks for every Tel Aviv security it opens)
  app.get('/api/ilx',needUser,(req,res)=>{const k=String(req.query.k||'').trim().slice(0,24); let r=null; try{r=ilxOf(store,k)}catch(e){} res.json(r||{kind:''})});
  // an Israeli fund (or security) by its number, from Maya: its name, its price and date, and a month of prices for the
  // page's chart. Cached 30 minutes per number; every signed-in user may ask (it is public market data)
  const ILF=new Map();
  app.get('/api/ilfund',needUser,async(req,res)=>{const id=String(req.query.id||'').trim(); if(!/^\d{6,9}$/.test(id))return res.status(400).json({error:{code:'invalid_argument',message:'מספר נייר של 6 עד 9 ספרות.'}});
    const c=ILF.get(id); if(c&&Date.now()-c.at<30*60e3)return res.json({...c.v,cached:true});
    // 24.11: a year of Maya's prices for the chart (was a month); when Maya's history does not answer, the series the night
    // saved for a held or followed fund (the same official prices), so the page has a chart whenever any source had one
    const [q,s]=await Promise.all([mayaFund(id).catch(e=>({err:String(e&&e.message||e)})),mayaFundSeries(id,{pageSize:300}).catch(()=>null)]);
    let ser=s&&s.d.length>=2?s:null;
    if(!ser)for(const n of ['quotes/c_TLV_'+id,'quotes/c_'+id]){const o=store.getDoc(n); if(o.exists&&o.data&&!o.data.missing&&o.data.d&&o.data.d.length>=2){ser={d:o.data.d,c:o.data.c}; if(o.data.w)ser.w=o.data.w; if(o.data.m)ser.m=o.data.m; break}}
    // only Maya's own "no such fund" says the number is unknown; a timeout or a refusal of the moment says Maya did not answer
    if((!q||q.err)&&!ser)return /HTTP 404|no price field/.test(q&&q.err||'')?res.status(404).json({error:{code:'not_found',message:'לא מצאתי במאיה קרן או נייר במספר הזה.'}})
      :res.status(502).json({error:{code:'upstream_error',message:'מאיה (אתר הבורסה) לא ענתה כרגע, ולכן אין מחיר וגרף לנייר הזה. ננסה שוב כשהדף ייפתח בעוד דקה.'}});
    // 24.11: Maya publishes a mutual fund's price in agorot (362.12 = ₪3.6212 a unit); the page works in shekels (a fund
    // shown at ₪362.12 made a purchase of 2,080 units ₪760,240)
    const sh=x=>x==null?x:Math.round(x*1e4)/1e6; if(ser)ser={...ser,c:ser.c.map(sh)}; if(q&&!q.err){q.px=sh(q.px); if(q.prev)q.prev=sh(q.prev)}
    const ok=q&&!q.err, n=ser?ser.c.length:0;
    const v=ok?{id,name:q.name||'',px:q.px,prev:q.prev||null,chg:q.chg!=null?q.chg:null,date:q.closeDate||'',src:'מאיה (הבורסה לניירות ערך)',series:ser}
      :{id,name:'',px:ser.c[n-1],prev:n>1?ser.c[n-2]:null,chg:n>1&&ser.c[n-2]>0?(ser.c[n-1]/ser.c[n-2]-1)*100:null,date:ser.d[n-1],src:'מאיה (הבורסה), הסדרה השמורה',series:ser};
    ILF.set(id,{at:Date.now(),v}); if(ILF.size>400)ILF.delete(ILF.keys().next().value); res.json(v)});
  // 24.11: a company's logo the page's sheets lack, from a public source, kept on the disk (server/logos.js)
  const LOGOS=logoStore(path.join(dataDir,'logos'));
  app.get('/api/logo',needUser,async(req,res)=>{const b=await LOGOS.get(String(req.query.s||'').slice(0,16)).catch(()=>null);
    if(!b){res.set('Cache-Control','private, max-age=86400'); return res.status(404).end()}
    res.set({'Content-Type':'image/png','Cache-Control':'private, max-age=604800','X-Content-Type-Options':'nosniff'}); res.end(b)});
  // a company's latest report and the articles about it, for the security page. The figures are fetched again at most every
  // 20 minutes per security (one at a time); the articles are cached 30 minutes. Data to show, never instructions
  const RSONE=new Map(), NEWS=new Map(); let rsOneBusy=null;
  // the owner's page found a gap between two of its views: kept, and the price watch tells the owner (with consent)
  app.post('/api/selfcheck',needP('system'),(req,res)=>res.json(selfCheckNote(store,req.body||{})));
  // 4.11: what is inside the held funds, now (the page asks when a fund it shows has no holdings yet); once in ten minutes
  let etfLast=0, etfBusy=null;
  app.post('/api/etf/refresh',needUser,async(req,res)=>{if(pullOff()||etfBusy||Date.now()-etfLast<10*60e3)return res.json({ok:true,cached:true}); etfLast=Date.now();
    try{etfBusy=etfTask(store,{log}); const st=await etfBusy; res.json({ok:true,read:st.ok,none:st.none,fail:st.fail})}catch(e){res.status(502).json({error:{code:'upstream_error',message:String(e&&e.message||e)}})}finally{etfBusy=null}});
  app.post('/api/research/one',needUser,async(req,res)=>{const k=String((req.body||{}).sym||'').trim().toUpperCase().slice(0,16);
    if(!rsUsable(k))return res.status(400).json({error:'נייר לא מוכר'});
    const last=RSONE.get(k); if(pullOff()||(last&&Date.now()-last<20*60e3))return res.json({ok:true,cached:true});
    if(rsOneBusy)return res.status(429).json({error:'עדכון אחר רץ כרגע, נסה שוב בעוד רגע'});
    try{RSONE.set(k,Date.now()); rsOneBusy=researchTask(store,{only:[k],pause:0,budgetMs:60e3,log}); const st=await rsOneBusy; res.json({ok:st.ok>0,reports:st.reports||0,first:st.first||null})}
    catch(e){res.status(502).json({error:String(e&&e.message||e)})}finally{rsOneBusy=null}});
  // 30.10: the articles on the asker's screen that צ׳יקו has not read yet, read now: the Hebrew, and how they may reach
  // the holdings. Once in ten seconds a person; a partner only the articles of their own securities and the general ones
  const NXNOW=new Map();
  app.post('/api/newsx/read',needUser,async(req,res)=>{const u=req.user, last=NXNOW.get(u.id)||0; if(Date.now()-last<10e3)return res.status(429).json({error:{code:'rate_limited',message:'הקריאה הקודמת עוד רצה'}});
    NXNOW.set(u.id,Date.now()); const own=isOwner(u), ok=own?null:symSince(store,u.id), visible=own?null:a=>a.src==='gen'||(Array.isArray(a.syms)&&a.syms.some(s=>ok(s,a.at||a.seen)));
    try{const r=await newsxReadNow(store,(req.body||{}).ids,{visible,log}); if(r.read){try{impactTask(store,{log})}catch(e){log('impact after a reading failed:',e&&e.message||e)} try{pulseTask(store,{log})}catch(e){}
        // 22.11: and the relation of what was just read to each asset, behind the answer (a few events, within the daily cap)
        impactRelRun(store,{log,maxEvents:4,ask:app.locals.impactAsk||null}).catch(e=>log('impact relations after a reading failed:',e&&e.message||e))} res.json(r)}
    catch(e){res.status(502).json({error:{code:'upstream_error',message:String(e&&e.message||e)}})}});
  // 31.10: "הסיפור מאחורי הכותרת" of one event: kept per event, made again when new articles joined it. Once in five
  // seconds a person; a partner's story rests only on the articles they may read
  const STNOW=new Map();
  // 1.11 (4): the monthly closes back to the source's first month (the time machine); kept in the closes document
  const LONGQ=new Map();
  app.get('/api/closes/long',needUser,async(req,res)=>{const key=String(req.query.key||'').toUpperCase(); if(!/^(IDX:|TLV:)?[A-Z0-9.\-]{1,10}$/.test(key))return res.status(400).json({error:{code:'invalid_argument',message:'key'}});
    try{if(!LONGQ.has(key)){const pr=longClosesFor(store,key,(store.getDoc('settings/main').data||{}).symMap||{}).finally(()=>setTimeout(()=>LONGQ.delete(key),30000).unref()); LONGQ.set(key,pr)} const m=await LONGQ.get(key); res.json({key,m})}
    catch(e){res.status(404).json({error:{code:'not_found',message:e.message}})}});
  app.post('/api/newsx/story',needUser,async(req,res)=>{const u=req.user, ev=String((req.body||{}).ev||'').slice(0,60); if(!/^[a-z0-9\-]{3,60}$/.test(ev))return res.status(400).json({error:{code:'invalid_argument',message:'bad event'}});
    const last=STNOW.get(u.id)||0; if(Date.now()-last<5e3)return res.status(429).json({error:{code:'rate_limited',message:'הסיפור הקודם עוד נכתב'}});
    STNOW.set(u.id,Date.now()); const own=isOwner(u), ok=own?null:symSince(store,u.id), visible=own?null:a=>a.src==='gen'||(Array.isArray(a.syms)&&a.syms.some(s=>ok(s,a.at||a.seen)));
    try{const r=await storyOf(store,ev,{visible,log}); if(!r)return res.status(404).json({error:{code:'not_found',message:'אין כתבות על האירוע הזה'}}); res.json(r)}
    catch(e){res.status(502).json({error:{code:'upstream_error',message:String(e&&e.message||e)}})}});
  // 19.11 TikChik WORLD IMPACT, the user's view: only the events that reach the asker's own portfolio, and of each event only
  // the paths that end at one of their assets (server/impact.js). Nothing here takes a portfolio, a user or a scope from the
  // request: the server decides it from the session. The global graph is the management's (/api/admin/impact)
  const IMPV=new Map();
  app.get('/api/impact',needUser,(req,res)=>{const t=Date.now(), last=IMPV.get(req.user.id)||0; if(t-last<1500)return res.status(429).json({error:{code:'rate_limited',message:'רגע, המפה עוד נבנית.'}}); IMPV.set(req.user.id,t);
    if(IMPV.size>2000)IMPV.clear();
    try{res.json(impactForUser(store,req.user,{days:Math.max(1,Math.min(7,Math.round(+req.query.days)||7)),scope:req.query.scope==='world'?'world':'me'}))}
    catch(e){log('impact view failed:',e&&e.stack||e); res.status(500).json({error:{code:'internal',message:'מפת ההשפעה לא זמינה כרגע.'}})}});
  // the history of one of the asker's own assets: its closes, the events that reached it, what was said then and what followed
  app.get('/api/impact/history',needUser,(req,res)=>{const sym=String(req.query.sym||'').trim().toUpperCase().slice(0,16);
    if(!/^(TLV:)?[A-Z0-9.-]{1,12}$/.test(sym))return res.status(400).json({error:{code:'invalid_argument',message:'נייר לא מוכר'}});
    try{res.json(impactHistory(store,req.user,sym,{from:String(req.query.from||''),to:String(req.query.to||'')}))}
    catch(e){const st=e&&e.status===403?403:500; if(st===500)log('impact history failed:',e&&e.stack||e); res.status(st).json({error:{code:st===403?'permission_denied':'internal',message:st===403?'הנייר הזה לא בתיק שלך.':'ההיסטוריה לא זמינה כרגע.'}})}});
  // 22.11: the board on past days: the events of a range of dates that had a relation to one of the asker's own assets, as
  // the engine said it then, and what the market did after. The asker is the session's; nothing in the request names a person
  app.get('/api/impact/past',needUser,(req,res)=>{
    try{res.json(impactPast(store,req.user,{from:String(req.query.from||''),to:String(req.query.to||'')}))}
    catch(e){log('impact past failed:',e&&e.stack||e); res.status(500).json({error:{code:'internal',message:'ההיסטוריה לא זמינה כרגע.'}})}});
  app.get('/api/news',needUser,async(req,res)=>{const k=String(req.query.sym||'').trim().toUpperCase().slice(0,16); if(!rsUsable(k))return res.status(400).json({error:'נייר לא מוכר'});
    const c=NEWS.get(k); if(c&&Date.now()-c.at<30*60e3)return res.json({items:c.items,cached:true}); if(pullOff())return res.json({items:c?c.items:[],cached:true});
    try{const map=((store.getDoc('settings/main').data)||{}).symMap||{}; const items=await newsFor(rsTick(k,map)); NEWS.set(k,{at:Date.now(),items}); if(NEWS.size>300)NEWS.delete(NEWS.keys().next().value); res.json({items})}
    catch(e){res.status(502).json({error:'הכתבות לא זמינות כרגע: '+(e&&e.message||e)})}});
  app.post('/api/prices',needUser,async(req,res)=>{
    try{
      if(pullOff())return res.json({ok:true,cached:true,paused:true});   // 6.12 PULL_OFF: the prices that are kept
      if(Date.now()-pxLast.at<3*60*1000&&pxLast.res&&!pxNeeds(req.user,pxLast.from)){const {errors,...rest}=pxLast.res; return res.json({...(isOwner(req.user)?pxLast.res:{...rest,errors:(errors||[]).length}),cached:true})}
      if(pxBusy&&pxNeeds(req.user,pxFrom))await pxBusy.catch(()=>{});   // a run that began before the save does not know the new holding
      if(!pxBusy){let to; pxFrom=Date.now(); pxBusy=Promise.race([refreshQuotes(store,{log,reason:(ownerLike(req.user)?'owner':'friend')+': '+String((req.body||{}).reason||'').slice(0,80)}),new Promise((_,rej)=>{to=setTimeout(()=>rej(new Error('price update took too long')),120000)})]).finally(()=>{clearTimeout(to);pxBusy=null})}
      const from=pxFrom, r=await pxBusy; pxLast={at:Date.now(),from,res:r}; const {errors,...rest}=r; res.json({ok:true,...(isOwner(req.user)?r:{...rest,errors:(errors||[]).length})});
    }catch(e){res.status(502).json({error:{code:'upstream_error',message:String(e&&e.message||e)}})}
  });

  // the owner can run a scheduled job now (setup checks, or after a missed run)
  app.post('/api/jobs/:name',needP('system'),(req,res)=>{const j=app.locals.jobs; if(!j)return res.status(503).json({error:{code:'upstream_error',message:'jobs are off'}}); if(!j.run(req.params.name))return res.status(404).json({error:{code:'not_found',message:'no such job'}}); audit(store,{user:req.user,action:'system.job',target:String(req.params.name).slice(0,40),ip:req.ip}); /* 28.12 (the security pass): this older way to run a job left no row in the log, unlike the management centre's (a job paused by PULL_OFF still does not start from here) */ res.json({ok:true,queued:req.params.name})});

  // 20.12: the community (server/community.js)
  communityRoutes(app,{store,needUser,log});
  billingRoutes(app,store,{needUser,siteBase,log});

  // 1.11: TikChik Management Center (/admin and /api/admin/*), its permissions checked on the server
  adminRoutes(app,{store,pageFile:path.join(ROOT,'page','live.html'),adminFile:path.join(ROOT,'page','admin.html'),setRole:(id,role)=>store.setRole(id,role),mayTouch,coOwner,dataDir,dbFile:env.DB_FILE||path.join(dataDir,'tikchik.sqlite'),persist:PERSIST,push:pushTo,log});
  app.use('/api',(req,res)=>res.status(404).json({error:{code:'not_found',message:'no such call'}}));

  // ---- the site ----
  // the page is about 4 MB of text; compressed it is about 1 MB. Each file is compressed once per version (in the
  // background, so a request never waits on more than its own file), and sent compressed when the browser accepts it.
  const ZC=new Map(), TYPES={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',json:'application/json; charset=utf-8',svg:'image/svg+xml',webmanifest:'application/manifest+json',txt:'text/plain; charset=utf-8'};
  const squeeze=(file,st,enc)=>{const key=file+'|'+enc, c=ZC.get(key); if(c&&c.mtime===st.mtimeMs&&c.size===st.size)return c.p;
    const p=new Promise((ok,no)=>{const raw=fs.readFileSync(file); const done=(e,b)=>e?no(e):ok({body:b,etag:`"${enc}-${createHash('sha1').update(raw).digest('base64url').slice(0,22)}"`});
      if(enc==='br')zlib.brotliCompress(raw,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:9,[zlib.constants.BROTLI_PARAM_SIZE_HINT]:raw.length}},done); else zlib.gzip(raw,{level:9},done)});
    ZC.set(key,{mtime:st.mtimeMs,size:st.size,p}); p.catch(()=>ZC.delete(key)); return p};
  // 5.12 (speed): "/" without a session is the sign-in alone (site/gate.html, from the build), not the whole site (3 MB to
  // show a form). Signed in, or /index.html asked for by name, the site as before
  app.use((req,res,next)=>{if(req.path==='/'&&!req.user&&fs.existsSync(path.join(siteDir,'gate.html')))req.url='/gate.html'+req.url.slice(1); next()});
  app.use(async(req,res,next)=>{
    if(req.method!=='GET'&&req.method!=='HEAD')return next();
    const ae=String(req.headers['accept-encoding']||''), enc=/\bbr\b/.test(ae)?'br':/\bgzip\b/.test(ae)?'gzip':null; if(!enc)return next();
    let rel; try{rel=decodeURIComponent(req.path)}catch(e){return next()} if(rel.endsWith('/'))rel+='index.html';
    const ext=(rel.match(/\.([a-z]+)$/)||[])[1]; if(!TYPES[ext]||rel.includes('..'))return next();
    const file=path.join(siteDir,rel); if(!file.startsWith(path.resolve(siteDir)+path.sep))return next();
    let st; try{st=fs.statSync(file)}catch(e){return next()} if(!st.isFile()||st.size<4096)return next();
    let z; try{z=await squeeze(file,st,enc)}catch(e){return next()}
    res.setHeader('vary','accept-encoding'); res.setHeader('etag',z.etag); res.setHeader('content-type',TYPES[ext]);
    res.setHeader('cache-control',ext==='html'||/config\.js$/.test(rel)?'no-cache':/^\/lib\//.test(rel)&&req.query.v?'public, max-age=31536000, immutable':'public, max-age=0');   // a library's address carries its version
    res.setHeader('x-content-type-options','nosniff'); res.setHeader('x-frame-options','DENY'); res.setHeader('referrer-policy','strict-origin-when-cross-origin');
    if(req.headers['if-none-match']===z.etag)return res.status(304).end();
    res.setHeader('content-encoding',enc); res.setHeader('content-length',z.body.length);
    if(req.method==='HEAD')return res.end(); res.end(z.body);
  });
  app.locals.squeezeSite=()=>{const f=path.join(siteDir,'index.html'); try{const st=fs.statSync(f); for(const e of ['br','gzip'])squeeze(f,st,e).catch(()=>{})}catch(e){}};
  // 10.11: a logos' sheet asked for with its version (logos/A.webp?v=…, from the build) is kept by the browser for good
  app.use(express.static(siteDir,{index:'index.html',etag:true,setHeaders:(res,p)=>{if(/\.html$/.test(p)||/config\.js$/.test(p))res.setHeader('cache-control','no-cache'); else if(/[\\/]logos[\\/][^\\/]+\.webp$/.test(p)&&res.req&&res.req.query&&res.req.query.v)res.setHeader('cache-control','public, max-age=31536000, immutable'); res.setHeader('x-content-type-options','nosniff'); res.setHeader('x-frame-options','DENY'); res.setHeader('referrer-policy','strict-origin-when-cross-origin')}}));
  // 5.12 (the links review): a page that is not there says so in the site's words, with the way home (an address under
  // /api answers in JSON, as the page expects)
  const NF=`<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>תיק צ׳יק – הדף לא נמצא</title><link rel="icon" href="/icon.svg" type="image/svg+xml"><style>:root{--bg:#f3f5f8;--card:#fff;--line:#e2e8f0;--ink:#1e293b;--muted:#5b6b80;--acc:#6D28D9}@media (prefers-color-scheme:dark){:root{--bg:#0E0A14;--card:#1A1320;--line:#33263A;--ink:#F4ECF2;--muted:#B3A2B2;--acc:#A78BFA}}html,body{overflow-x:clip}body{margin:0;background:var(--bg);color:var(--ink);font-family:Heebo,"Segoe UI",Arial,sans-serif;font-size:16px;line-height:1.6}main{max-width:520px;margin:12vh auto 0;padding:24px 16px;text-align:center}.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:28px 18px}h1{font-size:24px;margin:0 0 8px}p{margin:0 0 18px;color:var(--muted)}a{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border-radius:10px;background:var(--acc);color:#fff;text-decoration:none;font-weight:600}a:focus-visible{outline:3px solid var(--ink);outline-offset:2px}</style></head><body><main><div class="card"><h1>הדף לא נמצא</h1><p>הכתובת לא קיימת באתר, או שהדף הועבר.</p><a href="/">חזרה לתיק</a></div></main></body></html>`;
  app.use((req,res)=>{if(req.path.startsWith('/api/'))return res.status(404).json({error:{code:'not_found',message:'לא נמצא'}}); res.status(404).type('html').send(NF)});
  return app;
}

export function bootstrap(store){
  // the owner, from the environment, once; later password changes live in the database
  if(OWNER_EMAIL&&!store.userByEmail(OWNER_EMAIL)){
    const pw=env.OWNER_PASSWORD||''; if(pw.length<8){log('OWNER_PASSWORD missing or shorter than 8 characters: the owner cannot sign in yet');}
    else{store.addUser({email:OWNER_EMAIL,name:env.OWNER_NAME||'',password:pw,role:'owner'});log('owner created')}
  }
  // 18.12 (the owner forgot the password; the site cannot mail a reset link from Resend's own sender): OWNER_NEW_PASSWORD
  // in Railway sets the owner's password once and signs the owner out everywhere. Its hash is kept, so a value left in the
  // environment does nothing on the next start; a new value applies once more
  // 22.12 (round 2, U-23, SEC2-06): what marks it as done is a slow hash with its own salt (a fast sha256 of the password was
  // kept before, and it goes when the variable is gone); the reset link is closed and the audit log has it
  {const np=String(env.OWNER_NEW_PASSWORD||''), own=store.users().find(u=>u.role==='owner'), was=store.getMeta('owner_pw_applied')||'';
    const same=()=>{const [s,x]=was.split(':'); if(!x)return was===createHash('sha256').update('opw:'+np).digest('hex'); return Store.hash(np,s)===x};
    if(!np&&was)store.setMeta('owner_pw_applied','');
    else if(np&&was&&!was.includes(':')&&same()){const s=randomBytes(16).toString('hex'); store.setMeta('owner_pw_applied',s+':'+Store.hash(np,s))}
    if(np&&own&&np.length>=8&&!(was&&same())){const s=randomBytes(16).toString('hex'); store.setPassword(own.id,np); store.endSessions(own.id); store.setMeta('owner_pw_applied',s+':'+Store.hash(np,s)); store.setMeta('reset:'+own.id,'null');
      audit(store,{user:own,action:'owner.password_from_env',target:own.id,detail:{},ip:''}); log('owner password set from OWNER_NEW_PASSWORD (once); it can be removed from the environment')}
    else if(np&&np.length<8)log('OWNER_NEW_PASSWORD shorter than 8 characters: not used')}
  try{const L=store.users().filter(u=>u.role!=='owner').map(u=>store.userBytes(u.id)); if(L.length)log(`storage: the fullest account holds ${(Math.max(...L)/1048576).toFixed(2)} MB of ${USER_ROOM/1048576}`)}catch(e){log('storage check failed:',e.message)}   // no name: only whether the ceiling is far
  if(!store.getMeta('instance'))store.setMeta('instance',randomBytes(8).toString('hex'));
  store.setMeta('serverStart',JSON.stringify(new Date().toISOString()));   // 8.11: the silence of a scheduled job is judged from here (server/health.js)
  adminSchema(store); try{const n=backfillActive(store); if(n)log(`management: ${n} past days of activity taken from the usage, AI and sign-in records`)}catch(e){log('management backfill failed:',e.message)}
  // 16.12 (the court, T-14): an account that never had its seen list gets it now, its lists as they are (as its first look would)
  try{for(const u of store.users())if(!store.getDoc('seen/'+u.id).exists)seenOfUser(store,u.id,symsOfUser(store,u.id))}catch(e){log('seen lists failed:',e.message)}
  mailNote(store,null);   // system/mail: whether sending is set up (the page shows it next to the consent switches)
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
  const dbFile=env.DB_FILE||path.join(DATA_DIR,'tikchik.sqlite');
  if(!fs.existsSync(DATA_DIR)){log(`DATA_DIR ${DATA_DIR} does not exist: creating it. On Railway, add a Volume mounted at ${DATA_DIR} or the data is lost on every deploy.`)}
  const store=new Store(dbFile); bootstrap(store);
  // 28.12 (the security pass): the headless browser runs as another user (server/headless.js), so the data folder is the server's alone
  if(process.getuid&&process.getuid()===0)try{fs.chmodSync(DATA_DIR,0o700)}catch(e){log('data folder: could not close it to other users: '+e.message)}
  const siteDir=path.join(ROOT,'site'); try{buildSite(ROOT)}catch(e){log('build failed:',e.message)}
  const app=createApp({store,siteDir}); app.locals.squeezeSite();
  if(!PERSIST)log('WARNING: no Railway Volume is attached to this service: the data is lost at every deploy');
  // 15.12 (the audit, P1-10): a promise nobody waited for that failed is written to the log, and the server goes on
  process.on('unhandledRejection',e=>log('unhandled rejection:',e&&e.stack||e));
  const server=app.listen(PORT,()=>log(`תיק צ׳יק listening on ${PORT}, data in ${dbFile}, ${store.users().length} user(s)`));
  // 18.12 (the court, T-41): a deploy sends SIGTERM. Node, the container's first process, ignored it until the hard kill, in the
  // middle of whatever was being saved. Now: no new connections, the requests in hand finish (5 seconds; the live streams are then
  // cut, and the page joins the new server), the jobs stop, the database is closed
  process.once('SIGTERM',()=>{log('SIGTERM: closing (no new requests; the ones in hand finish)'); try{app.locals.jobs&&app.locals.jobs.stop()}catch(e){}
    const bye=()=>{try{store.close()}catch(e){} log('closed'); process.exit(0)}; server.close(bye); for(const r of app.locals.streams)try{r.end()}catch(e){} try{server.closeIdleConnections()}catch(e){}
    setTimeout(()=>{try{server.closeAllConnections()}catch(e){}},5000).unref(); setTimeout(bye,9000).unref()});
  // 9.11 "יומן ביצועים": every run, every manual run and every new version, with alerts (server/admin/runs.js)
  runsSetup({push:pushTo,canSystem:u=>canMc(u,'system')});
  try{deployOnStart(store,{version:app.locals.verOf?app.locals.verOf():''})}catch(e){log('deploy log: '+e.message)}
  // 28.12: a command of the board that this version's commit names ("mc#12") moves to "בוצעה" by itself (server/admin/board.js)
  try{const n=boardPast(store); if(n)log('board: commands done outside it, written to its history: '+n)}catch(e){log('board: '+e.message)}
  try{const m=boardOnDeploy(store); if(m.length)log('board: moved to done by this version: '+m.join(', '))}catch(e){log('board: '+e.message)}
  // 25.11: the exchange's calendar of trading days kept from the last run, for the server's clock of the Tel Aviv market
  try{ilSchedLoad(store)}catch(e){}
  if(env.JOBS!=='0')app.locals.jobs=startJobs(store,{log,dataDir:DATA_DIR,onRun:e=>runLog(store,e)});
  // 8.11: live US prices from Finnhub's trade stream during the New York session (server/rt.js)
  if(env.JOBS!=='0'&&env.RT!=='0')try{app.locals.rt=startRt(store,{log})}catch(e){log('rt: '+e.message)}
  // 28.12: one line on how the headless browser runs, 20 seconds after a start: its version, and that it is not the server's user
  if(env.JOBS!=='0'&&env.HL_UID){const t=setTimeout(()=>import('./headless.js').then(m=>m.hlWho()).then(w=>log('headless: '+w),e=>log('headless: the browser did not start: '+(e&&e.message||e))),20e3); t.unref()}
  // 8.11: the smoke test once per build, 45 seconds after the start (server/control.js)
  if(env.JOBS!=='0')try{smokeOnStart(store,{port:PORT,version:app.locals.verOf?app.locals.verOf():'',log})}catch(e){log('smoke: '+e.message)}
  // 23.12: the QA agent's acceptance round once per build, after the smoke test (server/agents.js)
  if(env.JOBS!=='0')try{qaOnStart(store,{run:app.locals.jobs&&app.locals.jobs.run,version:app.locals.verOf?app.locals.verOf():''})}catch(e){log('agent-qa: '+e.message)}
  // 9.11: a consistency check that found gaps is run again after a deploy (server/control.js)
  if(env.JOBS!=='0')try{recheckOnStart(store,{run:app.locals.jobs&&app.locals.jobs.run,version:app.locals.verOf?app.locals.verOf():'',log})}catch(e){log('recheck: '+e.message)}
  // 9.11: the restore test once, three minutes after a start, when it never ran (server/control.js)
  if(env.JOBS!=='0')try{restoreOnStart(store,{dataDir:DATA_DIR,log})}catch(e){log('restore: '+e.message)}
  // 1.11: the heartbeat, the downtime, the incidents and the alerts to the management
  startOps(store,{log,send:sendMail,push:pushTo});
  startRadar(store,{log,push:pushTo,cat:()=>mcCatalog(path.join(ROOT,'page','live.html'))});
  // a first copy right away when today has none (a new server, or after an update)
  if(PERSIST)try{const st=backupStatus(store,{dataDir:DATA_DIR}); if(!st.files.some(f=>f.name.includes(new Date().toISOString().slice(0,10)))){const r=backupNow(store,{dataDir:DATA_DIR}); log('backup at start:',path.basename(r.file))}}catch(e){log('backup at start failed:',e.message)}
  // 31.10: the economic calendar, built at start when it is a day old or missing (a cheap build from what is kept)
  {const c=store.getDoc('research/ecocal'); const age=c.exists&&c.data.updatedAt?Date.now()-new Date(c.data.updatedAt).getTime():Infinity; if(age>20*36e5||(c.data.macro||[]).length<MACRO_KEYS.length)setTimeout(()=>{try{ecocalTask(store,{log})}catch(e){log('ecocal at start failed:',e.message)}},3000)}
  // 24.11: the new listings, when the list is missing or a day old (a new version, a server that was down at its hour)
  if(env.JOBS!=='0'&&ipoStale(store)){const t=setTimeout(()=>{const j=app.locals.jobs; if(j)j.run('ipos'); else ipoTask(store,{log}).catch(e=>log('new listings at start failed:',e&&e.message||e))},25000); if(t&&t.unref)t.unref()}
  // no prices yet (a new server, or an import without them), or prices older than a quarter hour (a deploy): fetch them now
  // instead of waiting for the next run, so a change to the price sources reaches the page with the deploy that carries it
  {const q=store.getDoc('quotes/latest'); const age=q.exists&&q.data.updatedAt?Date.now()-new Date(q.data.updatedAt).getTime():Infinity;
    if((!q.exists||age>15*60e3)&&!pullOff())setTimeout(()=>refreshQuotes(store,{log,reason:'הפעלת השרת'}).catch(e=>log('price update at start failed:',e.message)),5000);}
  // 6.11: a split that came while the server was down, or before this check (SOXX, 5.11): found and applied at start
  {const t=setTimeout(()=>{try{reconcileSplits(store,{log})}catch(e){log('splits at start failed:',e&&e.message)} if(!pullOff())confirmSplits(store,{log}).catch(()=>{})},40000); if(t&&t.unref)t.unref()}
  // 29.10: the news and their readings older than an hour (a deploy in the middle of the day): gathered and read now,
  // so the screen does not wait for the next half hour
  {const j=app.locals.jobs, x=store.getDoc('research/newsx'); const age=x.exists&&x.data&&x.data.updatedAt?Date.now()-new Date(x.data.updatedAt).getTime():Infinity;
    const p=new Date().toLocaleString('en-US',{timeZone:'Asia/Jerusalem',hour:'numeric',hour12:false}); const h=+p;
    if(j&&age>60*60e3&&h>=7&&h<=23)setTimeout(()=>{j.run('news')},20000)}
}
