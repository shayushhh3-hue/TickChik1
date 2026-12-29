// 29.12 (the owner: "שקט חשוד": a company of the portfolio with no news for a month or more): once a morning, when each held
// US company was last named in an article. Kept in research/quiet as {by:{SYM:{last,at}}}: last = the newest article that
// names it (null: none in half a year), at = when it was checked. A security whose check failed keeps its old line, and the
// page trusts a line for four days: a source that is down is never told as a quiet company. Tel Aviv shares and funds are
// not covered (Finnhub's company news has only US companies). A partner gets their own securities (store.js partnerView)
import {fhKey, fhCompanyNews} from './finnhub.js';
import {knownSyms} from './about.js';
import {saidIn, symNames} from './newsx.js';

export const QUIET_DOC='research/quiet', QUIET_DAYS=30;
export function heldCompanies(store,known=knownSyms()){
  const out=new Set(), add=P=>{for(const x of ((P&&P.positions)||[]))if(x&&known.has(x.sym))out.add(x.sym)};
  add(store.getDoc('portfolio/main').data);
  for(const p of store.pathsUnder('data/users'))if(/\/portfolio$/.test(p))add(store.getDoc(p).data);
  return [...out].sort()}
export async function quietTask(store,{log=()=>{},fetch:f=globalThis.fetch,now=new Date(),known,news=null}={}){
  if(!news&&!fhKey()){log('quiet: no Finnhub key'); return null}
  const get=news||((s,days)=>fhCompanyNews(s,{fetch:f,now,days,n:250})), NM=symNames(), old=(store.getDoc(QUIET_DOC).data||{}).by||{}, by={}; let ok=0, fail=0;
  const kept=((store.getDoc('research/news').data||{}).items||[]).filter(x=>x&&!x.topic);
  for(const s of heldCompanies(store,known)){
    const newest=L=>L.filter(a=>a&&a.at&&saidIn(`${a.title||''} ${a.sum||''}`,s,NM.get(s))).map(a=>a.at).sort().pop()||null;
    try{const mine=newest(kept.filter(x=>(x.syms||[]).includes(s)));
      const last=mine||newest(await get(s,QUIET_DAYS))||newest(await get(s,180));
      by[s]={last,at:now.toISOString()}; ok++}
    catch(e){fail++; if(old[s])by[s]=old[s]}}
  store.setDoc(QUIET_DOC,{by,updatedAt:now.toISOString()});
  log(`quiet: ${ok} companies checked, ${fail} failed`); return {ok,fail}}
