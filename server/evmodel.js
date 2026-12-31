// 5.12 (the owner's model of an event). Every event has five dimensions:
//   direction  - positive or negative (the reading's own `dir`, as before);
//   volume     - how big the event is: a mega event, a medium one, a routine one (from the reading's level);
//   duration   - from the news until the effect fades or is already in the price. MEASURED, the event-study way: the
//                asset's daily return against its benchmark (the abnormal return), beside its own usual day; the effect is
//                "on" while the abnormal return or the volume is out of the usual, and a pattern's typical duration is the
//                half-life of the abnormal move over its past events;
//   attachment - how tied the event is to the asset. LEARNED from what the asset did on the days of earlier events of the
//                same person, or of the same kind of tie (a 4% holding is not a 4% effect); a rule only until there are
//                enough earlier events, and said to be a rule;
//   catalysts  - through whom the event works: a chief executive, a public figure, a political actor (`who`).
// Two kinds of sources: financial (a company's report or forecast) and news (a company, a state, the economy, wars).
// And the goal: events gathered into patterns that return ("a chief executive's personal scandal"), because in the end
// it is human behaviour. Everything measured here is a fact about the past, never a forecast, and the page says so.
// The day an event is pinned to is the trading session that could first react to it, by the news' own minute: an article
// after the close belongs to the next session (pinning it to its calendar day measured a move made BEFORE the news).
import {ilParts, nyParts, NYSE_EARLY} from '../shared/market.js';

export const BOOK_DOC='research/impactbook';   // under research/impact*: the management's alone (it names securities)
export const PAT_HE={
  earn_beat:'דוח טוב מהצפוי',earn_miss:'דוח חלש מהצפוי',guide_up:'החברה העלתה תחזית',guide_down:'החברה הורידה תחזית',
  exec_change:'החלפת מנכ״ל או בכיר',exec_scandal:'שערורייה אישית של מנכ״ל או בכיר',exec_talk:'אמירה פומבית של מנכ״ל או בכיר',insider_trade:'בכיר קנה או מכר מניות',
  deal_buyer:'החברה רוכשת חברה אחרת',deal_target:'הצעה לרכוש את החברה',contract_win:'חוזה או לקוח גדול',product_launch:'מוצר חדש',product_fail:'תקלה, ריקול או עיכוב במוצר',
  legal_hit:'תביעה, חקירה או קנס',legal_win:'ניצחון משפטי או אישור רגולטורי',analyst_up:'אנליסטים העלו דירוג או יעד',analyst_down:'אנליסטים הורידו דירוג או יעד',
  capital_raise:'גיוס הון או חוב',buyback_div:'רכישה עצמית או דיבידנד',layoffs:'פיטורים או צמצום',cyber:'פריצת סייבר או תקלה גדולה',strike:'שביתה או סכסוך עבודה',
  rate_cut:'הורדת ריבית',rate_hike:'העלאת ריבית',rate_hold:'ריבית בלי שינוי',macro_high:'נתון מאקרו גבוה מהצפוי',macro_low:'נתון מאקרו נמוך מהצפוי',
  tariff:'מכסים או הגבלות סחר',sanction:'סנקציות',war_up:'הסלמה צבאית',war_down:'הפסקת אש או הרגעה',politician_talk:'אמירה של פוליטיקאי או רגולטור',election:'בחירות או חילופי שלטון',
  supply_shock:'פגיעה בשרשרת אספקה',commodity_shock:'זעזוע במחיר סחורה',disaster:'אסון טבע',peer_ipo:'הנפקה של חברה אחרת'};
export const PATTERNS=Object.keys(PAT_HE);
// 7.12: the patterns of the history of events alone (server/evhist.js, the companies' own filings): not offered to the reader
export const HIST_HE={bankruptcy:'פשיטת רגל או הסדר נושים',restatement:'תיקון של דוחות כספיים קודמים',delisting:'התראה על מחיקה מהמסחר',listing_move:'מעבר בורסה או שינוי ברישום למסחר',impairment:'מחיקת שווי של נכסים',
  deal_end:'ביטול של הסכם מהותי',auditor_change:'החלפת רואה החשבון המבקר',agreement:'הסכם מהותי חדש',activist:'משקיע אקטיביסט קנה נתח',late_filing:'איחור בהגשת דוח',
  earn_up:'דוח רבעוני שהשוק קיבל בעלייה',earn_down:'דוח רבעוני שהשוק קיבל בירידה',board_change:'שינוי בהנהלה או בדירקטוריון',share_issue:'הנפקת מניות שלא בציבור (לרוב ברכישה)',
  rate_cut_big:'הורדת ריבית חדה (חצי אחוז ומעלה)',rate_hike_big:'העלאת ריבית חדה (חצי אחוז ומעלה)',
  // 14.12: Tel Aviv's own patterns (server/ilhist.js, the companies' reports on Maya against TA-125), never mixed with the American ones
  il_earn_up:'ת״א: דוח כספי שהשוק קיבל בעלייה',il_earn_down:'ת״א: דוח כספי שהשוק קיבל בירידה',il_exec_change:'ת״א: מנכ״ל מונה או סיים',il_legal:'ת״א: תביעה או כתב אישום',il_deal_target:'ת״א: הצעת רכש לחברה',
  il_restatement:'ת״א: תיקון של דוחות כספיים',il_late_filing:'ת״א: איחור או ארכה בהגשת דוח',il_guide:'ת״א: הערכת רווח של החברה',il_control:'ת״א: העברת שליטה',il_merger:'ת״א: מיזוג'};
// 14.12 (the owner: "כן, תבנה את החיבור"): a news pattern with too few cases of its own is answered by the history's pattern
// of the same event (the company's own filing of it); the page names what was measured. Reports are not tied: the
// history's side of a report is the market's own answer, not better or worse than expected
export const PAT_NEAR={exec_change:'board_change',contract_win:'agreement'};
// 22.12 (the owner: "התבניות לא מלאות בדאטה"): under THIN cases a pattern does not teach yet, so the history's pattern of the
// same event answers before it
export const THIN=30;
export const patStatOf=(book,pat)=>{const P=book&&book.pats, own=pat&&P&&P[pat], near=pat&&P&&P[PAT_NEAR[pat]]; return (own&&own.n<THIN&&near?near:own||near)||null};
// the side a pattern is on, for the page's grouping (good, bad, either); what the market really did is measured beside it
const NEG=['earn_miss','guide_down','exec_scandal','product_fail','legal_hit','analyst_down','capital_raise','layoffs','cyber','strike','rate_hike','tariff','sanction','war_up','supply_shock','commodity_shock','disaster',
  'bankruptcy','restatement','delisting','impairment','deal_end','late_filing','earn_down','rate_hike_big','il_earn_down','il_legal','il_restatement','il_late_filing'];
const POS=['earn_beat','guide_up','deal_target','contract_win','product_launch','legal_win','analyst_up','buyback_div','rate_cut','war_down','activist','earn_up','rate_cut_big','il_earn_up','il_deal_target'];
export const PAT_DIR=Object.fromEntries([...NEG.map(k=>[k,'neg']),...POS.map(k=>[k,'pos'])]);
export const ROLE_HE={ceo:'מנכ״ל',exec:'בכיר או מייסד',politician:'שחקן פוליטי',regulator:'רגולטור או בנק מרכזי',investor:'משקיע או אנליסט',public:'דמות ציבורית',org:'החברה או הגוף עצמו'};
export const ROLES=Object.keys(ROLE_HE);
export const VOL_OF={crit:'mega',imp:'mid',watch:'routine',info:'routine'}, VOL_HE={mega:'מגה אירוע',mid:'אירוע בינוני',routine:'אירוע שגרתי'};
export const SRC_HE={fin:'מקור פיננסי: דוח או תחזית של החברה',news:'מקור חדשותי'};
export const ATT_HE={strong:'חיבור חזק',mid:'חיבור בינוני',weak:'חיבור חלש'};
// the patterns of the whole market (no one company is their subject): measured on the market's own index
const WIDE=new Set(['rate_cut','rate_hike','rate_hold','macro_high','macro_low','tariff','sanction','war_up','war_down','politician_talk','election','commodity_shock','disaster']);

