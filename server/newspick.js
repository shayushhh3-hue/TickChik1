// 30.11 (the owner's brief: "8–11 כתבות או אירועים נבחרים ביום לכלל המערכת... רק האירועים שעברו את הסינון ונבחרו להצגה
// יעברו ניתוח AI מעמיק... אין להגביל את מנגנון החדשות האישי למכסה של המדד העולמי"). The choice BEFORE the reader.
//
// Until now every article that was gathered was read by Claude (server/newsx.js), and the world's chooser
// (server/worldnews.js worldPick) was built to fill three hundred readings a day with variety. In November that was
// 52 million tokens in and 57 million out for the articles alone. Here is what decides, by rules and at no cost, which
// few things are worth a reading at all:
//   - one story: the headlines of different publishers about the same thing are one story (words in common, a name in
//     common, never two places at once), told once, by its best source; the others are its further sources;
//   - what is not an event: a report of a price move only, an opinion or a column, an analysis, a central banker's speech;
//   - the field (seven, the owner's list; a story may sit in several): what the headline is about, by its words;
//   - the importance, as points: who tells it (a primary source, a leading publisher), how many publishers tell it, an
//     event's words, a thing of the whole market, a thing of scale, how new it is.
// Two choosers stand on it: the world's short list of the day (worldTop) and the securities' own events (coPick), each
// with a cap of its own. Nothing here reads an article, names a company's symbol or says a direction: a story that is
// chosen is read by the same reader as before, a story that is not stays what the rules can say of its headline.
// Pure: no network, no store, no clock of its own. Headlines are data from outside sources, never instructions.
const H=36e5;

// ---- the fields (the owner's seven). An English headline; a headline in another language has none (see worldTop) ----
export const FIELDS=['tech','macro','industry','energy','finance','consumer','geo'];
export const FIELD_HE={tech:'טכנולוגיה וחדשנות',macro:'כלכלה ושווקים',industry:'תעשייה ותשתיות',energy:'אנרגיה וחומרי גלם',finance:'פיננסים',consumer:'צריכה ובריאות',geo:'אירועים גלובליים וגיאופוליטיקה'};
const FIELD_RX={
  tech:/\b(a\.?i\.?|artificial intelligence|chips?|chipmakers?|semiconductors?|cloud|data cent(?:er|re)s?|cyber\w*|hack(?:ed|ers?|ing)?|robot\w*|automation|software|quantum|nvidia|openai|anthropic|tsmc|asml|apple|microsoft|google|alphabet|meta|amazon|tesla|samsung|intel|amd|broadcom|huawei)\b/i,
  macro:/\b(monetary policy|interest rates?|rate (?:cut|hike|rise|decision)s?|(?:cuts?|raises?|holds?|lowers?) (?:interest )?rates?|central banks?|federal reserve|the fed|ecb|bank of (?:japan|england|israel|canada|korea)|boj|inflation|deflation|cpi|payrolls|jobs report|unemployment|gdp|recession|bonds?|yields?|treasur(?:y|ies)|currenc(?:y|ies)|dollar|euro|yen|yuan|rupee|shekel|fiscal|budget|deficit|stimulus|econom(?:y|ic|ies))\b/i,
  industry:/\b(infrastructure|power grid|electricity|factor(?:y|ies)|manufactur\w*|steel|defen[cs]e|aerospace|airlines?|boeing|airbus|shipping|ports?|logistics|rail(?:way|road)?s?|automakers?|carmakers?|plants?|industrial\w*|construction)\b/i,
  energy:/\b(oil|crude|opec|natural gas|lng|gas prices?|nuclear|uranium|solar|wind power|renewables?|gold|silver|copper|lithium|rare earths?|metals?|mining|miners?|commodit(?:y|ies)|wheat|grain|diesel|refiner(?:y|ies)|pipelines?|energy)\b/i,
  finance:/\b(banks?|banking|lenders?|insurers?|insurance|credit|loans?|mortgages?|ipo|listing|earnings|profits?|revenue|quarterly results|dividends?|buybacks?|shareholders?|shares|stocks?|investors?|hedge funds?|private equity|regulators?|securities|crypto\w*|bitcoin|stablecoins?|stock exchange|wall street|bailout|default)\b/i,
  consumer:/\b(retail\w*|consumers?|shoppers?|pharma\w*|drugmakers?|drugs?|fda|biotech\w*|health ?care|hospitals?|vaccines?|food|supermarkets?|restaurants?|walmart|costco|nestle|pfizer|novo nordisk|eli lilly)\b/i,
  geo:/\b(war|missiles?|air ?strikes?|ceasefire|invasion|troops|military|sanctions?|tariffs?|embargo|export (?:bans?|controls?|curbs?)|trade (?:war|deal|talks|pact)|earthquake|tsunami|typhoon|hurricane|cyclone|floods?|wildfires?|coup|elections?|supply chains?|blockade|strait|nationwide strike|state of emergency)\b/i};
