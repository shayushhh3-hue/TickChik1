// every outside call has a time limit: one stuck connection must never hold the price update forever
export const timedFetch=(u,o={})=>globalThis.fetch(u,{...o,signal:o.signal||AbortSignal.timeout(12000)});
// Market prices for the page: Yahoo Finance (US and Tel Aviv), Stooq as a fallback for US tickers, the Bank of Israel
// representative rate and the live USD/ILS rate. Plain fetch, so the same code runs in GitHub Actions and in the
// Cloudflare function. Nothing here is advice: numbers in, numbers out.
import {fhTryTake, PX_MAX} from './fhgate.js';
import {splitFromQuote} from './splits.js';
import {dm, nyParts, ilParts, lastSession} from './market.js';

const UA='Mozilla/5.0 (compatible; tik-chik/1.0)';
const YH=['https://query1.finance.yahoo.com','https://query2.finance.yahoo.com'];

// the page's own symbols for index funds, priced from their index while no direct quote source is configured
// 29.11: Yahoo's ticker for TA-90 (and TA-35 below) has no caret: "^TA90.TA" and "^TA35.TA" answer 404 (only TA-125 has
// one). The two indices came empty to the page, and were asked in vain every quarter of an hour
export const PROXY={TA125:{index:'^TA125.TA',label:'לפי מדד ת״א 125'},TA90:{index:'TA90.TA',label:'לפי מדד ת״א 90'}};
// the indices a person can follow on the home page (and the two the crisis center compares with), from the same Yahoo
// source. A US index also carries its front-month future (`fut`), which trades almost around the clock
export const BENCH={SPX:{t:'^GSPC',name:'S&P 500',fut:'ES=F'},NDX:{t:'^NDX',name:'נאסד״ק 100',fut:'NQ=F'},DJI:{t:'^DJI',name:'דאו ג׳ונס',fut:'YM=F'},RUT:{t:'^RUT',name:'ראסל 2000',fut:'RTY=F'},
  TA125:{t:'^TA125.TA',name:'ת״א 125'},TA35:{t:'TA35.TA',name:'ת״א 35'},TA90:{t:'TA90.TA',name:'ת״א 90'},
  // 7.12 (the owner: "all the world's main indices on the map", "and more that move the world"): Europe's and Asia's
  TWII:{t:'^TWII',name:'טייוואן'},SSE:{t:'000001.SS',name:'סין (שנגחאי)'},HSI:{t:'^HSI',name:'האנג סנג (הונג קונג)'},N225:{t:'^N225',name:'ניקיי (יפן)'},
  KS11:{t:'^KS11',name:'קוספי (קוריאה)'},NSEI:{t:'^NSEI',name:'ניפטי 50 (הודו)'},DAX:{t:'^GDAXI',name:'דאקס (גרמניה)'},FTSE:{t:'^FTSE',name:'פוטסי 100 (בריטניה)'},CAC:{t:'^FCHI',name:'קאק 40 (צרפת)'}};
// 30.10: the markets around the news ("חיבור למציאות"): oil, gold, bitcoin, the volatility index, the 10-year US yield, the
// euro. Public market data, the same for everyone; a price and the close before it, never a forecast
export const MKTS={BRENT:{t:'BZ=F',name:'נפט ברנט'},GOLD:{t:'GC=F',name:'זהב'},BTC:{t:'BTC-USD',name:'ביטקוין'},VIX:{t:'^VIX',name:'VIX (תנודתיות)'},TNX:{t:'^TNX',name:'אג״ח ארה״ב 10 שנים'},EUR:{t:'EURILS=X',name:'אירו/שקל'}};

export function tickerFor(sym,pos,map){
  if(map&&map[sym])return map[sym];
  if(PROXY[sym])return null;
  if(/^\d{5,9}$/.test(sym))return sym+'.TA';
  if(pos&&pos.ccy==='ILS'&&!/\.TA$/.test(sym))return sym+'.TA';
  // a suffix of two or three letters is an exchange (SAP.DE, 0700.HK), and so are the one-letter exchanges Yahoo uses
  // (7203.T Tokyo, SHEL.L London, .F Frankfurt, .V Vancouver); any other single letter is a share class (BRK.B)
  if(/\.[A-Z]{2,3}$/.test(sym)||/\.[TLFV]$/.test(sym))return sym;
  return sym.replace(/\./g,'-');
}
// the currencies a page can hold besides the shekel and the dollar; each is fetched when a quote of this run uses it
export const CCYS=['EUR','GBP','JPY','CHF','CAD','AUD','HKD','SEK','NOK','DKK','SGD','INR','CNY','BRL','MXN','KRW','TWD'];
// 29.11: a currency's rate in shekels goes through the dollar: the dollar in shekels over the dollar in that currency
// ("NOK=X" is how many kroner a dollar buys). Yahoo's own shekel pairs are thin: seven do not exist ("NOKILS=X" answered
// 404 on every run that met one), the price of a pair worth a few agorot is cut to four digits (the yen came 0.6% off),
// and the close before can be days old (the euro showed a day of -1.7% when the dollar pairs said +0.02%; the Swedish
// krona stood 1.4% off). The shekel pair is the fallback, where there is one
export const CCY_NOPAIR=new Set(['NOK','DKK','SGD','INR','CNY','MXN','KRW']);
export async function ccyRate(c,usd,{fetch:f=timedFetch,chart=yahooChart}={}){
  if(usd&&usd.px>0){try{const q=await chart(c+'=X',{fetch:f}); if(q&&q.px>0)return {rate:usd.px/q.px,prev:usd.prev>0&&q.prev>0?usd.prev/q.prev:null,date:q.closeDate}}catch(e){}}
  if(CCY_NOPAIR.has(c))return null;
  const q=await chart(c+'ILS=X',{fetch:f}); return q&&q.px>0?{rate:q.px,prev:q.prev||null,date:q.closeDate}:null}

const dayOf=(ts,off)=>{const d=new Date((ts+off)*1000);return d.toISOString().slice(0,10)};
// a price quoted in a hundredth of its currency (Tel Aviv in agorot, London in pence, Johannesburg in cents)
export const MINOR={ILA:'ILS',GBp:'GBP',GBX:'GBP',ZAc:'ZAR'};