const str=(v,n)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,n):'';
export const srcKindOf=x=>x&&(x.type==='earnings'||x.type==='guidance')?'fin':'news';
export const volOf=level=>VOL_OF[level]||'routine';
// the reader's answer, held to the closed lists
export const cleanPat=v=>PATTERNS.includes(v)?v:null;
export const cleanWho=v=>(Array.isArray(v)?v:[]).map(w=>w&&typeof w==='object'?{n:str(w.n,60),r:ROLES.includes(w.r)?w.r:'public'}:null).filter(w=>w&&w.n.length>=2)
  .filter((w,i,A)=>A.findIndex(y=>y.n.toLowerCase()===w.n.toLowerCase())===i).slice(0,2);
// a reading made before the patterns (or by the headline's words alone): the pattern from its kind, its direction and
// plain words. Only where the kind and the direction say it; otherwise none
const RX={scandal:/scandal|misconduct|harass|affair|arrest|indict|שערורי|הטרד|מעצר|כתב אישום/i,change:/resign|steps? down|appoint|names? new|new ceo|fired|ousted|successor|התפטר|מונה|מינוי|פוטר|עוזב|מחליף/i,
  buyer:/\bacquires?\b|to acquire|to buy|buys\b|רוכשת|תרכוש/i,target:/to be acquired|takeover|buyout|offer for|bid for|הצעת רכש|הצעה לרכוש|נרכשת/i,cut:/\bcuts?\b|lower(s|ed)?\b|הוריד|הורדת|הפחית/i,
  hike:/\bhikes?\b|raises?\b|העל/i,hold:/\bholds?\b|unchanged|steady|ללא שינוי|בלי שינוי|הותיר/i,tariff:/tariff|מכס/i,calm:/ceasefire|truce|peace (deal|talks)|הפסקת אש|הסכם שלום|רגיעה/i,
  war:/\b(war|missiles?|air ?strikes?|invasion|attack)\b|מלחמה|טילים|תקיפה|פלישה/i,election:/election|בחירות/i};
export function patOf(x,title=''){
  if(!x)return null; if(cleanPat(x.pat))return x.pat; const t=`${title} ${x.he||''} ${x.what||''}`, d=x.dir, ty=x.type;
  if(ty==='earnings')return d==='pos'?'earn_beat':d==='neg'?'earn_miss':null;
  if(ty==='guidance')return d==='pos'?'guide_up':d==='neg'?'guide_down':null;
  if(ty==='management')return RX.scandal.test(t)?'exec_scandal':RX.change.test(t)?'exec_change':null;
  if(ty==='ma')return RX.target.test(t)?'deal_target':RX.buyer.test(t)?'deal_buyer':null;
  if(ty==='legal'||ty==='regulation')return d==='neg'?'legal_hit':d==='pos'?'legal_win':null;
  if(ty==='rating')return d==='pos'?'analyst_up':d==='neg'?'analyst_down':null;
  if(ty==='contract')return 'contract_win';
  if(ty==='product')return d==='neg'?'product_fail':'product_launch';
  if(ty==='macro_rates')return RX.cut.test(t)?'rate_cut':RX.hike.test(t)?'rate_hike':RX.hold.test(t)?'rate_hold':null;
  if(ty==='sanctions')return RX.tariff.test(t)?'tariff':'sanction';
  if(ty==='geo')return RX.calm.test(t)?'war_down':RX.war.test(t)?'war_up':RX.election.test(t)?'election':null;
  if(ty==='supply')return 'supply_shock';
  return null;
}

// ---- the session an event belongs to: the market's own date at the news' minute; after the close, the next day (the
// series of closes then finds the first trading day on or after it) ----
export const isIL=sym=>/^TLV:|^\d{5,9}$/.test(String(sym||''));
export function anchorDay(iso,il=false){
  const t=new Date(iso); if(!iso||isNaN(t))return null; const p=il?ilParts(t):nyParts(t), m=p.h*60+p.min, close=il?(p.wd===5?14*60:17*60+30):(NYSE_EARLY.has(p.iso)?780:960);
  return m<close?p.iso:new Date(Date.parse(p.iso+'T12:00:00Z')+864e5).toISOString().slice(0,10);
}

// ---- the event study of one asset around one day. k=0 is the asset's first close on or after the day. `ar[k]` is its
// return that day less its benchmark's (the abnormal return, in percent; the plain return when no benchmark is given or
// the benchmark did not trade that day), `sd` the spread of the same over the days before (the asset's usual day), and
// `vr[k]` the volume against the twenty days before ----
const r2=v=>Math.round(v*100)/100;
// 16.12 (the owner: "צריך להבין מתי כל אירוע נגמר בגרף, מגה אירוע יכול להיות שממשיך הרבה מאוד זמן"): with `far`, `lc` is the
// abnormal move summed from the day to day 40, 60, 120 and 250 (about a year of trading; each day held within ±50%), as far
// as the closes reach. patEndTest reads it
export const FAR=[40,60,120,250];
export function arPath(C,B,day,{pre=60,post=20,far=false}={}){
  if(!C||!Array.isArray(C.d)||!Array.isArray(C.c)||!day)return null; const d=C.d, c=C.c, i0=d.findIndex(x=>x>=day); if(i0<1)return null;
  const bi=B&&Array.isArray(B.d)?new Map(B.d.map((x,i)=>[x,i])):null;
  const ar=i=>{const a=+c[i-1], b=+c[i]; if(!(a>0&&b>0))return null; let r=(b/a-1)*100;
    if(bi){const j=bi.get(d[i]), p=bi.get(d[i-1]); if(j!=null&&p!=null&&+B.c[j]>0&&+B.c[p]>0)r-=(B.c[j]/B.c[p]-1)*100} return r};
  const P=[]; for(let i=Math.max(1,i0-pre);i<i0;i++){const v=ar(i); if(v!=null)P.push(v)}
  let sd=null; if(P.length>=10){const m=P.reduce((t,v)=>t+v,0)/P.length; sd=Math.sqrt(P.reduce((t,v)=>t+(v-m)*(v-m),0)/P.length)}
  const A=[]; for(let i=i0;i<d.length&&i<=i0+post;i++){const v=ar(i); if(v==null)break; A.push(r2(v))}
  let vr=null; if(Array.isArray(C.v)){const pv=C.v.slice(Math.max(0,i0-20),i0).map(Number).filter(v=>v>0); if(pv.length>=10){const av=pv.reduce((t,v)=>t+v,0)/pv.length; vr=A.map((_,k)=>+C.v[i0+k]>0?r2(C.v[i0+k]/av):null)}}
  // 14.12: the five days BEFORE the day (their abnormal returns, summed): was the news already in the price?
  const ru=P.length>=5?r2(P.slice(-5).reduce((t,v)=>t+v,0)):null;
  const lc=[]; if(far){let s=0, k=0, ok=true; for(const K of FAR){for(;k<=K;k++){const v=i0+k<d.length?ar(i0+k):null; if(v==null){ok=false; break} s+=Math.max(-50,Math.min(50,v))} if(!ok)break; lc.push(r2(s))}}
  // mu: the asset's own average day before (its trend), so a share that was already rising is not "still moving" after
  const mu=P.length>=10?r2(P.reduce((t,v)=>t+v,0)/P.length):0;
  return {day0:d[i0],sd:sd>0?r2(sd):null,ar:A,vr,mu,...(ru!=null?{ru}:{}),...(lc.length?{lc}:{})};
}
// how long the effect lasted for this asset: a day is "on" while the abnormal return is beyond one and a half of the
// asset's usual day, or the volume beyond one and a half of its usual. The effect ends at the last such day before two
// quiet days in a row. `wait`: no close after the event yet; `none`: nothing to measure against; `quiet`: no reaction out
// of the usual on the first day; `on`: still out of the usual at the last close; `done`: faded after `days` trading days
export function durationOf(P,{k=1.5}={}){
  if(!P||!P.ar.length)return {state:'wait'}; if(!(P.sd>0))return {state:'none'};
  const on=i=>Math.abs(P.ar[i])>=k*P.sd||!!(P.vr&&P.vr[i]>=1.5), n=P.ar.length;
  if(!on(0))return {state:'quiet',days:0};
  let last=0, i=1; for(;i<n;i++){if(on(i))last=i; else if(i-last>=2)break}
  if(i>=n)return {state:'on',days:n};
  // 16.12: `drift`: the loud days are over, but since then the share kept moving the same way beyond two of its usual
  // spreads for that many days (beyond its own trend before), as a mega event does for weeks or months; `react`: the loud days
  const m=n-1-last, S0=P.ar.slice(0,last+1).reduce((t,v)=>t+v,0), S1=P.ar.slice(last+1).reduce((t,v)=>t+v,0)-(P.mu||0)*m;
  if(m>=10&&S0*S1>0&&Math.abs(S1)>=2*P.sd*Math.sqrt(m))return {state:'drift',days:n,react:last+1};
  return {state:'done',days:last+1};
}
// the half-life of a pattern's abnormal move: z[k] is the average size of the abnormal return on day k in units of the
// asset's usual day (a usual day is about 0.8). The first day (with a part of a day, by a straight line) on which the
// part above the usual is half of what it was on day 0. null: no reaction above the usual, or not within the window
const USUAL=0.8;
export function halfLife(z){
  const e0=(z[0]||0)-USUAL; if(!(e0>=0.3))return null;
  for(let k=1;k<z.length;k++){const e=z[k]-USUAL; if(e<=e0/2){const p=z[k-1]-USUAL; return Math.round((k-1+(p-e0/2)/Math.max(1e-9,p-e))*10)/10}}
  return null;
}