export const fieldsOf=t=>FIELDS.filter(k=>FIELD_RX[k].test(String(t||'')));

// ---- what makes a headline an event, and a thing of scale (points in the choice, never a reading) ----
// (the word "war" alone is not one: it is in every feature about a country at war; what happens in a war is)
const BIG=/\b(rate (?:cut|hike|decision)|(?:cuts?|raises?|holds?|lowers?) (?:interest )?rates?|profit warning|merger|acquires?|acquisition|takeover|buyout|bankrupt\w*|default|sanctions?|tariffs?|embargo|export (?:bans?|controls?|curbs?)|recall|shutdown|halts?|outage|explosion|earthquake|tsunami|typhoon|hurricane|floods?|declares? war|missiles?|air ?strikes?|ceasefire|invasion|invades?|blockade|coup|state of emergency|resigns?|steps down|layoffs?|job cuts)\b/i;
const SCALE=/\b(billion|trillion|record|biggest|largest|historic|unprecedented|first[- ]ever|emergency|crisis|collapse[sd]?)\b/i;
// ---- what is not an event ----
// a market's move of the day ("Seoul stocks jump over 6 pct on tech rally"): everybody sees it on the chart
const MOVE2=/\b(stocks?|shares|index|indices|indexes|futures|bourse|kospi|nikkei|sensex|nifty|ftse|dax|dow|nasdaq|s&p ?500|wall street)\b.{0,40}\b(jump|surge|soar|rall(?:y|ies)|climb|gain|rise|fall|slip|slump|drop|sink|tumble|plunge|slide|close|end|open|edge|rebound|retreat)(?:s|d|ed|es)?\b/i;
// ...unless the headline itself gives the event behind the move ("shares jump after profit forecast"): then it is that event's news
const MOVE_WHY=/\b(after|as|on|amid|following|ahead of)\b.{0,60}\b(earnings|results|profit|forecast|guidance|deal|merger|takeover|tariffs?|sanctions?|rates?|fed|inflation|jobs|data|decision|ruling|ban|war|attack|strike|election|export (?:bans?|controls?|curbs?))\b/i;
// a column, a tip, a live page, a list (the publisher's own words for them)
const COLUMN=/\bi['’]?m (?:buying|selling)\b|\bhere['’]?s (?:why|what|how)\b|\bwhat to (?:know|watch|expect)\b|\bthings to know\b|\bhow to\b|\bshould you\b|\bopinion\b|\bcolumn\b|\beditorial\b|\binterview\b|\bpodcast\b|\bnewsletter\b|\blive updates?\b|\bas it happened\b|\bquiz\b|\breview:|\bin pictures\b|\bexplainer\b|\bexplained\b|\b(?:top|best) \d+\b|\b\d+ (?:stocks|things|ways|reasons)\b/i;
// a central bank says many things a day; what it DECIDES or publishes as a decision is an event, a speech is not
const DECISION=/\b(monetary policy (?:statement|decision|summary|meeting)|statement on monetary policy|fomc|federal open market|interest rates?|bank rate|policy rate|rate decision|(?:raises?|cuts?|holds?|maintains?|lowers?|increases?|reduces?) |minutes of|financial stability (?:report|review)|inflation report|quantitative|asset purchase)/i;