// one ticker from Yahoo's chart endpoint: last price, previous close, their dates, currency
export async function yahooChart(ticker,{fetch:f=timedFetch,range='10d'}={}){
  let last=null;
  for(const host of YH){
    try{
      const r=await f(`${host}/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=1d&includePrePost=false`,{headers:{'user-agent':UA,accept:'application/json'}});
      // 9.11: a definite answer (404, "no data found", 429) is not asked again of the second host: that doubled the failures
      if(!r.ok){last=new Error('HTTP '+r.status); if(r.status===404||r.status===429||r.status===400)break; continue}
      const j=await r.json(); const res=j&&j.chart&&j.chart.result&&j.chart.result[0];
      if(!res){const d=(j&&j.chart&&j.chart.error&&j.chart.error.description)||'no result'; last=new Error(d); if(/no data|delisted|not found/i.test(d))break; continue}
      const m=res.meta||{}, off=+m.gmtoffset||0, ts=res.timestamp||[], cl=((res.indicators||{}).quote||[{}])[0].close||[];
      const bars=ts.map((t,i)=>({t,c:cl[i]})).filter(b=>b.c!=null&&b.c>0);
      let px=+m.regularMarketPrice; const ptime=+m.regularMarketTime||(bars.length?bars[bars.length-1].t:0);
      if(!(px>0)&&bars.length)px=bars[bars.length-1].c;
      if(!(px>0))throw new Error('no price');
      const pday=dayOf(ptime,off); const before=bars.filter(b=>dayOf(b.t,off)<pday);
      let prev=before.length?before[before.length-1].c:(+m.chartPreviousClose||+m.previousClose||null), prevDate=before.length?dayOf(before[before.length-1].t,off):null;
      const ccy=m.currency||''; const k=MINOR[ccy]?0.01:1;
      // 24.11: what the answer says about the security itself, for a security the page's list does not have (its page and
      // the new listings): its name, its kind, the exchange's full name and the first day it traded
      const ft=+m.firstTradeDate>0?dayOf(+m.firstTradeDate,off):'';
      return {px:px*k,prev:prev!=null?prev*k:null,ccy:MINOR[ccy]||ccy,time:ptime*1000,closeDate:pday,prevDate,exch:m.exchangeName||'',src:'yahoo',
        ...(m.longName||m.shortName?{name:String(m.longName||m.shortName).slice(0,80)}:{}),...(m.instrumentType?{type:String(m.instrumentType).slice(0,16)}:{}),...(m.fullExchangeName?{xname:String(m.fullExchangeName).slice(0,40)}:{}),...(ft?{first:ft}:{})};
    }catch(e){last=e}
  }
  throw last||new Error('yahoo failed');
}

