// Build site/index.html from the page (page/live.html, the same file that is published in Claude).
// The page is kept as it is: the build wraps it in a full HTML document and adds a small bootstrap that gives the page
// window.claude.use (served by runtime.js from this site's server), plus a small account button (sign out; for the
// owner: users and backup). usage: node tools/build.js
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

// the default universe of the "what fits my portfolio" ranking: the largest US companies in the page's own list of
// securities (shares only, by market value), for the night's research when nothing else names a universe
export function buildUniverse(root,h,{top=400}={}){
  const i=h.indexOf('<script type="text/plain" id="symdb">'), j=h.indexOf('</script>',i); if(i<0||j<0)return [];
  const rows=h.slice(h.indexOf('>',i)+1,j).trim().split('\n').map(l=>l.split('\t')).filter(p=>p.length>=6&&p[2]==='S'&&/^[A-Z][A-Z.\-]{0,6}$/.test(p[0])&&+p[5]>0);
  const seen=new Set(), keys=[]; for(const p of rows.sort((a,b)=>+b[5]-+a[5])){const k=p[0].replace(/\.[A-Z]$/,m=>m); if(seen.has(p[1]))continue; seen.add(p[1]); keys.push(k); if(keys.length>=top)break}
  fs.writeFileSync(path.join(root,'shared','universe.json'),JSON.stringify({keys,at:new Date().toISOString().slice(0,10),rule:'the largest US shares by market value in the page\'s list, one per company'},null,0)+'\n');
  return keys;
}
export function buildSite(root){
  const src=path.join(root,'page','live.html');
  let h=fs.readFileSync(src,'utf8');
  // 1.12: the list of securities lives in page/symdb.txt (kept out of live.html so the page stays readable); put back here
  // as the block the rest of the build already knows
  // the same for the big libraries (page/lib/*.js): back in their own place, so extractLibs below finds them as before
  // 1.12: the list goes in first, before the libraries: jspdf's own code holds the text "</body></html>", and the list put there
  // cut the library short (its tail leaked into the page, with a style that changed the page's margins)
  const sdb=path.join(root,'page','symdb.txt'); if(fs.existsSync(sdb)&&!h.includes('id="symdb"'))h=h.replace('</body></html>',`<script type="text/plain" id="symdb">\n${fs.readFileSync(sdb,'utf8')}</script>\n</body></html>`);
  h=h.replace(/<script data-tclib="([a-z]+)"><\/script>/g,(_,n)=>'<script>'+fs.readFileSync(path.join(root,'page','lib',n+'.js'),'utf8')+'</script>');
  try{buildUniverse(root,h)}catch(e){console.error('universe:',e.message)}
  h=h.replace('נתוני התיק שמורים בחשבון שלך. פתח את הדף כשאתה מחובר ל-Claude כדי לראות אותם.','נתוני התיק שמורים בחשבון שלך. היכנס כדי לראות אותם.');
  const m=h.match(/<head>([\s\S]*?)<\/head>\s*<body>/);
  const reset=m?((m[1].match(/<style>([\s\S]*?)<\/style>/)||[])[1]||''):'';
  let body=m?h.slice(m.index+m[0].length):h;
  const end=body.lastIndexOf('</body></html>'); if(end>=0)body=body.slice(0,end);
  const t=body.match(/<title>([\s\S]*?)<\/title>\s*/); const title=t?t[1]:'תיק צ׳יק';
  // the big libraries (PDF and Excel: about 2.7 MB of the page) go to files of their own in site/lib, loaded when the page
  // needs them: reading a PDF or Excel statement, exporting a report. The page asks through window.__tcLib(name); in
  // Claude, where the page is one file, the libraries stay inside it and that call is not there
  const libs=extractLibs(body,path.join(root,'site','lib')); body=libs.body;
  // 28.10: the list of every searchable security (about 700 KB of text) goes to a file of its own too, with its version
  // in its address: a browser keeps it across the page's new versions, and the page reads it when a search needs it
  {const sm=body.match(/<script type="text\/plain" id="symdb">\n?([\s\S]*?)<\/script>\s*/); if(sm){const txt=sm[1], dir=path.join(root,'site','lib'); fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'symdb.txt'),txt); const u='lib/symdb.txt?v='+createHash('sha1').update(txt).digest('hex').slice(0,10);
    body=body.slice(0,sm.index)+body.slice(sm.index+sm[0].length); libs.loader+=`<script>window.__tcSymdb=${JSON.stringify(u)};</script>\n`}}
  // 10.11: the logos' sheets with their version too (a hash of each file): the page asks for logos/A.webp?v=…, which the
  // server lets the browser keep for good; a sheet that changes gets a new address
  {const dir=path.join(root,'site','logos'), V={}; try{for(const f of fs.readdirSync(dir))if(f.endsWith('.webp'))V[f.slice(0,-5)]=createHash('sha1').update(fs.readFileSync(path.join(dir,f))).digest('hex').slice(0,10)}catch(e){}
    if(Object.keys(V).length)libs.loader+=`<script>window.__tcLogoV=${JSON.stringify(V)};</script>\n`}
  if(t)body=body.slice(0,t.index)+body.slice(t.index+t[0].length);
  // 30.12: a page opened in the seconds a new version replaces the old one got 502 for runtime.js, asked once, and stood there
  // saying "no portfolio". It asks again until it is answered (under a new address: a browser may remember a failed module),
  // and meanwhile says what is happening over the empty page. The sign-in page's landing stays readable, so it is not covered
  const load=`function tcLoad(n){return import('./runtime.js'+(n?'?r='+n:'')).then(function(m){var w=document.getElementById('tcWait'); if(w)w.remove(); return m},function(){
    if(!document.getElementById('tcWait')&&!document.documentElement.hasAttribute('data-gate')){var d=document.createElement('div'); d.id='tcWait'; d.dir='rtl'; d.setAttribute('role','status');
      d.style.cssText='position:fixed;inset:0;z-index:1001;display:grid;place-items:center;padding:24px;text-align:center;font:500 18px/1.6 Heebo,Arial,sans-serif;background:var(--bg,#fff);color:var(--ink,#14122E)';
      document.documentElement.appendChild(d); d.textContent='אין כרגע תשובה מהשרת. הדף מנסה שוב לבד, והנתונים שלך שמורים.'}
    return new Promise(function(r){setTimeout(r,Math.min(1000*(n+1),10000))}).then(function(){return tcLoad(n+1)})})}`;
  const boot=libs.loader+`<script>
// The page asks for window.claude.use(name); on this site it is served by runtime.js from the site's own server.
(function(){
  if(window.claude&&window.claude.use)return; // a headless run or a test put its own runtime in place
  ${load}
  var p=null; function rt(){return p||(p=tcLoad(0).then(function(m){return m.boot()}))}
  window.claude={use:function(n){return rt().then(function(r){return r.use(n)})}};
  // 8.11: started at once: who the user is and the first documents are asked for while the page's own script is still being
  // read (on a phone that took a second and more before the first request went out)
  try{rt()}catch(e){}
})();
</script>
`;
  const acct=`<div id="tcAcct" hidden><button type="button" id="tcAcctBtn" aria-haspopup="true" aria-expanded="false" aria-label="החשבון שלי"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
<div id="tcAcctMenu" hidden><div class="who"></div><a href="/admin" class="mc" hidden>מרכז הניהול</a><a href="users.html" class="own" hidden>משתמשים ושותפים</a><a href="help.html" id="tcHelp">עזרה ותמיכה<span class="dot" hidden></span></a><a href="help.html">עזרה: מדריכים ושאלות נפוצות</a><a href="help.html?type=bug" id="tcBug">דיווח על תקלה</a><a href="security.html">כניסה ואבטחה</a><a href="/api/db/export">גיבוי הנתונים שלי (קובץ)</a><a href="import.html">שחזור מגיבוי</a><button type="button" id="tcOutBtn">להתנתק מהחשבון</button></div></div>
<style>
#tcAcct{position:fixed;bottom:calc(16px + env(safe-area-inset-bottom,0px));right:16px;z-index:55;font-family:Heebo,Arial,sans-serif}
#tcAcctBtn{width:40px;height:40px;border-radius:50%;border:1px solid #cbd5e1;background:#fff;color:#2e4a66;display:grid;place-items:center;cursor:pointer;box-shadow:0 2px 10px rgb(30 52 78 / .14)}
#tcAcctMenu{position:absolute;bottom:48px;right:0;min-width:210px;background:#fff;border:1px solid #dfe4ea;border-radius:12px;box-shadow:0 8px 28px rgb(30 52 78 / .18);padding:6px;display:flex;flex-direction:column}
#tcAcctMenu[hidden]{display:none}
#tcAcctMenu .dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#e11d48;margin-inline-start:6px;vertical-align:middle} #tcAcctMenu .dot[hidden]{display:none}
#tcAcctBtn .dot{position:absolute;top:-2px;right:-2px;width:11px;height:11px;border-radius:50%;background:#e11d48;border:2px solid #fff} #tcAcctBtn{position:relative}
#tcNotes{position:sticky;top:0;z-index:60;display:flex;flex-direction:column;gap:0;font-family:Heebo,Arial,sans-serif}
#tcNotes .nt{display:flex;gap:10px;align-items:flex-start;padding:9px 14px;background:#EDE7FE;color:#2a1b5c;font-size:14px;line-height:1.5;border-bottom:1px solid rgb(0 0 0 / .06)}
#tcNotes .nt.warn{background:#FDF0DC;color:#5b3a06} #tcNotes .nt.critical{background:#FDE4EA;color:#6b0f24}
#tcNotes .nt div{flex:1;min-width:0} #tcNotes .nt b{margin-inline-end:6px} #tcNotes .nt button{border:0;background:none;font-size:20px;line-height:1;cursor:pointer;color:inherit;padding:0 4px;min-width:32px;min-height:32px}
#botbar .rdot{position:absolute;top:6px;inset-inline-start:calc(50% - 20px);width:9px;height:9px;border-radius:50%;background:#C81E1E;box-shadow:0 0 0 2px #fff;font-size:0;line-height:0;overflow:hidden}
html[data-theme="dark"] #tcNotes .nt{background:#2A2040;color:#EDE7FE} html[data-theme="dark"] #tcNotes .nt.warn{background:#2b2210;color:#fde68a} html[data-theme="dark"] #tcNotes .nt.critical{background:#2e1220;color:#fecdd3}
#tcAcctMenu .who{font-size:12.5px;color:#657587;padding:8px 10px;border-bottom:1px solid #eef1f4;margin-bottom:4px;direction:ltr;text-align:right;word-break:break-all}
#tcAcctMenu a,#tcAcctMenu button{display:block;text-align:start;padding:9px 10px;border-radius:8px;font:inherit;font-size:14px;color:#1b2a3c;text-decoration:none;background:none;border:0;cursor:pointer}
#tcAcctMenu a:hover,#tcAcctMenu button:hover{background:#f1f5f9}
html[data-theme="dark"] #tcAcctBtn{background:#1D1321;border-color:#3A2B40;color:#E8CFF0}
html[data-theme="dark"] #tcAcctMenu{background:#1D1321;border-color:#3A2B40} html[data-theme="dark"] #tcAcctMenu .who{color:#A895A7;border-color:#3A2B40}
html[data-theme="dark"] #tcAcctMenu a,html[data-theme="dark"] #tcAcctMenu button{color:#F4ECF2} html[data-theme="dark"] #tcAcctMenu a:hover,html[data-theme="dark"] #tcAcctMenu button:hover{background:#281B2D}
</style>
<script>
(function(){
  function show(){var t=window.__tc; if(!t){return setTimeout(show,400)} var a=document.getElementById('tcAcct'); a.hidden=false; a.querySelector('.who').textContent=t.email;
    a.querySelectorAll('.own').forEach(function(x){x.hidden=!t.manage}); a.querySelectorAll('.mc').forEach(function(x){x.hidden=!t.mc}); notes()}
  // 1.11: the messages the management published for this person (a system or maintenance message, an announcement): a
  // strip at the top, each closed for good on this device; and a dot on the account button when a ticket has an answer
  function notes(){fetch('/api/content',{credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(d){if(!d)return;
    var dis=[]; try{dis=JSON.parse(localStorage.getItem('tr_cnt_dis')||'[]')}catch(e){}
    var L=(d.items||[]).filter(function(c){return (c.kind==='banner'||c.kind==='maintenance'||c.kind==='announcement')&&dis.indexOf(c.id)<0});
    if(L.length){var box=document.getElementById('tcNotes'); if(!box){box=document.createElement('div'); box.id='tcNotes'; box.setAttribute('role','region'); box.setAttribute('aria-label','הודעות מהאתר'); document.body.insertBefore(box,document.body.firstChild)}
      L.forEach(function(c){var n=document.createElement('div'); n.className='nt '+(c.level==='critical'?'critical':(c.level==='warn'||c.kind==='maintenance')?'warn':''); n.setAttribute('data-cnt',c.id);
        var t=document.createElement('div'), b=document.createElement('b'); b.textContent=c.title; t.appendChild(b); if(c.body){t.appendChild(document.createTextNode(c.body.length>220?c.body.slice(0,220)+'…':c.body))}
        var x=document.createElement('button'); x.type='button'; x.setAttribute('aria-label','לסגור את ההודעה'); x.textContent='×'; x.onclick=function(){dis.push(c.id); try{localStorage.setItem('tr_cnt_dis',JSON.stringify(dis.slice(-200)))}catch(e){} n.remove()};
        n.appendChild(t); n.appendChild(x); box.appendChild(n)})}
    var dot=document.querySelector('#tcHelp .dot'); if(dot)dot.hidden=!d.unread;
    // 22.12 (round 2, U-22, GRO2-02): the account button left the home on 20.12 with its dot: an answer marks "תפריט" too, apart from "מה חדש"
    var mb=document.querySelector('#botbar [data-bb="more"]'); if(mb&&d.unread&&!mb.querySelector('.rdot')){var rd=document.createElement('span'); rd.className='rdot'; rd.textContent='יש תשובה לפנייה שלך'; mb.appendChild(rd)}
    var btn=document.getElementById('tcAcctBtn'); if(btn&&d.unread&&!btn.querySelector('.dot')){var s=document.createElement('span'); s.className='dot'; s.setAttribute('aria-label','יש תשובה לפנייה שלך'); btn.appendChild(s)}}).catch(function(){})}
  show();
  document.addEventListener('click',function(e){var m=document.getElementById('tcAcctMenu'),b=document.getElementById('tcAcctBtn'); if(!m)return;
    if(e.target.closest('#tcAcctBtn')){m.hidden=!m.hidden;b.setAttribute('aria-expanded',String(!m.hidden));return}
    if(e.target.closest('#tcOutBtn')){window.__tc&&window.__tc.signOut();return}
    var bug=e.target.closest('#tcBug'); if(bug){bug.href='help.html?type=bug&screen='+encodeURIComponent(document.body.dataset.page||'')}
    if(!e.target.closest('#tcAcctMenu')){m.hidden=true;b.setAttribute('aria-expanded','false')}});
})();
</script>
`;
  // 5.12: the link's preview (WhatsApp and the like read the head). An image's address must be whole: the site's address,
  // SITE_URL when the build has it. shortcut: the Railway address is written here, when the site moves, set SITE_URL
  // 30.12: the card says only what the site does today (no trading, no active community, no accuracy). A new og.jpg needs a new
  // ?v=: the messaging apps keep an image by its address
  const OG_T='תיק צ׳יק – כל התיק במסך אחד', OG_D='כמה התיק שווה, ממה הוא מורכב וכמה ממנו בדולר. תיעוד ומעקב, לא ייעוץ ולא ביצוע עסקאות.', OG_BASE=String(process.env.SITE_URL||'https://tickchik1-production.up.railway.app').replace(/\/+$/,'');
  const head=`<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#07071A">
<script>try{var tm=localStorage.getItem('tr_theme'),dk=tm==='dark'||(tm!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=dk?'dark':'light';document.querySelector('meta[name=theme-color]').setAttribute('content',dk?'#07071A':'#FFFFFF')}catch(e){}</script>
<title>${title}</title>
<meta name="description" content="${OG_D}">
<meta property="og:type" content="website"><meta property="og:locale" content="he_IL"><meta property="og:site_name" content="תיק צ׳יק">
<meta property="og:title" content="${OG_T}"><meta property="og:description" content="${OG_D}">
<meta property="og:image" content="${OG_BASE}/og.jpg?v=2"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="תיק צ׳יק: כל חשבונות ההשקעה במסך אחד">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="manifest" href="manifest.webmanifest"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="תיק צ׳יק">`;
  const out=`<!doctype html>
<html lang="he" dir="rtl">
<head>
${head}
<style>${reset}</style>
${boot}</head>
<body>
${body.trim()}
${acct}</body>
</html>
`;
  fs.writeFileSync(path.join(root,'site','index.html'),out);
  // 5.12 (speed): a visitor who is not signed in gets this page instead (the server sends it for "/" without a session): the
  // sign-in alone, drawn by runtime.js as on the full page, with the same head, font and opening video, and the page's rules
  // that reach the sign-in (the reset, dark fields). About 1% of the full page; after signing in, the reload brings the site
  const intro=(body.match(/<div id="introSplash"[\s\S]*?<\/script>/)||[''])[0], font=(body.match(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>/)||[''])[0];
  // 28.12 (the owner's command): the landing page (page/landing.html) is this page's own content; the sign-in opens over it (runtime.js)
  const land=fs.readFileSync(path.join(root,'page','landing.html'),'utf8');
  fs.writeFileSync(path.join(root,'site','gate.html'),`<!doctype html>
<html lang="he" dir="rtl" data-gate>
<head>
${head}
<style>${reset.split('\n')[0]}
html[data-theme="dark"]{color-scheme:dark}</style>
<script>${load}
tcLoad(0).then(function(m){return m.boot()})</script>
</head>
<body>
${font}
${intro}
${land}
</body>
</html>
`);
  return out.length;
}

