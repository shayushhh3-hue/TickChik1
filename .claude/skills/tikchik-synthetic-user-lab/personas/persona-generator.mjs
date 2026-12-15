#!/usr/bin/env node
// The fixed population: 200 synthetic users from one seed. The same seed gives the same file, byte for byte.
// Nothing here is anybody's data: invented names, addresses at example.test only, invented holdings of real tickers.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

export const SKILL=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const CFG=JSON.parse(fs.readFileSync(path.join(SKILL,'config','population-config.json'),'utf8'));
export const POP_FILE=path.join(SKILL,'personas','population.json');
export const rng=seed=>{let a=seed>>>0; return()=>{a=(a+0x6D2B79F5)>>>0; let t=a; t=Math.imul(t^(t>>>15),t|1); t^=t+Math.imul(t^(t>>>7),t|61); return ((t^(t>>>14))>>>0)/4294967296}};
export const hashSeed=s=>parseInt(createHash('sha1').update(String(s)).digest('hex').slice(0,8),16);
const r2=v=>Math.round(v*100)/100;

const FIRST=['נועה','איתי','יעל','עומר','תמר','דניאל','מאיה','אורי','שירה','יונתן','רוני','אלון','הילה','גיא','ליאת','עידו','מיכל','אסף','קרן','ניר','ענבל','תומר','אביגיל','רועי','שני','אייל','נטע','עמית','דנה','בועז','סיגל','יובל','אורית','גלעד','רותם'];
const LAST=['כהן-לב','אברמוב','שטרן','בן-חיים','מזרחי-טל','גולדנברג','אוחיון','פרידלנד','נחמיאס','רוזנבלום','דהן-אור','וייסמן','אלמוג','קפלינסקי','סבג','טננבאום','חדד-רז','לנדאו','אשכנזי-גל','מרגלית','בירנבאום','זילבר','עטיה','הורוביץ','שושן','פלדמן-נוי','ביטון-שחר','גרינשפן','אזולאי','רבינוביץ'];
const SIZE={micro:[2000,10000],small:[10000,50000],medium:[50000,250000],large:[250000,1500000],xl:[1500000,12000000]};
const FEATURES=['overview','mine','plan','risk','news','alerts','history','forecast','compare','watch','search','reports','calendar','ratings','journal','settings','impact','stress','pots','mix'];
// the three levels: what each draws from (a value repeated is a value more likely)
const LV={
  beginner:{code:'B',profile:'new',
    style:['passive','passive','passive','index','index','dividend','active'],
    comp:['index_only','index_only','index_only','empty','unbalanced','unbalanced','cash_heavy','cash_heavy','tech_heavy','diversified','losers'],
    size:['micro','micro','micro','small','small','small','medium'],
    activity:['dormant','dormant','rare','rare','regular','checker','checker'],
    comprehension:['struggles','struggles','struggles','ok','ok'],features:[2,4],
    scenarios:['open_dashboard','check_value','understand_return','open_term_explainer','open_risk_calculator','search_for_a_screen']},
  intermediate:{code:'M',profile:'mid',
    style:['passive','index','dividend','growth','active','active'],
    comp:['diversified','diversified','tech_heavy','tech_heavy','unbalanced','losers','il_heavy','dividend','index_only','cash_heavy'],
    size:['small','small','medium','medium','medium','large'],
    activity:['dormant','rare','regular','regular','checker','checker'],
    comprehension:['struggles','ok','ok','ok','fluent'],features:[4,8],
    scenarios:['check_performance','browse_stocks_and_funds','check_exposure','read_news','use_alerts','compare_scenarios']},
  advanced:{code:'A',profile:'pro',
    style:['active','active','active','growth','growth','dividend','passive','trader'],
    comp:['diversified','diversified','diversified','tech_heavy','tech_heavy','losers','losers','unbalanced','il_heavy','dividend'],
    size:['medium','large','large','large','xl','xl'],
    activity:['rare','regular','regular','checker','checker','checker','dormant'],
    comprehension:['fluent','fluent','fluent','ok'],features:[7,12],
    scenarios:['check_concentration','analyse_sector_exposure','compare_scenarios','macro_event_impact','use_risk_measures','link_events_to_holdings']},
};
// rare edge cases are given to fixed places in the population, so every run has them
const EDGE_AT={huge_qty:[41,97,163],many_positions:[88,131,177,196],zero_qty:[9,57,104,150,188],unicode_name:[23,76,119,142,170],missing_price:[5,33,61,99,127,155,183]};

