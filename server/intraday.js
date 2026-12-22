// 5.12 (the owner: "הצמדה לסוף יום מפספסת את רוב התגובה ומערבבת אירועים שקרו באותו יום. חותמת זמן מדויקת לידיעה ומחירים
// תוך־יומיים ישפרו את זה מאוד"). The asset's move from the news' own minute: the last price before the article was
// published, then half an hour after, two hours after, and at the close of the first session that could react; beside
// each, the same for the market's index. Five-minute bars with the hours before and after the session, from Yahoo's
// public chart (the free source the daily prices already use), asked once per event and asset, a few a run and a capped
// number a day, only for the events that reach somebody's portfolio. A measurement, never a cause.
import {timedFetch, tickerFor} from '../shared/quotes.js';
import {ilParts, nyParts, NYSE_EARLY} from '../shared/market.js';
import {anchorDay, isIL} from './evmodel.js';

export const INTRA_DOC='research/impactintra';   // under research/impact*: the management's alone (it names securities)
const UA='Mozilla/5.0 (compatible; tik-chik/1.0)', YH=['https://query1.finance.yahoo.com','https://query2.finance.yahoo.com'], DAY=864e5;
const r2=v=>Math.round(v*100)/100;

export async function intraBars(ticker,{fetch:f=timedFetch,from,to}={}){
  let last=null;
  for(const host of YH){try{
      const r=await f(`${host}/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${Math.floor(from/1000)}&period2=${Math.floor(to/1000)}&interval=5m&includePrePost=true`,{headers:{'user-agent':UA,accept:'application/json'}});
      if(!r.ok){last=Object.assign(new Error('HTTP '+r.status),{rate:r.status===429}); if(r.status===404||r.status===429||r.status===400||r.status===422)break; continue}
      const j=await r.json(), res=j&&j.chart&&j.chart.result&&j.chart.result[0]; if(!res){last=new Error('no result'); break}
      const ts=res.timestamp||[], cl=((res.indicators||{}).quote||[{}])[0].close||[], t=[], c=[]; for(let i=0;i<ts.length;i++)if(+cl[i]>0){t.push(+ts[i]); c.push(+cl[i])}
      return {t,c}}catch(e){last=e}}
  throw last||new Error('no answer');
}
// the moves from the news' minute. A bar is five minutes from its start; the price "before the news" is the close of the
// last bar that ended by then. `eod` is the close of the regular session of `day` (the session that could first react),
// only once that session is over in the bars. null where there was no trade yet
const BAR=300;
export function intraMove(B,ts,{il=false,day=anchorDay(new Date(ts).toISOString(),il)}={}){
  if(!B||!B.t||!B.t.length)return null; const t=ts/1000; let i=-1; for(let k=0;k<B.t.length;k++){if(B.t[k]+BAR<=t)i=k; else break}
  if(i<0)return null; const p0=B.c[i], at=sec=>{let j=-1; for(let k=i+1;k<B.t.length;k++){if(B.t[k]+BAR<=sec)j=k; else break} return j<0?null:r2((B.c[j]/p0-1)*100)};
  const parts=s=>il?ilParts(new Date(s*1000)):nyParts(new Date(s*1000)), closeMin=p=>il?(p.wd===5?14*60:17*60+30):(NYSE_EARLY.has(p.iso)?780:960);
  let e=-1, over=false; for(let k=i+1;k<B.t.length;k++){const p=parts(B.t[k]), m=p.h*60+p.min; if(p.iso===day&&m<closeMin(p))e=k; else if(p.iso>day||(p.iso===day&&m>=closeMin(p)))over=true}
  return {t0:B.t[i]*1000,p0:r2(p0),m30:at(t+1800),m120:at(t+7200),eod:e>=0&&over?r2((B.c[e]/p0-1)*100):null,day};
}

// the run: the pairs (event, asset) of the registry that have a relation and no measurement yet, the oldest news first
// among the ones whose session is over; `perRun` pairs a run, `dayCap` a day. A source that refuses (429) ends the run
const benchT=il=>il?'^TA125.TA':'SPY';
export const intraKey=(sym,first)=>sym+'|'+String(first||'').slice(0,16);
export async function intraTask(store,{now=new Date(),log=()=>{},fetch:f=timedFetch,bars=intraBars,perRun=6,dayCap=+process.env.INTRA_DAY_CAP||60,keepDays=400,doc='research/impact'}={}){
  const D=store.getDoc(INTRA_DOC).data||{}, by={...(D.by||{})}, today=now.toISOString().slice(0,10), used=D.day===today?(D.n||0):0, map=((store.getDoc('settings/main').data||{}).symMap)||{};
  const todo=[]; for(const e of ((store.getDoc(doc).data||{}).events||[])){const ts=Date.parse(e.first||''); if(!ts||String(e.first).length<16||now-ts>50*DAY||now-ts<3*36e5)continue;
    for(const [sym,r] of Object.entries(e.rels||{})){if(!r||(r.rel!=='direct'&&r.rel!=='indirect'))continue; if(/^\d+$/.test(sym)||!(/^[A-Z][A-Z.\-]{0,5}$/.test(sym)||/^TLV:[A-Z0-9]{1,7}$/.test(sym)))continue;
      const k=intraKey(sym,e.first), o=by[k]; if(o&&(o.eod!=null||o.none||now-Date.parse(o.at||0)<6*36e5))continue; todo.push({k,sym,ts})}}
  todo.sort((a,b)=>a.ts-b.ts);
  const C=new Map(), get=async(t,ts)=>{const w=Math.floor(ts/DAY), ck=t+'|'+w; if(!C.has(ck))C.set(ck,await bars(t,{fetch:f,from:(w-4)*DAY,to:Math.min(now.getTime(),(w+5)*DAY)})); return C.get(ck)};
  let done=0, calls=0, stop='';
  for(const x of todo){if(done>=perRun||used+done>=dayCap)break; const il=isIL(x.sym), t=x.sym.startsWith('TLV:')?(map[x.sym]||x.sym.slice(4)+'.TA'):tickerFor(x.sym,null,map);
    try{const n0=C.size, B=await get(t,x.ts), m=intraMove(B,x.ts,{il}); calls+=C.size-n0;
      if(!m){by[x.k]={at:now.toISOString(),none:true}; done++; continue}
      let b=null; try{const n1=C.size, BB=await get(benchT(il),x.ts); calls+=C.size-n1; b=intraMove(BB,x.ts,{il,day:m.day})}catch(e){if(e&&e.rate)throw e}
      by[x.k]={at:now.toISOString(),sym:x.sym,ts:x.ts,...m,...(b?{b30:b.m30,b120:b.m120,beod:b.eod}:{})}; done++}
    catch(e){if(e&&e.rate){stop='rate-limited'; break} by[x.k]={at:now.toISOString(),none:/no data|no result|404/i.test(String(e&&e.message))||undefined,err:String(e&&e.message||e).slice(0,80)}; done++}
    await new Promise(r=>setTimeout(r,f===timedFetch?500:0))}
  for(const [k,v] of Object.entries(by))if(now-Date.parse(v.at||0)>keepDays*DAY)delete by[k];
  if(done)store.setDoc(INTRA_DOC,{at:now.toISOString(),day:today,n:used+done,by},{silent:true});
  log(`intraday: ${done} measured of ${todo.length} waiting, ${calls} requests${stop?', '+stop:''}; today ${used+done}/${dayCap}`);
  return {measured:done,waiting:todo.length,calls,...(stop?{stop}:{})};
}