// ---- the book: what the archive of readings (research/newsarc) and the closes say about each pattern and each tie ----
// One event about one asset on one day is one case, however many articles told it. A reading by the headline's words
// alone is left out. `pats`: per pattern, from `minN` cases: how many, the size of the first day in usual days, the share
// that rose against the benchmark, the average abnormal move of the first day and of the first five, the half-life.
// `att`: per asset and tie ("h:" the kind of tie, "w:" a person), from three cases: the median size of the first day in
// usual days. Facts about the past
const med=L=>{const S=L.slice().sort((a,b)=>a-b), m=S.length>>1; return S.length%2?S[m]:(S[m-1]+S[m])/2};
export const whoKey=n=>String(n||'').toLowerCase().replace(/[^a-z0-9֐-׿ ]+/g,' ').replace(/\s+/g,' ').trim();
// 22.12 (the owner: "איפה הוא צדק ואיפה הוא טעה לא טוב"): what the tests on the past say the book knows, for the open record
// (no securities in it). `size`: of 100 report days, how many fell inside the nine-of-ten range learned from the years
// before. `held`: a pattern whose side, learned from the years before, came true in 55 of 100 and more, beyond the bar.
// `dir`: the side after any company filing, all patterns together: the coin the rest is
export const knowOf=bt=>!bt?{}:{size:Object.fromEntries(['earn','il_earn'].filter(k=>bt.size&&bt.size[k]).map(k=>[k,{n:bt.size[k].n,cover:bt.size[k].cover}])),
  held:Object.entries(bt.pats||{}).flatMap(([k,r])=>['d0','w','m'].filter(h=>r[h]&&r[h].ok&&r[h].hit>=55).map(h=>({k,he:r.he,h,hit:r[h].hit,n:r[h].n,up:r[h].up>=50}))),
  dir:Object.fromEntries(['w','m'].filter(h=>bt.tot&&bt.tot[h]).map(h=>[h,{hit:bt.tot[h].hit,n:bt.tot[h].n}])),
  // 22.12: the trained direction model's test, without the fit itself
  train:Object.fromEntries(Object.entries(bt.train||{}).map(([k,t])=>k==='at'||k==='v'?[k,t]:[k,{rows:t.rows,...(t.gone!=null?{gone:t.gone}:{}),...(t.min!=null?{min:t.min}:{}),h:Object.fromEntries(Object.entries(t.h||{}).map(([h,{m,...o}])=>[h,o]))}]))};