// Israeli mutual funds (a seven-digit number starting with 5) are not on Yahoo. Their daily price comes from Maya, the
// exchange's own disclosure site (an interface its pages use, not a documented one): the fund's details, read defensively
// for the redemption price, its date and the day's change, so a renamed field is logged rather than mistaken for a price.
// the US index a fund follows, from its name (Hebrew or English): its value moves with that index between official prices
// 16.12 (the audit): a fund hedged against the dollar moves with its index alone
export const fxHedged=name=>/מנוטרל|מגודר|hedg/i.test(String(name||''));
export const trackOf=name=>{const n=String(name||''); return /nasdaq|נאסד|ndx/i.test(n)&&/100/.test(n)?'NDX':/s&p|אס.?אנד.?פי/i.test(n)&&/500/.test(n)?'SPX':/dow|דאו/i.test(n)?'DJI':/russell|ראסל/i.test(n)?'RUT':''};
export const isIlFund=sym=>/^5\d{6}$/.test(String(sym||''));
// 24.11: a plain request. With the extra headers (x-maya-with, referer, no-cache) Maya stopped answering at all (a timeout)
// from 22.10: the funds' prices stood still for a month. The same request without them answers in a third of a second
const MAYA_H={'user-agent':'Mozilla/5.0',accept:'application/json'};
const flat=(o,pre='',d=0,out={})=>{if(o&&typeof o==='object'&&d<4){for(const [k,v] of Object.entries(o)){if(v&&typeof v==='object'&&!Array.isArray(v))flat(v,pre+k+'.',d+1,out); else if(Array.isArray(v))v.slice(0,3).forEach((x,i)=>flat(x,pre+k+'['+i+'].',d+1,out)); else out[pre+k]=v}} return out};
const numOf=v=>{if(typeof v==='number')return v; if(typeof v==='string'){const n=+v.replace(/[,\s₪%]/g,''); return isNaN(n)?null:n} return null};
const dateOf=v=>{if(!v)return ''; const s=String(v); let m=s.match(/^(\d{4})-(\d{2})-(\d{2})/); if(m)return `${m[1]}-${m[2]}-${m[3]}`;
  m=s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/); if(m)return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`; return ''};
export function fundFromJson(j,now=new Date()){
  const F=flat(j); const keys=Object.keys(F);
  const pick=(re,ok,not)=>{for(const k of keys){const last=k.split('.').pop(); if(re.test(last)&&!(not&&not.test(last))){const v=ok(F[k]); if(v)return v}} return null};
  const num=v=>{const n=numOf(v); return n>0&&n<1e7?n:null};
  // the redemption price first (what a unit is worth), then a unit or last price, then any price-like field that is not a fee or a ratio
  const px=pick(/^(redemption|redeem|pidyon|sell)[_ ]?(price|rate|value)$/i,num)
    ||pick(/^(unit[_ ]?(value)?[_ ]?|last[_ ]?|close[_ ]?|closing[_ ]?)(price|rate|value|nav)$|^(price|rate|nav)$/i,num)
    ||pick(/price|nav|shaar/i,num,/fee|commission|change|yield|percent|pct|tax|ratio|size|amount|min|max|units?$|purchase|buy|start|open/i);
  if(!(px>0))return null;
  // the price's date: a field that names the price or an update, never the fund's start date; and only a recent one
  const recent=v=>{const d=dateOf(v); if(!d)return ''; const t=new Date(d+'T12:00:00Z').getTime(), n=now.getTime(); return t<=n+864e5&&n-t<90*864e5?d:''};
  // every recent date in the answer, by field; the price's date is the latest of them (a fund of foreign shares can carry
  // an older date beside the price's own, e.g. its index's), and the fields are kept so the owner can see what came
  const NOT=/start|inception|establish|found|end|expir|issue|report|publish|birth|open/i, dates={};
  for(const k of keys){const last=k.split('.').pop(); if(/date|time|asof|updated/i.test(last)&&!NOT.test(last)){const d=recent(F[k]); if(d)dates[k]=d}}
  const date=Object.values(dates).sort().at(-1)||'';
  const chg=pick(/(day|daily)[_ ]?(yield|change|return|pct|percent)|(yield|change|return)[_ ]?(day|daily)|dayrate|dailyrate|changepercent|percentchange/i,v=>{const n=numOf(v); return n==null||Math.abs(n)>60?null:n});
  const prev=chg!=null?px/(1+chg/100):null;
  const name=pick(/name/i,v=>typeof v==='string'&&v.length>2&&v.length<120?v:null,/manager|company|trustee|english|class|category|type/i)||'';
  return {px,prev,name,ccy:'ILS',time:date?new Date(date+'T15:00:00Z').getTime():now.getTime(),closeDate:date,prevDate:null,exch:'TASE',src:'maya',chg,dates:Object.fromEntries(Object.entries(dates).slice(0,6))};
}
// Maya answers from more than one interface, and one of them can hold an old answer for days (20.10.2026: the API gave
// 15.10 while the fund's page showed 19.10). So every interface is asked, past any cache, and the newest price wins; the
// dates each one gave are kept beside the price so the owner can see when a source lags.
export const MAYA_URLS=id=>[`https://maya.tase.co.il/api/v1/funds/mutual/${encodeURIComponent(id)}`,`https://mayaapi.tase.co.il/api/fund/details?fundId=${encodeURIComponent(id)}`];
function mayaParse(j){
  // the fund page's own answer (seen 20.10.2026): redemptionPrice, ratesAsOf, yields.dayYield, name and longName
  if(j&&+j.redemptionPrice>0){const px=+j.redemptionPrice, chg=j.yields&&j.yields.dayYield!=null?+j.yields.dayYield:null, d=dateOf(j.ratesAsOf||(j.yields||{}).dueDate);
    return {px,prev:chg!=null?px/(1+chg/100):null,name:[j.name,j.longName].filter(Boolean).join(' · '),ccy:'ILS',time:d?new Date(d+'T13:00:00Z').getTime():Date.now(),closeDate:d,prevDate:null,exch:'TASE',src:'maya',chg,
      ...(j.managementFee!=null&&isFinite(+j.managementFee)?{fee:{m:+j.managementFee,t:+j.trusteeFee||0}}:{})}}   // 22.12: management and trustee fee, % a year
  return fundFromJson(j);
}
// the fund's daily history (the interface the fund page's price table uses, after pymaya): POST {pageSize, pageNumber,
// period: 0 = a month}. Each row is read like a details answer, and the newest row is the price; the row before it gives
// the previous price, so the day's change does not depend on a yield field
export const MAYA_HIST=id=>`https://maya.tase.co.il/api/v1/funds/mutual/${encodeURIComponent(id)}/history`;
export function mayaHistParse(j,now=new Date()){
  const rowsOf=x=>Array.isArray(x)?x:x&&typeof x==='object'?Object.values(x).map(rowsOf).find(a=>a&&a.length&&typeof a[0]==='object')||null:null;
  const rows=(rowsOf(j)||[]).map(r=>fundFromJson(r,now)).filter(q=>q&&q.closeDate).sort((a,b)=>a.closeDate<b.closeDate?1:-1);
  if(!rows.length)return null;
  const q=rows[0], p=rows.find(r=>r.closeDate<q.closeDate);
  if(p&&p.px>0){q.prev=p.px; q.prevDate=p.closeDate; q.chg=(q.px/p.px-1)*100}
  delete q.dates; return q;
}
// a fund's prices for its page's chart: the history interface, a month of days, oldest first ({d, c}); and its name
// 24.11: Maya answers at most 30 rows a request (a larger pageSize is a 400): the rows asked page by page up to pageSize
export async function mayaFundSeries(id,{fetch:f=timedFetch,now=new Date(),pageSize=60}={}){
  const rowsOf=x=>Array.isArray(x)?x:x&&typeof x==='object'?Object.values(x).map(rowsOf).find(a=>a&&a.length&&typeof a[0]==='object')||null:null;
  const by=new Map(), per=30, pages=Math.max(1,Math.ceil(pageSize/per)), period=pageSize<=30?0:pageSize<=100?1:2;   // period: 0 a month, 1 half a year, 2 a year, 3 more
  for(let p=1;p<=pages;p++){
    const r=await f(MAYA_HIST(id),{method:'POST',headers:{...MAYA_H,'content-type':'application/json'},body:JSON.stringify({pageSize:per,pageNumber:p,period}),cache:'no-store'});
    if(!r.ok){if(p>1)break; throw new Error('history HTTP '+r.status)}
    // a row {tradeDate:'2026-11-19T00:00:00', sellPrice:362.12} read as it is (fundFromJson keeps only a date of the last 90
    // days, right for today's price, wrong for a year's chart); another shape is still read through fundFromJson
    const rows=rowsOf(await r.json())||[]; for(const row of rows){const d0=String(row&&row.tradeDate||'').slice(0,10), p0=numOf(row&&(row.sellPrice??row.redemptionPrice));
      if(/^\d{4}-\d\d-\d\d$/.test(d0)&&p0>0){by.set(d0,p0); continue} const q=fundFromJson(row,now); if(q&&q.closeDate&&q.px>0)by.set(q.closeDate,q.px)}
    if(rows.length<per)break}
  const d=[...by.keys()].sort(); return {d,c:d.map(x=>by.get(x))};
}
export async function mayaFund(id,{fetch:f=timedFetch,now=Date.now,want=''}={}){
  const H={...MAYA_H,'cache-control':'no-cache',pragma:'no-cache'}, errs=[];
  const one=async u=>{
    try{const r=await f(u,{headers:H,cache:'no-store'}); if(!r.ok){errs.push(new Error('HTTP '+r.status));return null}
      const j=await r.json(), q=mayaParse(j); if(q)return {q,host:new URL(u).host};
      errs.push(new Error('no price field; keys: '+Object.keys(flat(j)).slice(0,40).join(',')))}
    catch(e){errs.push(e)}
    return null}, hist=async()=>{
      // the history comes last: a details answer of the same day is kept for its name and yields
      try{const r=await f(MAYA_HIST(id),{method:'POST',headers:{...H,'content-type':'application/json'},body:JSON.stringify({pageSize:10,pageNumber:1,period:0}),cache:'no-store'});
        if(!r.ok){errs.push(new Error('history HTTP '+r.status));return null}
        const q=mayaHistParse(await r.json()); if(q)return {q,host:'maya.tase.co.il/history'}; errs.push(new Error('history: no rows'))}
      catch(e){errs.push(e)}
      return null};
  // with the day that is expected (the price run): one request when the fund's own page already has it, the rest only if not
  const U=MAYA_URLS(id); let got=[];
  if(want){const g=await one(U[0]); if(g&&g.q.name&&g.q.closeDate&&g.q.closeDate>=want)return g.q; if(g)got.push(g); got=got.concat((await Promise.all(U.slice(1).map(one).concat([hist()]))).filter(Boolean))}
  else got=(await Promise.all(U.map(one).concat([hist()]))).filter(Boolean);
  if(!got.length)throw errs.find(e=>/no price field/.test(e.message))||errs.at(-1)||new Error('maya failed');
  // the newest date wins; on the same date the first interface (the fund page's own) is kept
  const best=got.reduce((a,b)=>(b.q.closeDate||'')>(a.q.closeDate||'')?b:a);
  if(!best.q.name){const n=got.map(g=>g.q.name).find(Boolean); if(n)best.q.name=n}
  if(!best.q.fee){const fe=got.map(g=>g.q.fee).find(Boolean); if(fe)best.q.fee=fe}
  if(got.length>1)best.q.srcDates=Object.fromEntries(got.map(g=>[g.host,g.q.closeDate||null]));
  return best.q;
}