const LIBS=[['jspdf',/jsPDF - PDF Document creation/],['xlsx',/xlsx\.js \(C\) 2013-present SheetJS/],['pdfworker',/define\("pdfjs-dist\/build\/pdf\.worker"/],['pdf',/define\("pdfjs-dist\/build\/pdf"/],
  // 19.11 TikChik WORLD IMPACT: three.js (MIT) and the globe over it, fetched when the screen first opens
  ['three',/TikChik vendored three\.js r169/],['globe',/TikChik WORLD IMPACT globe: the site's own code/]];
export function extractLibs(body,dir){
  fs.mkdirSync(dir,{recursive:true}); const files={};
  for(const [name,re] of LIBS){
    const m=re.exec(body); if(!m)continue;
    const a=body.lastIndexOf('<script>',m.index), b=body.indexOf('</script>',m.index); if(a<0||b<0)continue;
    const code=body.slice(a+8,b); if(/<script>/.test(code))continue;   // the marker sat in another block: leave it
    fs.writeFileSync(path.join(dir,name+'.js'),code);
    files[name]='lib/'+name+'.js?v='+createHash('sha1').update(code).digest('hex').slice(0,10);
    body=body.slice(0,a)+body.slice(b+9);
  }
  const loader=Object.keys(files).length?`<script>
// the PDF and Excel libraries, when the page needs them (each once; the PDF reader with its worker)
window.__tcLib=(function(){var F=${JSON.stringify(files)},DEP={pdf:['pdfworker']},P={};
  function one(n){if(!F[n])return Promise.resolve(); return P[n]||(P[n]=new Promise(function(ok,no){var s=document.createElement('script');s.src=F[n];s.onload=function(){ok()};s.onerror=function(){P[n]=null;no(new Error('lib '+n))};document.head.appendChild(s)}))}
  return function(n){return Promise.all((DEP[n]||[]).map(one)).then(function(){return one(n)})}})();
</script>
`:'';
  return {body,loader,files};
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
  console.log('site/index.html written:',buildSite(root),'bytes');
}