export function modelBook(store,{now=new Date(),arc='research/newsarc',hist='research/impacthist',minN=5,minAtt=3,post=20,train=false,rowsOnly=false}={}){
  const CL=new Map(), cl=k=>{if(!CL.has(k)){let d=null; try{d=store.getDoc('quotes/c_'+String(k).replace(':','_')).data}catch(e){} CL.set(k,d&&Array.isArray(d.d)&&Array.isArray(d.c)&&d.d.length>=12?d:null)} return CL.get(k)};
  const bench=sym=>cl(isIL(sym)?'IDX:TA125':'IDX:SPX')||(isIL(sym)?null:cl('SPY'));
  const G={}, A={}, seen=new Set(), NK=new Set(); let cases=0, first='';
  const put=(pat,P)=>{if(!pat||!P||!(P.sd>0)||!P.ar.length)return; (G[pat]=G[pat]||[]).push(P)};
  // 22.12 (dirTrain): the training rows. A reading: one share on one session is one row, its most important event that day
  // (opposite readings of the same weight: no row). News inside the session is measured from that session's close, so the
  // label never holds a move made before the news; an analysis is a writer's view, not an event
  const NR=new Map(), yOf=ar=>{const s=n=>ar.slice(0,n).reduce((a,b)=>a+b,0); return {1:ar[0],...(ar.length>=5?{5:s(5)}:{}),...(ar.length>=20?{20:s(20)}:{})}};
  // 22.12 (the owner: "כן, להתחיל"): where the share's move from the news' own minute was kept (server/intraday.js: to that
  // session's close, beside the index's), news inside the session is measured from that minute, so the reaction itself is
  // the label; only the readings by that minute are the row's. Without it: from the session's close, as before
  const IN=new Map(); try{for(const v of Object.values((store.getDoc('research/impactintra').data||{}).by||{}))if(v&&v.sym&&v.day&&v.eod!=null&&v.ts){const k=v.sym+'|'+v.day, o=IN.get(k); if(!o||v.ts<o.ts)IN.set(k,v)}}catch(e){}
  const newsRow=(it,z,C,day)=>{const il=isIL(z.sym), ss=sessOf(it.at,il), I=ss==='in'?IN.get(z.sym+'|'+day):null, min=!!I&&Date.parse(it.at)<=I.ts+6e5, P=arPath(C,bench(z.sym),ss==='in'&&!min?dayBack(day,-1):day,{post}); if(!P||!(P.sd>0)||!P.ar.length)return;
    const k=z.sym+'|'+P.day0+(min?'|m':''); (NR.get(k)||NR.set(k,{d:P.day0,P,il,L:[],...(min?{y0:r2(I.eod-(I.beod||0))}:{})}).get(k)).L.push({it,dir:z.dir==='pos'?1:-1,ss})};
  const newsRows=()=>{const out=[]; for(const e of NR.values()){const P=e.P, x=newsFeat(e.L,P); if(!x)continue;
      out.push({d:e.d,g:(e.il?'i':'u')+(e.y0!=null?'m':''),x,y:yOf(e.y0!=null?[e.y0,...P.ar.slice(1)]:P.ar)})} return out};
  for(const r of store.listDocs(arc))for(const it of ((r.data||{}).items||[])){
    if(!it||it.rules||it.kind==='move'||it.kind==='opinion'||!it.at)continue; const pat=it.pat||patOf(it), who=Array.isArray(it.who)?it.who:[];
    const direct=(it.aff||[]).filter(z=>z&&z.how==='direct');
    for(const z of (it.aff||[])){if(!z||!z.sym)continue; const C=cl(z.sym); if(!C)continue; const day=anchorDay(it.at,isIL(z.sym)); if(!day)continue;
      if(z.how==='direct'&&(z.dir==='pos'||z.dir==='neg')&&it.kind!=='analysis')newsRow(it,z,C,day);
      const key=(it.ev||it.id)+'|'+z.sym+'|'+day; if(seen.has(key))continue; seen.add(key);
      const P=arPath(C,bench(z.sym),day,{post}); if(!P||!(P.sd>0)||!P.ar.length)continue; cases++; if(!first||day<first)first=day;
      const z0=Math.abs(P.ar[0])/P.sd; (A[z.sym+'|h:'+(z.how||'direct')]=A[z.sym+'|h:'+(z.how||'direct')]||[]).push(z0);
      if(z.how==='direct'){for(const w of who){const k=whoKey(w&&w.n); if(k)(A[z.sym+'|w:'+k]=A[z.sym+'|w:'+k]||[]).push(z0)} put(pat,P); NK.add(pat+'|'+z.sym+'|'+P.day0)}}
    // a pattern of the whole market with no company as its subject: the market's own index, its plain return
    if(pat&&WIDE.has(pat)&&!direct.length){const il=(it.regions||[]).length===1&&it.regions[0]==='israel', bk=il?'IDX:TA125':'IDX:SPX', day=anchorDay(it.at,il), key=(it.ev||it.id)+'|'+bk+'|'+day;
      if(day&&!seen.has(key)){seen.add(key); put(pat,arPath(cl(bk),null,day,{post}))}}}
  // 7.12: the history of events (server/evhist.js): cases measured the same way, from the companies' filings and the Fed
  const EB=(store.getDoc(hist+'/_est').data||{}).by||{}, ES=[], d4=d=>new Date(Date.parse(d)-4*864e5).toISOString().slice(0,10);   // 16.12: the analysts' surprise of a report (estTest)
  // 22.12 (the owner: "התבניות לא מלאות בדאטה"): four patterns had only the few cases the site itself read in two months. The
  // history already holds them: a report against the analysts' forecast kept beside it (beat 5% and more, miss below it),
  // and the outlook raised or lowered as the report's own press release says (earnread.js). The report's case joins them
  // shortcut: a case the site also read is skipped only when both fall on the same day, a day apart counts twice; join by event if the two sources ever grow alike in size
  const RB=(store.getDoc(hist+'/_earnread').data||{}).by||{}, FL=[], nearOf=(by,d)=>{const k=by&&Object.keys(by).filter(x=>x<=d&&x>=d4(d)).sort().pop(); return k?by[k]:null};
  const fill=(p,sym,c)=>{if(NK.has(p+'|'+sym+'|'+c.d))return; put(p,c); FL.push({...c,p})};
  let past=0, gone=0; const PC=[], LK=new Map(), HD=new Map(); for(const r of store.listDocs(hist)){const doc=r.data||{}, sym=doc.sym, eb=EB[sym]; if(doc.why==='no prices')gone++;
    for(const c of (doc.cases||[]))if(c&&c.p&&c.sd>0&&Array.isArray(c.ar)&&c.ar.length){put(c.p,c); PC.push(c); past++; if(!first||c.d<first)first=c.d
      const E=WIDE.has(c.p)||/^rate_/.test(c.p)||!sym?{x:{}}:HD.get(sym+'|'+c.d)||HD.set(sym+'|'+c.d,{d:c.d,x:{},y:yOf(c.ar)}).get(sym+'|'+c.d), X=E.x;
      E.g=(doc.wide?'s':/^il_/.test(c.p)?'i':'u')+(E.g&&E.g[1]||(/^(il_)?earn_/.test(c.p)?'e':''));
      X['p_'+c.p.replace(/^((?:il_)?earn)_.*/,'$1')]=1; X.vol=Math.log(c.sd); if(c.ru!=null)X.ru=clip(c.ru/(c.sd*Math.sqrt(5)),3); if(doc.sic)X['sic'+String(doc.sic)[0]]=1;
      if(c.s){X.has_srw=1; X.srw=c.s==='hi'?1:c.s==='lo'?-1:0}
      if(/^earn_/.test(c.p)){const x=nearOf(eb,c.d), g=nearOf(RB[sym],c.d); if(X.ru!=null)X.ru_e=X.ru;
        if(x&&Math.abs(x.e)>=0.01){const q=(x.a-x.e)/Math.abs(x.e); X.has_q=1; X.q=clip(q,1); ES.push({d:c.d,ar:c.ar,q}); if(q>=0.05)fill('earn_beat',sym,c); else if(q<0)fill('earn_miss',sym,c)}
        if(g&&g.g==='raised'){X.g=1; fill('guide_up',sym,c)} else if(g&&g.g==='lowered'){X.g=-1; fill('guide_down',sym,c)}}}
    for(const c of ((r.data||{}).lk||[]))if(c&&c.pr)LK.set(c.pr+'|'+c.m+'|'+c.d,c)}   // a pair of two of the 400 is measured from both sides: once
  if(rowsOnly)return {hist:[...HD.values()],news:newsRows()};   // 31.12: trainRows, below
  const EN=past?patEndTest(PC.concat(FL)):null, endOf=k=>{const e=EN&&EN.pats[k]; return e?{end:{d:e.d,n:e.n,...(e.lng?{lng:true}:{}),...(e.rev?{rev:true}:{})}}:{}};   // 16.12: how long it lasts
  const pats={}; for(const [k,L] of Object.entries(G)){if(L.length<minN)continue;
    const z=[]; for(let i=0;i<=post;i++){const W=L.filter(P=>P.ar[i]!=null); if(W.length<minN)break; z.push(r2(W.reduce((t,P)=>t+Math.abs(P.ar[i])/P.sd,0)/W.length))}
    const W5=L.filter(P=>P.ar.length>=5), W20=L.filter(P=>P.ar.length>=20), avg=(W,f)=>W.length?r2(W.reduce((t,P)=>t+f(P),0)/W.length):null, car=n=>P=>P.ar.slice(0,n).reduce((t,v)=>t+v,0);
    pats[k]={he:PAT_HE[k]||HIST_HE[k]||k,n:L.length,z0:z[0],up:Math.round(L.filter(P=>P.ar[0]>0).length/L.length*100),ar1:avg(L,P=>P.ar[0]),...(W5.length>=minN?{n5:W5.length,car5:avg(W5,car(5))}:{}),
      ...(W20.length>=minN?{n20:W20.length,car20:avg(W20,car(20))}:{}),hl:halfLife(z.slice(0,11)),days:Math.min(10,z.length-1),wide:WIDE.has(k),...(PAT_DIR[k]?{dir:PAT_DIR[k]}:{}),...endOf(k)}}
  const att={}; for(const [k,L] of Object.entries(A))if(L.length>=minAtt)att[k]={n:L.length,z:r2(med(L))};
  // 14.12: the range eight of ten report days fell in, in the share's usual days (tested on the past below: it held 81 of 100)
  const EZ=PC.filter(c=>/^earn_/.test(c.p)).map(c=>c.ar[0]/c.sd), size=EZ.length>=200?{earn:{n:EZ.length,lo:r2(qt(EZ,0.05)),hi:r2(qt(EZ,0.95)),q:90}}:null;   // 16.12 (stage 2 of the plan): nine of ten, was eight
  const book={at:now.toISOString(),since:first||null,cases:cases+past,past,minN,pats,att,...(size?{size}:{}),...(past?{bt:{...patBacktest(PC),size:patSizeTest(PC),...(ES.length?{est:estTest(ES)}:{}),sur:patBacktest(PC.filter(c=>c.s),{key:c=>'earn|'+c.s+'|'+(c.ar[0]>=0?'up':'dn')}).pats,
    pre:patBacktest(PC.filter(c=>c.ru!=null),{key:c=>c.p+'|'+runOf(c),d0:true}),end:EN,train:(()=>{let old=null; try{old=((store.getDoc(BOOK_DOC).data||{}).bt||{}).train||null}catch(e){} return train&&!(old&&old.v===TRAIN_V&&now-Date.parse(old.at)<20*36e5)?{at:now.toISOString(),v:TRAIN_V,hist:{...dirTrain([...HD.values()]),gone},rep:dirTrain([...HD.values()].filter(r=>r.g.endsWith('e')&&r.x.has_srw)),news:(R=>({...dirTrain(R,{blocks:4}),min:R.filter(r=>r.g.endsWith('m')).length}))(newsRows())}:old||{}})(),...(LK.size?{link:linkTest([...LK.values()])}:{})}}:{})}; book.know=knowOf(book.bt); return book;   // 14.12: the patterns tested on the past (below)
}

// 31.12 (the owner: "התקנתי, תעלה"): the same rows dirTrain learns from, for a comparison made off the server (LightGBM on
// the owner's computer). A row is a day, a group, the features and the moves after it: no security is named in it. Nothing
// here trains, saves or changes the fit and its forward count
export function trainRows(store,{now=new Date()}={}){const B=modelBook(store,{now,rowsOnly:true}), r5=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,Math.round(v*1e5)/1e5])), cut=L=>L.map(r=>({d:r.d,g:r.g||'',x:r5(r.x),y:r5(r.y)}));
  return {at:now.toISOString(),v:TRAIN_V,hist:cut(B.hist),news:cut(B.news)}}