// a ticker's daily closes for the last month, [{d:'YYYY-MM-DD',c}], from Yahoo's chart
export async function yahooBars(ticker,{fetch:f=timedFetch,range='1mo'}={}){
  for(const host of YH){try{const r=await f(`${host}/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=1d`,{headers:{'user-agent':UA,accept:'application/json'}}); if(!r.ok){if(r.status===404||r.status===429)break; continue}
    const j=await r.json(), res=j&&j.chart&&j.chart.result&&j.chart.result[0]; if(!res)continue; const off=+(res.meta||{}).gmtoffset||0, ts=res.timestamp||[], cl=((res.indicators||{}).quote||[{}])[0].close||[];
    return ts.map((t,i)=>({d:dayOf(t,off),c:cl[i]})).filter(b=>b.c>0)}catch(e){}}
  return [];
}

// Nasdaq's own quote service, the second source for a US ticker when Yahoo does not answer (Stooq, the third, can lag by
// days). Its last sale, the day's change and the time of the last trade; an ETF is asked as an ETF when the stock call has
// nothing. A plain US ticker only (no exchange suffix)
const NQ_H={'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',accept:'application/json, text/plain, */*',origin:'https://www.nasdaq.com',referer:'https://www.nasdaq.com/','accept-language':'en-US,en;q=0.9'};
// 24.11: a US share's or ETF's year of daily closes from Nasdaq's history (the same service), the chart's third source when
// Stooq and Yahoo both fail. Rows {date:'11/23/2026', close:'$4.03', volume:'44,714,940'}; the oldest first
export function nasdaqHistParse(j){const rows=(((j||{}).data||{}).tradesTable||{}).rows; if(!Array.isArray(rows))return {d:[],c:[]};
  const by=new Map(); for(const r of rows){const m=String(r&&r.date||'').match(/^(\d\d)\/(\d\d)\/(\d{4})$/), c=parseFloat(String(r&&r.close||'').replace(/[$,]/g,'')), v=parseFloat(String(r&&r.volume||'').replace(/,/g,''));
    if(m&&c>0)by.set(`${m[3]}-${m[1]}-${m[2]}`,[Math.round(c*1e4)/1e4,isFinite(v)?v:null])}
  const d=[...by.keys()].sort(); return {d,c:d.map(x=>by.get(x)[0]),v:d.map(x=>by.get(x)[1])}}
export async function nasdaqHist(ticker,{fetch:f=timedFetch,now=new Date()}={}){
  const to=now.toISOString().slice(0,10), from=new Date(now.getTime()-370*864e5).toISOString().slice(0,10); let last=null;
  for(const cls of ['stocks','etf']){try{const r=await f(`https://api.nasdaq.com/api/quote/${encodeURIComponent(String(ticker).replace(/-/g,'.'))}/historical?assetclass=${cls}&fromdate=${from}&todate=${to}&limit=400`,{headers:NQ_H});
      if(!r.ok){last=new Error('Nasdaq HTTP '+r.status);continue} const h=nasdaqHistParse(await r.json()); if(h.d.length>=3)return h; last=new Error('Nasdaq: no rows')}catch(e){last=e}}
  throw last||new Error('Nasdaq: no rows')}
const MON={Jan:1,Feb:2,Mar:3,Apr:4,May:5,Jun:6,Jul:7,Aug:8,Sep:9,Oct:10,Nov:11,Dec:12};
export function nasdaqParse(j,now=new Date()){
  const d=j&&j.data, pd=d&&d.primaryData; if(!pd)return null;
  const num=v=>{const n=parseFloat(String(v==null?'':v).replace(/[$,%+\s]/g,'')); return isFinite(n)?n:null};
  const px=num(pd.lastSalePrice); if(!(px>0))return null; const ch=num(pd.netChange);
  const m=String(pd.lastTradeTimestamp||'').match(/([A-Z][a-z]{2})\w*\.?\s+(\d{1,2}),\s+(\d{4})/);
  const day=m&&MON[m[1]]?`${m[3]}-${String(MON[m[1]]).padStart(2,'0')}-${m[2].padStart(2,'0')}`:nyParts(now).iso;
  return {px,prev:ch!=null&&px-ch>0?Math.round((px-ch)*10000)/10000:null,ccy:'USD',time:now.getTime(),closeDate:day,prevDate:null,exch:d.exchange||'',src:'nasdaq'};
}
export async function nasdaqQuote(ticker,{fetch:f=timedFetch,now=new Date()}={}){
  if(!/^[A-Z][A-Z\-]{0,6}$/.test(ticker))throw new Error('not a plain US ticker');
  let last=null;
  for(const cls of ['stocks','etf']){
    try{const r=await f(`https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker.replace(/-/g,'.'))}/info?assetclass=${cls}`,{headers:NQ_H}); if(!r.ok){last=new Error('HTTP '+r.status);continue}
      const q=nasdaqParse(await r.json(),now); if(q)return q; last=new Error('no price')}catch(e){last=e}}
  throw last||new Error('nasdaq failed');
}

// Finnhub, when the owner sets FINNHUB_API_KEY (a paid or free key from finnhub.io): the first source for a plain US
// ticker, ahead of the free ones. Its quote: c the last price, pc the previous close, t the time (seconds); an unknown
// ticker answers with zeros
export function finnhubParse(j,now=new Date()){
  const px=+(j&&j.c), pc=+(j&&j.pc), t=+(j&&j.t); if(!(px>0))return null;
  const at=t>0?new Date(t*1000):now;
  return {px,prev:pc>0?pc:null,ccy:'USD',time:at.getTime(),closeDate:nyParts(at).iso,prevDate:null,exch:'',src:'finnhub'};
}
export async function finnhubQuote(ticker,{fetch:f=timedFetch,key=process.env.FINNHUB_API_KEY,now=new Date()}={}){
  if(!key)throw new Error('no key'); if(!/^[A-Z][A-Z.\-]{0,6}$/.test(ticker))throw new Error('not a plain US ticker');
  const r=await f(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(ticker.replace(/-/g,'.'))}&token=${encodeURIComponent(key)}`,{headers:{accept:'application/json'}});
  if(!r.ok)throw new Error('HTTP '+r.status); const q=finnhubParse(await r.json(),now); if(!q)throw new Error('no price'); return q;
}

// Stooq daily history (US tickers as msft.us); last two closes
export async function stooqDaily(ticker,{fetch:f=timedFetch}={}){
  const s=ticker.toLowerCase().replace(/-/g,'-')+'.us';
  const r=await f(`https://stooq.com/q/d/l/?s=${encodeURIComponent(s)}&i=d`,{headers:{'user-agent':UA}});
  if(!r.ok)throw new Error('HTTP '+r.status);
  const rows=(await r.text()).trim().split('\n').slice(1).map(l=>l.split(',')).filter(p=>p.length>=5&&+p[4]>0);
  if(!rows.length)throw new Error('no rows');
  const a=rows[rows.length-1], b=rows[rows.length-2];
  return {px:+a[4],prev:b?+b[4]:null,ccy:'USD',time:new Date(a[0]+'T21:00:00Z').getTime(),closeDate:a[0],prevDate:b?b[0]:null,exch:'',src:'stooq'};
}