export function generate(seed=CFG.seed){
  const U=CFG.universe.map(([sym,name,group,ccy,px,prev])=>({sym,name,group,ccy,px,prev})), fx=CFG.usdIls;
  const users=[], combos=new Set(), base=new Date(CFG.baseDate+'T00:00:00Z');
  const monthBack=k=>{const d=new Date(base); d.setUTCMonth(d.getUTCMonth()-k); return d.toISOString().slice(0,7)};
  let gi=0;
  for(const [level,n] of Object.entries(CFG.counts)){const L=LV[level];
    for(let i=1;i<=n;i++,gi++){
      const id=`SYN-${L.code}-${String(i).padStart(3,'0')}`, r=rng(hashSeed(seed+'|'+id));
      const pick=a=>a[Math.floor(r()*a.length)], between=(a,b)=>a+r()*(b-a), int=(a,b)=>Math.floor(between(a,b+1));
      const sample=(a,k)=>{const c=[...a]; for(let j=c.length-1;j>0;j--){const q=Math.floor(r()*(j+1)); [c[j],c[q]]=[c[q],c[j]]} return c.slice(0,Math.min(k,c.length))};
      const split=k=>{const w=Array.from({length:k},()=>0.3+r()); const t=w.reduce((a,b)=>a+b,0); return w.map(x=>x/t)};
      // the combination of traits, different for every user
      let style,risk,horizon,hb,size,comp,activity,comprehension,key,tries=0;
      do{style=pick(L.style); risk=pick(level==='beginner'?['low','low','mid','mid','high']:level==='advanced'?['low','mid','high','high']:['low','mid','mid','high']);
        horizon=pick([1,2,3,5,7,10,15,20,25,30]); hb=horizon<=3?'short':horizon<=9?'medium':horizon<=19?'long':'very_long';
        size=pick(L.size); comp=pick(L.comp); activity=pick(L.activity); comprehension=pick(L.comprehension);
        key=[level,style,risk,hb,size,comp,activity,comprehension].join('|')}while(combos.has(key)&&++tries<500);
      if(combos.has(key))throw new Error('no unused combination of traits left for '+id);
      combos.add(key);
      const target=Math.round(between(...SIZE[size])), fractional=r()<0.3, scheme=r()<0.5?'one':'two';
      const acctOf=u=>scheme==='two'&&u.ccy==='USD'?'blink':'exc', by=g=>U.filter(u=>u.group===g);
      // ---- the holdings, by the kind of portfolio ----
      let picks=[], cashShare=between(0,0.08); const edge=[];
      const W=(list,share)=>{const w=split(list.length); list.forEach((u,j)=>picks.push([u,w[j]*share]))};
      if(comp==='empty'){cashShare=0; edge.push('empty_portfolio')}
      else if(comp==='index_only')W(sample([...by('etf'),...by('il')],int(1,4)),1);
      else if(comp==='tech_heavy'){const s=between(0.7,0.9); W(sample(by('tech'),int(4,8)),s); W(sample(U.filter(u=>u.group!=='tech'),int(1,3)),1-s)}
      else if(comp==='diversified'||comp==='losers'){const gs=sample(['tech','fin','health','cons','ind','etf','il','space'],int(5,7)); const first=gs.map(g=>pick(by(g))), more=sample(U.filter(u=>!first.includes(u)),int(comp==='losers'?0:3,comp==='losers'?4:7)); W([...first,...more],1)}
      else if(comp==='unbalanced'){const s=between(0.55,0.8), big=pick(U.filter(u=>u.group!=='il')); picks.push([big,s]); W(sample(U.filter(u=>u!==big),int(1,4)),1-s)}
      else if(comp==='il_heavy'){const s=between(0.6,0.85); W(sample(by('il'),int(2,4)),s); W(sample(U.filter(u=>u.group!=='il'),int(1,4)),1-s)}
      else if(comp==='dividend')W(sample(U.filter(u=>['KO','PG','JNJ','PFE','SCHD','XOM','MCD','JPM','BAC','WMT'].includes(u.sym)),int(5,9)),1);
      else if(comp==='cash_heavy'){cashShare=between(0.5,0.8); if(r()<0.2){edge.push('cash_only')}else W(sample(U,int(1,4)),1)}
      if(EDGE_AT.many_positions.includes(gi)&&comp!=='empty'){picks=[]; W(U,1); edge.push('many_positions')}
      const invest=target*(1-cashShare), costMult=()=>comp==='losers'?between(1.15,1.6):between(0.6,1.25);
      const positions=picks.map(([u,w])=>{const fxc=u.ccy==='USD'?fx:1, raw=invest*w/(u.px*fxc), qty=fractional&&u.ccy==='USD'?Math.max(0.0001,Math.round(raw*10000)/10000):Math.max(1,Math.round(raw));
        return {sym:u.sym,name:u.name,qty,ccy:u.ccy,acct:acctOf(u),group:u.group,costIls:Math.round(qty*u.px*fxc*costMult())}});
      if(positions.length&&comp!=='empty'){
        if(EDGE_AT.missing_price.includes(gi)){positions.push({sym:'ZZLAB',name:'נייר בלי מחיר (מעבדה)',qty:10,ccy:'USD',acct:acctOf({ccy:'USD'}),group:'tech',costIls:1000}); edge.push('missing_price')}
        if(EDGE_AT.zero_qty.includes(gi)){const u=U.find(x=>!positions.some(p=>p.sym===x.sym))||U[0]; positions.push({sym:u.sym,name:u.name,qty:0,ccy:u.ccy,acct:acctOf(u),group:u.group,costIls:0}); edge.push('zero_qty')}
        if(EDGE_AT.huge_qty.includes(gi)){const u=U.find(x=>x.sym==='TA90'), p=positions.find(x=>x.sym==='TA90'); if(p){p.qty=1e9; p.costIls=4.8e9}else positions.push({sym:u.sym,name:u.name,qty:1e9,ccy:'ILS',acct:'exc',group:'il',costIls:4.8e9}); edge.push('huge_qty')}
        if(EDGE_AT.unicode_name.includes(gi)){positions[0].name='שם עם "מירכאות" <script>alert(1)</script> ‮😀 O\'Brien'; edge.push('unicode_name')}
        if(r()<0.07){positions[positions.length>1?1:0].costIls=null; edge.push('null_cost')}
        if(positions.some(p=>!Number.isInteger(p.qty)))edge.push('fractional_qty');
        if(positions.length===1)edge.push('single_position');
      }
      const cashTotal=target*cashShare, usdPart=scheme==='two'&&cashTotal>0?between(0,0.6):0;
      const cash=[]; if(cashTotal>0){cash.push({acct:'exc',amount:r2(cashTotal*(1-usdPart)),ccy:'ILS'}); if(usdPart>0.05){cash.push({acct:'blink',amount:r2(cashTotal*usdPart/fx),ccy:'USD'}); edge.push('usd_cash')}}
      // ---- a made-up history: a deposit a month, a purchase per holding, a sale now and then for whoever trades ----
      const months=Math.max(3,Math.min(36,int(3,activity==='dormant'?10:36))), monthly=Math.max(100,Math.round(target/months/50)*50), actions=[];
      for(let k=months;k>=1;k--)actions.push({date:monthBack(k)+'-10',type:'deposit',amountIls:monthly,ccy:'ILS',is_synthetic:true});
      positions.forEach((p,j)=>{if(!p.qty)return; const fxc=p.ccy==='USD'?fx:1; actions.push({date:monthBack(1+((j*5+i)%months))+'-12',type:'buy',sym:p.sym,qty:p.qty,px:p.costIls==null?null:r2(p.costIls/p.qty/fxc),ccy:p.ccy,acct:p.acct,is_synthetic:true})});
      if((style==='active'||style==='trader')&&positions.length>1)for(let k=0;k<int(1,style==='trader'?6:3);k++){const u=pick(U), q=int(1,20); actions.push({date:monthBack(int(1,months))+'-20',type:'sell',sym:u.sym,qty:q,px:r2(u.px*between(0.8,1.15)),ccy:u.ccy,acct:acctOf(u),is_synthetic:true})}
      actions.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
      // ---- how this person uses the site ----
      const perWeek={dormant:0.2,rare:1,regular:4,checker:21}[activity], slow=comprehension==='struggles'?2.2:comprehension==='ok'?1.3:1;
      const usage={sessionsPerWeek:perWeek,actionsPerSession:activity==='checker'?[3,7]:activity==='dormant'?[1,3]:[4,12],thinkMs:[Math.round(1500*slow),Math.round(9000*slow)],
        abandonRate:r2(comprehension==='struggles'?between(0.2,0.45):between(0.02,0.15)),errorRate:r2(comprehension==='struggles'?between(0.15,0.35):comprehension==='ok'?between(0.05,0.15):between(0.01,0.06)),
        repeatRate:r2(activity==='checker'?between(0.4,0.7):between(0.05,0.25)),device:r()<0.75?'phone':'desktop'};
      const known=sample(FEATURES.slice(2),int(...L.features)); usage.favoriteScreens=['overview','mine',...known.slice(0,3)];
      const behaviourEdges=[]; if(usage.abandonRate>0.2)behaviourEdges.push('abandons_flow'); if(usage.errorRate>0.15)behaviourEdges.push('wrong_input'); if(activity==='checker')behaviourEdges.push('reloads_repeatedly'); if(r()<0.15)behaviourEdges.push('two_devices_at_once'); if(r()<0.1)behaviourEdges.push('double_submit');
      const first=FIRST[gi%FIRST.length], last=LAST[(gi+3*Math.floor(gi/FIRST.length))%LAST.length];   // no two users share a full name
      users.push({
        id,index:gi,is_synthetic:true,name:first+' '+last,first,last,email:`${id.toLowerCase()}@${CFG.emailDomain}`,
        level,financialKnowledge:comprehension,style,risk,horizonYears:horizon,horizonBand:hb,sizeTier:size,targetIls:target,composition:comp,activity,traitKey:key,
        accounts:scheme==='two'?['exc','blink']:['exc'],positions,cash,actions,
        preferences:{currencyView:scheme==='two'&&r()<0.3?'USD':'ILS',hideSums:r()<0.12,fractional,monthlyDepositIls:monthly,ratePct:int(4,9),
          rules:{maxPos:pick([10,15,20,25]),maxGroup:pick([30,40,50,60]),stopLoss:pick([10,15,20,25]),drift:pick([3,5,10]),minHoldMonths:pick([0,6,12,24]),maxUsd:pick([60,80,90,100])},notifications:{push:false,mail:false}},
        usage,knownFeatures:['overview','mine',...known],typicalScenarios:L.scenarios,edgeCases:[...edge,...behaviourEdges],
      });
    }}
  const stats=statsOf(users);
  return {meta:{seed,baseDate:CFG.baseDate,count:users.length,distribution:stats.level,checksum:createHash('sha256').update(JSON.stringify(users)).digest('hex'),note:'synthetic: no real person, no real portfolio'},users};
}