// ---- 14.12 (the owner: "צריך לבחון את המודל על העתיד ולהבין אם הוא מדייק"): the patterns tested on the past, walking
// forward. For every year, the direction of each pattern is learned ONLY from the cases that ended before it (a gap of a
// month, so no case's twenty days reach into the tested year), and called only when it is clear (the average beyond two
// of its own standard errors, from `minN` cases); then every case of that year is a call: right when it went the way
// called. Three ranges: the event's day (`d0`; not for a quarterly report, whose side IS that day's move), the five
// trading days after it (`w`), the twenty after it (`m`); both start the day AFTER the event, when it is already known.
// `up`: of 100 calls, how many were called up; `hit`: how many went the way called; `avg`: the average gain that way, in %.
// `key`: a pattern cut by a condition known at the event's close (how hard the day was, which way, how large the company):
// each cut is learned and called by itself, and never tested on the day it was cut by.
// 14.12, found on the first run: the 400 are TODAY's largest, the companies that rose more than the index over these years,
// so after any event of theirs, whatever its kind, the twenty days drift up a little (about 0.3%, 0.8% among the first
// hundred). A call "up" that gains so little is the choice of companies, not the event; and today's size is no cut.
// `t`: the average gain of the calls in its own standard errors (beyond 2 is unlikely to be chance). A pattern of the
// whole market is measured by the index's plain return, which rises on most months anyway: kept out of the total.
// 14.12 (the owner: "כן, תתחיל"): `t` counts the cases of one day as ONE piece of evidence (the standard error is of the
// days' sums, not of the cases: a day the whole market's reports fell on is not forty proofs), both when a direction is
// learned and when it is scored. And with dozens of patterns and three ranges tested at once, a t of 2 comes up by chance:
// `bar` is the t a result must pass for all `tests` together to stay within one false find in twenty (Bonferroni), and
// `ok` marks the results beyond it. Only those are a finding.
// `d0:true`: the cut was known BEFORE the event's day (the run-up), so the day itself is tested too (not a report's: its
// side is that day).
// shortcut: one company's overlapping twenty-day windows are still counted apart, so the month's `t` stays a little
// generous; cluster by company and month if a month's result ever sits just over the bar
// the run-up of a case: the five days before against five usual days: 'up' / 'dn' beyond one, else 'flat'
const runOf=c=>{const z=c.ru/(c.sd*Math.sqrt(5)); return z>=1?'up':z<=-1?'dn':'flat'};
// the t a two-sided chance of p is beyond (Abramowitz-Stegun 26.2.23, good to 0.0005)
const zOf=p=>{const t=Math.sqrt(-2*Math.log(p/2)); return t-(2.515517+0.802853*t+0.010328*t*t)/(1+1.432788*t+0.189269*t*t+0.001308*t*t*t)};
const BT_H={d0:P=>P.ar[0], w:P=>P.ar.length>=6?P.ar.slice(1,6).reduce((a,b)=>a+b,0):null, m:P=>P.ar.length>=21?P.ar.slice(1,21).reduce((a,b)=>a+b,0):null};
const mst=(L,D)=>{const n=L.length, m=L.reduce((a,b)=>a+b,0)/n, S=new Map(); L.forEach((x,i)=>{const k=D?D[i]:i; S.set(k,(S.get(k)||0)+x-m)});
  let q=0; for(const s of S.values())q+=s*s; const se=S.size>1?Math.sqrt(q*S.size/(S.size-1))/n:0; return {n,m,t:se>0?m/se:0}};
export function patBacktest(cases,{minN=20,tMin=2,key=c=>c.p,d0=false}={}){
  const G={}; for(const c of cases||[])if(c&&c.p&&/^\d{4}-\d\d-\d\d$/.test(c.d||'')&&Array.isArray(c.ar)&&c.ar.length){const k=key(c); if(k)(G[k]=G[k]||[]).push(c)}
  const pats={}, all={d0:[[],[]],w:[[],[]],m:[[],[]]}; let tests=0;
  for(const [k,L] of Object.entries(G)){const p=L[0].p, cut=k!==p, wide=WIDE.has(p)||/^rate_/.test(p), years=[...new Set(L.map(c=>+c.d.slice(0,4)))].sort();
    for(const h of Object.keys(BT_H)){if(h==='d0'&&((cut&&!d0)||/^(il_)?earn_/.test(p)))continue; const gains=[], days=[]; let ups=0;
      for(const y of years){const T=L.filter(c=>c.d<(y-1)+'-12-01'&&BT_H[h](c)!=null); if(T.length<minN)continue;
        const s=mst(T.map(BT_H[h]),T.map(c=>c.d)); if(Math.abs(s.t)<tMin)continue; const sg=s.m>0?1:-1;
        for(const c of L)if(+c.d.slice(0,4)===y){const v=BT_H[h](c); if(v!=null){gains.push(sg*v); days.push(c.d); if(sg>0)ups++}}}
      if(gains.length<minN)continue; const s=mst(gains,days); if(!wide)tests++;
      (pats[k]=pats[k]||{he:PAT_HE[p]||HIST_HE[p]||p,n:L.length,...(wide?{wide:true}:{})})[h]={n:s.n,up:Math.round(ups/s.n*100),hit:Math.round(gains.filter(v=>v>0).length/s.n*100),avg:r2(s.m),t:r2(s.t)};
      if(!wide){all[h][0].push(...gains); all[h][1].push(...days)}}}
  const bar=tests?r2(zOf(0.05/tests)):null; for(const r of Object.values(pats))if(!r.wide)for(const h of Object.keys(BT_H))if(r[h]&&r[h].t>=bar)r[h].ok=true;   // beyond the bar the way CALLED: calls that lost are no finding
  const tot={}; for(const [h,[L,D]] of Object.entries(all))if(L.length){const s=mst(L,D); tot[h]={n:s.n,hit:Math.round(L.filter(v=>v>0).length/s.n*100),avg:r2(s.m),t:r2(s.t)}}
  return {minN,tMin,cases:Object.values(G).reduce((a,L)=>a+L.length,0),pats,tot,tests,bar};
}

// ---- 14.12 (the owner: "כן, תמשיך ל-4"): the SIZE of the event's day said in advance, tested the same way. For every year,
// from the cases that ended before it: the pattern's usual size (the median, in the share's own usual days) and the range
// eight of ten of its days fell in (signed); then on that year's cases: `x` how many usual days the day really was (the
// median; a usual day's own median is 0.67 of its spread, so 1 is "a day like any"), `big` of 100 beyond two usual days,
// `cover` of 100 inside the range said (80 is a range that keeps its word), `gain` how much closer the size said was than
// "a usual day", in percent, and `x5` the same `x` for the five days after. A quarterly report is one pattern here (its
// side is not known before). Found on the first run (21,458 cases): a report's day is 3.1 usual days, half of them beyond
// two, the range held 81 of 100, and by the days after it is a usual share again; every other kind of filing is a day
// like any (0.7 to 1.3)
const NORM_MED=0.674, qt=(L,q)=>{const S=L.slice().sort((a,b)=>a-b); return S[Math.min(S.length-1,Math.floor(q*S.length))]};
export function patSizeTest(cases,{minN=20}={}){
  const G={}; for(const c of cases||[])if(c&&c.p&&c.sd>0&&/^\d{4}-\d\d-\d\d$/.test(c.d||'')&&Array.isArray(c.ar)&&c.ar.length){const p=c.p.replace(/^((?:il_)?earn)_.*/,'$1'); (G[p]=G[p]||[]).push(c)}
  const out={}, c5=c=>c.ar.length>=6?Math.abs(c.ar.slice(1,6).reduce((a,b)=>a+b,0))/(c.sd*Math.sqrt(5)):null;
  for(const [p,L] of Object.entries(G)){const T=[];
    for(const y of [...new Set(L.map(c=>+c.d.slice(0,4)))].sort()){const z=L.filter(c=>c.d<(y-1)+'-12-01').map(c=>c.ar[0]/c.sd); if(z.length<minN)continue;
      const mz=qt(z.map(Math.abs),0.5), lo=qt(z,0.05), hi=qt(z,0.95);   // 16.12: the range of nine of ten (90 keeps its word), as the book's
      for(const c of L)if(+c.d.slice(0,4)===y){const v=c.ar[0]/c.sd, a=Math.abs(c.ar[0]); T.push({x:Math.abs(v),in:v>=lo&&v<=hi,e:Math.abs(a-mz*c.sd),e0:Math.abs(a-NORM_MED*c.sd),x5:c5(c)})}}
    if(T.length<minN)continue; const s=f=>T.reduce((t,r)=>t+f(r),0), F=T.map(r=>r.x5).filter(v=>v!=null);
    out[p]={n:T.length,x:r2(qt(T.map(r=>r.x),0.5)/NORM_MED),big:Math.round(T.filter(r=>r.x>2).length/T.length*100),cover:Math.round(T.filter(r=>r.in).length/T.length*100),gain:Math.round((1-s(r=>r.e)/s(r=>r.e0))*100),...(F.length>=minN?{x5:r2(qt(F,0.5)/NORM_MED)}:{})}}
  return out}