// a US share's daily closes from Stooq (the whole history as CSV), the last `days` of them: a second source for the
// night's series when Yahoo refuses the server
// 5.11: a US share's whole history from Stooq in one request (no key, no Yahoo): the last year by day with the volumes,
// five years by week (each week's last close) and every month since it is listed (each month's last close)
export function stooqHistParse(csv,{days=260,now=new Date()}={}){
  const rows=String(csv||'').trim().split('\n').slice(1).map(l=>l.split(',')).filter(p=>p.length>=5&&/^\d{4}-\d\d-\d\d$/.test(p[0])&&+p[4]>0);
  if(rows.length<10)throw new Error('Stooq: no rows');
  const r4=x=>Math.round(+x*1e4)/1e4, D=rows.slice(-days);
  const out={d:D.map(p=>p[0]),c:D.map(p=>r4(p[4]))}; if(D.some(p=>p[5]!=null&&p[5]!==''&&+p[5]>=0))out.v=D.map(p=>p[5]!=null&&p[5]!==''?+p[5]:null);
  const wk=d=>{const t=new Date(d+'T12:00:00Z'), day=(t.getUTCDay()+6)%7; t.setUTCDate(t.getUTCDate()-day); return t.toISOString().slice(0,10)};
  const from5=new Date(now.getTime()-5*366*864e5).toISOString().slice(0,10), W=new Map(), M=new Map();
  const MH=new Map(), ML=new Map();   // 28.12: a month's highest and lowest price beside its last close (the time machine's fall from the peak)
  for(const p of rows){if(p[0]>=from5)W.set(wk(p[0]),p); const k=p[0].slice(0,7), c=+p[4]; M.set(k,p); MH.set(k,Math.max(MH.get(k)||0,+p[2]||0,c)); ML.set(k,Math.min(ML.get(k)||Infinity,+p[3]>0?+p[3]:c,c))}
  out.w={d:[...W.values()].map(p=>p[0]),c:[...W.values()].map(p=>r4(p[4]))}; out.m={d:[...M.values()].map(p=>p[0]),c:[...M.values()].map(p=>r4(p[4])),h:[...MH.values()].map(r4),l:[...ML.values()].map(r4)};
  return out}
export async function stooqHist(ticker,{fetch:f=timedFetch,now=new Date()}={}){
  const r=await f(`https://stooq.com/q/d/l/?s=${encodeURIComponent(String(ticker).toLowerCase()+'.us')}&i=d`,{headers:{'user-agent':UA}});
  if(!r.ok)throw new Error('Stooq HTTP '+r.status); const t=await r.text(); if(/Exceeded the daily hits limit/i.test(t))throw new Error('Stooq: daily limit');
  return stooqHistParse(t,{now})}
export async function stooqSeries(ticker,{fetch:f=timedFetch,days=260}={}){
  const r=await f(`https://stooq.com/q/d/l/?s=${encodeURIComponent(ticker.toLowerCase()+'.us')}&i=d`,{headers:{'user-agent':UA}});
  if(!r.ok)throw new Error('Stooq HTTP '+r.status);
  const rows=(await r.text()).trim().split('\n').slice(1).map(l=>l.split(',')).filter(p=>p.length>=5&&/^\d{4}-\d\d-\d\d$/.test(p[0])&&+p[4]>0).slice(-days);
  if(rows.length<10)throw new Error('Stooq: no rows');
  return {d:rows.map(p=>p[0]),c:rows.map(p=>Math.round(+p[4]*1e4)/1e4)};
}

// the Bank of Israel representative rate for the dollar
export async function boiUsd({fetch:f=timedFetch}={}){
  for(const u of ['https://boi.org.il/PublicApi/GetExchangeRates?asJson=true','https://www.boi.org.il/PublicApi/GetExchangeRates?asJson=true']){
    try{const r=await f(u,{headers:{'user-agent':UA,accept:'application/json'}}); if(!r.ok)continue;
      const j=await r.json(); const L=j.exchangeRates||j.ExchangeRates||(Array.isArray(j)?j:[]);
      const x=L.find(e=>String(e.key||e.Key||e.currencyCode||'').toUpperCase()==='USD'); if(!x)continue;
      const rate=+(x.currentExchangeRate||x.CurrentExchangeRate||x.rate); const unit=+(x.unit||x.Unit||1)||1;
      const at=String(x.lastUpdate||x.LastUpdate||'').slice(0,10);
      if(rate>0)return {rate:rate/unit,date:at,src:'boi'};
    }catch(e){}
  }
  return null;
}

