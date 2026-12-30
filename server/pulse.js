// 30.10: TikChik Pulse, the personal alerts of "חיבור למציאות". The readings of the news (research/newsx, shared by
// everybody) are matched here, on the server, to one person's own holdings: what they hold, how much of the portfolio
// each is (when every price is known, otherwise no weights are used), the sectors they are in, the dollar part. An alert
// is made only when there is a link to the portfolio that can be explained; an interesting article is not enough.
//
// Three measures are kept apart and never folded into one score:
//  - importance: how big the event is in itself (the reading's level);
//  - relevance: how much it touches this portfolio (the holding named and its weight; a supplier, a customer or a
//    competitor held; the share of the portfolio in the sectors it touches; the dollar part);
//  - confidence: how well the link and its explanation are founded (Claude's reading or a plain rule; a reported fact,
//    the source's reading, or an estimate; a direct link or a path through a sector).
// The level comes from written rules on the three (LEVEL_RULES below), never from a label alone.
//
// One alert per event (the reading's event key joins the articles about one thing). An alert comes again only on a
// material development: a higher level, the direction turning, another holding touched, an estimate confirmed as a
// reported fact. Another article about the same thing updates the alert's sources quietly. Every alert keeps its own
// history (when it was made, each development and why), and the list is kept for 30 days.
//
// Each person's alerts are their own document: the owner's in alerts/pulse, a partner's or
// an admin's in data/users/<id>/pulse, which only that person can read. Facts and links, never advice
// and never a forecast; a possible effect is said to be possible.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {newsId, factFix} from './newsx.js';
import {symsOfUser} from './store.js';
import {ipoFresh, weekOf} from './ipos.js';
import {ilIdOf} from './ilsyms.js';

const H=36e5, DAY=864e5;
export const pathsOf=u=>!u||u.role==='owner'
  ?{portfolio:'portfolio/main',settings:'settings/main',pulse:'alerts/pulse',newsst:'news/state',journal:'journal/main'}
  :{portfolio:`data/users/${u.id}/portfolio`,settings:`data/users/${u.id}/settings`,pulse:`data/users/${u.id}/pulse`,newsst:`data/users/${u.id}/newsst`,journal:`data/users/${u.id}/journal`};