// ---- 16.12 (the owner: "צריך להבין מתי כל אירוע נגמר בגרף"): how long a pattern's move goes on, measured, up to a year of
// trading. The move of each case is signed by its own day (a rise on the day is +), and summed to day 1, 2, 3, 5, 10, 20, 40,
// 60, 120 and 250; each stretch between two of those (the move added in it) is tested over the pattern's cases, less what
// any event of the same group added in that stretch (today's largest companies drift up after any day; the index rises in
// most months). The event "ended" after the last stretch that still added beyond chance (the same Bonferroni bar as above,
// over all the stretches of all the patterns); `lng`: the last stretch measured still added, so it goes on beyond it;
// `rev`: what it added after the day was against the day's move (it gave back); `car`: the move by the end, signed by the
// day, in %. A single case cannot say this (a year of a share's usual days hides any drift); a pattern's hundreds can
// ---- 16.12: the stakes' links (evhist.js linkCases): when the holder moved hard ('own') and when the held one did ('held'):
// how many such days and pairs, and the other's move that day (`d0`), the five days after (`w`) and the twenty after (`m`),
// signed by the mover's day: `hit` of 100 the same way, `avg` in %, `t` with a day's cases as one piece of evidence
// `m`: own, held; Tel Aviv's il_own, il_held and il_ctl_ (a stake of 20% and more)
// 16.12 (stage 3 of the plan: a link is used only where it passed): `ok` on the days after (w, m) beyond the Bonferroni bar
// over every kind and both, on 20 pairs or more (one pair's luck is no link); the day itself (d0) comes with the mover's day,
// it is no forecast and never marked
export function linkTest(L,{minN=20,minPairs=20}={}){const out={};
  for(const m of new Set(L.map(c=>c.m))){const X=L.filter(c=>c.m===m); if(X.length<minN)continue; const D=X.map(c=>c.d), f=k=>{const s=mst(X.map(c=>c[k]),D); return {avg:r2(s.m),hit:Math.round(X.filter(c=>c[k]>0).length/X.length*100),t:r2(s.t)}};
    out[m]={n:X.length,pairs:new Set(X.map(c=>c.pr)).size,d0:f('a0'),w:f('w'),m:f('mo')}}
  const bar=r2(zOf(0.05/Math.max(1,2*Object.keys(out).length))); for(const o of Object.values(out)){o.bar=bar; for(const h of ['w','m'])if(o.pairs>=minPairs&&Math.abs(o[h].t)>=bar)o[h].ok=true}
  return out}
// ---- 16.12 (the owner: "תמשיך לשלב 4"): after a report, does the share keep going the way the analysts were surprised?
// The side is said in advance (a beat of 5% or more up, a miss down: the drift found for decades elsewhere), so no year is
// needed to learn it: each report kept with its consensus (evhist.js nqEstimates, keepEstimates) is a test. The move from the
// day after the reaction to day 5 (w) and 20 (m), less the same for every report kept (the largest companies drift up after
// any day), signed by the side; `hit` of 100 the way said, `t` with a day's reports as one piece of evidence, `ok` beyond
// the Bonferroni bar over the sides and horizons tested
// the groups and their pre-registered side; 16.12 also the facts an AI read from the report's press release (earnread.js).
// d0: how many of 100 went the side on the reaction day itself, said only: the market's day is known when a case is named
export const EST_G=[['beat',1,c=>c.q>=0.05],['miss',-1,c=>c.q<0]];
export function estTest(L,{minN=30,groups=EST_G}={}){
  const S=(c,k)=>c.ar.length>k?c.ar.slice(1,k+1).reduce((a,b)=>a+b,0):null, H={w:5,m:20}, base={}, out={}; let tests=0;
  for(const [h,k] of Object.entries(H)){const V=L.map(c=>S(c,k)).filter(v=>v!=null); base[h]=V.length?V.reduce((a,b)=>a+b,0)/V.length:0}
  for(const [g,sg,pick] of groups){const X=L.filter(pick); if(X.length<minN)continue; out[g]={n:X.length,d0:Math.round(X.filter(c=>sg*c.ar[0]>0).length/X.length*100)};
    for(const [h,k] of Object.entries(H)){const Y=X.filter(c=>S(c,k)!=null); if(Y.length<minN)continue; const v=Y.map(c=>sg*(S(c,k)-base[h])), s=mst(v,Y.map(c=>c.d)); tests++;
      out[g][h]={hit:Math.round(v.filter(x=>x>0).length/v.length*100),avg:r2(s.m),t:r2(s.t)}}}
  const bar=r2(zOf(0.05/Math.max(1,tests))); for(const o of Object.values(out))for(const h of ['w','m'])if(o[h]&&o[h].t>=bar)o[h].ok=true;
  return {n:L.length,since:L.map(c=>c.d).sort()[0]||null,bar,...out}}
// ---- 22.12 (the partner's command "אימון מודל החדשות לניבוי כיוון"): a TRAINED direction model, tested fairly.
// A row is one event about one share on one day: `d` the session that could first react, `x` what was known BEFORE that
// session (never the day's own move), `y[h]` the move against the index from the close before it to 1, 5 and 20 sessions on.
// Per horizon, walking forward in time: the later part of the record is cut into `blocks`; for each, a logistic regression
// is fit on the first three quarters of what ended before it (a gap of the horizon, so no label reaches forward), the
// confidence from which a direction may be shown is chosen on the last quarter (the lowest at which the calls there were
// right in `edge` of 100 and more, from `minShow` calls; none: nothing is shown), and only then is the block called. The
// block's rows are never seen by the fit or by the choice of the confidence.
// `all`: every test row called; `shown`: only the calls confident enough: `hit` of 100 right, `lo`-`hi` the 95% range (a
// day's rows are one piece of evidence), `cover` of 100 rows shown, `up` of 100 called up; `bar`: the better of a coin and
// of calling every row the same side; `pass`: 100 shown calls or more whose `lo` is above the bar. `curve`: how right
// against how many, by confidence; `cal`: what was said against what was (a calibrated 60 is right 60 of 100).
// `m`: the fit on everything, for the next events.
// 22.12, after the first real test: at its very highest confidence (62 of 100 and more, about a hundred calls) the fit was
// right in fewer than half. `m.top` is a ceiling chosen on the same last quarter as the floor. It was written after seeing
// that test, so the same period flatters it a little: the proof is the events from 22.12.2026 on. Tried the same day and
// taken out: counting a feature only up to three of its own spreads. The top stayed under half (48 of 100 on 155) and
// every level of confidence was a point lower, with more calls
// `g`, a row's group (today's large companies, the smaller ones, Tel Aviv; a report apart): a rise is a move ABOVE the
// middle move of the group's earlier events. Found on the first real run (42,255 events): without it the fit scored 55 of
// 100 by calling "up" for today's largest companies, which are the ones that rose (and "down" for those that stayed
// small). That is the choice of companies, known only today, not a forecast
// shortcut: plain Newton steps on the server's own thread (about a second per 40,000 rows); move to a worker if the rows
// pass a few hundred thousand
const clip=(v,a)=>Math.max(-a,Math.min(a,v)), TRAIN_V=6;
export {TRAIN_V};
// 23.12 (the three systems' plan, phase 3): what a share-session's readings say to the fit: its most important reading
// (opposite readings of the same weight: nothing), and the share's usual day and run-up before it. One place for the
// training rows (modelBook) and for the forward log (server/fwd.js), so the two can never drift apart
const NEWS_LV={crit:3,imp:2,watch:1,info:0};
export function newsFeat(L,P){const lv=o=>NEWS_LV[o.it.level]||0, top=Math.max(...L.map(lv)), T=L.filter(o=>lv(o)===top); if(!T.length||!T.every(o=>o.dir===T[0].dir))return null;
  const o=T[0], it=o.it, d=o.dir, x={d,['d_'+(it.level||'info')]:d,['d_'+(it.cert||'est')]:d,['d_t_'+(it.type||'other')]:d,['d_'+o.ss]:d,d_src:d*Math.log2(new Set(L.map(q=>q.it.pub||'')).size),vol:Math.log(P.sd)};
  if(it.kind==='pr')x.d_pr=d; if(P.ru!=null){x.ru=clip(P.ru/(P.sd*Math.sqrt(5)),3); x.d_ru=d*x.ru}
  return x}