// everything the quotes document needs: {quotes:{SYM:{px,prev,...}}, fx:{rate,boi,live}, errors:[]}
// 29.11: what the price runs keep between them, in the server's memory (lost at a restart, then asked once): an Israeli
// fund's answer from Maya, and the daily bars an estimated fund is carried by
export const PXMEM={fund:new Map(),bars:new Map()};
export const FUND_TTL={wait:60*60e3,have:6*60*60e3}, BARS_TTL=60*60e3;
export async function fetchAll(symbols,{positions=[],map={},fetch:f=timedFetch,concurrency=6,log=()=>{},ctx=true,mem=null,now=Date.now(),fundWant=''}={}){
  const posOf=Object.fromEntries(positions.map(p=>[p.sym,p]));
  const out={}, errors=[], idx={}, maya={asked:0,ok:0,fail:0,cached:0,err:'',syms:[]}; let fhSlow=false, fhFull=0;   // 29.11: Finnhub answered 429 in this run (a burst beside the news' calls): the rest go straight to Yahoo
  const need=[...new Set(symbols)].filter(Boolean);
  const tasks=need.map(sym=>async()=>{
    const pr=PROXY[sym]&&!(map&&map[sym]);
    const t=pr?PROXY[sym].index:tickerFor(sym,posOf[sym],map);
    let mayaErr=null;
    if(isIlFund(sym)&&!(map&&map[sym])){maya.syms.push(sym);
      // one price a day: Maya's last answer is used again for an hour while the last day's price is not out, for six once it is
      const c=mem&&mem.fund.get(sym); if(c&&now-c.t<(fundWant&&c.q.closeDate&&c.q.closeDate>=fundWant?FUND_TTL.have:FUND_TTL.wait)){out[sym]={...c.q}; maya.cached++; return}
      maya.asked++;
      try{const q=await mayaFund(sym,{fetch:f,want:fundWant}); if(mem&&q&&q.px>0)mem.fund.set(sym,{q:{...q},t:now}); out[sym]=q; maya.ok++; return}catch(e){maya.fail++; if(!maya.err)maya.err=String(e&&e.message||e).slice(0,120);mayaErr=e; log('fund price failed '+sym+' (maya): '+(e&&e.message||e))}}
    // 21.12 (F05): a place in the minute's Finnhub budget, or straight to Yahoo (shared/fhgate.js)
    if(!pr&&!fhSlow&&process.env.FINNHUB_API_KEY&&/^[A-Z][A-Z.\-]{0,6}$/.test(t)&&(fhTryTake(PX_MAX)||(fhFull++,false))){try{out[sym]=await finnhubQuote(t,{fetch:f});return}catch(e){const m=String(e&&e.message||e); if(/429/.test(m)){if(!fhSlow)log('finnhub is pacing us (429): the rest of this run asks Yahoo'); fhSlow=true} else log('finnhub failed '+sym+': '+m)}}
    try{const q=await yahooChart(t,{fetch:f}); if(pr)idx[sym]=q; else out[sym]=q}
    catch(e){
      if(!pr&&!/\.TA$/.test(t)){try{out[sym]=await nasdaqQuote(t,{fetch:f});return}catch(e2){} try{out[sym]=await stooqDaily(t,{fetch:f});return}catch(e3){}}
      errors.push(sym+': '+(mayaErr?'מאיה: '+String(mayaErr&&mayaErr.message||mayaErr).slice(0,160)+' · Yahoo: ':'')+(e&&e.message||e)); log('quote failed '+sym+' ('+t+'): '+(e&&e.message||e));
    }
  });
  let i=0; await Promise.all(Array.from({length:Math.min(concurrency,tasks.length)},async()=>{while(i<tasks.length){const k=i++;await tasks[k]()}}));
  // a fund that follows a US index: the index's close before the fund's price day (an Israeli fund prices on a day from the
  // US close before it) and the dollar on that day, so the value can be carried to now
  const fb=Object.entries(out).filter(([s,q])=>q&&q.src==='maya'&&q.closeDate&&trackOf(q.name));
  if(fb.length){const bars={}, get=async t=>{if(bars[t])return bars[t]; const c=mem&&mem.bars.get(t); if(c&&now-c.t<BARS_TTL)return bars[t]=c.b; const b=await yahooBars(t,{fetch:f}).catch(()=>[]); if(mem&&b.length)mem.bars.set(t,{b,t:now}); return bars[t]=b};
    for(const [s,q] of fb){const k=trackOf(q.name), ib=await get(BENCH[k].t), xb=await get('USDILS=X');
      const i=ib.filter(b=>b.d<q.closeDate).at(-1), x=xb.filter(b=>b.d<=q.closeDate).at(-1);
      if(i&&x)q.base={k,idx:i.c,idxDate:i.d,fx:x.c}}}
  const [boi,live]=await Promise.all([boiUsd({fetch:f}).catch(()=>null),yahooChart('USDILS=X',{fetch:f}).catch(()=>null)]);
  // other currencies seen in this run's quotes, against the shekel
  const needCcy=[...new Set(Object.values(out).map(q=>q&&q.ccy).filter(c=>c&&CCYS.includes(c)))], rates={};
  await Promise.all(needCcy.map(async c=>{try{const r=await ccyRate(c,live,{fetch:f}); if(r)rates[c]=r}catch(e){}}));
  // 5.11: the indices, their futures and the markets (oil, gold, bitcoin, VIX, the bond) are the page's background, asked
  // every quarter of an hour (ctx) instead of every run; an index a held fund is carried by (its estimate needs the index and
  // its future now) is asked every run. Between, the page keeps the last values with their times
  const needK=new Set(fb.map(([s,q])=>trackOf(q.name)).filter(Boolean));
  const bench={}; await Promise.all(Object.entries(BENCH).filter(([k])=>ctx||needK.has(k)||(k==='TA125'&&idx.TA125)).map(async([k,b])=>{try{const q=idx.TA125&&k==='TA125'?idx.TA125:await yahooChart(b.t,{fetch:f}); if(q&&q.px>0&&q.prev>0)bench[k]={px:q.px,prev:q.prev,date:q.closeDate,prevDate:q.prevDate||null,at:q.time}}catch(e){}
    if(b.fut){try{const q=await yahooChart(b.fut,{fetch:f}); if(q&&q.px>0&&q.prev>0&&bench[k])bench[k].fut={px:q.px,prev:q.prev,date:q.closeDate,at:q.time}}catch(e){}}}));
  const mkts={}; if(ctx)await Promise.all(Object.entries(MKTS).map(async([k,b])=>{try{const q=await yahooChart(b.t,{fetch:f}); if(q&&q.px>0&&q.prev>0)mkts[k]={px:q.px,prev:q.prev,date:q.closeDate,at:q.time}}catch(e){}}));
  if(fhFull)log(`finnhub: the minute's budget was full, ${fhFull} ticker(s) asked Yahoo instead`);
  return {quotes:out,index:idx,fx:{boi,live},bench,mkts,rates,errors,maya};
}

