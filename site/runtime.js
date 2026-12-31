// תיק צ׳יק – the page's runtime on the site's own server.
// The page was written against the claude.ai artifact runtime (window.claude.use('db' | 'user' | 'sample' | 'downloads' |
// 'mcp' | 'permissions')). This module serves the same six namespaces from this site's server: documents through
// /api/db, live changes through one event stream, Claude through /api/ask, a price refresh through /api/prices.
// Sign-in is e-mail and password, kept in an HttpOnly cookie; nothing secret is in the page.

const API='/api';
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isMap=v=>v&&typeof v==='object'&&!Array.isArray(v);
const MODELS={quick:'claude-haiku-5-5',default:'claude-sonnet-5-5',complex:'claude-sonnet-5-5',files:'claude-fable-5-1',quickfiles:'claude-haiku-5-5'};
// reading uploaded files goes to the strongest model; the server falls back to the next one when it cannot read (FILE_MODELS)
const MODEL_NAMES={'claude-fable-5-1':'המנוע המעמיק','claude-opus-5-5':'המנוע החזק','claude-sonnet-5-5':'המנוע הרגיל','claude-haiku-5-5':'המנוע המהיר'};

// 31.12: the last "מחק את כל הנתונים שלי" this page knows of. After a later one, on another device, what the page holds is refused, and the page starts over (tc-wiped)
let WIPE=''; const wipedElse=()=>dispatchEvent(new Event('tc-wiped'));
async function call(method,url,body,signal){
  let r;
  try{r=await fetch(API+url,{method,credentials:'same-origin',headers:{'x-tc':'1',...(WIPE?{'x-tc-w':WIPE}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body),signal})}
  catch(e){if(e&&e.name==='AbortError')throw {code:'cancelled',message:'cancelled'};throw {code:'server_unavailable',message:String(e&&e.message||e)}}
  // a stop while the answer is still arriving (a long reading starts its answer early) is a stop, not a broken answer
  let j=null, bad=false; try{j=await r.json()}catch(e){if((e&&e.name==='AbortError')||(signal&&signal.aborted))throw {code:'cancelled',message:'cancelled'}; bad=true}
  // an answer that is not what the server sends (a proxy page, a cut connection) is an error, never "no data"
  if(r.ok&&(bad||j===null||typeof j!=='object'))throw {code:'invalid_response',message:'התשובה מהשרת לא תקינה',status:r.status};
  // a long reading answers 200 early (to keep the connection open); a failure after that comes as {"error":...}
  if(r.ok&&j.error&&j.error.code&&!j.content)throw {code:j.error.code,message:j.error.message||'',status:r.status};
  if(r.ok)return j;
  const code=(j&&j.error&&j.error.code)||(r.status===401||r.status===403?'not_granted':r.status===429?'rate_limited':r.status===413?'too_large':r.status>=500?'upstream_error':'invalid_argument');
  const err={code,message:(j&&j.error&&j.error.message)||('HTTP '+r.status),status:r.status,...(j&&j.error&&j.error.ticket?{ticket:j.error.ticket}:{})};
  if(code==='wiped')wipedElse();
  // 16.12 (the court, T-05): the sign-in ran out in the middle of a visit. The sign-in is drawn once (a retry no longer draws it
  // again over what is being typed), and signing in again as the same person returns to the page as it was (see held)
  if(r.status===401&&url!=='/login'&&url!=='/me'){const back=document.activeElement; setTimeout(()=>{if(!document.getElementById('tcLogin'))showGate('login',{err:'החיבור פג. היכנס שוב.',again:back||true})},0)}
  throw err;
}

// ---- the sign-in screen ----
// 25.11 (the owner: "בדף של ההתחברות תוסיף ברקע דברים יפים שקשורים לבורסה והשקעות… וצבעים שתואמים את האתר"): the screen was a
// grey page with a navy button (an orange one at night), none of them the site's. Its colours are the site's own now (the
// page's tokens: the violet accent, the two backgrounds, the inks), and behind the card there is a market drawn in them:
// candles that climb, the line of their closes with its area, a slower average, the volume, a ring of a portfolio's
// parts. A drawing only (aria-hidden, no figures, no names), under a card that stays opaque enough to read; it moves
// once on arrival, and not at all for someone who asked for less motion. The "loading" card of every visit has none
// 5.12: the lines right after the first rule hold what the site's own stylesheet gives the sign-in on the full page (box
// sizing, the base size and line, the weights, a link's focus), so the light sign-in page (site/gate.html) looks the same
const CSS=`
#tcGate{--g-bg:#F6F5FC;--g-surface:rgb(255 255 255 / .95);--g-ink:#14122E;--g-ink2:#44425F;--g-muted:#5F5D7C;--g-line:#D9D6EC;--g-accent:#7C3AED;--g-accent-ink:#6D28D9;--g-field:#FFFFFF;--g-err:#B91C1C;--g-up:#13773A;--g-down:#C81E1E;--g-ok:#0F6B33;--g-art:.34;--g-r1:#7C3AED;--g-r2:#2DD4BF;--g-r3:#A78BFA;--g-glow:.30;--g-teal:.22;--g-fill:.30;
  position:fixed;inset:0;z-index:1000;background:var(--g-bg);display:flex;align-items:center;justify-content:center;padding:24px;font-family:Heebo,"Segoe UI",Arial,sans-serif;direction:rtl;color:var(--g-ink);overflow:auto}
#tcGate,#tcGate *{box-sizing:border-box} #tcGate{font-size:16px;line-height:1.55;font-variant-numeric:lining-nums tabular-nums} #tcGate h1{font-weight:600} #tcGate label{font-weight:500} #tcGate .note{max-width:65ch}
#tcGate a:focus-visible{outline:2px solid #7C3AED;outline-offset:2px} html[data-theme="dark"] #tcGate a:focus-visible{outline-color:#C4B5FD}
html[data-theme="dark"] #tcGate{--g-field-line:#6E6CA8;--g-bg:#07071A;--g-surface:rgb(17 18 51 / .93);--g-ink:#F4F3FF;--g-ink2:#C9C8E6;--g-muted:#A5A4CC;--g-line:#3A3C78;--g-accent:#7C3AED;--g-accent-ink:#B9A3FF;--g-field:#0B0B24;--g-err:#FCA5A5;--g-up:#4ADE80;--g-down:#F87171;--g-ok:#86EFAC;--g-art:.7;--g-r1:#8B5CF6;--g-r2:#2DD4BF;--g-r3:#C4B5FD;--g-glow:.46;--g-teal:.26;--g-fill:.42}
html[data-theme="dark"] #tcGate .bgx .vol{opacity:.34} html[data-theme="dark"] #tcGate .bgx .grid{opacity:.6} html[data-theme="dark"] #tcGate .bgx .ln{stroke:#8B5CF6;opacity:.95} html[data-theme="dark"] #tcGate .bgx .avg{opacity:.7}
#tcGate .bgx{position:absolute;inset:0;overflow:hidden;pointer-events:none}
#tcGate .bgx svg{position:absolute;inset:0;width:100%;height:100%;display:block}
#tcGate .bgx .grid{stroke:var(--g-line);stroke-width:1;opacity:.55}
#tcGate .bgx .up{fill:var(--g-up);stroke:var(--g-up)} #tcGate .bgx .dn{fill:var(--g-down);stroke:var(--g-down)}
#tcGate .bgx .cd{opacity:0;animation:tcIn .5s ease-out forwards}
#tcGate .bgx .vol{fill:var(--g-accent);opacity:.16}
#tcGate .bgx .ln{fill:none;stroke:var(--g-accent);stroke-width:4;stroke-linecap:round;stroke-linejoin:round;opacity:.8;stroke-dasharray:3200;stroke-dashoffset:3200;animation:tcDraw 2.4s ease-out .2s forwards}
#tcGate .bgx .avg{fill:none;stroke:var(--g-accent-ink);stroke-width:2;stroke-dasharray:3 9;stroke-linecap:round;opacity:.55}
#tcGate .bgx .area{opacity:0;animation:tcArea 1.6s ease-out 1.2s forwards}
#tcGate .bgx .blob{animation:tcFloat 16s ease-in-out infinite alternate}
#tcGate .bgx .ring{fill:none} #tcGate .bgx .rg{opacity:.45} html[data-theme="dark"] #tcGate .bgx .rg{opacity:.7}
#tcGate .bgx .ga0{stop-color:var(--g-accent);stop-opacity:var(--g-fill)} #tcGate .bgx .ga1{stop-color:var(--g-accent);stop-opacity:0}
#tcGate .bgx .gb0{stop-color:var(--g-accent);stop-opacity:var(--g-glow)} #tcGate .bgx .gb1{stop-color:var(--g-accent);stop-opacity:0}
#tcGate .bgx .gc0{stop-color:#2DD4BF;stop-opacity:var(--g-teal)} #tcGate .bgx .gc1{stop-color:#2DD4BF;stop-opacity:0}
@keyframes tcIn{to{opacity:var(--g-art)}} @keyframes tcDraw{to{stroke-dashoffset:0}} @keyframes tcArea{to{opacity:1}} @keyframes tcFloat{to{transform:translate(40px,-30px)}}
@media (prefers-reduced-motion:reduce){#tcGate .bgx .cd{animation:none;opacity:var(--g-art)} #tcGate .bgx .ln{animation:none;stroke-dashoffset:0} #tcGate .bgx .area{animation:none;opacity:1} #tcGate .bgx .blob{animation:none}}
#tcGate .card{position:relative;width:min(320px,100%);background:var(--g-surface);border:1px solid var(--g-line);border-radius:14px;padding:18px 18px 16px;box-shadow:0 18px 50px rgb(76 29 149 / .18);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
#tcGate .mark svg{width:22px;height:22px}
#tcGate .mark{display:grid;place-items:center;width:40px;height:40px;margin:0 auto 6px;border-radius:11px;background:var(--g-accent);color:#fff;box-shadow:0 8px 16px -8px rgb(76 29 149 / .6)}
/* 7.12 the site's one 3D moment: the mark tips up into place as the sign-in opens (nothing to misread here: no figures) */
@media (prefers-reduced-motion:no-preference){html:not(.a11y-rm):not(.intro-ran) #tcGate .mark{animation:tcMark .7s cubic-bezier(.2,.7,.2,1) .1s both}}
@keyframes tcMark{from{opacity:0;transform:perspective(320px) rotateX(70deg) rotateY(-30deg) translateY(-8px)}to{opacity:1;transform:none}}
#tcGate h1{margin:0;font-size:20px;line-height:1.25;color:var(--g-ink);text-align:center}
#tcGate .sub{margin:0 0 10px;color:var(--g-muted);font-size:13px;line-height:1.4;text-align:center}
#tcGate label{display:block;font-size:13px;color:var(--g-ink2);margin:8px 0 3px}
#tcGate input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;min-height:44px;padding:8px 12px;border:1px solid var(--g-field-line,#8D8AAE);border-radius:10px;background:var(--g-field);color:var(--g-ink)}
#tcGate input:focus{outline:2px solid var(--g-accent-ink);outline-offset:1px;border-color:var(--g-accent-ink)}
#tcGate input[type=email]{direction:ltr;text-align:left}
#tcGate .agree{display:flex;gap:10px;align-items:flex-start;min-height:44px;margin-top:12px;line-height:1.45} #tcGate .agree input{width:22px;min-height:22px;height:22px;flex:none;margin:1px 0 0;padding:0;accent-color:var(--g-accent)} #tcGate .agree a{color:var(--g-accent-ink)} #tcGate .lim{margin-top:16px;font-size:14px;line-height:1.5;text-align:start} #tcGate .lim ol{margin:6px 0 0;padding-inline-start:20px} #tcGate .lim li{margin:4px 0}
#tcGate .btn{display:block;width:100%;min-height:44px;margin-top:14px;border:0;background:var(--g-accent);color:#fff;border-radius:10px;padding:9px 16px;font:inherit;font-size:15px;font-weight:600;cursor:pointer}
#tcGate .btn:focus-visible,#tcGate .lnk:focus-visible{outline:2px solid var(--g-accent-ink);outline-offset:3px}
#tcGate .btn:disabled{opacity:.6;cursor:default}
#tcGate .btn[hidden]{display:none} #tcGate .btn.alt2{margin-top:10px;background:none;border:1.5px solid var(--g-accent-ink);color:var(--g-accent-ink)}
#tcGate .note{font-size:12px;color:var(--g-muted);margin:4px 0 0;line-height:1.45;text-align:center}
#tcGate .err{color:var(--g-err);font-size:13px;margin:8px 0 0} #tcGate .err:empty{display:none}
#tcGate .alt{margin:10px 0 0;padding-top:6px;border-top:1px solid var(--g-line);text-align:center;font-size:14px;color:var(--g-ink2)}
#tcGate .lnk{border:0;background:none;min-height:44px;padding:4px 2px;font:inherit;font-size:14px;font-weight:600;color:var(--g-accent-ink);cursor:pointer;text-decoration:underline;text-underline-offset:3px}
#tcGate .fg{margin:2px 0 0;text-align:center} #tcGate .okm{color:var(--g-ok);font-size:13.5px;line-height:1.55;margin:10px 0 0} #tcGate .okm:empty{display:none}
#tcGate .hint{font-size:12px;color:var(--g-muted);margin:4px 0 0}
#tcGate input.code{direction:ltr;text-align:left;letter-spacing:.08em;text-transform:uppercase}
`;
// the market behind the card: the same drawing on every visit (a fixed seed), from the page's own colours
function gateArt(o){o=o||{}; const P=o.id||'tcG';
  // 25.11 (the owner, on the wide screen's day picture: "אני רוצה שזה ייראה בדיוק ככה גם במחשב וגם במובייל כולל מצב יום ולילה"):
  // one composition on every screen and in both looks: the ring at the top corner, the candles and their line across the
  // screen behind the card, the volume along the bottom, a violet glow above and a teal one below. The drawing is made
  // for the screen's own shape (a unit of it is about a pixel, as on the wide screen), so a phone gets the same picture
  // with fewer candles, not a strip cut out of the wide one
  let seed=o.seed||20261125; const rnd=()=>{seed=(seed*1664525+1013904223)%4294967296; return seed/4294967296};
  const vw=(()=>{try{return Math.max(320,innerWidth||1280)}catch(e){return 1280}})(), vh=(()=>{try{return Math.max(480,innerHeight||900)}catch(e){return 900}})();
  const W=Math.round(vw/1.0667), H=Math.round(vh/1.0667), k=H/800, small=W<700, N=Math.max(8,Math.round(W/40)), step=W/N, bw=18, Y=y=>y*k;
  let c=560; const C=[];
  for(let n=0;n<N;n++){const drift=-9.5*30/N+(rnd()-0.42)*46, o=c, cl=Math.max(150,Math.min(640,o+drift)), hi=Math.min(o,cl)-8-rnd()*26, lo=Math.max(o,cl)+8+rnd()*26; c=cl; C.push({x:step*n+step/2,o,cl,hi,lo,v:24+rnd()*86})}
  let cd='', vol='', sum=0; const pts=[], avg=[];
  C.forEach((q,n)=>{const up=q.cl<=q.o, y0=Y(Math.min(q.o,q.cl)), y1=Y(Math.max(q.o,q.cl));
    cd+=`<g class="cd ${up?'up':'dn'}" style="animation-delay:${n*45}ms"><line x1="${q.x.toFixed(1)}" x2="${q.x.toFixed(1)}" y1="${Y(q.hi).toFixed(1)}" y2="${Y(q.lo).toFixed(1)}" stroke-width="2"/><rect x="${(q.x-bw/2).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw}" height="${Math.max(4,y1-y0).toFixed(1)}" rx="3"/></g>`;
    vol+=`<rect class="vol" x="${(q.x-bw/2).toFixed(1)}" y="${(H-q.v).toFixed(1)}" width="${bw}" height="${q.v.toFixed(1)}" rx="3"/>`;
    pts.push([q.x,Y(q.cl)]); sum+=q.cl; avg.push([q.x,Y(sum/(n+1)+34)])});
  // the line and its area reach both edges of the screen
  const edge=P=>[[0,P[0][1]],...P,[W,P[P.length-1][1]]], path=P=>P.map((q,n)=>(n?'L':'M')+q[0].toFixed(1)+' '+q[1].toFixed(1)).join(' ');
  const grid=[160,280,400,520,640].map(y=>`<line class="grid" x1="0" x2="${W}" y1="${Y(y).toFixed(1)}" y2="${Y(y).toFixed(1)}"/>`).join('');
  const rr=small?46:86, rc=rr+(small?26:64), sw=small?16:26, rx=o.ringEnd?W-rc:rc, ry=o.ringEnd?H-rc-(small?120:160):rc;
  const ring=parts=>{const L=2*Math.PI*rr; let off=0; return parts.map(([f,col])=>{const q=`<circle class="ring" cx="${rx}" cy="${ry}" r="${rr}" stroke="${col}" stroke-width="${sw}" stroke-dasharray="${(L*f-10).toFixed(1)} ${(L-(L*f-10)).toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}" transform="rotate(-90 ${rx} ${ry})"/>`; off+=L*f; return q}).join('')};
  return `<div class="bgx" aria-hidden="true"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" focusable="false">
    <defs><linearGradient id="${P}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="ga0"/><stop offset="1" class="ga1"/></linearGradient>
      <radialGradient id="${P}b"><stop offset="0" class="gb0"/><stop offset="1" class="gb1"/></radialGradient>
      <radialGradient id="${P}c"><stop offset="0" class="gc0"/><stop offset="1" class="gc1"/></radialGradient></defs>
    <circle class="blob" cx="${(W-190*Math.min(1,W/1200)*1.6).toFixed(0)}" cy="130" r="${Math.min(330,W*0.62).toFixed(0)}" fill="url(#${P}b)"/><circle class="blob" cx="${Math.min(170,W*0.3).toFixed(0)}" cy="${(H-110).toFixed(0)}" r="${Math.min(300,W*0.6).toFixed(0)}" fill="url(#${P}c)" style="animation-delay:-6s"/>
    ${grid}${vol}
    <path class="area" d="${path(edge(pts))} L${W} ${H} L0 ${H} Z" fill="url(#${P}a)"/>
    ${cd}<path class="avg" d="${path(edge(avg))}"/><path class="ln" d="${path(edge(pts))}"/>
    <g class="rg">${ring([[0.46,'var(--g-r1)'],[0.3,'var(--g-r2)'],[0.24,'var(--g-r3)']])}</g>
  </svg></div>`}
// the drawing follows the screen when its shape changes (a phone turned on its side, a window pulled)
let GATE_RS=0; try{addEventListener('resize',()=>{clearTimeout(GATE_RS); GATE_RS=setTimeout(()=>{const b=document.querySelector('#tcGate .bgx'); if(b)b.outerHTML=gateArt(); const k=document.getElementById('tcBack'); if(k)k.innerHTML=gateArt(BACK_ART)},200)})}catch(e){}
const GATE_MARK='<div class="mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-9"/><path d="M15 6h6v6"/></svg></div>';
// while the sign-in shows, the site behind it takes no focus (Tab left the form for the hidden tabs and menu); what the page
// adds meanwhile too
let GATE_MO=null;
const gateInert=el=>{if(document.body)for(const c of document.body.children)if(c!==el&&c instanceof HTMLElement&&!c.inert&&!/^(SCRIPT|STYLE)$/.test(c.tagName)){c.inert=true; c.dataset.gateInert='1'}};
function gateEl(){
  let el=document.getElementById('tcGate');
  if(!el){const st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);
    el=document.createElement('div');el.id='tcGate';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-labelledby','tcGateH');
    (document.body||document.documentElement).appendChild(el)}
  gateInert(el); if(!GATE_MO&&document.body){GATE_MO=new MutationObserver(()=>{const g=document.getElementById('tcGate'); if(g)gateInert(g)}); GATE_MO.observe(document.body,{childList:true})}
  return el;
}
// 30.12: can this device recognise its owner (a fingerprint, a face, the device's PIN)? Browsers inside other apps often cannot
const canPasskey=async()=>{try{return !!window.PublicKeyCredential&&await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()}catch(e){return false}};
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64u=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
async function passkeyIn(){
  const o=await call('POST','/passkey/ask',{}), c=await navigator.credentials.get({publicKey:{challenge:unb64u(o.challenge),rpId:o.rpId,userVerification:'required',timeout:60000}}), R=c.response;
  try{return await call('POST','/passkey/login',{id:c.id,clientData:b64u(R.clientDataJSON),authData:b64u(R.authenticatorData),sig:b64u(R.signature)})}
  catch(e){if(e.code==='unknown_key')try{await PublicKeyCredential.signalUnknownCredential({rpId:o.rpId,credentialId:c.id})}catch(x){} throw e}   // where the browser knows how, the device forgets a key that was removed here
}
let GATE_DONE=null, SIGNUP=false;
const INVITE=(()=>{try{return new URLSearchParams(location.search).get('invite')||''}catch(e){return ''}})();
// 1.11: /admin sends a signed-out visitor here with ?next=admin; after signing in, someone allowed goes back there
const RESET=(()=>{try{const u=new URL(location.href), t=u.searchParams.get('reset')||''; if(!t)return ''; u.searchParams.delete('reset'); history.replaceState(null,'',u.pathname+(u.searchParams.toString()?'?'+u.searchParams:'')+u.hash); return t}catch(e){return ''}})();
const NEXT_ADMIN=(()=>{try{return new URLSearchParams(location.search).get('next')==='admin'}catch(e){return false}})();
function showGate(kind,x={}){
  const el=gateEl(), hd=s=>`${GATE_MARK}<h1 id="tcGateH">תיק צ׳יק</h1><p class="sub">${s}</p>`, head=hd('כל התיק במסך אחד'), art=gateArt();
  if(kind==='loading'){el.innerHTML=`<div class="card">${head}<p class="sub">טוען…</p></div>`;return}
  if(kind==='login'){
    el.innerHTML=`${art}<div class="card">${hd('כמה התיק שווה, ממה הוא מורכב וכמה ממנו בדולר. תיעוד ומעקב, לא ייעוץ ולא ביצוע עסקאות.')}<form id="tcLogin" novalidate><label for="tcEmail">מייל</label><input id="tcEmail" type="email" autocomplete="username" required value="${esc(x.email||'')}">
      <label for="tcPass">סיסמה</label><input id="tcPass" type="password" autocomplete="current-password" required>
      <div id="tcCodeBox" hidden><label for="tcOtp">הקוד מאפליקציית האימות</label><input id="tcOtp" class="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="11" placeholder="6 ספרות"><p class="hint">אין את הטלפון? אפשר להקליד אחד מקודי הגיבוי.</p></div>
      <button class="btn" type="submit">כניסה</button><button class="btn alt2" type="button" id="tcPk" hidden>כניסה בטביעת אצבע או בזיהוי פנים</button><p class="err" id="tcErr" role="alert">${esc(x.err||'')}</p>${x.ok?`<p class="okm" role="status">${esc(x.ok)}</p>`:''}</form>
      <p class="fg"><button type="button" class="lnk" id="tcForgot">שכחתי את הסיסמה</button></p>
      ${SIGNUP?'<p class="alt">משתמש חדש? <button type="button" class="lnk" id="tcToReg">הרשמה עם קוד הזמנה</button></p>':''}
      <p class="note">הנתונים שלך נשמרים בחשבון שלך ואינם גלויים למשתמשים אחרים.${SIGNUP?'':' את החשבון פותח בעל הדף.'} <a href="accessibility.html">הצהרת נגישות</a></p></div>`;
    const f=document.getElementById('tcLogin'), toReg=document.getElementById('tcToReg');
    document.getElementById('tcForgot').addEventListener('click',()=>showGate('forgot',{email:document.getElementById('tcEmail').value}));
    if(toReg)toReg.addEventListener('click',()=>showGate('register',{email:document.getElementById('tcEmail').value})); setTimeout(()=>{try{document.getElementById(x.email?'tcPass':'tcEmail').focus()}catch(e){}},30);
    // 2.12 (the accessibility review): a failed sign-in kept no focus (the button was disabled under it) and its error was
    // tied to no field; a malformed address is said as such, before asking the server
    const bad=(id,m)=>{for(const x of ['tcEmail','tcPass'])document.getElementById(x).removeAttribute('aria-invalid'); const i=document.getElementById(id); i.setAttribute('aria-invalid','true'); i.setAttribute('aria-describedby','tcErr'); document.getElementById('tcErr').textContent=m; setTimeout(()=>{try{i.focus(); i.select&&i.select()}catch(e){}},20)};
    const entered=r=>{if(NEXT_ADMIN&&r&&r.me&&r.me.mc){location.href='/admin';return}
      if(x.again&&r&&r.me&&window.__tc&&r.me.id===window.__tc.id&&!r.me.mustChange){hideGate(); relogged(); try{x.again.focus&&x.again.focus()}catch(e){} return}   // the same person: no reload, the waiting saves go now
      location.reload()};
    const askCode=m=>{const cb=document.getElementById('tcCodeBox'), otp=document.getElementById('tcOtp'); cb.hidden=false; otp.value=''; document.getElementById('tcErr').textContent=m||'הכניסה לא הצליחה.'; setTimeout(()=>{try{otp.focus()}catch(e){}},20)};
    // 30.12: the device's fingerprint or face in place of the password. Shown only where the device can; a failure leaves
    // the form as it was. With two-step on, the code is still asked: "ticket" says the fingerprint was right
    let ticket=''; const pk=document.getElementById('tcPk'), noTicket=()=>{if(ticket){ticket=''; document.getElementById('tcCodeBox').hidden=true}};
    canPasskey().then(ok=>{pk.hidden=!ok}); for(const i of ['tcEmail','tcPass'])document.getElementById(i).addEventListener('input',noTicket);
    pk.addEventListener('click',async()=>{const er=document.getElementById('tcErr'); er.textContent=''; noTicket(); pk.disabled=true;
      try{entered(await passkeyIn())}
      catch(e){if(e.code==='need_code'&&e.ticket){ticket=e.ticket; askCode(e.message)} else {er.textContent=typeof e.code==='string'?e.message:'הזיהוי לא הושלם. אפשר לנסות שוב, או להיכנס עם מייל וסיסמה. עוד לא הפעלת? אחרי הכניסה: הגדרות, "כניסה ואבטחה".'; setTimeout(()=>{try{pk.focus()}catch(x){}},20)}}
      finally{pk.disabled=false}});
    f.addEventListener('submit',async ev=>{ev.preventDefault(); const b=f.querySelector('button'); document.getElementById('tcErr').textContent='';
      if(ticket){b.disabled=true; try{entered(await call('POST','/passkey/login',{ticket,code:document.getElementById('tcOtp').value}))}catch(e){b.disabled=false; if(e.code==='expired')noTicket(); if(e.code==='need_code'||e.code==='bad_code')askCode(e.message); else document.getElementById('tcErr').textContent=e.message||'הכניסה לא הצליחה.'} return}
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(document.getElementById('tcEmail').value.trim()))return bad('tcEmail','כתובת המייל לא תקינה. בדוק שהקלדת אותה עד הסוף.');
      b.disabled=true;
      const cb=document.getElementById('tcCodeBox'), otp=document.getElementById('tcOtp');
      try{const r=await call('POST','/login',{email:document.getElementById('tcEmail').value,password:document.getElementById('tcPass').value,...(cb.hidden?{}:{code:otp.value})}); entered(r)}
      catch(e){b.disabled=false;
        if(e.code==='need_code'||e.code==='bad_code')askCode(e.message); else bad(e.code==='bad_login'?'tcPass':'tcEmail',e.message||'הכניסה לא הצליחה.')}});
    return;
  }
  // "שכחתי את הסיסמה": the address, and a letter with a link; the answer is the same for an address the site does not know
  if(kind==='forgot'){
    el.innerHTML=`${art}<div class="card">${head}<p class="sub">שכחת את הסיסמה? נשלח קישור למייל שלך, ודרכו בוחרים סיסמה חדשה.</p><form id="tcFg" novalidate>
      <label for="tcEmail">המייל של החשבון</label><input id="tcEmail" type="email" autocomplete="username" required value="${esc(x.email||'')}">
      <button class="btn" type="submit">לשלוח לי קישור</button><p class="err" id="tcErr" role="alert"></p><p class="okm" id="tcOkm" role="status"></p></form>
      <p class="alt"><button type="button" class="lnk" id="tcToLog">חזרה לכניסה</button></p></div>`;
    const f=document.getElementById('tcFg'); setTimeout(()=>{try{document.getElementById('tcEmail').focus()}catch(e){}},30);
    document.getElementById('tcToLog').addEventListener('click',()=>showGate('login',{email:document.getElementById('tcEmail').value}));
    f.addEventListener('submit',async ev=>{ev.preventDefault(); const b=f.querySelector('button[type=submit]'), er=document.getElementById('tcErr'), ok=document.getElementById('tcOkm'), em=document.getElementById('tcEmail').value.trim(); er.textContent=''; ok.textContent='';
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){er.textContent='כתוב את כתובת המייל של החשבון.';return}
      b.disabled=true;
      try{const r=await call('POST','/forgot',{email:em}); ok.textContent=`אם הכתובת רשומה באתר, נשלח אליה עכשיו מייל עם קישור לבחירת סיסמה חדשה. הקישור תקף ל-${(r&&r.minutes)||30} דקות. לא הגיע? כדאי לבדוק גם בתיקיית הספאם.`; b.textContent='נשלח'}
      catch(e){b.disabled=false; er.textContent=e.message||'השליחה לא הצליחה. נסה שוב.'}});
    return;
  }
  // the link of the letter: a new password, twice; then the sign-in, with it
  if(kind==='reset'){
    el.innerHTML=`${art}<div class="card">${head}<p class="sub">בחירת סיסמה חדשה לחשבון</p><form id="tcRs" novalidate>
      <label for="tcNew">סיסמה חדשה (8 תווים לפחות)</label><input id="tcNew" type="password" autocomplete="new-password" minlength="8" required>
      <label for="tcNew2">הסיסמה שוב</label><input id="tcNew2" type="password" autocomplete="new-password" minlength="8" required>
      <button class="btn" type="submit">שמירת הסיסמה</button><p class="err" id="tcErr" role="alert"></p></form>
      <p class="alt"><button type="button" class="lnk" id="tcToLog">חזרה לכניסה</button></p></div>`;
    const f=document.getElementById('tcRs'); setTimeout(()=>{try{document.getElementById('tcNew').focus()}catch(e){}},30);
    document.getElementById('tcToLog').addEventListener('click',()=>showGate('login'));
    f.addEventListener('submit',async ev=>{ev.preventDefault(); const b=f.querySelector('button[type=submit]'), er=document.getElementById('tcErr'), pw=document.getElementById('tcNew').value; er.textContent='';
      if(pw.length<8){er.textContent='סיסמה של 8 תווים לפחות.';return}
      if(pw!==document.getElementById('tcNew2').value){er.textContent='שתי הסיסמאות לא זהות.';return}
      b.disabled=true;
      try{const r=await call('POST','/reset',{token:x.token,password:pw}); showGate('login',{email:(r&&r.email)||'',ok:'הסיסמה הוחלפה. אפשר להיכנס איתה עכשיו.'})}
      catch(e){b.disabled=false; er.textContent=e.message||'השמירה לא הצליחה.'; if(e.code==='bad_token'){const a=document.createElement('button'); a.type='button'; a.className='lnk'; a.textContent='לבקש קישור חדש'; a.addEventListener('click',()=>showGate('forgot')); er.appendChild(document.createTextNode(' ')); er.appendChild(a)}}});
    return;
  }
  if(kind==='register'){
    el.innerHTML=`${art}<div class="card">${head}<p class="sub">הרשמה עם קוד הזמנה מבעל הדף</p><p class="sub">תיק צ׳יק מרכז במקום אחד את ההשקעות שלך מכמה בתי השקעות: כמה הכול שווה, ממה הוא מורכב ומה השתנה. זה פיילוט סגור וחינמי של עד 20 איש.</p><form id="tcReg" novalidate>
      <label for="tcEmail">מייל</label><input id="tcEmail" type="email" autocomplete="username" required value="${esc(x.email||'')}">
      <label for="tcPass">סיסמה (8 תווים לפחות)</label><input id="tcPass" type="password" autocomplete="new-password" minlength="8" required>
      <label for="tcPass2">הסיסמה שוב</label><input id="tcPass2" type="password" autocomplete="new-password" minlength="8" required>
      <label for="tcCode">קוד הזמנה</label><input id="tcCode" class="code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" required value="${esc(x.code||INVITE)}">
      <div class="lim" role="group" aria-labelledby="tcLimH"><b id="tcLimH">תיק צ׳יק נמצא בפיילוט חינמי. לפני שמתחילים:</b><ol>
        <li>האתר מציג מידע וחישובים. זו לא המלצה.</li>
        <li>השווי, הרווח והמס מחושבים ממה שהזנת, ולא הושוו לדוח של ברוקר. ייתכנו טעויות. מה שקובע הוא הדוח של בית ההשקעות.</li>
        <li>מחיר ראשון לנייר חדש יכול להתעכב. כשחסרים נתונים, חלק מהמספרים לא יוצגו.</li>
        <li>קובץ שמעלים נשלח לשירות בינה מלאכותית חיצוני. כדאי לחתוך ממנו שם ומספר חשבון.</li>
        <li>בעל האתר עלול לראות אילו ניירות מוחזקים בו, בלי סכומים. בקבוצה קטנה אפשר אולי לנחש של מי.</li>
        <li>אין כרגע התראות על תוכן של חדשות.</li>
        <li>יש גיבוי פעם ביום, ולכן אפשר לאבד עד יום של שינויים.</li>
        <li>אחרי מחיקת חשבון נשארים רישומי כניסה ועותקי גיבוי.</li></ol></div>
      <label for="tcAgree" class="agree"><input id="tcAgree" type="checkbox" required><span>קראתי, ואני מסכים להשתתף ול<a href="terms.html" target="_blank" rel="noopener">תנאי השימוש והפרטיות</a>.</span></label>
      <button class="btn" type="submit">הרשמה</button><p class="err" id="tcErr" role="alert">${esc(x.err||'')}</p></form>
      <p class="alt">כבר יש לך חשבון? <button type="button" class="lnk" id="tcToLog">כניסה</button></p>
      <p class="note">כל משתמש רואה רק את התיק של עצמו. התיק שלך לא גלוי למשתמשים אחרים.</p></div>`;
    const f=document.getElementById('tcReg'); setTimeout(()=>{try{document.getElementById('tcEmail').focus()}catch(e){}},30);
    document.getElementById('tcToLog').addEventListener('click',()=>showGate('login',{email:document.getElementById('tcEmail').value}));
    f.addEventListener('submit',async ev=>{ev.preventDefault(); const b=f.querySelector('button[type=submit]'), er=document.getElementById('tcErr'); er.textContent='';
      const v=id=>document.getElementById(id).value, pw=v('tcPass');
      // 18.12 (the court, T-20): the sign-up's errors are tied to their field, as the sign-in's are
      const bad=(id,m)=>{for(const x of f.querySelectorAll('[aria-invalid]'))x.removeAttribute('aria-invalid'); const i=document.getElementById(id); i.setAttribute('aria-invalid','true'); i.setAttribute('aria-describedby','tcErr'); er.textContent=m; setTimeout(()=>{try{i.focus()}catch(e){}},20)};
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('tcEmail').trim()))return bad('tcEmail','כתובת המייל לא תקינה. בדוק שהקלדת אותה עד הסוף.');
      if(pw.length<8)return bad('tcPass','סיסמה של 8 תווים לפחות.');
      if(pw!==v('tcPass2'))return bad('tcPass2','שתי הסיסמאות לא זהות.');
      if(!v('tcCode').trim())return bad('tcCode','צריך קוד הזמנה מבעל הדף.');
      if(!document.getElementById('tcAgree').checked)return bad('tcAgree','כדי להירשם צריך לאשר את תנאי השימוש והפרטיות.');
      b.disabled=true;
      try{await call('POST','/register',{email:v('tcEmail'),password:pw,code:v('tcCode'),agree:true}); try{sessionStorage.setItem('tc_av_new','1')}catch(e){} location.replace(location.pathname)}   // 22.12: the page's first load after a sign-up opens the choice of a picture
      catch(e){b.disabled=false; const at={bad_email:'tcEmail',exists:'tcEmail',short_password:'tcPass',weak_password:'tcPass',bad_code:'tcCode',closed:'tcCode',full:'tcCode',no_consent:'tcAgree'}[e.code]; if(at)bad(at,e.message||'ההרשמה לא הצליחה.'); else er.textContent=e.message||'ההרשמה לא הצליחה.'}});
    return;
  }
  if(kind==='change'){
    el.innerHTML=`${art}<div class="card">${head}<p class="sub">ברוך הבא. בחר סיסמה משלך במקום זו שקיבלת.</p><form id="tcChg" novalidate>
      <label for="tcOld">הסיסמה שקיבלת</label><input id="tcOld" type="password" autocomplete="current-password">
      <label for="tcNew">סיסמה חדשה (8 תווים לפחות)</label><input id="tcNew" type="password" autocomplete="new-password" minlength="8">
      <button class="btn" type="submit">שמירה והמשך</button><p class="err" id="tcErr" role="alert"></p></form></div>`;
    const f=document.getElementById('tcChg');
    f.addEventListener('submit',async ev=>{ev.preventDefault(); const b=f.querySelector('button'); b.disabled=true;
      try{await call('POST','/password',{old:document.getElementById('tcOld').value,password:document.getElementById('tcNew').value}); hideGate(); if(GATE_DONE)GATE_DONE()}
      catch(e){b.disabled=false; document.getElementById('tcErr').textContent=e.message||'השמירה לא הצליחה.'}});
    return;
  }
  el.innerHTML=`<div class="card">${head}<p class="err">${esc(x.err||'שגיאה')}</p><button class="btn" type="button" onclick="location.reload()">לנסות שוב</button></div>`;
}
// 1.12 (the owner: "תוסיף רקע למערכת לכל הדפים כמו בהתחברות רק תשנה אייקונים אבל תנגיש"): the sign-in's drawn market behind every
// page, with other candles and the ring at the other corner. Behind the cards, which stay opaque, and much fainter than on the
// sign-in so text over it keeps its contrast; it never moves (no animation at all), is hidden from screen readers and from print,
// and is left out for someone who asked for more contrast
const BACK_ART={seed:20261201,ringEnd:true,id:'tcK'};
function showBack(){try{if(document.getElementById('tcBack')||!document.body)return;
  const st=document.createElement('style'); st.id='tcBackCss';
  st.textContent=CSS.split('\n').filter(l=>l.includes('.bgx')).join('\n').replace(/#tcGate/g,'#tcBack')+`
#tcBack{--g-ink:#14122E;--g-line:#D9D6EC;--g-accent:#7C3AED;--g-accent-ink:#6D28D9;--g-up:#13773A;--g-down:#C81E1E;--g-r1:#7C3AED;--g-r2:#2DD4BF;--g-r3:#A78BFA;--g-art:.17;--g-glow:.16;--g-teal:.12;--g-fill:.12;position:fixed;inset:0;z-index:-1;pointer-events:none}
html[data-theme="dark"] #tcBack{--g-line:#3A3C78;--g-accent-ink:#B9A3FF;--g-up:#4ADE80;--g-down:#F87171;--g-r1:#8B5CF6;--g-r3:#C4B5FD;--g-art:.32;--g-glow:.24;--g-teal:.16;--g-fill:.18}
#tcBack .bgx *{animation:none!important}
#tcBack .bgx .cd{opacity:var(--g-art)!important} #tcBack .bgx .ln{stroke-dashoffset:0!important;opacity:.42!important} #tcBack .bgx .area{opacity:1!important}
#tcBack .bgx .avg{opacity:.26!important} #tcBack .bgx .vol{opacity:.09!important} #tcBack .bgx .grid{opacity:.5!important} #tcBack .bgx .rg{opacity:.24!important}
html[data-theme="dark"] #tcBack .bgx .ln{opacity:.55!important} html[data-theme="dark"] #tcBack .bgx .rg{opacity:.4!important}
@media print{#tcBack{display:none}} @media (prefers-contrast:more){#tcBack{display:none}} @media (forced-colors:active){#tcBack{display:none}}`;
  document.head.appendChild(st);
  const el=document.createElement('div'); el.id='tcBack'; el.setAttribute('aria-hidden','true'); el.innerHTML=gateArt(BACK_ART);
  document.body.prepend(el)}catch(e){}}
function hideGate(){const el=document.getElementById('tcGate');if(el)el.remove(); if(GATE_MO){GATE_MO.disconnect(); GATE_MO=null} document.querySelectorAll('[data-gate-inert]').forEach(c=>{c.inert=false; delete c.dataset.gateInert})}

// ---- live changes: one event stream; listeners per document and per collection ----
const DOC_L=new Map(), COL_L=new Map();
let ES=null;
function stream(){
  if(ES)return; try{ES=new EventSource(API+'/db/stream')}catch(e){return}
  ES.onmessage=ev=>{let m=null; try{m=JSON.parse(ev.data)}catch(e){return} const p=m.path; if(!p)return;
    if(p==='data/users/'+window.__tc.id+'/wiped'){if(m.at!==WIPE)wipedElse(); return}
    for(const f of (DOC_L.get(p)||[]))f();
    const c=p.slice(0,p.lastIndexOf('/')); for(const f of (COL_L.get(c)||[]))f()};
  ES.onerror=()=>{}; // the browser reconnects by itself
}
// the page shows a line while a document it follows has failed to load, and hides it once that document loads
const tell=(path,ok,e)=>{try{window.dispatchEvent(new CustomEvent('tc-load',{detail:{path,ok,code:e&&e.code}}))}catch(x){}};
const retry=(e,i,load,alive)=>{if(i>=3||!e||e.code==='not_granted'||e.code==='permission_denied'||e.code==='cancelled')return; setTimeout(()=>{if(alive())load()},[5000,20000,60000][i])};
// 16.12 (the court, T-05): a save refused because the sign-in ran out (401) waits here until the same person signs in again in
// this page, and is then sent; leaving the page meanwhile asks first. It used to fail, and the reload after signing in lost it
let HELD=0, RELOG=null, RELOG_OK=null;
const relogWait=()=>RELOG||(RELOG=new Promise(ok=>{RELOG_OK=ok}));
function relogged(){const f=RELOG_OK; RELOG=null; RELOG_OK=null; if(f)f(); if(ES&&ES.readyState===2){ES=null; stream()}}
const held=async f=>{try{return await f()}catch(e){if(!(e&&e.status===401))throw e; HELD++; try{await relogWait(); return await f()}finally{HELD--}}};
addEventListener('beforeunload',e=>{if(HELD>0){e.preventDefault(); e.returnValue=''}});
const addL=(map,k,f)=>{const s=map.get(k)||new Set(); s.add(f); map.set(k,s); return()=>{s.delete(f)}};

// 29.12: a line at the top of the page, in the strip of the management's messages (tools/build.js)
function strip(text,link,seen){const go=()=>{const n=document.createElement('div'), t=document.createElement('div'); n.className='nt'; t.textContent=text+' ';
    if(link){const a=document.createElement('a'); a.href=link[0]; a.textContent=link[1]; a.style.cssText='color:inherit;font-weight:700;display:inline-block;padding:4px 0'; t.appendChild(a)} n.appendChild(t);
    if(seen){const x=document.createElement('button'); x.type='button'; x.setAttribute('aria-label','לסגור את ההודעה'); x.textContent='×'; x.onclick=()=>{try{localStorage.setItem(seen,'1')}catch(e){} n.remove()}; n.appendChild(x)}
    let b=document.getElementById('tcNotes'); if(!b){b=document.createElement('div'); b.id='tcNotes'; b.setAttribute('role','region'); b.setAttribute('aria-label','הודעות מהאתר'); document.body.prepend(b)} b.prepend(n)};
  if(document.readyState==='loading')addEventListener('DOMContentLoaded',go); else go()}

export async function boot(){
  // 29.12 (the owner: "מצב אורח"): a made-up portfolio, with no account (demo.js)
  if(new URLSearchParams(location.search).get('demo')==='1'){const {demo}=await import('./demo.js'); window.__tcDemo=true; hideGate(); strip('זה תיק לדוגמה. כל הנתונים בדויים, ושום דבר לא נשמר.',['/','להתחיל עם התיק שלי']); return demo()}
  // 28.12 (the owner's command): on the light page the landing stands before the sign-in. Its buttons open the same sign-in over
  // it, and the browser's back closes it again; a link with an invitation, a reset or ?next=admin goes straight to the sign-in
  const land=!INVITE&&!RESET&&!NEXT_ADMIN&&document.getElementById('tcLand');
  if(land){let from=null; land.addEventListener('click',e=>{const b=e.target.closest('[data-tc-open]'); if(!b)return; from=b; history.pushState({tcGate:1},''); showGate(b.dataset.tcOpen==='join'&&SIGNUP?'register':'login')});
    addEventListener('popstate',()=>{hideGate(); if(from)from.focus()})}
  else showGate('loading');
  // 30.12: a server that is being replaced by a new version does not answer for a few seconds: asked again, for about 15 seconds
  let who=null; for(let n=1;;n++)try{who=await call('GET','/me');break}catch(e){if(n<6&&['server_unavailable','upstream_error','invalid_response'].includes(e.code)){await new Promise(r=>setTimeout(r,1000*n));continue} showGate('error',{err:'השרת לא זמין כרגע. נסה שוב בעוד רגע.'});return {use:async()=>null}}
  if((!who||!who.me)&&RESET){SIGNUP=!!who&&!!who.signup; showGate('reset',{token:RESET}); return {use:()=>new Promise(()=>{})}}
  if(!who||!who.me){SIGNUP=!!who&&!!who.signup; if(!land)showGate(SIGNUP&&INVITE?'register':'login',INVITE&&!SIGNUP?{err:'ההרשמה סגורה כרגע. בקש מבעל הדף קוד הזמנה חדש.'}:{}); return {use:()=>new Promise(()=>{})}}
  const me=who.me; WIPE=me.wiped||'';
  // 5.12: the light sign-in page (site/gate.html) of a visitor who signed in meanwhile (another tab): the site itself
  if(document.documentElement.hasAttribute('data-gate')){location.replace('/'+location.search+location.hash); return {use:()=>new Promise(()=>{})}}
  if(NEXT_ADMIN&&me.mc&&!me.mustChange){location.replace('/admin'); return {use:()=>new Promise(()=>{})}}
  if(me.mustChange){await new Promise(r=>{GATE_DONE=r;showGate('change')})}
  hideGate(); showBack();
  if((me.owner||me.manage)&&who.persist===false){try{const w=document.createElement('div');w.setAttribute('role','alert');w.style.cssText='position:sticky;top:0;z-index:999;background:#b42318;color:#fff;padding:10px 16px;font:600 14px/1.5 Heebo,Arial,sans-serif;text-align:center;direction:rtl';
    w.textContent='אזהרה: הנתונים לא נשמרים לצמיתות. לשרת ב-Railway לא מחובר דיסק (Volume), ולכן כל עדכון של האתר מוחק את התיקים ואת המשתמשים. אל תעלה נתונים עד שזה יתוקן.';document.body.prepend(w)}catch(e){}}
  // 31.10: owner is the one person whose documents are the site's shared paths; an admin manages the site (manage) and
  // invests in their own area, like a partner
  window.__tc={id:me.id,email:me.email,owner:me.owner,admin:!!me.admin,manage:!!(me.owner||me.manage),mc:!!me.mc,signOut:async()=>{try{await call('POST','/logout',{})}catch(e){} location.reload()}};
  if(me.test)strip('משתמש בדיקה (פיקטיבי). זה תיק דוגמה: ההחזקות, הסכומים וההפקדות בדויים.');
  if(me.trial){let off=false; try{off=localStorage.getItem('tr_trial_x')==='1'}catch(e){} if(!off)strip((me.trial===1?'שבוע הניסיון שלך: נשאר יום אחד.':'שבוע הניסיון שלך: נשארו '+me.trial+' ימים.')+' בינתיים הכול נשאר פתוח גם אחריו.',null,'tr_trial_x')}
  stream();

  // ---- db ----
  const snap=(id,r)=>({id,v:r&&r.updatedAt,exists:!!(r&&r.exists),data:()=>r&&r.exists?JSON.parse(JSON.stringify(r.data)):undefined,metadata:{hasPendingWrites:false,fromCache:false}});
  const enc=encodeURIComponent;
  // 8.11: the documents the page reads first are asked for as soon as the user is known, while the page's script is still being
  // read; the page's first read of each takes that answer (if it is under ten seconds old), every later read asks again
  const PREF=new Map();
  try{const b=me.owner?null:'data/users/'+me.id+'/', L=b?['portfolio','settings','plan','history','daily','pulse'].map(n=>b+n):['portfolio/main','settings/main','plan/main','history/main','history/daily','alerts/pulse'];
    for(const p of [...L,'quotes/latest','history/prices'])PREF.set(p,{at:Date.now(),pr:call('GET','/db/doc?path='+enc(p)).catch(()=>null)})}catch(e){}
  const pref=async p=>{const x=PREF.get(p); if(!x)return null; PREF.delete(p); return Date.now()-x.at<10000?await x.pr:null};
  // 5.12 (speed): the reads the page asks for in one moment (a chart's three documents for each holding, at opening) go as
  // one request; a document the server leaves for later, one that failed, or a batch that failed is asked for alone, as before
  const one=p=>call('GET','/db/doc?path='+enc(p));
  let BQ=null;
  const read=p=>{if(!BQ){BQ=new Map(); setTimeout(()=>{const q=[...BQ]; BQ=null;
      for(let i=0;i<q.length;i+=40){const part=q.slice(i,i+40); if(part.length===1){one(part[0][0]).then(part[0][1].ok,part[0][1].no); continue}
        call('GET','/db/docs?paths='+enc(part.map(x=>x[0]).join(','))).then(r=>{for(const [k,w] of part){const x=r&&r.docs&&r.docs[k]; if(x&&x.s===200&&x.b&&!x.b.later)w.ok(x.b); else one(k).then(w.ok,w.no)}},()=>{for(const [k,w] of part)one(k).then(w.ok,w.no)})}},0)}
    let w=BQ.get(p); if(!w){w={}; w.pr=new Promise((ok,no)=>{w.ok=ok; w.no=no}); BQ.set(p,w)} return w.pr};
  // 15.12 (the audit): a save names the version the page made it from (base), and the server refuses it when the document has
  // changed since (409). 20.12 (round 2, U-03): the page says which version it took in (it was the last one read, which the
  // page may never have shown), and a refused save is put by the page (merge) on what is saved now and sent again. Several
  // documents go in one request, all or none. Answers [{data,v}]: what was saved, and its version
  const WQ=new Map(), inTurn=(p,f)=>{const pr=(WQ.get(p)||Promise.resolve()).then(f,f); WQ.set(p,pr); return pr};
  const save=L=>inTurn('save',async()=>{for(let n=0;;n++)try{
      const r=await held(()=>L.length>1?call('PUT','/db/docs',{docs:L.map(x=>({path:x.path,data:x.data,base:x.base}))}):call('PUT','/db/doc?path='+enc(L[0].path)+(L[0].base?'&base='+enc(L[0].base):''),L[0].data));
      return L.map((x,i)=>({data:x.data,v:L.length>1?r.updatedAt[i]:r.updatedAt}))
    }catch(e){if(!(e&&e.code==='conflict')||n>=4||!L.every(x=>x.merge))throw e;
      const cur=await Promise.all(L.map(x=>one(x.path))), now=cur.map(c=>c&&c.exists?c.data:null); L=L.map((x,i)=>({...x,data:x.merge(now[i],now),base:cur[i]&&cur[i].updatedAt}))}});
  const docRef=p=>{const id=p.slice(p.lastIndexOf('/')+1); return {
    id, path:p,
    get:async()=>snap(id,(await pref(p))||await read(p)),
    set:d=>save([{path:p,data:d}]),
    update:d=>inTurn('save',()=>held(()=>call('PATCH','/db/doc?path='+enc(p),d))),
    delete:async()=>{await call('DELETE','/db/doc?path='+enc(p))},
    onSnapshot:(cb,onErr)=>{let live=true, seq=0, tries=0; const load=async()=>{const n=++seq; try{const r=(n===1&&await pref(p))||await read(p); tries=0; if(live&&n===seq){tell(p,true);cb(snap(id,r))}}catch(e){if(live&&n===seq){tell(p,false,e); if(onErr)onErr(e); retry(e,tries++,load,()=>live)}}};
      load(); const off=addL(DOC_L,p,load); return()=>{live=false;off()}},
    collection:c=>colRef(p+'/'+c)
  }};
  const colRef=(p,q={})=>({
    id:p.slice(p.lastIndexOf('/')+1), path:p,
    doc:id=>docRef(p+'/'+(id||Math.random().toString(36).slice(2,12))),
    where:(f,op,v)=>colRef(p,{...q,wf:f,wo:op,wv:JSON.stringify(v)}),
    orderBy:(f,d)=>colRef(p,{...q,orderBy:f,dir:d||'asc'}),
    limit:n=>colRef(p,{...q,limit:n}),
    get:async()=>{const r=await call('GET','/db/list?'+new URLSearchParams({path:p,...q})); const docs=(r.docs||[]).map(d=>snap(d.id,{exists:true,data:d.data})); return {docs,size:docs.length,empty:!docs.length}},
    onSnapshot:(cb,onErr)=>{let live=true, seq=0, tries=0; const self=colRef(p,q); const load=async()=>{const n=++seq; try{const s=await self.get(); tries=0; if(live&&n===seq)cb(s)}catch(e){if(live&&n===seq){if(onErr)onErr(e); retry(e,tries++,load,()=>live)}}};
      load(); const off=addL(COL_L,p,load); return()=>{live=false;off()}}
  });
  const dbNS={doc:docRef,collection:p=>colRef(p),save};

  // ---- user ----
  const userNS={
    id:async()=>me.id, me:async()=>({id:me.id,name:me.name||'',email:me.email}),
    isOwner:async()=>!!me.owner, canEdit:async()=>!!me.owner, can:async()=>true,
    profiles:async ids=>Object.fromEntries((ids||[]).map(i=>[i,{id:i,name:i===me.id?(me.name||''):''}])), search:async()=>[]
  };

  // ---- sample: Claude through /api/ask ----
  const b64=blob=>new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result).split(',')[1]||'');fr.onerror=()=>rej(fr.error);fr.readAsDataURL(blob)});
  async function sample(input,opts){
    opts=opts||{};
    const turns=typeof input==='string'?[{role:'user',content:input}]:(input||[]).map(t=>({role:t.role==='assistant'?'assistant':'user',content:String(t.content==null?'':t.content)}));
    if(!turns.length||turns[turns.length-1].role!=='user')turns.push({role:'user',content:'.'});
    const imgs=[]; for(const im of (opts.images||[])){try{imgs.push({type:'image',source:{type:'base64',media_type:im.type||'image/jpeg',data:await b64(im)}})}catch(e){}}
    const messages=turns.map((t,i)=>i===turns.length-1&&imgs.length?{role:t.role,content:[...imgs,{type:'text',text:t.content}]}:{role:t.role,content:t.content});
    // files / quickfiles: reading a statement, through the server's streaming path, with room for a long answer (a
    // statement of half a year can have hundreds of transactions; the model's thinking counts in the same limit)
    const tier=['quick','complex','files','quickfiles'].includes(opts.modelTier)?opts.modelTier:'default', fileRead=tier==='files'||tier==='quickfiles';
    const body={model:MODELS[tier],max_tokens:fileRead?32000:8192,messages}; if(fileRead)body.purpose='files';
    if(opts.json)body.system='Reply with a single JSON value and nothing else: no prose, no code fences.';
    // 3.11: which part of צ׳יקו asks (the management counts the AI costs by it); a short name, nothing else
    if(typeof opts.feature==='string'&&/^chico_[a-z]{1,12}$/.test(opts.feature))body.feature=opts.feature;
    const r=await call('POST','/ask',body,opts.signal);
    const text=((r&&r.content)||[]).filter(c=>c.type==='text').map(c=>c.text).join('');
    // which model answered, and which could not (the page says so under a reading)
    sample.last={model:(r&&r.model)||body.model,name:MODEL_NAMES[(r&&r.model)||body.model]||(r&&r.model)||body.model,fallbackFrom:((r&&r.fallbackFrom)||[]).map(m=>MODEL_NAMES[m]||m),tier};
    // the same, for this call only (two reads can run at once, and sample.last belongs to whichever ended last)
    if(opts.meta&&typeof opts.meta==='object')Object.assign(opts.meta,sample.last);
    if(typeof opts.onText==='function'){try{opts.onText({text,delta:text})}catch(e){}}
    return {text,truncated:!!(r&&r.stop_reason==='max_tokens'),modelTierApplied:tier};
  }
  sample.json=async(input,opts)=>{
    const {text}=await sample(input,{...(opts||{}),json:true,onText:null});
    let t=String(text||'').trim(); const m=t.match(/```(?:json)?\s*([\s\S]*?)```/); if(m)t=m[1].trim();
    try{return JSON.parse(t)}catch(e){}
    const a=t.search(/[\[{]/); if(a>=0){const b=Math.max(t.lastIndexOf('}'),t.lastIndexOf(']')); if(b>a){try{return JSON.parse(t.slice(a,b+1))}catch(e){}}}
    throw {code:'invalid_json',message:'The answer was not JSON',text};
  };
  sample.limits=async()=>({maxPromptBytes:400000,images:{maxCount:12}});

  // ---- downloads, the price refresh, permissions ----
  const downloadsNS={save:async({filename,data})=>{const u=URL.createObjectURL(data);const a=document.createElement('a');a.href=u;a.download=filename||'file';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)}};
  const mcpNS={
    callTool:async(server,tool,input,opts)=>{if(tool!=='fire_trigger')throw {code:'not_in_manifest',message:'unknown tool'}; const r=await call('POST','/prices',{reason:(input&&input.text)||''},opts&&opts.signal); return {payload:r,result:r}},
    describeTool:async()=>({name:'fire_trigger'})
  };
  const permissionsNS={state:async()=>'granted',request:async()=>({}),manage:async()=>{}};

  return {use:async name=>({db:dbNS,user:userNS,sample,downloads:downloadsNS,mcp:mcpNS,permissions:permissionsNS})[name]||null};
}