// 23.12 (the owner's target: 80 of 100 right): the confidence's top level, counted apart from this day on. Written down
// before any of these rows was seen, so do not move the day or the level after reading a result
const FWD='2026-12-23', FWD_C=0.7;
// 23.12: two levels above those a direction is chosen from, for the report only (is anything said at 80, and how right);
// never used to choose what is shown, so the fit and the count from FWD stay as they were
const TOP=[0.75,0.8];
// the fit: Newton steps with the curvature at its bound (a quarter of X'X: exact where the chances are near a half, as
// here), so X'X is built once and each step is one pass over the rows
function logitFit(X,y,l2){const n=X.length, k=X[0].length, w=new Float64Array(k), A0=Array.from({length:k},()=>new Float64Array(k));
  for(let i=0;i<n;i++){const x=X[i]; for(let j=0;j<k;j++){const v=x[j]/4, a=A0[j]; for(let m=j;m<k;m++)a[m]+=v*x[m]}}
  for(let j=0;j<k;j++){for(let m=0;m<j;m++)A0[j][m]=A0[m][j]; A0[j][j]+=j?l2:1e-9}
  for(let s=0;s<25;s++){const A=A0.map((r,j)=>{const o=new Float64Array(k+1); o.set(r); o[k]=j?-l2*w[j]:0; return o});
    for(let i=0;i<n;i++){const x=X[i]; let z=0; for(let j=0;j<k;j++)z+=w[j]*x[j]; const e=y[i]-1/(1+Math.exp(-clip(z,30))); for(let j=0;j<k;j++)A[j][k]+=e*x[j]}
    for(let c=0;c<k;c++){let p=c; for(let r=c+1;r<k;r++)if(Math.abs(A[r][c])>Math.abs(A[p][c]))p=r; [A[c],A[p]]=[A[p],A[c]]; const d=A[c][c]; if(Math.abs(d)<1e-12)continue;
      for(let r=0;r<k;r++)if(r!==c){const q=A[r][c]/d; if(q)for(let m=c;m<=k;m++)A[r][m]-=q*A[c][m]}}
    let mv=0; for(let j=0;j<k;j++){const d=Math.abs(A[j][j])<1e-12?0:A[j][k]/A[j][j]; w[j]+=d; mv=Math.max(mv,Math.abs(d))} if(mv<1e-4)break}
  return w}
// rows here carry `v`: their features as numbers, in the order of `f`
const stdOf=(m,v)=>{const o=new Float64Array(v.length+1); o[0]=1; for(let j=0;j<v.length;j++)o[j+1]=(v[j]-m.mu[j])/m.sd[j]; return o};
const fitOf=(F,f,l2)=>{const k=f.length, mu=new Array(k).fill(0), sd=new Array(k).fill(0);
  for(const r of F)for(let j=0;j<k;j++){mu[j]+=r.v[j]; sd[j]+=r.v[j]*r.v[j]} for(let j=0;j<k;j++){mu[j]/=F.length; sd[j]=Math.sqrt(Math.max(sd[j]/F.length-mu[j]*mu[j],0))||1}
  const m={f,mu,sd}; m.w=Array.from(logitFit(F.map(r=>stdOf(m,r.v)),F.map(r=>r.t>0?1:0),l2)); return m};
const sayV=(m,v)=>{let z=m.w[0]; for(let j=0;j<v.length;j++)z+=m.w[j+1]*(v[j]-m.mu[j])/m.sd[j]; const p=1/(1+Math.exp(-clip(z,30))), conf=Math.max(p,1-p); return {p,up:p>=0.5,conf,show:m.c!=null&&conf>=m.c&&!(conf>=m.top)}};
// the chance of a rise the fit gives an event, and whether it may be shown: {p, up, conf, show}
export const dirSay=(m,x)=>!m||!m.w?null:sayV(m,m.f.map(k=>+(x||{})[k]||0));
const CONF=[0.52,0.54,0.56,0.58,0.6,0.62,0.65,0.7], dayBack=(d,n)=>new Date(Date.parse(d)-n*864e5).toISOString().slice(0,10);
export const rate=(L,D)=>{if(!L.length)return {n:0}; const s=mst(L,D), se=s.t>0?s.m/s.t:0; return {n:s.n,hit:Math.round(s.m*100),lo:Math.round(Math.max(0,s.m-1.96*se)*100),hi:Math.round(Math.min(1,s.m+1.96*se)*100)}};
export function dirTrain(rows,{H=[1,5,20],blocks=6,start=0.4,minFit=300,minF=20,minShow=30,edge=0.55,l2=5,fwd=FWD}={}){
  const R0=(rows||[]).filter(r=>r&&/^\d{4}-\d\d-\d\d$/.test(r.d||'')&&r.x&&r.y).sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:0), out={rows:R0.length,h:{}};
  const cnt={}; for(const r of R0)for(const k in r.x)if(r.x[k])cnt[k]=(cnt[k]||0)+1; const f=Object.keys(cnt).filter(k=>cnt[k]>=minF).sort(), t0=Date.now(), R=R0.map(r=>{const v=new Float64Array(f.length); for(let j=0;j<f.length;j++)v[j]=+r.x[f[j]]||0; return {d:r.d,y:r.y,g:r.g||'',v}});
  for(const h of H){const L=R.filter(r=>r.y[h]!=null&&r.y[h]!==0), gap=Math.ceil(h*1.5)+1; if(L.length<minFit)continue;
    // the fit on what ended `gap` days before `day`, and the confidence chosen on its last quarter
    const learn=(T)=>{if(T.length<minFit)return null; const cutK=T[Math.floor(T.length*0.75)].d, cutF=dayBack(cutK,gap), F=T.filter(r=>r.d<cutF), K=T.filter(r=>r.d>=cutK); if(F.length<minFit*0.6||!K.length)return null;
      const m=fitOf(F,f,l2), P=K.map(r=>sayV(m,r.v)); m.c=null;
      for(const c of CONF){const I=K.map((r,i)=>i).filter(i=>P[i].conf>=c); if(I.length<minShow)break; const s=rate(I.map(i=>(K[i].t>0)===P[i].up?1:0),I.map(i=>K[i].d)); if(s.hit>=edge*100&&s.lo>50){m.c=c; break}}
      // and a ceiling: the lowest confidence above it from which the calls there were right in fewer than half
      if(m.c!=null)for(const c of CONF){if(c<=m.c)continue; const I=K.map((r,i)=>i).filter(i=>P[i].conf>=c); if(I.length<minShow)break; if(I.filter(i=>(K[i].t>0)===P[i].up).length*2<I.length){m.top=c; break}}
      return m};
    const adj=(Tr,X)=>{const B={}, G={}; for(const r of Tr)(B[r.g]=B[r.g]||[]).push(r.y[h]); for(const k in B)G[k]=med(B[k]); for(const r of X)r.t=r.y[h]-(G[r.g]||0)};
    const i0=Math.floor(L.length*start), T=[]; let from=null;
    for(let b=0;b<blocks;b++){const a=L[i0+Math.floor((L.length-i0)*b/blocks)].d, z=b+1<blocks?L[i0+Math.floor((L.length-i0)*(b+1)/blocks)].d:'9'; if(z<=a)continue;
      const cutT=dayBack(a,gap), Tr=L.filter(r=>r.d<cutT), Bk=L.filter(r=>r.d>=a&&r.d<z); adj(Tr,Tr.concat(Bk)); const m=learn(Tr); if(!m)continue; if(!from)from=a;
      for(const r of Bk){const s=sayV(m,r.v); T.push({d:r.d,ok:(r.t>0)===s.up?1:0,up:s.up,conf:s.conf,show:s.show,rose:r.t>0,cut:!s.show&&m.c!=null&&s.conf>=m.c})}}
    if(!T.length)continue; const S=T.filter(t=>t.show), upAll=Math.round(T.filter(t=>t.rose).length/T.length*100), bar=Math.max(50,upAll,100-upAll), st=X=>rate(X.map(t=>t.ok),X.map(t=>t.d));
    const shown={...st(S),of:T.length,cover:Math.round(S.length/T.length*100),...(S.length?{up:Math.round(S.filter(t=>t.up).length/S.length*100)}:{}),...(C=>C.length?{cut:C.length,cutHit:st(C).hit}:{})(T.filter(t=>t.cut))};
    out.h[h]={n:L.length,from,to:T[T.length-1].d,all:st(T),shown,bar,pass:shown.n>=100&&shown.lo>bar,
      fwd:{from:fwd,c:FWD_C*100,top:st(T.filter(t=>t.d>=fwd&&t.conf>=FWD_C)),shown:st(S.filter(t=>t.d>=fwd))},
      curve:CONF.concat(TOP).map(c=>{const X=T.filter(t=>t.conf>=c); return {c:Math.round(c*100),...st(X)}}).filter(o=>o.n>=minShow||o.c>=75),
      cal:[[0.5,0.55],[0.55,0.6],[0.6,0.65],[0.65,1.01]].map(([a,z])=>{const X=T.filter(t=>t.conf>=a&&t.conf<z); return {said:X.length?Math.round(X.reduce((s,t)=>s+t.conf,0)/X.length*100):null,was:st(X).hit,n:X.length}}).filter(o=>o.n>=minShow),
      m:(adj(L,L),learn(L))}}
  out.ms=Date.now()-t0; return out}