// the next quotes/latest document, from the fetched prices and the stored one
// 29.11: kept = the securities this run did not ask (Map symbol → 'us' | 'il': the market is closed and its close is in
// hand); they stay as they are. settled = the markets closed for long enough that a close fetched now is the final one
export function buildQuotesDoc({prev:old={},fetched,symbols,positions=[],now=new Date(),usOpen=false,ilOpen=false,kept=null,settled=null}){
  const prices={...(old.prices||{})}, prevC={...(old.prev||{})}, stale={}, meta={...(old.meta||{})};
  // 6.11: the splits found (shared/splits.js), kept for 400 days for the page to say
  const splits=Object.fromEntries(Object.entries(old.splits||{}).filter(([k,v])=>v&&v.d&&Date.parse(v.d)>now.getTime()-400*864e5));
  const posOf=Object.fromEntries(positions.map(p=>[p.sym,p]));
  let usDate='', prevDate='', ilDate='', got=0;
  const wantS=settled?{il:lastSession('il',now),us:lastSession('us',now)}:null;
  for(const sym of symbols){
    const q=fetched.quotes[sym];
    if(!q&&kept&&kept.has(sym)&&prices[sym]!=null){got++; const m=meta[sym]||{}, k=kept.get(sym); if(old.stale&&old.stale[sym])stale[sym]=old.stale[sym];
      if(k==='us'&&m.date&&m.date>usDate)usDate=m.date; if(k==='il'&&m.date&&m.date>ilDate)ilDate=m.date; continue}
    if(q&&q.src==='maya'){ // Maya quotes funds in agorot or in shekels; the price we hold says which (a fund never moves a hundredfold)
      // 24.11: with no price of ours to compare, Maya's own scale: agorot (a mutual fund's price is published in agorot)
      const base=prices[sym]>0?prices[sym]:posOf[sym]&&+posOf[sym].px>0?+posOf[sym].px:0, k=base>0?q.px/base:100;
      if(k>40&&k<250){q.px/=100; if(q.prev)q.prev/=100} else if(k>0.004&&k<0.025){q.px*=100; if(q.prev)q.prev*=100}
      if(!(q.px>0))continue; got++;
      const om=old.meta&&old.meta[sym]||{}, nm=q.name||(posOf[sym]&&posOf[sym].name)||om.name||'';
      meta[sym]={src:'maya',ccy:'ILS',...(nm?{name:nm}:{}),...(q.closeDate?{date:q.closeDate,at:q.time}:{}),...(q.dates?{dates:q.dates}:{}),...(q.srcDates?{srcDates:q.srcDates}:{}),...(q.fee||om.fee?{fee:q.fee||om.fee}:{})};   // an answer without fees keeps the ones in hand
      if(q.closeDate&&q.closeDate>ilDate)ilDate=q.closeDate;
      // a fund has one official price a day, and its manager may publish it days late. A fund that follows a US index is
      // carried from its official price to now by that index (from the US close before the price day; overnight by its
      // future) and by the dollar, marked as an estimate beside the official price and its date
      const B=q.base, b=B&&fetched.bench&&fetched.bench[B.k], fxN=fetched.fx&&fetched.fx.live&&fetched.fx.live.px>0?fetched.fx.live.px:(fetched.fx&&fetched.fx.boi?fetched.fx.boi.rate:0);
      const lvl=b&&b.px>0?b.px*(b.fut&&b.fut.px>0&&b.fut.prev>0&&b.fut.date>b.date?b.fut.px/b.fut.prev:1):0, hg=fxHedged(nm), r=B&&lvl>0&&fxN>0?(lvl/B.idx)*(hg?1:fxN/B.fx):0;
      // 4.11: the day's change of an estimated fund is the day's change of its index and of the dollar, not the whole way
      // from its official price (which can be several days old): the official price as "yesterday" made a week's move look
      // like one day's
      const fxP=fetched.fx&&fetched.fx.live&&fetched.fx.live.prev>0?fetched.fx.live.prev:fxN, dayR=b&&b.px>0&&b.prev>0?(b.fut&&b.fut.px>0&&b.fut.prev>0&&b.fut.date>b.date?b.fut.px/b.fut.prev:b.px/b.prev)*(!hg&&fxN>0&&fxP>0?fxN/fxP:1):0;
      if(r>0&&Math.abs(r-1)<0.25&&Math.abs(r-1)>0.0002){prices[sym]=round(q.px*r,4); if(dayR>0&&Math.abs(dayR-1)<0.2)prevC[sym]=round(q.px*r/dayR,4); else delete prevC[sym];
        meta[sym].est={nav:round(q.px,4),pct:round((r-1)*100,3),idx:B.idx,idxDate:B.idxDate,fx:B.fx,lvl:round(lvl,2),fxNow:round(fxN,4)};
        stale[sym]=`הערכה לפי ${BENCH[B.k].name}${hg?'':' ושער הדולר'} · מחיר רשמי ${q.closeDate?dm(q.closeDate):''}`.trim()}
      else{prices[sym]=round(q.px,4); if(q.prev>0&&Math.abs(q.px/q.prev-1)<0.2)prevC[sym]=round(q.prev,4); else delete prevC[sym]}   // no previous price of this answer: no day's change (an old one would span days)
      continue}
    // 4.11: a new price with an old "previous" made a change of several days look like one: no previous, no day's change
    if(q){const sp=splitFromQuote(sym,old,q); if(sp&&!(splits[sym]&&splits[sym].d===sp.d))splits[sym]={...sp,at:now.toISOString(),src:'prices'};
      // 8.11: a price the live stream (server/rt.js) set in the last three minutes, on this same day, is fresher than this
      // delayed source: kept, with its stamp; the previous close and the day come from the source
      const om=(old.meta||{})[sym]||{}, live=!!(om.rt&&now.getTime()-Date.parse(om.rt)<3*60e3&&old.prices&&old.prices[sym]>0&&om.date&&om.date===q.closeDate&&!sp);
      got++; prices[sym]=live?old.prices[sym]:round(q.px); if(q.prev!=null&&q.prev>0)prevC[sym]=round(q.prev); else delete prevC[sym]; meta[sym]={src:q.src,date:q.closeDate,at:q.time,...(q.ccy&&q.ccy!=='USD'?{ccy:q.ccy}:{}),...(live?{rt:om.rt}:{})};
      // the session's close, taken after the market settled: the next runs need not ask it again (shared/pxjob.js)
      {const k0=q.ccy==='ILS'?'il':(!q.ccy||q.ccy==='USD')&&(q.src==='yahoo'||q.src==='finnhub'||q.src==='nasdaq')?'us':''; if(k0&&settled&&settled[k0]&&q.closeDate&&wantS[k0]&&q.closeDate>=wantS[k0])meta[sym].fin=now.toISOString()}
      if(q.ccy==='USD'&&q.closeDate>usDate){usDate=q.closeDate;prevDate=q.prevDate||prevDate}
      if(q.ccy==='ILS'&&q.closeDate>ilDate)ilDate=q.closeDate;
      if(q.src==='stooq')stale[sym]='סגירה '+dm(q.closeDate);
      continue}
    const ix=fetched.index[sym];
    if(ix&&PROXY[sym]&&ix.prev>0){ // an index fund priced from its index, from the last close we have
      got++; if(ix.closeDate>ilDate)ilDate=ix.closeDate;
      const m=meta[sym]||{}; let base=prevC[sym];
      if(m.src==='index'&&m.date&&ix.closeDate>m.date&&prices[sym]>0)base=prices[sym];
      if(!(base>0))base=prices[sym]>0?prices[sym]:(posOf[sym]&&+posOf[sym].px>0?+posOf[sym].px:null);
      if(base>0){prices[sym]=round(base*ix.px/ix.prev,3);prevC[sym]=round(base,3);meta[sym]={src:'index',date:ix.closeDate,at:ix.time};stale[sym]=PROXY[sym].label;continue}
    }
    if(prices[sym]!=null)stale[sym]='מחיר קודם'; else if(posOf[sym]&&+posOf[sym].px>0){prices[sym]=+posOf[sym].px;stale[sym]='מחיר מהדוח'}
  }
  const fx=fetched.fx||{}; const usdIls=fx.live&&fx.live.px>0?round(fx.live.px,4):fx.boi?round(fx.boi.rate,4):old.usdIls;
  // the dollar's previous close, from the same Yahoo answer: with it the page can say how much of a day's change came from the
  // rate. Only when this run's rate is that same market rate; otherwise unknown (null), never a guess
  const fxPrev=fx.live&&fx.live.px>0&&fx.live.prev>0?{rate:round(fx.live.prev,4),date:fx.live.prevDate||null,now:round(fx.live.px,4)}:null;
  // 18.12 (the court, T-59): the label names the rate the value uses first: the market rate when there is one, the representative beside it
  const fxLabel=fx.live&&fx.live.px>0?`שער שוק${fx.boi?` (יציג בנק ישראל ${dm(fx.boi.date)}: ${round(fx.boi.rate,3)})`:''}`:fx.boi?`יציג בנק ישראל ${dm(fx.boi.date)}`:(old.fxLabel||'');
  // a price we hold but did not refresh this time (past the symbol cap, or nobody holds it now) is marked as old
  for(const sym of Object.keys(prices))if(!symbols.includes(sym)&&!stale[sym]){const d=(meta[sym]||{}).date; stale[sym]=d?'סגירה '+dm(d):'מחיר קודם'}
  // a close older than the market's last session is marked with its date, so the page can say which day is missing: the
  // source did not deliver that session (or Tel Aviv had a holiday). lag = per market, the day we have and the day we expect
  const want={il:lastSession('il',now),us:lastSession('us',now)}, lag={};
  const mktOf=sym=>{const m=meta[sym]||{}; return m.ccy==='ILS'||m.src==='index'||/\.TA$/.test(sym)?'il':!m.ccy&&(m.src==='yahoo'||m.src==='stooq'||m.src==='nasdaq'||m.src==='finnhub')?'us':''};
  // a mutual fund's price for a day is published that evening: during the day, the day before is its latest
  const wantFund=want.il?lastSession('il',new Date(Date.parse(want.il+'T12:00:00Z')-864e5)):'';
  for(const sym of symbols){const m=meta[sym]||{}, k=mktOf(sym); if(!k||!m.date||!want[k]||prices[sym]==null||m.est)continue;
    if(m.date<(m.src==='maya'?wantFund:want[k])){if(!stale[sym])stale[sym]='סגירה '+dm(m.date); const L=lag[k]=lag[k]||{have:m.date,want:want[k],n:0,of:0}; L.n++; if(m.date>L.have)L.have=m.date}}
  for(const k of Object.keys(lag))lag[k].of=symbols.filter(s=>mktOf(s)===k&&prices[s]!=null&&(meta[s]||{}).date).length;
  // "live" only when the data says so: the market is open by the clock AND today's trades arrived (on a holiday, or when
  // every fetch failed, the last close is shown as a close)
  const usLive=usOpen&&!!usDate&&usDate===nyParts(now).iso, ilLive=ilOpen&&!!ilDate&&ilDate===ilParts(now).iso;
  const failed=symbols.length>0&&got===0;
  const usD=usDate||old.usDate||'', ilD=ilDate||old.ilDate||'';
  // the closes' label names the later market, and the other one when its date differs (Tel Aviv's Friday missing, a New York holiday)
  const closes=()=>{if(!usD&&!ilD)return old.priceLabel||''; const [a,b]=usD>=ilD?[usD,ilD]:[ilD,usD]; return `סגירה ${dm(a)}`+(b&&b!==a?` · ${usD>=ilD?'תל אביב':'ארה״ב'}: סגירה ${dm(b)}`:'')};
  const priceLabel=failed?'המחירים האחרונים שהתקבלו':usLive?'מסחר חי, עיכוב של עד 15 דקות':ilLive?`מסחר חי בתל אביב${usDate?' · ארה״ב: סגירה '+dm(usDate):''}`:closes();
  // the indices: this run's values, or the last ones with their dates when this run did not get them
  const bench={...(old.bench||{})}; for(const [k,v] of Object.entries(fetched.bench||{}))bench[k]={...v,name:(BENCH[k]||{}).name||k};
  const mkts={...(old.mkts||{})}; for(const [k,v] of Object.entries(fetched.mkts||{}))mkts[k]={...v,name:(MKTS[k]||{}).name||k};
  const rates={...(old.rates||{})}; for(const [c,v] of Object.entries(fetched.rates||{}))if(v&&v.rate>0){const n=v.rate<0.1?6:4; rates[c]={rate:round(v.rate,n),prev:v.prev?round(v.prev,n):null,date:v.date||null}}   // 29.11: a won is a quarter of an agora: four digits cut it by a percent
  return {prices,prev:prevC,stale,meta,usdIls,fxPrev,bench,mkts,rates,fxLabel,priceLabel,prevLabel:prevDate?`סגירה ${dm(prevDate)}`:(old.prevLabel||''),boiUsd:fx.boi?round(fx.boi.rate,4):(old.boiUsd||null),
    source:(Object.values(fetched.quotes||{}).some(q=>q&&q.src==='finnhub')?'Finnhub, ':'')+'Yahoo Finance'+(Object.values(fetched.quotes||{}).some(q=>q&&q.src==='nasdaq')?', Nasdaq':'')+(Object.values(fetched.quotes||{}).some(q=>q&&q.src==='stooq')?', Stooq':'')+', מאיה (הבורסה) לקרנות נאמנות, בנק ישראל',
    // updatedAt = the last time prices actually arrived; a run that got nothing keeps the old time, so the page can say the prices are late
    updatedAt:failed?(old.updatedAt||null):now.toISOString(), attemptAt:now.toISOString(), got, of:symbols.length,
    mktsAt:Object.keys(fetched.mkts||{}).length?now.toISOString():(old.mktsAt||null),
    usDate:usD, ilDate:ilD, lastTradeDay:[usD,ilD].sort().at(-1)||'', live:usLive||ilLive, lag, splits,
    errors:(fetched.errors||[]).slice(0,40),
    // 29.11: what Maya did in the last run that asked it (server/health.js watches it), and the last time it answered
    maya:(()=>{const m=fetched.maya, o=old.maya||null; if(!m||!(m.asked||m.cached))return o; return {...m,at:now.toISOString(),okAt:m.ok>0?now.toISOString():(o&&o.okAt)||null,failSince:m.ok>0||!m.fail?null:(o&&o.failSince)||now.toISOString()}})()};
}
const round=(x,n=2)=>{const k=Math.pow(10,n);return Math.round(x*k)/k};

