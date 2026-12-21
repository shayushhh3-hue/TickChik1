// 21.12 (the audit, F05: "Finnhub 429"): one minute's budget for every call to Finnhub in this process. Before, the price
// run asked Finnhub for every US ticker six at a time, apart from the paced client of server/finnhub.js (the figures and the
// news), and together they passed the free plan's 60 calls a minute: the news run of 20.12 got 429 on AMZN, CAT, GOOGL...
// Now both count in one window: the paced client waits for a place (fhTake(true)); a price takes a place only while the
// window has room left for the paced client (PX_MAX), otherwise that ticker goes to Yahoo at once, without waiting.
export const FH_MIN=55, PX_MAX=35, WIN=60e3;
const T=[];
const trim=now=>{while(T.length&&now-T[0]>=WIN)T.shift()};
export function fhUsed(now=Date.now()){trim(now); return T.length}
export function fhTryTake(max=FH_MIN,now=Date.now()){trim(now); if(T.length>=max)return false; T.push(now); return true}
export async function fhTake(sleep=ms=>new Promise(r=>setTimeout(r,ms))){
  for(;;){const now=Date.now(); trim(now); if(T.length<FH_MIN){T.push(now); return} await sleep(Math.max(50,WIN-(now-T[0])+5))}}
export const _resetGate=()=>{T.length=0};