// the top of each set's confidence in one short piece, for the night job's log line: {set:{horizon:{70:[hit,n],75:…,80:…,fwd:[hit,n]}}}
export const trainTop=T=>Object.fromEntries(Object.entries(T||{}).filter(([,t])=>t&&t.h).map(([k,t])=>[k,Object.fromEntries(Object.entries(t.h).map(([h,o])=>[h,{...Object.fromEntries((o.curve||[]).filter(c=>c.c>=70).map(c=>[c.c,[c.hit??null,c.n]])),...(o.fwd?{fwd:[o.fwd.top.hit??null,o.fwd.top.n]}:{})}]))]));
// the session an event's minute falls in: before the open, inside the session, after the close
export const sessOf=(iso,il=false)=>{const t=new Date(iso); if(!iso||isNaN(t))return null; const p=il?ilParts(t):nyParts(t), m=p.h*60+p.min, close=il?(p.wd===5?14*60:17*60+30):(NYSE_EARLY.has(p.iso)?780:960); return m<(il?600:570)?'pre':m<close?'in':'post'};
export const END_K=[0,1,2,3,5,10,20,...FAR];
const carK=(c,k)=>{if(k<=20)return c.ar.length>k?c.ar.slice(0,k+1).reduce((a,b)=>a+b,0):null; const v=c.lc?c.lc[FAR.indexOf(k)]:null; return v==null?null:v};
export function patEndTest(cases,{minN=30}={}){
  const G={}; for(const c of cases||[])if(c&&c.p&&/^\d{4}-\d\d-\d\d$/.test(c.d||'')&&Array.isArray(c.ar)&&c.ar.length&&c.ar[0])(G[c.p]=G[c.p]||[]).push(c);
  const grp=p=>/^rate_/.test(p)?'fed':/^il_/.test(p)?'il':'us', base={};
  for(const [p,L] of Object.entries(G))for(const c of L)for(let j=1;j<END_K.length;j++){const a=carK(c,END_K[j-1]), b=carK(c,END_K[j]); if(a==null||b==null)break; const B=base[grp(p)+j]=base[grp(p)+j]||[0,0]; B[0]+=b-a; B[1]++}
  const S={}; let tests=0;
  for(const [p,L] of Object.entries(G)){if(L.length<minN)continue; const R=[];
    for(let j=1;j<END_K.length;j++){const B=base[grp(p)+j], g=[], D=[], car=[];
      for(const c of L){const a=carK(c,END_K[j-1]), b=carK(c,END_K[j]); if(a==null||b==null)continue; const s=c.ar[0]>0?1:-1; g.push(s*(b-a-B[0]/B[1])); D.push(c.d); car.push(s*b)}
      if(g.length<minN)break; const st=mst(g,D); tests++; R.push({k:END_K[j],n:st.n,add:r2(st.m),t:r2(st.t),car:r2(car.reduce((x,y)=>x+y,0)/car.length)})}
    if(R.length)S[p]={n:L.length,R}}
  const bar=tests?r2(zOf(0.05/tests)):null, pats={};
  for(const [p,{n,R}] of Object.entries(S)){const i=R.map(r=>Math.abs(r.t)>=bar).lastIndexOf(true), e=i<0?null:R[i], add=R.slice(0,i+1).filter(r=>Math.abs(r.t)>=bar).reduce((t,r)=>t+r.add,0);
    pats[p]={n,d:e?e.k:0,lng:i>=0&&i===R.length-1,...(add<0?{rev:true}:{}),car:e?e.car:r2(L0(G[p])),upto:R[R.length-1].k,R}}
  return {tests,bar,pats}}
const L0=L=>L.reduce((t,c)=>t+Math.abs(c.ar[0]),0)/L.length;

// ---- one event against one asset, for the page: the attachment and the duration, each said with what it rests on ----
const lvOf=z=>z>=2?'strong':z>=1.2?'mid':'weak';
export function attachOf(book,sym,{who=[],how='direct',rel='direct',s=1}={}){
  const T=(book&&book.att)||{};
  for(const w of who){const a=T[sym+'|w:'+whoKey(w.n)]; if(a)return {lv:lvOf(a.z),by:'who',n:a.n,x:a.z,why:`נלמד מ-${a.n} אירועים קודמים של ${w.n}: ביום האירוע הנכס זז פי ${a.z} מיום רגיל שלו`}}
  const a=T[sym+'|h:'+(rel==='direct'?'direct':how||'sector')];
  if(a)return {lv:lvOf(a.z),by:'data',n:a.n,x:a.z,why:`נלמד מ-${a.n} אירועים קודמים עם אותו סוג קשר: ביום האירוע הנכס זז פי ${a.z} מיום רגיל שלו`};
  return {lv:rel==='direct'?'strong':s>=2?'mid':'weak',by:'rule',why:'לפי סוג הקשר; עוד אין מספיק אירועים קודמים למדידה'};
}
const daysHe=n=>n===1?'יום מסחר אחד':`${n} ימי מסחר`;
export const endHe=e=>!e?'':e.lng?`בתבנית הזו המניה עדיין זזה מעבר לרגיל גם אחרי ${daysHe(e.d)} (${e.n} אירועים קודמים)`
  :e.d===0?`בתבנית הזו ההשפעה נגמרת בדרך כלל ביום האירוע עצמו (${e.n} אירועים קודמים)`:`בתבנית הזו ההשפעה נגמרת בדרך כלל אחרי כ-${daysHe(e.d)} (${e.n} אירועים קודמים)`;
export function durOf(book,pat,C,B,day){
  const P=arPath(C,B,day,{post:250}), d=durationOf(P), ps=patStatOf(book,pat);
  const he=d.state==='done'?`דעכה אחרי ${daysHe(d.days)}`:d.state==='drift'?`התגובה החריפה דעכה אחרי ${daysHe(d.react)}, אבל המניה ממשיכה לזוז באותו כיוון (${daysHe(d.days)} עד כה)`
    :d.state==='on'?(d.days>=251?'נמשכת יותר משנת מסחר':`עדיין פעילה (${daysHe(d.days)} עד כה)`):d.state==='quiet'?'לא נראתה תגובה חריגה':'עוד לא נמדד';
  const typ=ps&&ps.end?endHe(ps.end):ps&&ps.hl!=null?`בתבנית הזו התגובה נחלשת בחצי אחרי ${ps.hl<1?'פחות מיום מסחר':'כ-'+daysHe(Math.round(ps.hl))} (${ps.n} אירועים קודמים)`:'';
  return {state:d.state,days:d.days==null?null:d.days,he,typ,...(P&&P.sd?{z0:P.ar.length?r2(Math.abs(P.ar[0])/P.sd):null,day0:P.day0}:{})};
}
