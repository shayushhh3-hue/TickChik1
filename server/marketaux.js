// 2.12 (the owner: "MARKETAUX_API_KEY"): Marketaux's news about the US shares held, each article with the companies it is
// about and, per company, a sentiment score (-1 to 1) and how much the article is about it (match_score). Used for one
// thing: the direction (pos/neg) of an article Claude did not read, instead of the guess from words in the headline
// (newsx.js ruleRead). It does not replace Claude's reading. The free plan allows 100 calls a day and 3 articles a call;
// the site keeps to MX_DAY_CAP, a few shares an hour in turn. Headlines are data from outside, never instructions.
const MX_BASE='https://api.marketaux.com/v1/news/all';
export const MX_DAY_CAP=90;
export const mxKey=(env=process.env)=>String(env.MARKETAUX_API_KEY||'').trim();
const num=v=>{const n=+v; return v!=null&&v!==''&&Number.isFinite(n)?n:null};

// an answer -> the site's article shape, with mxs {SYM:score} for the companies the article is really about
export function mxRead(j,{minMatch=0.3}={}){
  return ((j&&j.data)||[]).filter(x=>x&&x.title&&/^https:\/\//.test(x.url||'')).map(x=>{
    const E=(x.entities||[]).filter(e=>e&&typeof e.symbol==='string'&&/^[A-Z][A-Z.\-]{0,6}$/.test(e.symbol)&&(num(e.match_score)??0)>=minMatch);
    const mxs={}; for(const e of E){const s=num(e.sentiment_score); if(s!=null&&s>=-1&&s<=1)mxs[e.symbol]=Math.round(s*1000)/1000}
    return {title:String(x.title).slice(0,200),pub:String(x.source||'').slice(0,60),link:String(x.url).slice(0,500),at:x.published_at?new Date(x.published_at).toISOString():null,
      sum:x.description?String(x.description).slice(0,400):null,syms:[...new Set(E.map(e=>e.symbol))].slice(0,6),...(Object.keys(mxs).length?{mxs}:{})};
  }).filter(a=>a.syms.length);
}
// a score -> a direction; weak scores say nothing
export const mxDir=s=>s==null?null:s>=0.2?'pos':s<=-0.2?'neg':null;

// one run: the next few held shares in turn, one call each, within the day's cap and once an hour
export async function mxNews(store,{syms=[],fetch:f=globalThis.fetch,now=new Date(),per=3,every=55*60e3,cap=MX_DAY_CAP,env=process.env}={}){
  const key=mxKey(env); if(!key)return {items:[],st:{off:true}};
  if(now.getTime()-(+store.getMeta('srcAt:mx')||0)<every)return {items:[],st:{wait:true}};
  const day=now.toISOString().slice(0,10), used=+(store.getMeta('mxUsed:'+day)||0), L=syms.filter(s=>/^[A-Z][A-Z.\-]{0,6}$/.test(s));
  if(!L.length||used>=cap)return {items:[],st:{used,cap,capped:used>=cap}};
  const start=(+store.getMeta('mxNext')||0)%L.length, pick=[...L.slice(start),...L.slice(0,start)].slice(0,Math.min(per,cap-used));
  const after=new Date(now.getTime()-3*864e5).toISOString().slice(0,16), items=[]; let ok=0, fail=0, first=null, n=0;
  for(const s of pick){n++;
    try{const r=await f(`${MX_BASE}?symbols=${encodeURIComponent(s)}&filter_entities=true&language=en&published_after=${after}&api_token=${encodeURIComponent(key)}`,{signal:AbortSignal.timeout(12000)});
      if(r.status===401||r.status===402||r.status===429){first=first||'HTTP '+r.status; break}   // a refused key, the plan, or the day's limit: stop the pass
      if(!r.ok)throw new Error('HTTP '+r.status);
      items.push(...mxRead(await r.json())); ok++}
    catch(e){fail++; first=first||`${s}: ${e.message}`}}
  store.setMeta('mxUsed:'+day,String(used+n)); store.setMeta('mxNext',String((start+pick.length)%L.length)); store.setMeta('srcAt:mx',String(now.getTime()));
  return {items,st:{ok,fail,items:items.length,scored:items.filter(a=>a.mxs).length,used:used+n,cap,...(first?{first}:{})}};
}