// ---- the preferences (settings → "חדשות והתראות"), with their defaults ----
const LVS=['crit','imp','upd'], SENS=['low','mid','high'], FREQ=['live','hour','day'];
const hhmm=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v)?v:null;
const ymd=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)?v:null;
export function pulsePrefs(S){
  const a=(S&&typeof S.pulse==='object'&&S.pulse)||{}, lv=a.lv||{}, q=a.quiet||{}, pu=a.push||{}, va=a.vac||{};
  return {on:a.on!==false,lv:{crit:lv.crit!==false,imp:lv.imp!==false,upd:lv.upd!==false},sens:SENS.includes(a.sens)?a.sens:'mid',
    themes:Array.isArray(a.themes)?a.themes.filter(x=>typeof x==='string').slice(0,30):[],syms:Array.isArray(a.syms)?a.syms.filter(x=>typeof x==='string').map(x=>x.toUpperCase()).slice(0,40):[],
    freq:FREQ.includes(a.freq)?a.freq:'live',quiet:{on:q.on!==false,from:hhmm(q.from)||'00:00',to:hhmm(q.to)||'09:00'},critQuiet:a.critQuiet===true,icons:a.icons!==false,
    push:{crit:pu.crit!==false,imp:pu.imp===true},types:(S&&S.newsAl&&S.newsAl.types)||{},vac:ymd(va.from)&&ymd(va.to)&&va.from<=va.to?{from:va.from,to:va.to}:null};
}
const ilHM=now=>{const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit',hour12:false}).format(now); return p.replace(/^24/,'00')};
// in the quiet hours: from "from" to "to", over midnight when "to" is earlier
// 22.12 (Ori's seven ideas, 5): a vacation is quiet all day, from its first day to its last (Israel's dates), also with the quiet hours off
export function inVac(pr,now=new Date()){if(!pr||!pr.vac)return false; const d=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(now); return d>=pr.vac.from&&d<=pr.vac.to}
export function inQuiet(pr,now=new Date()){if(inVac(pr,now))return true; if(!pr||!pr.quiet||!pr.quiet.on)return false; const t=ilHM(now), {from,to}=pr.quiet; if(from===to)return false; return from<to?t>=from&&t<to:t>=from||t<to}

// ---- the holdings: weights only when they can be computed reliably ----
let SECMAP=null, KINDMAP=null;
// the sector of each security, from the page's list of securities (site/lib/symdb.txt, written by the build)
export function sectorMap(){
  if(SECMAP)return SECMAP; SECMAP=new Map();
  try{const f=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','site','lib','symdb.txt');
    for(const l of fs.readFileSync(f,'utf8').split('\n')){const p=l.split('\t'); if(p.length<5||!p[4])continue; SECMAP.set(p[3]==='TLV'?'TLV:'+p[0]:p[0],p[4])}}catch(e){}
  return SECMAP;
}
export const _setSectors=m=>{SECMAP=m instanceof Map?m:new Map(Object.entries(m||{}))};
// 10.11: the kind of each security from the same list (S = a stock, E = a fund...)
function kindMap(){
  if(KINDMAP)return KINDMAP; KINDMAP=new Map();
  try{const f=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','site','lib','symdb.txt');
    for(const l of fs.readFileSync(f,'utf8').split('\n')){const p=l.split('\t'); if(p.length<4||!p[2])continue; KINDMAP.set(p[3]==='TLV'?'TLV:'+p[0]:p[0],p[2])}}catch(e){}
  return KINDMAP;
}
export const _setKinds=m=>{KINDMAP=m instanceof Map?m:new Map(Object.entries(m||{}))};
// a fund: by the list, else as the page tells one (live.html isFundLike: a number is a fund in Tel Aviv, the broad index funds)
const FUND_RE=/^(TA\d+|SPY|VOO|IVV|VTI|VT|QQQ|CSPX|VUSA|VWRA|SXR8|IWDA|SWRD|ACWI|ITOT|SCHB|VXUS|VEA|VWO|SPLG|SPYG|IWM|DIA)$/;
export const isFund=k=>{const t=kindMap().get(k); if(t)return t!=='S'; return /^(TLV:)?\d+$/.test(k)||FUND_RE.test(k)};
// the page's sector names onto the readings' (the same as the page's NX_SEC_MAP)
const SEC_ALIAS={'Information Technology':'Technology',Financials:'Finance',Materials:'Basic Materials',REITs:'Real Estate','Consumer Services':'Consumer Discretionary',Healthcare:'Health Care'};
const secOf=k=>{const g=sectorMap().get(k)||''; return SEC_ALIAS[g]||g};
export function holdingsOf(P,Q){
  const fx=+(Q&&Q.usdIls)||0, prices=(Q&&Q.prices)||{}, by=new Map(); let total=0, miss=0, usd=0;
  const rate=p=>{const c=(Q&&Q.meta&&Q.meta[p.sym]&&Q.meta[p.sym].ccy)||(p.ccy==='ILS'?'ILS':p.ccy||'USD'); if(c==='ILS')return 1; if(c==='USD')return fx||null; const r=Q&&Q.rates&&Q.rates[c]; return r&&r.rate>0?r.rate:null};
  for(const p of ((P&&P.positions)||[])){if(!p||!p.sym)continue; const h=by.get(p.sym)||{sym:p.sym,val:0,sec:secOf(p.sym),usd:false,known:true,fund:isFund(p.sym)}; by.set(p.sym,h);
    const px=+prices[p.sym], rt=rate(p), q=+p.qty; if(!(px>0)||!rt||!(q>0)){h.known=false; miss++; continue}
    const v=q*px*rt; h.val+=v; total+=v; if(rt!==1){h.usd=true; usd+=v}}
  // 8.11: every cash row, a negative one too, as the page's model counts it (the consistency check compares the two totals)
  for(const c of ((P&&P.cash)||[])){const v=(+c.amount||0)*(c.ccy==='USD'?fx:1); if(v){total+=v; if(c.ccy==='USD')usd+=v}}
  const pos=[...by.values()], wOk=pos.length>0&&miss===0&&total>0;
  for(const h of pos)h.w=wOk?Math.round(h.val/total*1e3)/10:null;
  return {pos,wOk,total:wOk?total:null,usdPct:wOk?Math.round(usd/total*1000)/10:null};
}

// ---- the events: the readings of the last days, joined by their event key ----
const LV_RANK={crit:3,imp:2,watch:1,info:0};
export function eventsOf(store,{now=new Date(),days=3,visible=null,alias=true,world=false}={}){
  const X=store.getDoc('research/newsx').data||{}, N=store.getDoc('research/news').data||{}, from=new Date(now.getTime()-days*DAY).toISOString(), arts=new Map();
  let by=X.by||{};
  for(const it of (N.items||[]))if(it&&it.link)arts.set(newsId(it.link),{...it,id:newsId(it.link),src:'co'});
  for(const it of (X.gen||[]))if(it&&it.id&&!arts.has(it.id))arts.set(it.id,it);
  // 24.11 TikChik WORLD: the world's news (server/worldnews.js), public like the general news, for the map only: an alert
  // is still made of the securities' and the market's news, as before
  if(world){const W=store.getDoc('research/worldx').data||{}; if(W.arts&&W.arts.length){by={...(W.by||{}),...by}; for(const it of W.arts){if(!it||!it.id||arts.has(it.id))continue;
        // 'top': only what the reading found important (the registry and the relations to the assets are made of these)
        if(world==='top'){const x=(W.by||{})[it.id]; if(!x||(x.level!=='crit'&&x.level!=='imp'))continue}
        arts.set(it.id,it)}}}
  const E=new Map();
  for(const a of arts.values()){const x=by[a.id]; if(!x||(a.at||a.seen||'')<from||(visible&&!visible(a)))continue;   // posts on X are not a source for an alert: they are not in these two lists
    // 25.11 (the owner): a report of a price move only ("the health shares fell at the end of the day") is not an event: no
    // alert and no line on the impact map is made of it (the article itself stays in the news, said to be what it is)
    if(x.kind==='move')continue;
    // 1.11: a reading by the rules has no event key, so every article about the same company on the same day was an
    // alert of its own; those are one event (its first symbol and the day) until Claude reads them and names the event
    const day=String(a.at||a.seen||'').slice(0,10), sym0=((x.aff||[]).find(z=>z&&z.sym)||{}).sym||((a.syms||[])[0])||'';
    const k=x.ev?'ev:'+x.ev:(x.rules&&sym0?`rd:${sym0}:${day}`:'id:'+a.id), e=E.get(k)||{k,arts:[]}; e.arts.push({a,x}); E.set(k,e)}
  // 19.11: two keys of one event, joined by the impact engine (server/impact.js) or by an admin's hand, are one event here
  // too: one alert per event, whatever the number of keys the readings gave it (impact.js asks for the raw groups)
  if(alias){let A={}; try{A={...((store.getDoc('research/impact').data||{}).alias||{})}; const F=store.getDoc('research/impactfix').data||{};
      for(const [k,v] of Object.entries(F.alias||{}))if(k!==v)A[k]=v; for(const k of Object.keys(F.split||{}))delete A[k]}catch(e){A={}}
    const root=k=>{let r=k, n=0; while(A[r]&&n++<8)r=A[r]; return r};
    for(const from of Object.keys(A)){const to=root(from), a=E.get(from), b=E.get(to); if(a&&b&&a!==b){b.arts.push(...a.arts); E.delete(from)}}}
  for(const e of E.values()){
    // the reading that stands for the event: Claude's before the rules', the higher level, then the newest
    e.arts.sort((p,q)=>((p.x.rules?1:0)-(q.x.rules?1:0))||(LV_RANK[q.x.level]-LV_RANK[p.x.level])||(String(q.a.at||q.a.seen)<String(p.a.at||p.a.seen)?-1:1));
    e.x=e.arts[0].x; e.lead=e.arts[0].a; e.ai=e.arts.some(z=>!z.x.rules);
    // 31.10: where the event stands: the newest article whose reading says so
    e.st=(e.arts.slice().sort((p,q)=>String(q.a.at||q.a.seen)<String(p.a.at||p.a.seen)?-1:1).find(z=>z.x.st&&z.x.st!=='unknown')||{x:{}}).x.st||'unknown'}
  return [...E.values()];
}

// ---- the links of one event to one portfolio ----
// 10.11: a broad fund is never "the holding itself is named" in market news (inflation, a chip maker's CEO): an index
// fund holds the whole market, so every such event named VOO/SPY directly and came out critical. A fund is linked
// through what it holds, an indirect link, unless the news is about the fund itself (its symbol in the headline)
const INDIRECT=new Set(['supplier','customer','competitor','sector','fund']);
const HOW_HE={supplier:'ספקית',customer:'לקוחה',competitor:'מתחרה',sector:'חברה באותו ענף',fund:'קרן רחבה שמחזיקה גם במניות',rel:'קשורה דרך העסק שלה'};
// 24.11 (the owner: "the alerts by the new engine"): the links of an event to a portfolio are the impact engine's relations
// (server/impactrel.js, kept in research/impact): one asset at a time, the subject of the article, a fact of the asset's
// business, or a fund's holdings. A sector, the dollar and "the market as a whole" are no link, and an article that only
// sat in a share's feed is none either. Each link carries the engine's explanation and confidence
const CONF_N={low:0,mid:1,high:2};
export function engineLinks(e,HD,R){const H=new Map(HD.pos.map(h=>[h.sym,h])), direct=[], indirect=[];
  for(const [sym,r] of Object.entries(R||{})){const h=H.get(sym); if(!h||!r||(r.rel!=='direct'&&r.rel!=='indirect'))continue;
    const via=((r.via||[]).find(v=>String(v).startsWith('sec:'))||'').slice(4)||null;
    const L={sym,w:h.w,how:r.rel==='direct'?'direct':r.src==='structure'?'fund':(['supplier','customer','competitor'].includes(r.how)?r.how:'rel'),dir:r.dir||'unclear',why:r.mech||'',via,rules:!!e.x.rules,cert:e.x.cert||'interp',
      conf:r.conf||'low',confWhy:r.confWhy||'',pending:!!r.pending,fact:r.fact||'',...(r.tot!=null?{tot:r.tot}:{})};
    (r.rel==='direct'?direct:indirect).push(L)}
  return {direct,indirect,secs:[],usd:null,macro:!!e.x.macro,followed:[],engine:true};
}
export function linksFor(e,HD,{followed=[]}={}){
  const H=new Map(HD.pos.map(h=>[h.sym,h])), direct=[], indirect=[], seen=new Set(), F=new Set(followed), fol=[];
  const named=(k,a,x)=>{const t=`${(a&&a.title)||''} ${(x&&x.he)||''}`, s=String(k).replace(/^TLV:/,''); return new RegExp(`(^|[^A-Za-z0-9])${s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}([^A-Za-z0-9]|$)`).test(t)};
  // a direct link to a held fund, when the news is not about the fund itself, is the fund's indirect link
  const put=(L,h,a,x)=>{if(L.how==='direct'&&h.fund&&!named(L.sym,a,x)){L.how='fund'; indirect.push(L)} else if(L.how==='direct')direct.push(L); else indirect.push(L)};
  for(const {a,x} of e.arts){if(e.ai&&x.rules)continue;   // when Claude has read the event, the rules' guesses are not used
    for(const z of (x.aff||[])){if(!z||seen.has(z.sym))continue; const h=H.get(z.sym);
      if(h){seen.add(z.sym); const L={sym:z.sym,w:h.w,how:z.how,dir:z.dir||x.dir,why:z.why||'',via:z.via||null,rules:!!x.rules,cert:x.cert||'interp'};
        if(z.how==='direct'||INDIRECT.has(z.how))put(L,h,a,x); else seen.delete(z.sym)}
      else if(F.has(z.sym)&&z.how==='direct'&&!fol.some(f=>f.sym===z.sym))fol.push({sym:z.sym,dir:z.dir||x.dir,why:z.why||''})}
    // the securities the article was gathered for are the companies it is about
    for(const k of (a.syms||[])){if(seen.has(k))continue; const h=H.get(k); if(h){seen.add(k); put({sym:k,w:h.w,how:'direct',dir:x.dir,why:'',via:null,rules:!!x.rules,cert:x.cert||'interp',listed:true},h,a,x)}
      else if(F.has(k)&&!fol.some(f=>f.sym===k))fol.push({sym:k,dir:x.dir,why:''})}}
  // the sectors: the share of the portfolio in the sectors the event touches, apart from the holdings already linked
  const x=e.x, secs=[];
  if(HD.wOk)for(const g of (x.sectors||[])){const hs=HD.pos.filter(h=>h.sec===g&&!seen.has(h.sym)); const w=hs.reduce((t,h)=>t+(h.w||0),0); if(w>0)secs.push({g,w:Math.round(w*10)/10,syms:hs.map(h=>h.sym),why:((x.secx||[]).find(s=>s.g===g)||{}).why||''})}
  const usd=(x.themes||[]).some(t=>t==='usd'||t==='boi')&&HD.usdPct!=null&&HD.usdPct>=20?HD.usdPct:null;
  return {direct,indirect,secs,usd,macro:!!x.macro,followed:fol};
}

// ---- the three measures, and the level by rules ----
// the thresholds by the sensitivity the person chose (in % of the portfolio)
export const SENS_T={low:{dHigh:5,iMid:5,sMid:35,sLow:15},mid:{dHigh:3,iMid:2,sMid:20,sLow:8},high:{dHigh:1.5,iMid:1,sMid:10,sLow:4}};
export const IMP_OF={crit:'crit',imp:'high',watch:'mid',info:'low'};
export function measuresOf(e,L,sens='mid'){
  const T=SENS_T[sens]||SENS_T.mid, x=e.x, imp=IMP_OF[x.level]||'low';
  // relevance: the strongest link, said in words
  let rel='none', why='';
  const dW=L.direct.filter(d=>d.w!=null).sort((a,b)=>b.w-a.w)[0], iW=L.indirect.filter(d=>d.w!=null).sort((a,b)=>b.w-a.w)[0], sW=L.secs.reduce((t,s)=>t+s.w,0);
  if(L.direct.length){const big=!dW||dW.w>=T.dHigh, D=L.direct.filter(d=>d.w!=null).sort((a,b)=>b.w-a.w).filter((d,i,A)=>A.findIndex(z=>z.sym===d.sym)===i); rel=big?'high':'mid';
    // 6.11: every held company the event names (the biggest first), not only the biggest one
    why=D.length>1?`ההחזקות עצמן מוזכרות: ${D.slice(0,3).map(d=>`${d.sym}, ${d.w}% מהתיק`).join(' · ')}${D.length>3?` ועוד ${D.length-3}`:''}`:dW?`ההחזקה עצמה מוזכרת: ${dW.sym}, ${dW.w}% מהתיק`:`ההחזקה עצמה מוזכרת: ${L.direct[0].sym} (המשקל בתיק לא ידוע כרגע)`}
  else if(L.indirect.length&&L.engine){const big=!iW||iW.w>=T.iMid; rel=big?'mid':'low'; const z=iW||L.indirect[0]; why=`קשר עקיף: ${z.sym}${z.w!=null?` (${z.w}% מהתיק)`:''}${z.why?': '+z.why:''}`}
  else if(L.indirect.length){const big=!iW||iW.w>=T.iMid; rel=big?'mid':'low'; const z=iW||L.indirect[0]; why=z.how==='fund'?`קשר עקיף: ${z.sym}${z.w!=null?` (${z.w}% מהתיק)`:''} היא קרן רחבה; הידיעה נוגעת לשוק או לחברות שהיא מחזיקה, לא לקרן עצמה`:`קשר עקיף: ${z.sym}${z.w!=null?` (${z.w}% מהתיק)`:''}, ${HOW_HE[z.how]||'קשורה'}${z.how==='sector'?' לזו':''} של החברה שבידיעה`}
  else if(sW>=T.sMid){rel='mid'; why=`${Math.round(sW)}% מהתיק בענפים שהאירוע נוגע להם`}
  else if(sW>=T.sLow){rel='low'; why=`${Math.round(sW)}% מהתיק בענפים שהאירוע נוגע להם`}
  else if(L.usd!=null&&L.usd>=30&&x.macro){rel='low'; why=`${L.usd}% מהתיק בדולרים, והאירוע נוגע לשער`}
  // confidence: how founded the link and its explanation are
  let conf='low', cwhy='';
  const strong=L.direct[0]||L.indirect[0];
  if(!e.ai){conf='low'; cwhy='קריאה אוטומטית לפי מילים בכותרת; צ׳יקו עוד לא קרא את הכתבה'}
  else if(L.direct.length&&x.cert==='fact'){conf='high'; cwhy='דיווח על דבר שקרה, והחברה שבתיק היא נושא הידיעה'}
  else if(L.direct.length||(L.indirect.length&&strong&&strong.why)){conf='mid'; cwhy=x.cert==='fact'?(L.direct.length?'דיווח על דבר שקרה; החברה שבתיק מוזכרת בו':'דיווח על דבר שקרה; הקשר לחברה שבתיק עקיף, והסיבה שלו כתובה'):x.cert==='interp'?'פרשנות של המקור, לא עובדה שנבדקה':'הערכה של צ׳יקו מהקשר כללי'}
  else{conf='low'; cwhy='קשר דרך ענף או השפעה רחבה, לא דרך החברה עצמה'}
  // 24.11: with the engine's links, the confidence is the engine's own for the strongest link (never above what the reading allows)
  if(L.engine&&e.ai&&(L.direct.length||L.indirect.length)){const b=[...L.direct,...L.indirect].reduce((p,q)=>CONF_N[q.conf]>CONF_N[p.conf]?q:p); if(CONF_N[b.conf]<CONF_N[conf]||!L.direct.length){conf=b.conf; cwhy=b.confWhy||cwhy}}
  if(x.cert==='est'&&conf==='high'){conf='mid'; cwhy='הערכה של צ׳יקו, לא דיווח'}
  return {imp,rel,relWhy:why,conf,confWhy:cwhy};
}
// the rules, in order; each says why (shown in the alert)
export const LEVEL_RULES=[
  {lv:'crit',why:'אירוע קריטי בפני עצמו, נוגע ישירות לאחזקה משמעותית בתיק, והקשר מבוסס',test:(m,k)=>m.imp==='crit'&&m.rel==='high'&&m.conf!=='low'&&(k==='news'||k==='pr')},
  // 4.11: "חשובה" is kept for what touches a meaningful holding directly, or a critical event with a stated link; the rest
  // is an update (there were 135 important alerts for two people)
  // 6.11: each says the reason that applies ("... או ..." said the rule, not the reason)
  {lv:'imp',why:'אירוע קריטי, והקשר שלו לתיק מוסבר',test:(m,k)=>m.imp==='crit'&&['high','mid'].includes(m.rel)&&m.conf!=='low'&&k!=='opinion'},
  {lv:'imp',why:'אירוע חשוב שנוגע ישירות לאחזקה משמעותית בתיק',test:(m,k)=>m.imp==='high'&&m.rel==='high'&&m.conf!=='low'&&k!=='opinion'},
  {lv:'upd',why:'נוגע לתיק, אבל פחות דחוף או פחות ודאי',test:(m,k)=>(['high','mid'].includes(m.rel)&&m.imp!=='low')||(m.rel==='low'&&['crit','high'].includes(m.imp)&&m.conf!=='low')}];
export function levelOf(m,kind='news'){const r=LEVEL_RULES.find(r=>r.test(m,kind)); return r?{lv:r.lv,why:r.why}:null}

// ---- one person: the alerts now, merged into what was kept ----
const LV3={crit:3,imp:2,upd:1};
const DIRS2=new Set(['pos','neg']);
function artOut(a,x){return {id:a.id,title:a.title||'',pub:a.pub||'',link:a.link,at:a.at||a.seen||null,seen:a.seen||null,upd:a.upd||null,kind:x.kind||'news',he:x.he,rules:!!x.rules}}
export function pulseCompute(store,u,{now=new Date()}={}){
  const pa=pathsOf(u), P=store.getDoc(pa.portfolio).data, S=store.getDoc(pa.settings).data||{}, Q=store.getDoc('quotes/latest').data||{}, pr=pulsePrefs(S);
  const HD=holdingsOf(P,Q), out=[];
  if(!pr.on)return {pr,HD,alerts:out,off:true};
  const hasPf=HD.pos.length>0;
  // 31.10: the events the person follows (news/state or data/users/<id>/newsst: follow = {ev: {at, off?}}), the ones still followed
  const FOL=(()=>{try{const f=(store.getDoc(pa.newsst).data||{}).follow||{}; const o={}; for(const [k,v] of Object.entries(f))if(v&&v.at&&!v.off)o[k]=v; return o}catch(e){return {}}})();
  // a partner's alerts come only from what that partner may read: the general news and the articles about their own
  // securities (the owner and the admins read everything)
  const vis=u&&u.role==='friend'?(()=>{const ok=symsOfUser(store,u.id); return a=>a.src==='gen'||(a.syms||[]).some(k=>ok.has(k))})():null;
  // 24.11: the engine's relations, by event (the same keys: the alerts and the engine join the same events); before the engine
  // has ever run (a new site) the readings' links stand in, as before
  const IMP=store.getDoc('research/impact'), REL=IMP.exists?new Map(((IMP.data||{}).events||[]).map(ev=>[ev.k,ev.rels||{}])):null;
  for(const e of eventsOf(store,{now,visible:vis})){
    const x=e.x; if(pr.types[x.type]===false)continue;
    const L=hasPf?(REL?{...engineLinks(e,HD,REL.get(e.k)),followed:linksFor(e,{pos:[],wOk:false,usdPct:null},{followed:pr.syms}).followed}:linksFor(e,HD,{followed:pr.syms})):{direct:[],indirect:[],secs:[],usd:null,macro:!!x.macro,followed:linksFor(e,{pos:[],wOk:false,usdPct:null},{followed:pr.syms}).followed};
    const m=measuresOf(e,L,pr.sens); let r=hasPf?levelOf(m,x.kind||'news'):null;
    // the topics the person chose: an event reached only through a sector or the dollar must be one of them
    if(r&&!L.direct.length&&!L.indirect.length&&pr.themes.length&&!(x.themes||[]).some(t=>pr.themes.includes(t)))r=null;
    let followed=false, followedEv=false;
    // a security the person follows without holding it: a portfolio update at most, and said to be so
    if(!r&&L.followed.length&&['crit','high'].includes(m.imp)&&e.ai){r={lv:'upd',why:'ידיעה על מניה שבחרת לעקוב אחריה (לא מהתיק)'}; followed=true}
    // 31.10: an event the person chose to follow ("עקוב אחר האירוע"): an update of its own, whatever the portfolio
    if(!r&&x.ev&&FOL[x.ev]&&e.ai){r={lv:'upd',why:'אירוע שבחרת לעקוב אחריו'}; followedEv=true}
    if(!r||!pr.lv[r.lv])continue;
    // 30.10: an event Claude has not read yet: its title is the article's own headline (the rules' "JPM: אחר" says nothing)
    out.push({k:e.k,lv:r.lv,lvWhy:r.why,ev:x.ev||null,title:factFix(e.ai?x.he:((e.lead&&e.lead.title)||x.he)),what:factFix(x.what),kind:x.kind||'news',type:x.type,level:x.level,dir:x.dir,cert:x.cert||'interp',rules:!e.ai,
      imp:m.imp,rel:m.rel,relWhy:m.relWhy,conf:m.conf,confWhy:m.confWhy,followed,followedEv,st:e.st||'unknown',folAt:followedEv?FOL[x.ev].at||null:null,
      holds:L.direct.map(d=>({...d,link:'direct'})).concat(L.indirect.map(d=>({...d,link:'indirect'}))),secs:L.secs,usd:L.usd,fol:L.followed,
      sectors:x.sectors||[],themes:x.themes||[],regions:x.regions||[],fac:x.fac||[],secx:x.secx||[],pat:x.pat||null,occ:x.occ||null,unknown:x.unknown||'',
      arts:e.arts.slice(0,8).map(z=>artOut(z.a,z.x)),n:e.arts.length,first:e.arts.map(z=>z.a.at||z.a.seen).filter(Boolean).sort()[0]||null})}
  if(hasPf)for(const a of mktAlerts(store,P,S,Q,HD,now))if(pr.lv[a.lv])out.push(a);
  if(hasPf)for(const a of ilListAlerts(store,P,HD,now))if(pr.lv[a.lv])out.push(a);   // 25.11: a holding on one of the exchange's lists
  for(const a of calAlerts(store,pa,now))if(pr.lv[a.lv])out.push(a);
  // 24.11: the securities that started trading (server/ipos.js): one update a week, the same for everyone whatever they
  // hold; switched off with the event type "הנפקות וניירות חדשים" (settings → "חדשות והתראות")
  if(pr.types.ipo!==false)for(const a of ipoAlerts(store,now))if(pr.lv[a.lv])out.push(a);
  // 17.11 (the owner): no "בדיקת תזה" alerts; the thesis is off the site (thesisAlerts is kept, not called)
  // 17.11 (the owner): no insiders' alerts; "בעלי עניין" is off the site (insiderAlerts is kept, not called)
  return {pr,HD,alerts:out};
}
// 1.11: "התראות על שינוי בתזה": a holding the person wrote a thesis for (journal.thesis[sym]), and an event of substance
// about the company itself: a reported fact (not a reading of a headline, not an opinion), of the kinds that bear on a
// thesis (a report, the company's outlook, a regulator, a court, the management, a deal), or a critical one from two
// sources. Never from one headline alone, never from the price. The alert carries the thesis so the page shows them
// side by side; whether the thesis holds is the person's judgement, the alert only puts the two together
const TH_TYPES=new Set(['earnings','guidance','regulation','legal','management','ma','product','contract','rating']);
export function thesisAlerts(store,pa,HD,{now=new Date(),visible=null}={}){
  const out=[]; let TH={}; try{TH=(store.getDoc(pa.journal).data||{}).thesis||{}}catch(e){} const syms=Object.keys(TH).filter(k=>TH[k]&&(TH[k].why||TH[k].minus||TH[k].plus)); if(!syms.length)return out;
  const H=new Map(HD.pos.map(h=>[h.sym,h]));
  for(const e of eventsOf(store,{now,days:3,visible})){const x=e.x; if(!e.ai||x.kind==='opinion')continue;
    const direct=(x.aff||[]).filter(a=>a.how==='direct'&&TH[a.sym]); if(!direct.length)continue;
    const substance=x.cert==='fact'&&(TH_TYPES.has(x.type)||(x.level==='crit'&&e.arts.length>=2)); if(!substance)continue;
    for(const a of direct){const t=TH[a.sym], h=H.get(a.sym), dirHe=a.dir==='neg'?'עשוי להחליש':a.dir==='pos'?'עשוי לחזק':'כיוון לא ברור';
      out.push({kind:'thesis',k:`th:${a.sym}:${x.ev||e.lead.id}`,lv:x.level==='crit'?'imp':'imp',lvWhy:'אירוע מדווח על חברה שכתבת לה תזה; לא קביעה שהתזה נשברה',ev:x.ev||null,title:`בדיקת תזה: ${a.sym} · ${x.he}`,what:x.what,
        type:x.type,level:x.level,dir:a.dir,cert:x.cert,rules:false,imp:x.level==='crit'?'high':'mid',rel:h?(h.w>=10?'high':'mid'):'mid',relWhy:h?`${a.sym}, ${h.w}% מהתיק, עם תזה שכתבת`:`${a.sym}: כתבת לה תזה`,conf:e.arts.length>=2?'high':'mid',confWhy:e.arts.length>=2?`${e.arts.length} מקורות דיווחו`:'מקור אחד דיווח כעובדה',
        followed:false,holds:h?[{sym:a.sym,w:h.w,how:'direct',dir:a.dir,why:a.why||'',link:'direct'}]:[],secs:[],usd:null,fol:[],sectors:x.sectors||[],themes:x.themes||[],regions:x.regions||[],fac:x.fac||[],secx:x.secx||[],pat:x.pat||null,occ:x.occ||null,unknown:x.unknown||'',
        arts:e.arts.slice(0,8).map(z=>artOut(z.a,z.x)),n:e.arts.length,first:e.arts.map(z=>z.a.at||z.a.seen).filter(Boolean).sort()[0]||null,st:e.st||'unknown',
        th:{sym:a.sym,why:String(t.why||'').slice(0,400),expect:String(t.expect||'').slice(0,300),plus:String(t.plus||'').slice(0,300),minus:String(t.minus||'').slice(0,300),bearing:dirHe,at:t.updatedAt||t.at||null}})}}
  return out;
}
// 1.11 (12): the insiders' filings (research/insiders, from the SEC) about a holding or a followed security, of the last
// three days: a material one (by the module's plain thresholds: a big open-market trade, the chief officers, a cluster of
// buyers, a repeating seller) as "important", any other open-market buy or sale of a holding as an update. Awards,
// option exercises and tax withholdings never alert: they are the mechanics of pay, not a decision. The alert carries
// the filing (who, what, how much, planned or not, the link) and says a filing is a fact about the insider's trade, not
// about the company's prospects
export function insiderAlerts(store,HD,{now=new Date(),followed=[]}={}){
  const out=[], D=store.getDoc('research/insiders').data; if(!D||!D.by)return out; const from=new Date(now.getTime()-3*DAY).toISOString(), H=new Map(HD.pos.map(h=>[h.sym,h])), F=new Set(followed||[]);
  const KH={buy:'קנייה בשוק',sell:'מכירה בשוק'};
  for(const [sym,L] of Object.entries(D.by)){const h=H.get(sym); if(!h&&!F.has(sym))continue;
    for(const f of L||[]){if(!f||!f.deliberate||f.filedAt<from)continue; if(!f.material&&!h)continue;
      const v=f.value?'$'+Math.round(f.value).toLocaleString('en-US'):'', what=`${f.owner} (${f.role}): ${KH[f.kind]||f.kind} של ${(f.shares||0).toLocaleString('en-US')} מניות${v?' בשווי '+v:''}${f.plan?', בתוכנית מסחר מתוכננת (10b5-1)':''}${f.after!=null?'; מחזיק אחרי העסקה '+f.after.toLocaleString('en-US'):''}. דווח ל-SEC ${f.filedAt.slice(0,10)}${f.txDate?', העסקה '+f.txDate:''}.`;
      out.push({kind:'insider',type:'insider',cert:'fact',rules:false,conf:'high',confWhy:'דיווח רשמי של בעל העניין ל-SEC (טופס 4)',k:`ins:${f.acc}`,lv:f.material?'imp':'upd',lvWhy:f.material?(f.why||[]).join('; ')||'דיווח מהותי של בעל עניין':'קנייה או מכירה בשוק של בעל עניין בחברה שאתה מחזיק (לא מהותית לפי הספים)',
        title:`בעלי עניין: ${sym} · ${KH[f.kind]||f.kind} של ${f.owner}`,what,dir:f.kind==='buy'?'pos':f.kind==='sell'?'neg':'unclear',imp:f.material?'high':'mid',rel:h?(h.w>=10?'high':'mid'):'low',relWhy:h?`${sym}, ${h.w}% מהתיק`:`${sym} במעקב`,
        holds:h?[{sym,w:h.w,how:'direct',dir:f.kind==='buy'?'pos':'neg',why:'דיווח של בעל עניין בחברה עצמה',link:'direct'}]:[],secs:[],usd:null,fol:h?[]:[{sym}],followed:!h,sectors:[],themes:[],regions:['us'],fac:[],secx:[],occ:f.txDate||f.filedAt.slice(0,10),unknown:'',arts:[],n:0,first:f.filedAt,
        ins:{sym,acc:f.acc,owner:f.owner,role:f.role,kind:f.kind,shares:f.shares,value:f.value,plan:f.plan,txDate:f.txDate,filedAt:f.filedAt,after:f.after,link:f.link,why:f.why||[],cluster:f.cluster,repeat:f.repeat}})}}
  return out;
}
// 31.10: a reminder of an event the person saved in the economic calendar (newsst.cal = {id: {at}}): the day before and
// the day itself, as an update; the date as the calendar has it, said to be estimated when it is
export function calAlerts(store,pa,now=new Date()){
  const out=[]; let saved={}; try{saved=(store.getDoc(pa.newsst).data||{}).cal||{}}catch(e){} const ids=Object.keys(saved).filter(k=>saved[k]&&saved[k].at); if(!ids.length)return out;
  const E=(store.getDoc('research/ecocal').data||{}).items||[], today=ilDay(now), tmr=ilDay(new Date(now.getTime()+DAY));
  for(const e of E){if(!e||!ids.includes(e.id)||e.d<today||e.d>tmr)continue;
    out.push({kind:'cal',type:e.cat==='earnings'?'earnings':e.cat==='rates'?'macro_rates':e.cat==='inflation'?'inflation':'other',cert:'fact',rules:false,conf:e.est?'mid':'high',confWhy:e.est?'המועד משוער, לפי הקצב הרגיל של הגוף המפרסם':'המועד מהלוח הרשמי',
      k:`cal:${e.id}`,lv:'upd',lvWhy:'תזכורת לאירוע ששמרת בלוח האירועים הכלכלי',title:`${e.d===today?'היום':'מחר'}: ${e.name}`,what:`${e.desc||''}${e.time?' ('+e.time+(e.tz==='America/New_York'?' שעון ניו יורק':'')+')':''}${e.est?' המועד משוער.':''}`,dir:'unclear',imp:e.imp>=3?'high':'mid',rel:'mid',relWhy:'אירוע ששמרת בלוח',
      holds:[],secs:[],usd:null,fol:[],followed:false,sectors:[],themes:[],regions:[e.region].filter(Boolean),fac:[],secx:[],occ:e.d,unknown:'',arts:[],n:0,first:null,cal:{id:e.id,d:e.d,est:!!e.est,src:e.src||'',url:e.url||null,sym:e.sym||null}})}
  return out;
}
// 24.11 (the owner: "every new listing: tell me there is one more share or fund"): the securities that started trading in
// the last ten days (research/ipos, server/ipos.js), as one update for each week of listings: an offering from the IPO
// calendar, and a new fund or symbol once its first day of trading is known. It is about the market, not the portfolio,
// and says so. Another listing in the same week develops the same update (it is new once more), never a second alert
const coShort=n=>String(n||'').replace(/,?\s+(Inc|Corp|Corporation|Ltd|Limited|PLC|PBC|Co|Holdings?|Group)\b\.?/gi,'').replace(/\s+/g,' ').replace(/[,.\s]+$/,'').trim().slice(0,40);
const dmHe=d=>/^\d{4}-\d\d-\d\d/.test(String(d))?`${+String(d).slice(8,10)}.${+String(d).slice(5,7)}`:'';
export function ipoAlerts(store,now=new Date()){
  let D=null; try{D=store.getDoc('research/ipos').data}catch(e){} const L=ipoFresh(D,{now}); if(!L.length)return [];
  const W=new Map(); for(const it of L){const wk=weekOf(it.d); if(!wk)continue; if(!W.has(wk))W.set(wk,[]); W.get(wk).push(it)}
  const out=[];
  for(const [wk,A] of W){
    // the companies' offerings first, then the new funds and symbols, the blank-check companies last
    const rank=x=>x.kind==='ipo'&&!x.spac?0:x.kind==='ipo'?2:1; A.sort((a,b)=>rank(a)-rank(b)||(a.d<b.d?1:a.d>b.d?-1:0)||(a.sym<b.sym?-1:1));
    const nm=x=>`${coShort(x.name)||x.sym} (${String(x.sym).replace(/^TLV:/,'')})`, nI=A.filter(x=>x.kind==='ipo').length, nF=A.length-nI;
    const title=A.length===1?`${A[0].kind==='ipo'?'הנפקה חדשה':'נייר חדש בבורסה'}: ${nm(A[0])}`:`${A.length} ניירות חדשים בבורסה: ${A.slice(0,2).map(nm).join(', ')}${A.length>2?` ועוד ${A.length-2}`:''}`;
    const parts=[nI?(nI===1?'הנפקה אחת':nI+' הנפקות'):'',nF?(nF===1?'קרן או סימול חדש אחד':nF+' קרנות וסימולים חדשים'):''].filter(Boolean).join(' ו-');
    out.push({kind:'ipo',type:'ipo',cert:'fact',rules:false,conf:'high',confWhy:'מלוח ההנפקות ומרשימת הסימולים של הבורסות; יום המסחר הראשון ממקור המחירים',
      k:`ipo:${wk}`,lv:'upd',lvWhy:'ניירות חדשים שהתחילו להיסחר; עדכון על השוק, לא אירוע בתיק שלך',title,what:A.length===1?`${A[0].kind==='ipo'?'הנפקה':'נייר חדש'} מהשבוע של ${dmHe(wk)}. הנייר נמצא בחיפוש של מחקר שוק, עם דף נייר משלו.`:`${parts} בשבוע של ${dmHe(wk)}. כולם נמצאים בחיפוש של מחקר שוק, כל אחד עם דף נייר משלו.`,
      dir:'unclear',imp:'mid',rel:'none',relWhy:'לא נוגע לאחזקות שלך: אלה ניירות חדשים בבורסה, שאפשר לחפש ולהוסיף למעקב',holds:[],secs:[],usd:null,fol:[],followed:false,sectors:[],themes:[],regions:[],fac:[],secx:[],
      occ:A[0].d,unknown:'',arts:[],n:A.length,first:null,
      ipo:{wk,src:(D&&D.source)||'',list:A.slice(0,40).map(x=>({sym:x.sym,name:x.name||x.sym,t:x.t||'S',ex:x.ex||'',exch:x.exch||'',d:x.d,kind:x.kind,...(x.first?{first:x.first}:{}),...(x.date?{date:x.date}:{}),...(x.price?{price:x.price}:{}),...(x.spac?{spac:true}:{})}))}})}
  return out;
}
// 30.10: the measured facts of the portfolio itself, as the stories had them: a holding's day beyond the share the person
// set (5% unless set), a price they set crossed, the dollar's rates they set, a holding's report in the coming three days.
// Each is a measurement or a date, said to be so; none says why the price moved
const ilDay=d=>d.toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});
export function mktAlerts(store,P,S,Q,HD,now=new Date()){
  const out=[], today=ilDay(now), A=(S&&S.liveAl)||{}, mv=+A.move>0?+A.move:5, H=new Map(HD.pos.map(h=>[h.sym,h])), fresh=Q&&Q.updatedAt&&ilDay(new Date(Q.updatedAt))===today, at=Q&&Q.updatedAt||null;
  const base={kind:'mkt',type:'market',cert:'fact',rules:false,conf:'high',confWhy:'נתון מדוד מהמחירים העדכניים',sectors:[],themes:[],regions:[],fac:[],secx:[],secs:[],usd:null,fol:[],followed:false,occ:today,unknown:'',arts:[],n:0};
  const relOf=h=>h&&h.w!=null?(h.w>=SENS_T.mid.dHigh?'high':'mid'):'high', relW=h=>h&&h.w!=null?`${h.sym}, ${h.w}% מהתיק`:`${h?h.sym:''} שבתיק`;
  if(fresh)for(const h of HD.pos){const px=+(Q.prices||{})[h.sym], pv=+(Q.prev||{})[h.sym]; if(!(px>0)||!(pv>0)||(Q.stale||{})[h.sym])continue; const d=(px/pv-1)*100; if(Math.abs(d)<mv)continue;
    const big=Math.abs(d)>=mv*2&&relOf(h)==='high';
    // 6.11: the move's own trading day (the price's date): one alert per move, said "היום" only on its day (the US close of
    // 5.11 was a new alert again on the morning of 6.11, "ירדה היום")
    const md=String(((Q.meta||{})[h.sym]||{}).date||'')||today, word=md<today?`ב-${+md.slice(8)}.${+md.slice(5,7)}`:'היום';
    out.push({...base,occ:md,k:`mv:${h.sym}:${md}:${d>0?'u':'d'}`,lv:big?'crit':relOf(h)==='high'?'imp':'upd',lvWhy:big?`תנועה חריגה במיוחד (פי שניים מהסף שקבעת) באחזקה משמעותית`:`תנועה של יותר מ-${mv}% ביום, הסף שקבעת${relOf(h)==='high'?'':'; אחזקה קטנה, ולכן עדכון ולא התראה חשובה'}`,
      title:`${h.sym} ${d>0?'עלתה':'ירדה'} ${Math.abs(d).toFixed(1)}% ${word}`,what:`מ-${pv} ל-${px}. תנועת מחיר מדודה; היא לא אומרת למה.`,dir:d>0?'pos':'neg',imp:'high',rel:relOf(h),relWhy:relW(h),
      holds:[{sym:h.sym,w:h.w,how:'direct',dir:d>0?'pos':'neg',why:`תנועת המחיר ${word}`,link:'direct',measured:Math.round(d*100)/100}],first:at,mk:{t:'move',pct:Math.round(d*100)/100,from:pv,to:px,mv}})}
  for(const [k,t] of Object.entries((S&&S.pxAlerts)||{})){if(!t)continue; const px=+(Q.prices||{})[k]||+(Q.prices||{})[k.replace(/^TLV:/,'')]; if(!(px>0))continue; const sym=k.replace(/^TLV:/,''), h=H.get(k)||H.get(sym);
    for(const [dk,lim] of [['up',+t.above],['down',+t.below]]){if(!(lim>0)||(dk==='up'?px<lim:px>lim))continue;
      out.push({...base,k:`px:${k}:${dk}:${lim}:${today}`,lv:'imp',lvWhy:'מחיר שקבעת בהתראות נחצה',title:`${sym} ${dk==='up'?'עברה את':'ירדה אל'} המחיר שקבעת`,what:`עכשיו ${px}; הסף ${dk==='up'?'למעלה':'למטה'}: ${lim}.`,dir:dk==='up'?'pos':'neg',imp:'high',
        rel:h?relOf(h):'mid',relWhy:h?relW(h):`${sym} ברשימה שלך`,holds:h?[{sym:h.sym,w:h.w,how:'direct',dir:dk==='up'?'pos':'neg',why:'המחיר שקבעת',link:'direct'}]:[],first:at,mk:{t:'px',px,lim,dk,sym}})}}
  {const fx=+(Q&&Q.usdIls); if(fx>0&&HD.pos.some(h=>h.usd))for(const [dk,lim] of [['up',+A.usdAbove],['down',+A.usdBelow]]){if(!(lim>0)||(dk==='up'?fx<lim:fx>lim))continue;
    out.push({...base,k:`usd:${dk}:${lim}:${today}`,lv:'imp',lvWhy:'שער שקבעת בהתראות נחצה',title:`הדולר ${dk==='up'?'עבר את':'ירד אל'} ${lim}`,what:`השער עכשיו ${fx.toFixed(3)} ₪.`,dir:'unclear',imp:'high',rel:HD.usdPct!=null&&HD.usdPct>=30?'high':'mid',
      relWhy:HD.usdPct!=null?`${HD.usdPct}% מהתיק בדולרים`:'חלק מהתיק בדולרים',holds:[],usd:HD.usdPct,first:at,mk:{t:'usd',fx,lim,dk}})}}
  {const C=((store.getDoc('research/latest').data)||{}).companies||{}, end=ilDay(new Date(now.getTime()+3*DAY));
    for(const h of HD.pos){const c=C[h.sym]; if(!c||!c.next||c.next<today||c.next>end||(c.rep&&c.rep.at&&c.rep.at>=c.next))continue;
      out.push({...base,k:`rep:${h.sym}:${c.next}`,lv:'upd',lvWhy:'מועד ידוע בלוח הדוחות; עדכון, לא אירוע',title:`${h.sym} מפרסמת דוח ${c.next===today?'היום':'ב-'+c.next.split('-').reverse().slice(0,2).join('.')}`,what:c.nextEst?'המועד משוער עד שהחברה תאשר.':'המועד אושר.',
        dir:'unclear',imp:'mid',rel:relOf(h),relWhy:relW(h),occ:c.next,holds:[{sym:h.sym,w:h.w,how:'direct',dir:'unclear',why:'הדוח של החברה עצמה',link:'direct'}],first:null,mk:{t:'rep',date:c.next,est:!!c.nextEst}})}}
  return out;
}
// 25.11 (the owner): a Tel Aviv security the person holds that is on one of the exchange's own lists for the next trading
// day (research/illists, kept every morning by server/ilsyms.js with the exchange's key): suspended from trading, on the
// maintenance list, or newly among the low-liquidity securities. A fact from the exchange's list, said to be so; it does
// not say why (the company's and the exchange's notices do). One alert for each security, list and date of the status:
// a suspension or the maintenance list is said for as long as it lasts (again after a month), low liquidity only in the
// month it began (most of the small securities are there for years, and that is not news)
const ILL_HE={susp:'השעיית מסחר',maint:'רשימת השימור',illiq:'רשימת דלי הסחירות'};
const dmyHe=d=>/^\d{4}-\d\d-\d\d/.test(String(d))?`${+String(d).slice(8,10)}.${+String(d).slice(5,7)}.${String(d).slice(0,4)}`:'';
export function ilListAlerts(store,P,HD,now=new Date()){
  let L=null; try{L=store.getDoc('research/illists').data}catch(e){} if(!L||!Array.isArray(L.items))L={items:[],types:{}};
  // 25.11: and a holding deleted from trading (research/ildelisted: this month and the one before): one alert, by the
  // security's number, or by its symbol for a share (a deleted share is no longer in the traded list)
  let DL=null; try{DL=store.getDoc('research/ildelisted').data}catch(e){} const del=(DL&&Array.isArray(DL.items)?DL.items:[]).filter(r=>Array.isArray(r)&&/^\d{4}-\d\d-\d\d$/.test(String(r[1]||'')));
  if(!L.items.length&&!del.length)return [];
  const by=new Map(); for(const r of L.items){if(!Array.isArray(r))continue; const a=by.get(+r[0])||[]; a.push(r); by.set(+r[0],a)}
  let IL=null; try{IL=store.getDoc('research/ilsyms').data}catch(e){} const idOf=ilIdOf(IL), names=new Map(((IL&&IL.stocks)||[]).filter(Array.isArray).map(r=>[+r[4],r[1]||r[2]||'']));
  const H=new Map(HD.pos.map(h=>[h.sym,h])), today=ilDay(now), recent=ilDay(new Date(now.getTime()-30*DAY)), out=[], seen=new Set();
  const since45=ilDay(new Date(now.getTime()-62*DAY));   // the two months the list of the deleted is kept for
  for(const p of ((P&&P.positions)||[])){if(!p||!p.sym||seen.has(p.sym))continue; seen.add(p.sym); const id=idOf(p.sym,p.ccy), rows=(id&&by.get(id))||[];
    const sy=String(p.sym).trim().toUpperCase(), tlv=/^TLV:/.test(sy)||p.ccy==='ILS', bare=sy.replace(/^TLV:/,''), dl=del.find(r=>r[1]>=since45&&((id&&+r[0]===id)||(tlv&&r[3]&&r[3]===bare)))||null;
    if(!rows.length&&!dl)continue;
    const h=H.get(p.sym)||{sym:p.sym,w:null}, big=h.w==null||h.w>=SENS_T.mid.dHigh, nm=String(p.name||names.get(id)||(dl&&dl[2])||'').trim()||String(p.sym).replace(/^TLV:/,''), relWhy=h.w!=null?`${nm}, ${h.w}% מהתיק`:`${nm} שבתיק`;
    if(dl)out.push({kind:'mkt',type:'market',cert:'fact',rules:false,conf:'high',confWhy:'רשימת הניירות שנמחקו מהמסחר, של הבורסה לניירות ערך בתל אביב',sectors:[],themes:[],regions:['il'],fac:[],secx:[],secs:[],usd:null,fol:[],followed:false,unknown:'',arts:[],n:0,
      k:`ill:${+dl[0]}:delist:${dl[1]}`,lv:'imp',lvWhy:'נייר שבתיק שלך נמחק מהמסחר בבורסה',title:`${nm} נמחקה מהמסחר בבורסה`,
      what:`לפי רשימת הניירות שנמחקו מהמסחר בבורסה, יום המסחר האחרון בנייר היה ${dmyHe(dl[1])}. מחיקה יכולה לנבוע ממיזוג או מהצעת רכש, מפדיון סופי של הנייר או מאי־עמידה בכללי הבורסה; הסיבה, ומה מקבל מי שמחזיק בנייר, מתפרסמים בהודעות החברה במאיה.`,
      dir:'unclear',imp:'high',rel:big?'high':'mid',relWhy,occ:dl[1],first:(DL&&DL.updatedAt)||null,holds:[{sym:h.sym,w:h.w,how:'direct',dir:'unclear',why:'הנייר עצמו נמחק מהמסחר',link:'direct'}],mk:{t:'ill',list:'delist',since:dl[1],desc:'',id:+dl[0]}});
    for(const r of rows){const T=(L.types||{})[String(r[1])]||{}, kind=ILL_HE[T.kind]?T.kind:'other', since=/^\d{4}-\d\d-\d\d$/.test(String(r[2]||''))?r[2]:'', S=since?` מאז ${dmyHe(since)}`:'';
      if(kind==='illiq'&&!(since&&since>=recent))continue;
      const lv=kind==='susp'?(big?'crit':'imp'):kind==='maint'?'imp':'upd', dir=kind==='susp'||kind==='maint'?'neg':'unclear';
      const title=kind==='susp'?`המסחר ב${/^[A-Za-z0-9]/.test(nm)?'-':''}${nm} מושעה`:kind==='maint'?`${nm} ברשימת השימור של הבורסה`:kind==='illiq'?`${nm} עברה לרשימת דלי הסחירות`:`${nm} ברשימה מיוחדת של הבורסה`;
      const what=kind==='susp'?`הנייר מופיע ברשימת ההשעיה של הבורסה ליום המסחר הבא${S}. בזמן השעיה לא מתבצע בו מסחר, ולכן אי אפשר לקנות או למכור אותו בבורסה. הסיבה מתפרסמת בהודעות החברה והבורסה במאיה.`
        :kind==='maint'?`הנייר מופיע ברשימת השימור של הבורסה${S}. לרשימה עוברות חברות שלא עומדות בכללי השימור של הבורסה; המסחר בהן מצומצם, וחברה שלא חוזרת לעמוד בכללים עלולה להימחק מהמסחר. הסיבה מתפרסמת בהודעות החברה והבורסה במאיה.`
        :kind==='illiq'?`הנייר נכנס לרשימת דלי הסחירות של הבורסה${S}. ניירות ברשימה נסחרים במתכונת מצומצמת, ולכן קנייה או מכירה עשויות לקחת יותר זמן ובמחיר פחות נוח.`
        :`הנייר מופיע ברשימה של הבורסה ליום המסחר הבא${T.desc?` (${T.desc})`:''}${S}.`;
      out.push({kind:'mkt',type:'market',cert:'fact',rules:false,conf:'high',confWhy:'הרשימה הרשמית של הבורסה לניירות ערך בתל אביב, ליום המסחר הבא',sectors:[],themes:[],regions:['il'],fac:[],secx:[],secs:[],usd:null,fol:[],followed:false,unknown:'',arts:[],n:0,
        k:`ill:${id}:${kind}:${since||'0'}`,lv,lvWhy:kind==='susp'?`נייר שבתיק שלך מושעה ממסחר${big?'':'; אחזקה קטנה, ולכן התראה חשובה ולא קריטית'}`:kind==='maint'?'נייר שבתיק שלך ברשימת השימור של הבורסה':kind==='illiq'?'נייר שבתיק שלך עבר למסחר מצומצם; עדכון, לא אירוע':'נייר שבתיק שלך ברשימה של הבורסה; עדכון',
        title,what,dir,imp:kind==='susp'||kind==='maint'?'high':'mid',rel:big?'high':'mid',relWhy,occ:since||today,first:L.updatedAt||null,
        holds:[{sym:h.sym,w:h.w,how:'direct',dir,why:`הנייר עצמו ב${kind==='other'?'רשימה של הבורסה':ILL_HE[kind]}`,link:'direct'}],mk:{t:'ill',list:kind,since:since||null,desc:T.desc||'',id}})}}
  return out;
}
// what makes a development material, against the alert that was kept
export function material(old,c){
  const why=[];
  if(LV3[c.lv]>LV3[old.lv])why.push('level');
  if(c.dir!==old.dir&&DIRS2.has(c.dir)&&(DIRS2.has(old.dir)||old.dir==='unclear'||old.dir==='mixed'))why.push('dir');
  const had=new Set((old.holds||[]).map(h=>h.sym)); if((c.holds||[]).some(h=>!had.has(h.sym)))why.push('hold');
  if(c.cert==='fact'&&old.cert!=='fact'&&!c.rules)why.push('fact');
  // 31.10: the event moved on (a decision taken, over), or, on a followed event, a new article since the last development
  if(c.st&&c.st!=='unknown'&&c.st!==old.st)why.push('stage');
  if(c.kind==='ipo'&&(c.n||0)>(old.n||0))why.push('ipo');   // 24.11: another security joined the week's new listings
  if(c.followedEv&&(c.n||0)>(old.n||0)){const last=(old.hist||[]).map(h=>h.at).sort().pop()||old.at; if(!last||Date.now()-Date.parse(last)>=6*36e5)why.push('dev')}
  return why;
}
const WHY_HE={new:'התראה חדשה',level:'הרמה עלתה',dir:'כיוון ההשפעה האפשרי השתנה',hold:'אחזקה נוספת שלך נוגעת לאירוע',fact:'מה שהיה הערכה או פרשנות דווח כעובדה',stage:'מצב האירוע השתנה',dev:'כתבה חדשה על אירוע שאתה עוקב אחריו',ipo:'נייר חדש נוסף לרשימת השבוע'};
const NOT_NEWS=new Set(['mkt','cal','thesis','insider','ipo']);
const asFund=h=>h&&h.link==='direct'&&h.how!=='fund'&&isFund(h.sym)&&!h.measured?{...h,link:'indirect',how:'fund'}:h;
// 7.12 (the owner, on 150 alerts in six days: "כל כך הרבה מלל ובלאגן", and "כן, לבדוק" to cutting them): no alert from a
// headline nobody read (a word of the title matched a holding: about one a stock a day, 99 of the 150, all "לידיעה"), and
// no update reached only through a broad index fund (every big company reaches it: 22 more). Both stay in the news; an
// event the person follows is kept, and so is anything above "לידיעה"
// a fund whose holdings the event touches make 10% of it or more (a memory fund and Micron) is no broad fund: kept
const viaFundOnly=a=>{const H=(a.holds||[]).map(asFund); return H.length>0&&H.every(h=>h.link!=='direct'&&(h.how==='fund'||isFund(h.sym))&&!(h.tot>=10))};
export const pulseNoise=a=>!!a&&!NOT_NEWS.has(a.kind)&&!a.followedEv&&(!!a.rules||(a.lv==='upd'&&viaFundOnly(a)));
export function pulseUpdate(store,u,{now=new Date(),save=true}={}){
  const pa=pathsOf(u), iso=now.toISOString(), old=store.getDoc(pa.pulse), D=old.exists&&old.data?old.data:{items:[]};
  const C=pulseCompute(store,u,{now}), byK=new Map((D.items||[]).filter(a=>a&&a.kind!=='thesis'&&a.kind!=='insider').map(a=>[a.k,a])), fresh=[];   // 17.11: the thesis alerts kept from before are dropped
  // 30.10: an alert made from the rules' reading whose article צ׳יקו has read since, under the event's own key: the read
  // one takes its place (not two alerts on the same article)
  {const artK=new Map(); for(const c of C.alerts)if(!c.rules)for(const z of (c.arts||[]))artK.set(z.id,c.k);
    for(const o of (D.items||[]))if(o&&o.rules&&(o.arts||[]).some(z=>artK.has(z.id)&&artK.get(z.id)!==o.k))byK.delete(o.k)}
  for(const c of C.alerts){const o=byK.get(c.k);
    if(!o){const a={...c,at:iso,up:iso,ver:1,hist:[{at:iso,lv:c.lv,dir:c.dir,why:'new',t:WHY_HE.new}]}; byK.set(c.k,a); fresh.push(a); continue}
    // 10.11: the level is what the rules say now (it used to keep the highest ever, so a level made by an old rule or
    // an old link stayed critical for 30 days); a rise is still a development (material), a fall is quiet
    const why=material(o,c), a={...o,...c,lv:c.lv,lvWhy:c.lvWhy,at:o.at,up:o.up,ver:o.ver||1,hist:o.hist||[]};
    // the holdings once named stay named (an alert does not forget whom it touched); a fund kept from before 10.11 as
    // "direct" is kept as what it is now, the fund's indirect link
    {const seen=new Set(a.holds.map(h=>h.sym)); for(const h of (o.holds||[]))if(!seen.has(h.sym))a.holds.push(asFund(h))}
    if(why.length){a.ver++; a.up=iso; a.hist=[...a.hist,{at:iso,lv:a.lv,dir:c.dir,why:why[0],t:why.map(w=>WHY_HE[w]).join('; ')}].slice(-12); fresh.push(a)}
    byK.set(c.k,a)}
  // 10.11: a kept alert the rules did not make again this time (its articles are older) is held to the rules of now: its
  // level can come down, never up. A news item kept "critical" by an old rule (an opinion, or a fund linked directly)
  // stayed so for 30 days
  {const now_=new Set(C.alerts.map(c=>c.k));
    for(const [k,o] of byK){if(now_.has(k)||!o||!o.imp||!o.rel||!o.conf||NOT_NEWS.has(o.kind))continue;
      const holds=(o.holds||[]).map(asFund), dir=holds.filter(h=>h.link==='direct'), rel=o.rel==='high'&&!dir.length?'mid':o.rel;
      const r=levelOf({imp:o.imp,rel,conf:o.conf},o.kind||'news'), lv=r?r.lv:'upd';
      if(LV3[lv]<LV3[o.lv])byK.set(k,{...o,holds,rel,lv,lvWhy:r?r.why:o.lvWhy})}}
  // kept for 30 days from the last development; at most 150
  const from=new Date(now.getTime()-30*DAY).toISOString();
  const items=[...byK.values()].filter(a=>(a.up||a.at)>=from&&!pulseNoise(a)).sort((a,b)=>(b.up||b.at)<(a.up||a.at)?-1:1).slice(0,150);
  const doc={items,updatedAt:iso,on:C.pr.on,hasPf:C.HD.pos.length>0,wOk:C.HD.wOk,prefs:{lv:C.pr.lv,sens:C.pr.sens,icons:C.pr.icons},rules:LEVEL_RULES.map(r=>({lv:r.lv,why:r.why}))};
  // written (and the open pages told) only when something in it changed
  if(save){const strip=d=>JSON.stringify({...d,updatedAt:null}); if(!old.exists||strip(old.data||{})!==strip(doc))store.setDoc(pa.pulse,doc)}
  return {doc,fresh:fresh.filter(a=>!pulseNoise(a)),pr:C.pr,HD:C.HD};
}
// every person: the owner, then each partner and admin, each from their own documents
export function pulseTask(store,{now=new Date(),log=()=>{}}={}){
  const us=(()=>{try{return store.users({test:true})}catch(e){return []}})(), owner=us.find(u=>u.role==='owner')||{id:'owner',role:'owner'};   // the test user's list too: it is kept on the site, nothing is sent from here
  const who=[owner,...us.filter(u=>u.role!=='owner')]; let n=0, f=0;
  for(const u of who){try{const r=pulseUpdate(store,u,{now}); n+=r.doc.items.length; f+=r.fresh.length}catch(e){log('pulse: '+(e&&e.message||e))}}
  log(`pulse: ${who.length} people, ${f} new or developed, ${n} kept`);
  return {people:who.length,fresh:f,kept:n};
}