// a name or symbol search across markets, for the page: symbol, name, exchange, type. Names are data, nothing more
// 24.11: a fund the source files under shares (a fund listed this week comes as "EQUITY"): its own name says what it is
export const fundByName=n=>/\b(ETF|ETN|ETP|UCITS)\b|^(ProShares|Direxion|GraniteShares|iShares|YieldMax|Leverage Shares|Roundhill|Defiance|Tradr|T-REX|REX Shares)\b/i.test(String(n||''));
export function searchParse(j){
  return ((j&&j.quotes)||[]).filter(x=>x&&x.symbol&&/^(EQUITY|ETF|MUTUALFUND|INDEX)$/.test(x.quoteType||''))
    .map(x=>{const name=String(x.longname||x.shortname||x.symbol).slice(0,80);
      return {sym:String(x.symbol).toUpperCase().slice(0,16),name,exch:String(x.exchDisp||x.exchange||'').slice(0,24),type:x.quoteType==='ETF'||(x.quoteType==='EQUITY'&&fundByName(name))?'etf':x.quoteType==='EQUITY'?'stock':x.quoteType==='INDEX'?'index':'fund'}});
}
export async function yahooSearch(q,{fetch:f=timedFetch,count=12}={}){
  const u=`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=${count}&newsCount=0&listsCount=0&enableFuzzyQuery=false`;
  const r=await f(u,{headers:{'user-agent':UA,accept:'application/json'}}); if(!r.ok)throw new Error('HTTP '+r.status);
  return searchParse(await r.json());
}