export function statsOf(users){const c={}, add=(k,v)=>{(c[k]||(c[k]={}))[v]=((c[k]||{})[v]||0)+1};
  for(const u of users){add('level',u.level); add('style',u.style); add('risk',u.risk); add('size',u.sizeTier); add('composition',u.composition); add('activity',u.activity); add('comprehension',u.financialKnowledge); for(const e of u.edgeCases)add('edge',e)}
  return c}

// the facts the lab promises about its population; every run checks them before it starts
export function validate(pop){
  const U=pop.users, problems=[], uniq=f=>new Set(U.map(f)).size, s=statsOf(U);
  if(U.length!==200)problems.push(`${U.length} users, not 200`);
  for(const [k,n] of Object.entries(CFG.counts))if((s.level[k]||0)!==n)problems.push(`${s.level[k]||0} ${k}, not ${n}`);
  if(uniq(u=>u.id)!==U.length)problems.push('an id appears twice');
  if(uniq(u=>u.email)!==U.length)problems.push('an address appears twice');
  if(uniq(u=>u.name)!==U.length)problems.push('a name appears twice');
  if(uniq(u=>u.traitKey)!==U.length)problems.push('two users share one combination of traits');
  if(U.some(u=>u.is_synthetic!==true))problems.push('a user is not marked is_synthetic');
  if(U.some(u=>!u.email.endsWith('@'+CFG.emailDomain)))problems.push('an address outside '+CFG.emailDomain);
  if(U.some(u=>u.actions.some(a=>a.is_synthetic!==true)))problems.push('an action is not marked is_synthetic');
  for(const [k,min] of Object.entries(CFG.minimums)){const [g,v]=k.split('.'); if(((s[g]||{})[v]||0)<min)problems.push(`only ${(s[g]||{})[v]||0} of ${k} (at least ${min})`)}
  if(createHash('sha256').update(JSON.stringify(U)).digest('hex')!==pop.meta.checksum)problems.push('the checksum does not match the users');
  return {ok:!problems.length,problems,stats:s};
}

// the population the lab runs with: generated now from the seed, and compared with the saved file (which must be the same)
export function loadPopulation(){
  const pop=generate(), v=validate(pop); let saved=null; try{saved=JSON.parse(fs.readFileSync(POP_FILE,'utf8'))}catch(e){}
  return {pop,valid:v,savedMatches:!!saved&&saved.meta.checksum===pop.meta.checksum,saved:!!saved};
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
  const a=generate(), b=generate(), v=validate(a);
  if(a.meta.checksum!==b.meta.checksum){console.error('two runs of one seed differ'); process.exit(1)}
  if(!process.argv.includes('--check'))fs.writeFileSync(POP_FILE,JSON.stringify(a,null,1)+'\n');
  console.log(JSON.stringify({file:path.relative(process.cwd(),POP_FILE),count:a.users.length,distribution:a.meta.distribution,checksum:a.meta.checksum.slice(0,16),valid:v.ok,problems:v.problems,stats:v.stats},null,1));
  process.exit(v.ok?0:1);
}