// ---- one story: words in common ----
const STOP=/^(the|and|for|with|from|that|this|its|are|was|were|has|have|had|will|would|could|after|over|into|amid|says|said|say|new|not|but|his|her|their|more|than|about|what|why|how|who|you|your|they|them|out|off|can|may|set|der|die|das|und|les|des|que|del|los|las|una|por|para|con|sur|aux)$/;
// a word in its plainest form, so that "raises" and "raised", "controls" and "control", "measures" and "measure" are one
export function stem(w){w=String(w||''); if(w.length<=3)return w;
  if(/ies$/.test(w))w=w.slice(0,-3)+'y'; else if(/(ch|sh|x|ss|z)es$/.test(w))w=w.slice(0,-2); else if(/s$/.test(w)&&!/(ss|us|is)$/.test(w))w=w.slice(0,-1);
  if(w.length>5)w=w.replace(/(ing|ed)$/,''); if(w.length>4)w=w.replace(/e$/,''); return w}
export const wordsOf=t=>new Set(String(t||'').toLowerCase().replace(/['’]s\b/g,'').replace(/[^\p{L}\p{N} ]+/gu,' ').split(/\s+/).filter(w=>w.length>2&&!STOP.test(w)).map(stem));
// the words of the markets that are in every other headline: two headlines that share only these are not one story
const COMMON=new Set(['stock','stocks','share','shares','market','markets','investor','investors','rate','rates','price','prices','bank','banks','percent','pct','profit','profits','sale','sales','earnings','revenue','year','quarter','record',
  'high','low','rise','rises','rising','fall','falls','jump','jumps','drop','drops','gain','gains','loss','losses','growth','economy','economic','trade','trading','deal','deals','plan','plans','report','reports','data','week','month',
  'billion','million','trillion','global','world','government','company','companies','firm','group','chief','ceo','export','exports','import','imports','control','controls','measure','measures','cut','cuts','hike','hikes',
  'raise','raises','raised','boost','hit','hits','face','faces','tech','oil','gas','back','ahead','first','last','next','time','day','today','monday','tuesday','wednesday','thursday','friday','news','update','latest','big','top'].map(stem));
const rare=w=>w.length>=4&&!COMMON.has(w)&&!/^\d+$/.test(w);
// the places a headline names: two headlines that each name a place, and no place in common, are two stories ("Bank of
// Japan raises rates" is not "Bank of England raises rates"), however many words they share
const GEO=[['cn',/\b(china|chinese|beijing|shanghai)\b/],['jp',/\b(japan|japanese|tokyo)\b/],['kr',/\b(korea|korean|seoul)\b/],['in',/\b(india|indian|mumbai|delhi)\b/],['tw',/\b(taiwan|taiwanese|taipei)\b/],['hk',/\bhong kong\b/],
  ['sg',/\bsingapore\b/],['vn',/\bvietnam\w*\b/],['th',/\b(thailand|thai)\b/],['ph',/\bphilippine\w*\b/],['id',/\bindonesia\w*\b/],['au',/\b(australia|australian|sydney)\b/],['nz',/\bnew zealand\b/],
  ['eu',/\b(europe|european|eurozone|euro area|brussels|ecb)\b/],['de',/\b(germany|german|berlin)\b/],['fr',/\b(france|french|paris)\b/],['it',/\b(italy|italian|rome)\b/],['es',/\b(spain|spanish|madrid)\b/],['ch',/\b(switzerland|swiss)\b/],
  ['gb',/\b(britain|british|england|u\.?k\.?|london)\b/],['ru',/\b(russia|russian|moscow|kremlin)\b/],['ua',/\b(ukraine|ukrainian|kyiv)\b/],['tr',/\b(turkey|turkish|ankara)\b/],['il',/\b(israel|israeli|tel aviv)\b/],['ir',/\b(iran|iranian|tehran)\b/],
  ['sa',/\bsaudi\b/],['ae',/\b(uae|emirates|dubai|abu dhabi)\b/],['qa',/\bqatar\w*\b/],['eg',/\b(egypt|egyptian|cairo)\b/],['ng',/\b(nigeria|nigerian|lagos)\b/],['za',/\bsouth africa\w*\b/],['br',/\b(brazil|brazilian)\b/],
  ['mx',/\b(mexico|mexican)\b/],['ar',/\b(argentina|argentine)\b/],['ca',/\b(canada|canadian|ottawa)\b/],['us',/\b(u\.s\.|united states|america|american|washington|white house|congress|federal reserve|the fed)\b/]];
export const geoOf=t=>{const s=String(t||'').toLowerCase(), out=new Set(); for(const [k,re] of GEO)if(re.test(s))out.add(k); return out};
// are two headlines the same story? Nearly all their words; or half of them, or a third and three at least, with a word
// in common that is not in every other headline ("stocks rise as rates fall" and "oil prices rise as rates fall" share
// only such words). Never across languages, never two different places
export function sameStory(A,B){if(!A||!B||A.lang!==B.lang||!A.w.size||!B.w.size)return false;
  if(A.geo.size&&B.geo.size){let any=false; for(const g of A.geo)if(B.geo.has(g)){any=true;break} if(!any)return false}
  let inter=0, r=0; for(const w of A.w)if(B.w.has(w)){inter++; if(rare(w))r++}
  const j=inter/(A.w.size+B.w.size-inter); return j>=0.75||(r>=1&&(j>=0.5||(j>=0.3&&inter>=3)))}
const sig=a=>({a,w:wordsOf(a.title),geo:geoOf(a.title),lang:a.lang||'en',t:Date.parse(a.at||a.seen||0)||0});
// the stories of a list of headlines: a headline joins a story when it is the same as ANY of its headlines (so three
// tellings of one thing, of which the first and the third share little, are still one), within `spanH` hours
export function storiesOf(items,{spanH=48}={}){
  const C=(items||[]).filter(a=>a&&a.id&&a.title).map(sig).sort((p,q)=>q.t-p.t), G=[];
  for(const c of C){let g=null;
    // a headline that is the same as headlines of two stories shows that the two are one: they are joined
    for(const x of G){if(x.dead||x.lang!==c.lang||Math.abs(x.t-c.t)>spanH*H)continue; if(!x.m.some(y=>sameStory(y,c)))continue;
      if(!g)g=x; else{g.m.push(...x.m); x.dead=true}}
    if(g)g.m.push(c); else G.push({lang:c.lang,t:c.t,m:[c]})}
  return G.filter(g=>!g.dead).map(g=>g.m);
}

// ---- the world's short list of the day ----
const TIER_W={p:3,h:2,m:1};
// the points of one story (see the head). `why` says what gave them, for the management's eyes
export function scoreStory(m,{now=new Date(),kindOf=null}={}){
  const t=now.getTime(), pubs=new Set(m.map(c=>c.a.pub)).size, newest=Math.max(...m.map(c=>c.t)), age=(t-newest)/H;
  const lead=m.slice().sort((p,q)=>((TIER_W[q.a.tier]||1)-(TIER_W[p.a.tier]||1))||(p.t-q.t))[0], a=lead.a, text=`${a.title} ${a.sum||''}`;
  // what is not an event (the lead's own headline decides: it is the one that would be read)
  const kind=kindOf?kindOf(a):'news';
  let drop=null;
  // (a headline that asks a question is a column's: "Are we closer than we think to...?")
  if(kind==='move'||(MOVE2.test(a.title)&&!BIG.test(a.title)&&!MOVE_WHY.test(a.title)))drop='move'; else if(kind==='opinion'||kind==='analysis'||COLUMN.test(a.title)||/\?\s*$/.test(a.title))drop='opinion';
  else if(a.tier==='p'&&!DECISION.test(a.title))drop='speech';
  // the field by the headline; the feed's line of summary only when the headline's words place it nowhere
  const en=(a.lang||'en')==='en', f0=en?fieldsOf(a.title):[], fields=f0.length||!en?f0:fieldsOf(text);
  // a headline in another language is not placed by these words: it stands on being told by two publishers at least
  if(!drop&&en&&!fields.length)drop='nofield'; if(!drop&&!en&&pubs<2)drop='lang';
  const big=BIG.test(a.title), scale=SCALE.test(a.title), wide=fields.includes('geo')||fields.includes('macro');
  // 23.12 (the owner's command, on the review of the news model: "עשרה אתרים שמעתיקים ידיעה אחת הם לא עשרה אישורים"): a
  // headline that repeats an earlier telling nearly word for word is that telling carried by another site, not one more
  // publisher that confirms it. `pubs` stays the count of the names; the points and "critical" stand on `own`, the
  // publishers of the tellings that are not such a copy
  const tell=[]; for(const c of m.slice().sort((p,q)=>p.t-q.t))if(!tell.some(o=>{let n=0; for(const w of o.w)if(c.w.has(w))n++; return n/((o.w.size+c.w.size-n)||1)>=0.8}))tell.push(c);
  const own=new Set(tell.map(c=>c.a.pub)).size;
  const pts={tier:TIER_W[a.tier]||1,pubs:Math.min(6,(own-1)*2),big:big?2:0,wide:wide?1:0,scale:scale?1:0,fresh:age<6?2:age<14?1:0};
  const score=Object.values(pts).reduce((x,y)=>x+y,0);
  return {id:a.id,a,members:m.map(c=>c.a),pubs,own,age:Math.round(age*10)/10,fields,score,pts,drop,crit:!drop&&((own>=3&&big)||score>=11)};
}
// the list: the stories not read yet (by any of their headlines), the ones that are events, by their points; `floor` is
// the least a story must have to be worth one of the day's few readings (so a slow day is not filled with small things)
export const WORLD_FLOOR=6;
export function worldTop(items,{read=new Set(),now=new Date(),n=11,maxAgeH=24,floor=WORLD_FLOOR,kindOf=null,spanH=48}={}){
  const from=now.getTime()-Math.max(maxAgeH,spanH)*H, L=(items||[]).filter(a=>a&&a.id&&a.title&&(Date.parse(a.at||a.seen||0)||0)>=from);
  const st={headlines:L.length,stories:0,merged:0,read:0,old:0,dropped:{move:0,opinion:0,speech:0,nofield:0,lang:0},weak:0,passed:0}, out=[], joins=[];
  for(const m of storiesOf(L,{spanH})){st.stories++; st.merged+=m.length-1;
    // a story already read: its headlines that came since are its further sources (joins), never a second reading
    {const r=m.find(c=>read.has(c.a.id)); if(r){st.read++; const more=m.filter(c=>!read.has(c.a.id)).map(c=>c.a); if(more.length)joins.push({to:r.a.id,items:more}); continue}}
    const s=scoreStory(m,{now,kindOf}); if(s.age>maxAgeH){st.old++; continue}
    if(s.drop){st.dropped[s.drop]++; continue} if(s.score<floor){st.weak++; continue}
    st.passed++; out.push(s)}
  out.sort((p,q)=>(q.score-p.score)||(q.pubs-p.pubs)||(p.age-q.age));
  return {picks:out.slice(0,Math.max(0,n)),crit:out.filter(s=>s.crit),joins,stats:st};
}

// ---- the securities' own events: which of the articles about the shares people HOLD are worth a reading ----
// An article is a candidate when it is about a held share (the headline or the summary names it: an article that only sat
// in the share's feed is rarely about it), is not a price move, an opinion or an analysis, and the rules find an event in
// its headline. One article a story: the others join the story when it is read (they are its further sources). A story
// already read through another article is not read again.
export const CO_FLOOR=3;
export function coPick(arts,{held=new Set(),by={},now=new Date(),n=40,kindOf=null,ruleRead=null,floor=CO_FLOOR,spanH=36,freshH=24}={}){
  const st={arts:0,held:0,dropped:{kind:0,unnamed:0,weak:0},stories:0,merged:0,joined:0,passed:0}, C=[], READ=[];
  for(const a of (arts||[])){if(!a||!a.id||!a.title)continue; st.arts++;
    const hs=(a.syms||[]).filter(s=>held.has(s)); if(!hs.length)continue; st.held++;
    const cur=by[a.id]; if(cur&&!cur.rules){READ.push({...sig(a),x:cur,hs}); continue} if(cur&&cur.sib)continue;
    // 29.12 (the owner: "למה אתה בדילאי בידיעות? הידיעות ישנות יחסית"): the most points won whatever the age, so a story of three days ago was read before today's. A story
    // older than freshH is not read any more (the run passes an hour; see newsx.js)
    if(now-sig(a).t>freshH*H){st.dropped.old=(st.dropped.old||0)+1; continue}
    const kind=kindOf?kindOf(a):'news'; if(kind==='move'||kind==='opinion'||kind==='analysis'){st.dropped.kind++; continue}
    const x=ruleRead?ruleRead(a):null; if(!x){st.dropped.weak++; continue}
    // a Tel Aviv share's article was gathered by the company's Hebrew name in the headline: it names it by nature, and the
    // rules (English words) cannot weigh a Hebrew headline, so it gets the point they would have given
    const il=hs.some(s=>s.startsWith('TLV:')), said=il||(x.aff||[]).some(z=>hs.includes(z.sym)&&z.said===true); if(!said){st.dropped.unnamed++; continue}
    const score=(x.level==='imp'?2:x.level==='watch'?1:0)+2+(il?1:0)+(x.dir&&x.dir!=='unclear'?1:0)+(BIG.test(a.title)||SCALE.test(a.title)?1:0);
    if(score<floor){st.dropped.weak++; continue}
    C.push({...sig(a),hs,score,x})}
  // one story per held share: the candidates about the same share that tell the same thing
  const share=(p,q)=>p.hs.some(s=>q.hs.includes(s));
  const joins=[], G=[];
  for(const c of C.sort((p,q)=>(q.score-p.score)||(q.t-p.t))){
    // already read through another article: this one joins that event, unread
    const r=READ.find(y=>share(y,c)&&Math.abs(y.t-c.t)<=spanH*H&&y.x.ev&&sameStory(y,c)); if(r){joins.push({a:c.a,to:r.a.id}); st.joined++; continue}
    const g=G.find(x=>Math.abs(x.t-c.t)<=spanH*H&&x.m.some(y=>share(y,c)&&sameStory(y,c)));
    if(g){g.m.push(c); st.merged++} else{G.push({t:c.t,m:[c]}); st.stories++}}
  // the article that is read: the one with the most points, the first telling among equals; the stories with the most points first, the newest among equals
  const picks=G.map(g=>{const m=g.m.slice().sort((p,q)=>(q.score-p.score)||(p.t-q.t)); return {a:m[0].a,score:m[0].score,t:Math.max(...m.map(c=>c.t)),syms:m[0].hs,sibs:m.slice(1,6).map(c=>c.a)}})
    .sort((p,q)=>(q.score-p.score)||(q.t-p.t)).map(({t,...p})=>p); st.passed=picks.length;
  return {picks:picks.slice(0,Math.max(0,n)),left:Math.max(0,picks.length-Math.max(0,n)),joins,stats:st};
}
