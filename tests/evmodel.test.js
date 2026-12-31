// 5.12 the owner's model of an event (server/evmodel.js, server/intraday.js): the session a piece of news belongs to, the
// event study (abnormal return, duration, half-life), the book of patterns and ties, the attachment, the moves from the
// news' own minute. No network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {anchorDay, arPath, durationOf, halfLife, patOf, cleanPat, cleanWho, modelBook, patBacktest, patSizeTest, attachOf, durOf, patStatOf, patEndTest, endHe, linkTest, srcKindOf, volOf, PATTERNS, PAT_HE} from '../server/evmodel.js';
import {intraMove, intraTask, intraKey, INTRA_DOC} from '../server/intraday.js';
import {cleanX, newsPrompt, newsArchive, arcOutcomes, newsScore, ARC} from '../server/newsx.js';

// 80 trading days (weekdays) from 2026-08-03; a quiet share that follows its index, with moves set by hand
const days=(()=>{const out=[]; let t=Date.parse('2026-08-03T12:00:00Z'); while(out.length<80){const d=new Date(t); if(d.getUTCDay()>=1&&d.getUTCDay()<=5)out.push(d.toISOString().slice(0,10)); t+=864e5} return out})();
const series=(moves={},vol={})=>{const c=[100], v=[1000]; for(let i=1;i<days.length;i++){const r=moves[days[i]]!=null?moves[days[i]]:(i%2?0.4:-0.4); c.push(c[i-1]*(1+r/100)); v.push(vol[days[i]]||1000)} return {d:days,c,v}};
const flat={d:days,c:days.map(()=>50)};

test('5.12 the session of a piece of news: after the close it is the next day, by the market\'s own clock', ()=>{
  assert.equal(anchorDay('2026-12-01T15:00:00Z'),'2026-12-01','10:00 in New York: that day');
  assert.equal(anchorDay('2026-12-01T21:30:00Z'),'2026-12-02','16:30 in New York: the next session');
  assert.equal(anchorDay('2026-12-02T01:00:00Z'),'2026-12-02','the evening before, in New York: the day that follows');
  assert.equal(anchorDay('2026-11-27T18:30:00Z'),'2026-11-28','an early close (13:00)');
  assert.equal(anchorDay('2026-12-01T12:00:00Z',true),'2026-12-01'); assert.equal(anchorDay('2026-12-01T16:00:00Z',true),'2026-12-02','Tel Aviv closed at 17:30');
  assert.equal(anchorDay('',false),null); assert.equal(anchorDay('nonsense'),null);
});

test('5.12 the event study: the abnormal return, how long the effect lasted, the half-life', ()=>{
  const D=days[70], C=series({[days[70]]:6,[days[71]]:3,[days[72]]:0.4,[days[73]]:-0.4},{[days[70]]:4000}), P=arPath(C,flat,D);
  assert.equal(P.day0,D); assert.ok(P.sd>0.3&&P.sd<0.5,'the usual day is 0.4%'); assert.equal(P.ar[0],6); assert.equal(P.vr[0],4);
  assert.deepEqual(durationOf(P),{state:'done',days:2},'two days out of the usual, then two quiet ones');
  assert.equal(durationOf(arPath(series(),flat,D)).state,'quiet','no reaction out of the usual');
  assert.equal(durationOf(arPath(series({[days[79]]:6}),flat,days[79])).state,'on','the last close is still out of the usual');
  assert.equal(durationOf(arPath(C,flat,'2027-01-01')).state,'wait'); assert.equal(arPath(C,flat,days[0]),null,'no close before the day');
  // against the benchmark: the index made the same move, so nothing is abnormal
  const B=series({[days[70]]:6}); assert.ok(Math.abs(arPath(series({[days[70]]:6}),B,D).ar[0])<0.01);
  assert.equal(halfLife([4,1.6,0.9,0.8]),0.7,'3.2 above the usual, 0.8 a day later: half was passed within the first day'); assert.equal(halfLife([0.9,0.8]),null,'no reaction'); assert.equal(halfLife([4,3.9,3.8]),null,'not within the window');
});

test('5.12 the pattern of a reading: the reader\'s own from the closed list, else by its kind and direction', ()=>{
  assert.equal(cleanPat('exec_scandal'),'exec_scandal'); assert.equal(cleanPat('made_up'),null); assert.ok(PATTERNS.every(k=>PAT_HE[k]));
  assert.equal(patOf({type:'earnings',dir:'pos'}),'earn_beat'); assert.equal(patOf({type:'earnings',dir:'unclear'}),null);
  assert.equal(patOf({type:'management',dir:'neg',he:'מנכ״ל החברה התפטר'}),'exec_change'); assert.equal(patOf({type:'management',dir:'neg'},'CEO arrested in fraud probe'),'exec_scandal');
  assert.equal(patOf({type:'macro_rates',dir:'pos'},'Fed cuts rates'),'rate_cut'); assert.equal(patOf({type:'other',pat:'cyber'}),'cyber');
  assert.deepEqual(cleanWho([{n:'Jensen Huang',r:'ceo'},{n:'jensen huang',r:'exec'},{n:'Donald Trump',r:'king'},{n:'x'}]),[{n:'Jensen Huang',r:'ceo'},{n:'Donald Trump',r:'public'}]);
  assert.equal(srcKindOf({type:'earnings'}),'fin'); assert.equal(srcKindOf({type:'geo'}),'news'); assert.equal(volOf('crit'),'mega'); assert.equal(volOf('imp'),'mid'); assert.equal(volOf('info'),'routine');
  const x=cleanX({he:'כותרת',what:'מה קרה',pat:'exec_scandal',who:[{n:'Elon Musk',r:'ceo'}]}); assert.equal(x.pat,'exec_scandal'); assert.deepEqual(x.who,[{n:'Elon Musk',r:'ceo'}]);
  assert.equal(cleanX({he:'כותרת',what:'מה קרה',pat:'nope'}).pat,undefined);
  const p=newsPrompt([{title:'t',sum:''}]); assert.match(p,/22\. pat:/); assert.match(p,/exec_scandal = שערורייה אישית/); assert.match(p,/23\. who:/); assert.match(p,/"pat":null,"who":\[\]/);
});

test('5.12 the book: patterns and ties from the archive and the closes; the attachment and the duration of one event', ()=>{
  const s=new Store(':memory:'), big={}, ev=[15,25,35,45,55,65].map(i=>days[i]); for(const d of ev)big[d]=5;
  s.setDoc('quotes/c_NVDA',series(big)); s.setDoc('quotes/c_AAPL',series()); s.setDoc('quotes/c_IDX_SPX',flat);
  const A=(d,i,o={})=>({a:{id:'a'+i,at:d+'T15:00:00Z',title:'Nvidia beats',syms:['NVDA']},x:{he:'דוח',type:'earnings',level:'crit',dir:'pos',cert:'fact',kind:'news',ev:'nv-'+i,aff:[{sym:'NVDA',how:'direct',dir:'pos'},{sym:'AAPL',how:'competitor',dir:'neg'}],who:[{n:'Jensen Huang',r:'ceo'}],...o}});
  newsArchive(s,ev.map((d,i)=>A(d,i)).concat([A(ev[0],'dup',{ev:'nv-0'}),A(ev[1],'rules',{ev:'nv-r',rules:true})]),{now:new Date(days[79]+'T20:00:00Z')});
  const it=s.listDocs('research/newsarc').flatMap(r=>r.data.items); assert.ok(it.every(x=>x.pat==='earn_beat'),'the archive keeps the pattern'); assert.deepEqual(it[0].who,[{n:'Jensen Huang',r:'ceo'}]);
  const B=modelBook(s,{now:new Date(days[79]+'T20:00:00Z')});
  assert.equal(B.pats.earn_beat.n,6,'six events: the second article of one event and the reading by rules are not counted'); assert.equal(B.pats.earn_beat.he,'דוח טוב מהצפוי'); assert.equal(B.pats.earn_beat.up,100);
  assert.ok(B.pats.earn_beat.z0>2,'the first day is many times the usual one'); assert.ok(B.pats.earn_beat.hl!=null&&B.pats.earn_beat.hl<=1);
  assert.ok(B.att['NVDA|w:jensen huang'].z>2); assert.ok(B.att['NVDA|h:direct'].n===6); assert.ok(B.att['AAPL|h:competitor'].z<1.5,'the competitor did not move on those days');
  // the attachment: by the person first, then by the kind of tie, a rule only with no history
  const w=attachOf(B,'NVDA',{who:[{n:'Jensen Huang',r:'ceo'}],rel:'direct'}); assert.equal(w.lv,'strong'); assert.equal(w.by,'who'); assert.match(w.why,/6 אירועים קודמים של Jensen Huang/);
  assert.equal(attachOf(B,'AAPL',{how:'competitor',rel:'indirect',s:2}).lv,'weak','learned: weak, whatever the rule would say'); assert.equal(attachOf(B,'AAPL',{how:'competitor',rel:'indirect'}).by,'data');
  const r=attachOf(B,'XOM',{rel:'indirect',s:2}); assert.equal(r.by,'rule'); assert.equal(r.lv,'mid'); assert.equal(attachOf(null,'XOM',{rel:'direct'}).lv,'strong');
  // the duration of one event, with the pattern's usual half-life beside it
  const d=durOf(B,'earn_beat',s.getDoc('quotes/c_NVDA').data,flat,ev[5]); assert.equal(d.state,'done'); assert.equal(d.days,1); assert.match(d.he,/דעכה אחרי יום מסחר אחד/); assert.match(d.typ,/6 אירועים קודמים/);
  assert.equal(durOf(B,null,null,null,ev[5]).state,'wait');
});

test('5.12 from the news\' own minute: the last price before it, half an hour, two hours, the session\'s close', async()=>{
  // five-minute bars of 1.12.2026 in New York (09:30 is 14:30 UTC): 100 until the news at 15:02 UTC, then a step up every bar
  const t0=Date.parse('2026-12-01T14:30:00Z')/1000, t=[], c=[]; for(let i=0;i<90;i++){t.push(t0+i*300); c.push(i<6?100:Math.min(110,100+(i-5)))}   // 14:30 .. 21:55 UTC (the session ends 21:00)
  const ts=Date.parse('2026-12-01T15:02:00Z'), m=intraMove({t,c},ts);
  assert.equal(m.p0,100,'the bar that ended at 15:00'); assert.equal(m.m30,6,'15:30: six bars later'); assert.equal(m.m120,10); assert.equal(m.eod,10,'the close of that day\'s session'); assert.equal(m.day,'2026-12-01');
  assert.equal(intraMove({t,c},Date.parse('2026-12-01T14:00:00Z')),null,'no price before the news');
  assert.equal(intraMove({t:t.slice(0,20),c:c.slice(0,20)},ts).eod,null,'the session is not over in the bars');
  // the run: only pairs with a relation, one measurement each, the index beside it; a refusal ends the run
  const s=new Store(':memory:'), first='2026-12-01T15:02:00.000Z', now=new Date('2026-12-02T10:00:00Z'); let calls=[];
  s.setDoc('research/impact',{events:[{k:'ev:x',first,rels:{NVDA:{rel:'direct'},AAPL:{rel:'none'},'5112345':{rel:'indirect'}}}]});
  const bars=async tk=>{calls.push(tk); return {t,c:tk==='SPY'?c.map(()=>50):c}};
  const r=await intraTask(s,{now,bars}); assert.equal(r.measured,1); assert.deepEqual(calls,['NVDA','SPY']);
  const o=s.getDoc(INTRA_DOC).data.by[intraKey('NVDA',first)]; assert.equal(o.eod,10); assert.equal(o.beod,0); assert.equal(o.m30,6);
  calls=[]; await intraTask(s,{now,bars}); assert.deepEqual(calls,[],'measured once');
  const s2=new Store(':memory:'); s2.setDoc('research/impact',{events:[{k:'ev:x',first,rels:{NVDA:{rel:'direct'}}}]});
  const r2=await intraTask(s2,{now,bars:async()=>{throw Object.assign(new Error('HTTP 429'),{rate:true})}}); assert.equal(r2.stop,'rate-limited'); assert.equal(r2.measured,0);
});

test('5.12 the scoreboard by the minute of the news: news after the close is measured from that close, and an old measure is redone', ()=>{
  const s=new Store(':memory:'), i=55, now=new Date(days[79]+'T20:00:00Z'), p=ARC+'/'+days[i].slice(0,7);   // the share rose 8% on the day, the news came after the close, the next day it fell 2%
  s.setDoc('quotes/c_NVDA',series({[days[i]]:8,[days[i+1]]:-2}));
  newsArchive(s,[{a:{id:'late',at:days[i]+'T21:30:00Z',title:'t',syms:['NVDA']},x:{he:'h',type:'earnings',level:'imp',dir:'pos',cert:'fact',aff:[{sym:'NVDA',how:'direct',dir:'pos'}]}}],{now});
  const d=s.getDoc(p).data; d.items[0].out.NVDA={d0:days[i-1],p0:1,r1:8,r5:8,r20:8}; s.setDoc(p,d);   // as it was measured before: from the close before the day
  arcOutcomes(s,{now}); const o=s.getDoc(p).data.items[0].out.NVDA;
  assert.equal(o.d0,days[i],'the base is the close the news came after'); assert.equal(o.r1,-2); assert.equal(o.t,1);
  const sc=newsScore(s,{now}); assert.equal(sc.calls,1); assert.equal(sc.h[1].hit,0,'"positive" was said, the share fell after it'); assert.equal(sc.recent[0].day,days[i],'shown by the day it was published');
  assert.equal(arcOutcomes(s,{now}).filled,0,'measured once');
});

test('6.12 AI_OFF: the server drops the key before anything can ask Claude', async()=>{
  const {createApp, aiOff}=await import('../server/index.js'), was={k:process.env.ANTHROPIC_API_KEY,o:process.env.AI_OFF}, mk=()=>createApp({store:new Store(':memory:'),siteDir:new URL('../site',import.meta.url).pathname,jobs:false});
  try{process.env.ANTHROPIC_API_KEY='sk-test'; delete process.env.AI_OFF; mk(); assert.equal(process.env.ANTHROPIC_API_KEY,'sk-test','unset: the key stays');
    process.env.AI_OFF='0'; assert.equal(aiOff(),false); process.env.AI_OFF='1'; mk(); assert.equal(process.env.ANTHROPIC_API_KEY,undefined)}
  finally{for(const [n,v] of [['ANTHROPIC_API_KEY',was.k],['AI_OFF',was.o]]){if(v==null)delete process.env[n]; else process.env[n]=v}}
});

test('6.12 PULL_OFF: a pulling job is not started by the clock or by the server; by name from the management center it still is', async()=>{
  const {startJobs, PULLS, pullOff, SCHEDULE}=await import('../server/jobs.js'), ran=[], lines=[], wait=()=>new Promise(r=>setTimeout(r,60));
  const J=startJobs(new Store(':memory:'),{log:(...a)=>lines.push(a.join(' ')),every:1e9,paused:PULLS,schedule:[{name:'prices',when:()=>true,run:async()=>{ran.push('prices')}},{name:'backup',when:()=>true,run:async()=>{ran.push('backup')}}]});
  await wait(); assert.deepEqual(ran,['backup']); assert.ok(lines.some(l=>/paused \(PULL_OFF\): prices$/.test(l)),lines.join(' | '));
  assert.equal(J.run('prices'),false,'the server itself (a portfolio saved, a start)'); assert.equal(J.run('prices','שי'),true); await wait(); assert.deepEqual(ran,['backup','prices']); J.stop();
  assert.equal(pullOff({PULL_OFF:'1'}),true); assert.equal(pullOff({}),false); assert.equal(pullOff({PULL_OFF:'0'}),false);
  assert.ok([...PULLS].every(n=>SCHEDULE.some(j=>j.name===n)),'every paused name is a job'); for(const n of ['nightly','morning','backup','live','consist','monthly','weekly'])assert.ok(!PULLS.has(n),n+' stays');
});

test('6.12 PULL_OFF: the health of the data says "off" for what was paused, so no incident is opened about it', async()=>{
  const {healthCheck}=await import('../server/health.js'), s=new Store(':memory:'), now=new Date('2026-12-08T12:00:00Z');
  s.setDoc('quotes/latest',{updatedAt:'2026-12-06T18:00:00Z',prices:{NVDA:1}}); s.setMeta('jobs',JSON.stringify({prices:{ok:false,at:'2026-12-06T18:00:00Z',err:'x'},backup:{ok:false,at:'2026-12-06T18:00:00Z',err:'x'}}));
  const of=(env,k)=>healthCheck(s,{env,now,save:false}).items.find(i=>i.key===k).state;
  assert.notEqual(of({},'prices'),'off'); assert.equal(of({PULL_OFF:'1'},'prices'),'off'); assert.equal(of({PULL_OFF:'1'},'job:prices'),'off'); assert.equal(of({PULL_OFF:'1'},'job:backup'),'bad','a backup that failed is still a fault');
});

// 7.12 the history of events (server/evhist.js): the companies' SEC filings and the Fed's rate changes, measured the same way
test('7.12 the history of events: filings and the Fed into cases, the book by side with the day and the month', async()=>{
  const {filingPat, rateChanges, evhistTask, epsSurprises, HIST, FED_DOC}=await import('../server/evhist.js');
  const {SCORE_DOC}=await import('../server/newsx.js');
  assert.equal(filingPat('8-K','2.02,9.01'),'earn'); assert.equal(filingPat('8-K','2.02,1.05'),'cyber','a cyber attack outweighs the report');
  assert.equal(filingPat('8-K','5.02'),'board_change'); assert.equal(filingPat('8-K','9.01'),null); assert.equal(filingPat('8-K/A','1.05'),null,'an amendment is not news');
  assert.equal(filingPat('SC 13D'),'activist'); assert.equal(filingPat('NT 10-Q'),'late_filing'); assert.equal(filingPat('10-Q'),null);
  assert.deepEqual(rateChanges('d,v\n2008-10-29,1.5\n2008-10-30,1.5\n2008-12-15,1.0','d,v\n2008-12-16,0.25\n2015-12-17,0.5').map(x=>x.p),['rate_cut_big','rate_cut_big','rate_hike'],'the old target, then the range\'s top');
  // twenty years of weekdays; the share follows the index, with its own moves on the filings' days
  const D=[]; for(let t=Date.parse('2000-01-03T12:00:00Z');D.length<5200;t+=864e5){const d=new Date(t); if(d.getUTCDay()%6)D.push(d)}
  const iso=D.map(d=>d.toISOString().slice(0,10)), ev={[iso[5000]]:6,[iso[5050]]:-5,[iso[5100]]:4,[iso[5150]]:-8};
  const px=jump=>{const c=[100]; for(let i=1;i<D.length;i++)c.push(c[i-1]*(1+((jump&&ev[iso[i]])||(i%2?0.5:-0.5)*(jump?1.2:1))/100)); return c};
  const chart=c=>({chart:{result:[{meta:{gmtoffset:0},timestamp:D.map(d=>Math.floor(d.getTime()/1000)),indicators:{quote:[{close:c}]}}]}});
  const fed='d,v\n'+Array.from({length:22},(_,i)=>`${iso[300+i*150]},${i%2?5:5.25}`).join('\n');
  const at=i=>iso[i]+'T15:00:00.000Z';
  const sub={sic:'3674',filings:{recent:{form:['8-K','8-K','SC 13D','SC 13D','4','8-K'],items:['2.02,9.01','1.05','','','','3.01'],accessionNumber:['a1','a2','a3','a4','a5','a6'],acceptanceDateTime:[at(5000),at(5050),at(5100),at(5100),at(5100),at(5150)],
    filingDate:[iso[5000],iso[5050],iso[5100],iso[5100],iso[5100],iso[5150]]}}};
  // sixteen quarters of earnings per share, the last ending a month before the report: steady, then a jump (and a later
  // restatement of it, which the day did not know)
  const qd=k=>new Date(Date.parse(iso[5000])-30*864e5-k*91*864e5).toISOString().slice(0,10);
  const eps=Array.from({length:16},(_,k)=>({start:qd(k+1),end:qd(k),val:k?1+(k%3)*0.02:2,filed:qd(k-0.3),form:'10-Q'})).concat({start:qd(1),end:qd(0),val:0.5,filed:qd(-9),form:'10-Q/A'});
  assert.deepEqual(epsSurprises(eps).pop(),{e:qd(0),s:'hi'}); assert.deepEqual(epsSurprises([]),[]);
  // 14.12 the analysts' estimates are kept as first seen: a report with no estimate is left out, a later correction changes nothing
  {const {keepEstimates, EST_DOC}=await import('../server/evhist.js'), es=new Store(':memory:');
    assert.equal(keepEstimates(es,{AAA:[{date:'2026-10-29',eps:2,est:1.8,rev:50,revE:48},{date:'2026-07-30',eps:1,est:null}],'BRK.B':[{date:'2026-11-02',eps:5,est:4}]},['AAA','BRK-B','ZZZ']),2);
    assert.equal(keepEstimates(es,{AAA:[{date:'2026-10-29',eps:2.1,est:1.9}]},['AAA']),0);
    const E=es.getDoc(EST_DOC).data; assert.deepEqual(E.by.AAA,{'2026-10-29':{a:2,e:1.8,rev:50,revE:48}}); assert.deepEqual(E.by['BRK-B'],{'2026-11-02':{a:5,e:4}}); assert.equal(E.n,2)}
  // the full-text search: two smaller companies with a listing notice (one no longer traded), and one with no ticker today
  const fts={hits:{hits:['0000000002','0000000003','0000000009'].map(c=>({_source:{ciks:[c],items:['3.01','9.01']}}))}};
  const J=v=>({ok:true,status:200,json:async()=>v,text:async()=>typeof v==='string'?v:JSON.stringify(v)});
  const f=async u=>u.includes('efts.sec.gov')?J(fts):u.includes('%5EGSPC')?J(chart(px(false))):(u.includes('/chart/AAA?')||u.includes('/chart/SML?'))?J(chart(px(true))):u.includes('fredgraph')?J(fed)
    :u.includes('submissions')?J(sub):u.includes('companyconcept')&&u.includes('Diluted')?J({units:{'USD/shares':eps}}):u.includes('/a3-index')?J('ACME (Subject) <acronym>CIK</acronym>: <a>0000000001</a>'):u.includes('/a4-index')?J('OTHER (Subject) CIK: 0000000009'):{ok:false,status:404};
  const s=new Store(':memory:'), now=new Date('2020-02-01T12:00:00Z'); s.setDoc('research/secmap',{map:{AAA:1,SML:2,GONE:3},updatedAt:now.toISOString()}); s.setDoc(SCORE_DOC,{at:'x',h:{5:{n:3}}});
  const st=await evhistTask(s,{fetch:f,now,syms:['AAA','ZZZ'],pause:0});
  assert.equal(st.companies,2); assert.equal(st.fed,21); assert.equal(st.left,0,'a company with no SEC number, or no prices, is not asked again for months');
  assert.equal(st.wide,2); assert.equal(st.gone,1); assert.equal(s.getDoc(HIST+'/GONE').data.why,'no prices'); assert.ok(s.getDoc(HIST+'/_wide').data.at,'every search done');
  assert.equal(s.getDoc(HIST+'/AAA').data.sic,'3674','the industry is kept, for the links between companies');
  const C=s.getDoc(HIST+'/AAA').data.cases; assert.deepEqual(C.map(c=>c.p),['earn_up','cyber','activist','listing_move'],'the 13D about another company is left out; a large company: a listing notice is a move');
  assert.deepEqual(s.getDoc(HIST+'/SML').data.cases.map(c=>c.p),['cyber','delisting'],'a smaller company: the rare patterns alone, and its listing notice is a warning');
  assert.equal(C[0].ar[0],6.5,'six percent on a day the index lost half of one'); assert.equal(C[0].ar.length,21); assert.equal(C[0].s,'hi','the report carries its surprise'); assert.equal(C[1].s,undefined);
  assert.ok(s.getDoc(FED_DOC).data.cases.every(c=>/^rate_(cut|hike)$/.test(c.p)));
  // the book: five cases of a pattern make it, with its side, the day and the month
  s.setDoc(HIST+'/BBB',{cases:Array.from({length:5},(_,i)=>({p:'cyber',d:iso[4000+i*30],sd:1,ar:Array.from({length:21},(_,k)=>k?-0.1:-3)}))});
  s.setDoc(HIST+'/CCC',{cases:Array.from({length:5},(_,i)=>({p:'board_change',d:iso[4000+i*30],sd:1,ar:[0.2,0.1]}))});
  const B=modelBook(s,{now}); assert.equal(B.pats.cyber.n,7); assert.equal(B.pats.cyber.dir,'neg'); assert.equal(B.pats.cyber.he,'פריצת סייבר או תקלה גדולה');
  assert.equal(B.pats.cyber.n20,7); assert.ok(B.pats.cyber.car20<-3,'the month adds to the day'); assert.equal(B.pats.board_change.he,'שינוי בהנהלה או בדירקטוריון');
  assert.equal(B.pats.board_change.dir,undefined,'either side'); assert.equal(B.pats.board_change.car20,undefined,'no month measured'); assert.equal(B.pats.rate_cut.n,11); assert.equal(B.past,4+2+5+5+21);
  assert.equal(s.getDoc(SCORE_DOC).data.h[5].n,3,'the record is kept, the patterns are added to it'); assert.ok(s.getDoc(SCORE_DOC).data.pats.rate_hike);
  // 28.12 a night with no company to ask still builds the book (and so trains the model) once its training is a day old
  {const st3=await evhistTask(s,{fetch:f,now:new Date(now.getTime()+864e5),syms:['AAA','ZZZ'],pause:0});
    assert.equal(st3.companies,0); assert.equal(st3.fed,undefined); assert.ok(st3.pats>0,'the book is built on a night with nothing new')}
  // asked too often: the run stops and keeps nothing for the company, so it is asked again next time
  const s2=new Store(':memory:'); s2.setDoc('research/secmap',{map:{AAA:1},updatedAt:now.toISOString()});
  const st2=await evhistTask(s2,{fetch:async u=>u.includes('/chart/AAA')?{ok:false,status:429}:u.includes('efts')?J({hits:{hits:[]}}):f(u),now,syms:['AAA'],pause:0});
  assert.equal(st2.fail,1); assert.equal(s2.getDoc(HIST+'/AAA').exists,false); assert.equal(st2.left,1);
});

test('the patterns tested on the past: learned only from the years before, called only when clear', () => {
  // a seeded noise, so the test is the same every run
  let x=7; const rnd=()=>{x=(x*1103515245+12345)%2147483648; return x/2147483648-0.5};
  const mk=(p,y,i,drift)=>({p,d:y+'-'+String(1+i%12).padStart(2,'0')+'-15',sd:1,ar:Array.from({length:21},(_,k)=>(k?drift(y):0)+rnd()*2)});
  const cases=[];
  for(let y=2015;y<=2024;y++)for(let i=0;i<40;i++){
    cases.push(mk('bankruptcy',y,i,()=>-0.3));                 // drifts down every year
    cases.push(mk('board_change',y,i,()=>0));                  // noise: never called
    cases.push(mk('agreement',y,i,yy=>yy<2020?0.3:-0.3))}      // turned over in 2020: the past misleads
  for(let i=0;i<40;i++)cases.push(mk('cyber',2024,i,()=>-0.3));   // one year only: nothing before it to learn from
  const R=patBacktest(cases);
  assert.equal(R.cases,cases.length);
  assert.equal(R.pats.bankruptcy.m.n,360,'nine tested years; the first year only teaches'); assert.equal(R.pats.bankruptcy.m.up,0,'called down'); assert.ok(R.pats.bankruptcy.m.hit>85&&R.pats.bankruptcy.m.avg>5&&R.pats.bankruptcy.m.t>10);
  for(const h of ['d0','w','m']){const r=(R.pats.board_change||{})[h]; if(r)assert.ok(!r.ok&&r.hit<60,'noise called by chance in some year scores as a coin, and is no finding')}
  assert.ok(R.tests>=5&&R.bar>2.4&&R.bar<3&&R.pats.bankruptcy.m.ok,'the bar rises with the number of tests; a real drift passes it');
  assert.equal(R.pats.cyber,undefined,'no look ahead: a year is never tested by itself');
  assert.ok(R.pats.agreement.m.hit<60&&R.pats.agreement.m.n>=200,'called up from the first years, wrong after the turn: the test shows it');
  // a cut by the day's own side: learned and called per cut, and never tested on that day
  const K=patBacktest(cases,{key:c=>c.p+'|'+(c.ar[0]>=0?'up':'dn')});
  assert.ok(K.pats['bankruptcy|up'].m.hit>85&&K.pats['bankruptcy|dn'].m.up===0); assert.equal(K.pats['bankruptcy|up'].d0,undefined); assert.equal(K.pats['bankruptcy|up'].he,'פשיטת רגל או הסדר נושים');
  const E=patBacktest(Array.from({length:200},(_,i)=>({p:'earn_up',d:(2015+i%10)+'-03-15',sd:1,ar:[3,...Array.from({length:20},(_,k)=>0.2+(i+k)%3*0.01)]})));
  assert.equal(E.pats.earn_up.d0,undefined,"a report's side is its own day: that day is no test"); assert.equal(E.pats.earn_up.w.hit,100);
  // the size of the day: a report three usual days large either way, a board change a day like any
  const Z=[]; for(let y=2015;y<=2024;y++)for(let i=0;i<40;i++){const d=y+'-'+String(1+i%12).padStart(2,'0')+'-15', u=rnd();
    Z.push({p:u>0?'earn_up':'earn_down',d,sd:2,ar:[u*12,...Array.from({length:20},()=>rnd()*4)]},{p:'board_change',d,sd:2,ar:Array.from({length:21},()=>rnd()*4.6)})}
  const SZ=patSizeTest(Z); assert.equal(SZ.earn.n,360,'one pattern for a report, whichever its side; the first year only teaches'); assert.equal(SZ.earn_up,undefined);
  assert.ok(SZ.earn.x>1.8&&SZ.earn.x<2.7&&SZ.earn.cover>82&&SZ.earn.cover<97&&SZ.earn.gain>10&&SZ.earn.x5<1.6,JSON.stringify(SZ.earn));
  assert.ok(SZ.board_change.x>0.6&&SZ.board_change.x<1.3&&SZ.board_change.big<10&&Math.abs(SZ.board_change.gain)<10,JSON.stringify(SZ.board_change));
  // 14.12: forty cases of one day are one piece of evidence: a year's single day that went one way is not learned from
  const ONE=[]; for(let y=2015;y<=2024;y++)for(let i=0;i<40;i++)ONE.push({p:'layoffs',d:y+'-06-15',sd:1,ar:Array.from({length:21},()=>y%2?0.3:-0.1)});
  assert.equal(patBacktest(ONE).pats.layoffs,undefined,'400 cases on ten days: ten proofs, not clear enough to call');
  // the five days before: the run-up is on the path, and a cut by it is tested on the event's own day too
  const dz=Array.from({length:80},(_,i)=>new Date(Date.UTC(2026,0,5+i)).toISOString().slice(0,10)), up5={d:dz,c:dz.map((_,i)=>100*Math.pow(1.01,Math.max(0,Math.min(5,i-64))))};
  assert.ok(Math.abs(arPath(up5,null,dz[70]).ru-5)<0.05,'five days of 1% before the day'); assert.equal(arPath({d:dz.slice(0,4),c:[1,1,1,1]},null,dz[3]).ru,undefined);
  const RU=[]; for(let y=2015;y<=2024;y++)for(let i=0;i<60;i++){const ru=i%2?3:-3; RU.push({p:'agreement',d:y+'-'+String(1+i%12).padStart(2,'0')+'-'+String(1+i%28).padStart(2,'0'),sd:1,ru,ar:[(ru>0?-1:1)+rnd()*2,...Array.from({length:20},()=>rnd()*2)]})}
  const PR=patBacktest(RU,{key:c=>c.p+'|'+(c.ru>0?'up':'dn'),d0:true});
  assert.ok(PR.pats['agreement|up'].d0.up===0&&PR.pats['agreement|up'].d0.ok&&PR.pats['agreement|dn'].d0.up===100&&PR.pats['agreement|dn'].d0.hit>80,JSON.stringify(PR.pats));
  assert.equal(patSizeTest(Z.map(c=>({...c,p:'il_'+c.p}))).il_earn.n,360,"Tel Aviv's reports are one pattern of their own");
  const F=patBacktest(Array.from({length:200},(_,i)=>({p:'rate_cut',d:(2000+i%10)+'-03-15',sd:1,ar:Array.from({length:21},(_,k)=>0.2+(i+k)%3*0.01)})));
  assert.ok(F.pats.rate_cut.wide&&F.pats.rate_cut.m.n&&!F.tot.m,'the whole market is kept out of the total');
});

test("a news pattern with no cases of its own takes the history's pattern of the same event",()=>{
  const b={pats:{board_change:{n:9},contract_win:{n:5},agreement:{n:7}}};
  assert.equal(patStatOf(b,'exec_change').n,9); assert.equal(patStatOf(b,'contract_win').n,7,'22.12: under 30 cases of its own the history answers');
  assert.equal(patStatOf({pats:{contract_win:{n:30},agreement:{n:7}}},'contract_win').n,30,'from 30 its own cases come first');
  assert.equal(patStatOf(b,'legal_hit'),null); assert.equal(patStatOf(null,'exec_change'),null);
});

// 14.12 Tel Aviv's history of events (server/ilhist.js): the companies' reports on Maya against TA-125
test("14.12 Tel Aviv's history of events: Maya's reports into cases of their own patterns, asked politely", async()=>{
  const {ilhistTask, ilCases, IL_DOC, IL_GROUPS}=await import('../server/ilhist.js'); const {HIST}=await import('../server/evhist.js');
  const D=[]; for(let t=Date.parse('2019-01-01T12:00:00Z');D.length<1500;t+=864e5){const d=new Date(t); if(d.getUTCDay()>=1&&d.getUTCDay()<=5)D.push(d.toISOString().slice(0,10))}
  const chart=c=>({ok:true,status:200,json:async()=>({chart:{result:[{meta:{gmtoffset:0},timestamp:D.map(d=>Date.parse(d+'T12:00:00Z')/1000),indicators:{quote:[{close:c}]}}]}})});
  const share=D.map((_,i)=>(100+(i%2)*0.5)*(i>=1000?1.06:1)), asked=[];
  const f=async(u,o)=>{if(u.includes('/chart/'))return u.includes('TA125')?chart(D.map(()=>2000)):u.includes('AAA.TA')?chart(share):{ok:false,status:404};
    const b=JSON.parse(o.body); asked.push(b); const co=[{mainSecurityId:111}];
    const J=b.itemId!==137?[]:b.formId?[{publishDate:D[1000]+'T09:00:00',title:'דוח רבעון 1',companies:co},{publishDate:D[1001]+'T09:00:00',title:'דוח רבעון 1 - תיקון',companies:co},{publishDate:D[1000]+'T09:00:00',title:'דוח רבעון 1',companies:[{mainSecurityId:null}]}]
      :b.eventsIds[0]===601?[{publishDate:D[1200]+'T18:00:00',title:'מינוי מנכ"ל',companies:co},{publishDate:D[1200]+'T18:05:00',title:'חדל לכהן כמנכ"ל',companies:co}]:[];
    return {ok:true,status:200,headers:{get:()=>String(J.length)},json:async()=>J}};
  const s=new Store(':memory:'), now=new Date(D[1499]+'T20:00:00Z'), o={fetch:f,now,pause:0,mayaPause:0};
  assert.equal((await ilhistTask(s,o)).companies,0,'without the exchange\'s list nothing is asked'); assert.equal(asked.length,0);
  s.setDoc('research/ilsyms',{stocks:[['AAA','א','א','',111],['BBB','ב','ב','',222]]});
  const st=await ilhistTask(s,o); assert.equal(asked.filter(b=>b.formId!=='ת077').length,IL_GROUPS.length*2,'each kind of event for each index, once'); assert.equal(asked.filter(b=>b.formId==='ת077').length,1,'the holdings lists: one question for every company, in an index or not'); assert.ok(asked.filter(b=>b.formId==='ת077').every(b=>b.itemId==null)); assert.ok(asked.filter(b=>b.formId!=='ת077').every(b=>b.limit===30&&b.fromDate==='2016-01-01'&&b.groupId===2));
  assert.equal(st.companies,1); assert.equal(st.cases,2); const doc=s.getDoc(HIST+'/TLV_AAA').data, C=doc.cases;
  assert.equal(doc.sym,'TLV:AAA'); assert.equal(C[0].p,'il_earn_up','the report filed again is not a second report'); assert.equal(C[0].d,D[1000]); assert.ok(C[0].ar[0]>5&&C[0].ru!=null);
  assert.equal(C[1].p,'il_exec_change'); assert.equal(C[1].d,D[1201],'after the close: the next session; two notices of one day are one event');
  const st2=await ilhistTask(s,o); assert.equal(asked.filter(b=>b.formId!=='ת077').length,IL_GROUPS.length*2,'a finished sweep is not asked again within the week'); assert.equal(st2.companies,0);
  const st3=await ilhistTask(s,{...o,now:new Date(+now+8*864e5)}); assert.equal(asked.filter(b=>b.formId!=='ת077').length,IL_GROUPS.length*4); assert.equal(asked.filter(b=>b.formId==='ת077').length,1,'the holdings lists: once a month'); assert.equal(asked[asked.length-1].fromDate,D[1499],'a week later: from the day the last sweep reached'); assert.equal(st3.companies,0);
  const s2=new Store(':memory:'); s2.setDoc('research/ilsyms',{stocks:[['AAA','א','א','',111]]}); let n=0;
  const st4=await ilhistTask(s2,{...o,fetch:async()=>{n++; return {ok:false,status:403}}}); assert.equal(n,1,'a refusal stops the run'); assert.match(st4.first,/Maya HTTP 403/); assert.equal(s2.getDoc(IL_DOC).data.cur['earn:ת930|137'].off,0);
  assert.equal(ilCases([['2030-01-01T10:00','legal']],{d:D,c:share},{d:D,c:D.map(()=>2000)}).length,0,'no close on or after the day');
});

test('16.12 when an event ends: the move to a year after, a share that keeps drifting, the pattern\'s measured end', ()=>{
  // a jump on day 30, then a quiet half a percent a day the same way: the loud day is over, the drift is not
  const m={[days[30]]:6}; for(let i=31;i<80;i++)m[days[i]]=0.5; const C=series(m), P=arPath(C,flat,days[30]);
  const d=durationOf(P); assert.equal(d.state,'drift'); assert.equal(d.react,1); assert.match(durOf(null,null,C,flat,days[30]).he,/ממשיכה לזוז באותו כיוון/);
  assert.equal(durationOf(arPath(series({[days[30]]:6}),flat,days[30])).state,'done','no drift after: done as before');
  const F=arPath(C,flat,days[10],{far:true}); assert.equal(F.lc.length,2,'40 and 60 days after; 120 is beyond the closes'); assert.equal(arPath(C,flat,days[10]).lc,undefined);
  // 100 cases of a pattern that goes on for ten days the way of its day, and 100 of one that stops on its day
  const day=i=>new Date(Date.parse('2016-01-04T12:00:00Z')+i*3*864e5).toISOString().slice(0,10), mk=(p,i,go)=>{const s=i%2?1:-1, n=(i%3-1)*0.1, ar=[3*s];
    for(let k=1;k<=20;k++)ar.push((go&&k<=10?s*0.3:0)+n); const c20=ar.reduce((a,b)=>a+b,0); return {p,d:day(i),sd:1,ar,lc:[0,1,2,3].map(j=>c20+((i+j)%3-1)*0.2)}};
  const Z=[]; for(let i=0;i<100;i++){Z.push(mk('agreement',i,true)); Z.push(mk('layoffs',i+100,false))}
  const E=patEndTest(Z); assert.equal(E.pats.agreement.d,10,'the move added up to day 10, not after'); assert.ok(!E.pats.agreement.lng&&!E.pats.agreement.rev);
  assert.equal(E.pats.layoffs.d,0,'nothing added after the day'); assert.equal(E.pats.agreement.upto,250);
  assert.match(endHe({d:10,n:100}),/נגמרת בדרך כלל אחרי כ-10 ימי מסחר/); assert.match(endHe({d:250,n:9,lng:true}),/עדיין זזה/);
});

test('16.12 the stakes\' links: when the holder moves hard, what the held one does that day and after', async()=>{
  const {linkCases}=await import('../server/evhist.js');
  // 300 weekdays; the holder jumps 5% every 30 days and the held one follows by 1% the next day; the index is flat
  const D=[]; let t=Date.parse('2020-01-06T12:00:00Z'); while(D.length<300){const d=new Date(t); if(d.getUTCDay()%6)D.push(d.toISOString().slice(0,10)); t+=864e5}
  const mk=f=>{const c=[100]; for(let i=1;i<D.length;i++)c.push(c[i-1]*(1+f(i)/100)); return {d:D,c}}, base=i=>i%2?0.3:-0.3;
  const O=mk(i=>i%30===0?5:base(i)), H=mk(i=>i%30===1?1:base(i)), B={d:D,c:D.map(()=>10)};
  const L=linkCases(O,H,B,{from:D[0],to:D[299],pr:'OWN>HLD'}), own=L.filter(c=>c.m==='own');
  assert.ok(own.length>=6,'the holder\'s jumps are found'); assert.ok(own.every(c=>c.w>=0.9&&c.pr==='OWN>HLD'),'the held one followed in the days after');
  const T=linkTest([...own,...own.map(c=>({...c,d:c.d.replace('2020','2021')})),...own.map(c=>({...c,d:c.d.replace('2020','2022')}))]);
  assert.ok(T.own.w.hit===100&&T.own.w.avg>=0.9); assert.equal(T.own.pairs,1); assert.equal(T.held,undefined,'too few days the held one moved');
  assert.equal(T.own.w.ok,undefined,'one pair: however clear, not a link to use');
  // 25 pairs, each on days of its own, the held one following in the week after: a link that passed; never the day itself
  const P=[]; for(let p=0;p<25;p++)P.push(...own.map(c=>({...c,pr:'P'+p,d:c.d.replace('2020',String(1990+p)),w:c.w+(p%5-2)*0.1})));
  const T2=linkTest(P); assert.equal(T2.own.w.ok,true,JSON.stringify(T2.own)); assert.equal(T2.own.d0.ok,undefined); assert.ok(T2.own.bar>2);
});

test('16.12 Tel Aviv\'s stakes: a holder of 5% or more, matched by its number at the registrar, from Maya\'s ת077', async()=>{
  const {stakeOf}=await import('../server/ilhist.js');
  const row=(i,id,p)=>`<TEXTAREA id=Row${i}Field4 STD-FieldAlias="HolderName" readonly>x</TEXTAREA><SPAN id=Row${i}Field24 dir=ltr FieldAlias="ShiurAhzakaBehon" STD-FieldAlias="EquityHoldingPercentage">${p}</SPAN><SPAN id=Row${i}Field40 STD-FieldAlias="IDNumber">${id}</SPAN>`;
  const html=`<p>מספר ברשם: <b>513834606</b></p>`+row(0,'520036120','3.1')+row(1,'520036120','2.4')+row(2,'012345678','40')+row(3,'520040007','34.88')+row(4,'520017450','4.9')+row(5,'513834606','9');
  assert.deepEqual(stakeOf(html),{reg:'513834606',hold:[['520036120',5.5],['520040007',34.88]]},'rows of one holder summed; a person, under 5%, the company itself: out');
  assert.deepEqual(stakeOf('<p>nothing</p>'),{reg:null,hold:[]});
});

test('16.12 Tel Aviv\'s stakes end to end: every listed company\'s list, a 30% holder by its number, each step resumed', async()=>{
  const {ilStakes, STAKE_DOC, ILLK_DOC}=await import('../server/ilhist.js');
  const D=[]; let t=Date.parse('2020-01-06T12:00:00Z'); while(D.length<1500){const d=new Date(t); if(d.getUTCDay()%6)D.push(d.toISOString().slice(0,10)); t+=864e5}
  const mk=g=>{const c=[100]; for(let i=1;i<D.length;i++)c.push(c[i-1]*(1+g(i)/100)); return c}, b=i=>i%2?0.3:-0.3;
  const chart=c=>({ok:true,status:200,json:async()=>({chart:{result:[{meta:{gmtoffset:0},timestamp:D.map(d=>Date.parse(d+'T12:00:00Z')/1000),indicators:{quote:[{close:c}]}}]}})});
  // windows-1255: the Hebrew letters are 0xE0..0xFA
  const enc=s=>Buffer.from([...s].map(ch=>{const c=ch.charCodeAt(0); return c>=0x5D0&&c<=0x5EA?c-0x5D0+0xE0:c}));
  const doc=(reg,id,p)=>`<p>מספר ברשם: ${reg}</p><SPAN id=Row0Field24 STD-FieldAlias="EquityHoldingPercentage">${p}</SPAN><SPAN id=Row0Field40 STD-FieldAlias="IDNumber">${id}</SPAN>`;
  const at=D[1400], files={'a.htm':doc('520000001','520000002','3'),'b.htm':doc('520000002','520000001','30')}; let yahoo=0, n=0;
  const f=async(u,o)=>{n++; if(u.includes('/chart/')){if(++yahoo===1)return {ok:false,status:429}; return chart(u.includes('TA125')?D.map(()=>2000):u.includes('AAA.TA')?mk(i=>i%50===0?5:b(i)):mk(i=>i%50===0?2:b(i)))}
    if(u.startsWith('https://mayafiles'))return {ok:true,status:200,arrayBuffer:async()=>enc(files[u.split('/').pop()])};
    const J=[['111','a.htm'],['222','b.htm'],['999','c.htm']].map(([id,url])=>({reporterSecurityId:id,publishDate:at+'T10:00:00',attachments:[{fileType:'htm',url}]})); return {ok:true,status:200,json:async()=>J}};
  const s=new Store(':memory:'), SYM=new Map([[111,'AAA'],[222,'BBB']]), o={fetch:f,now:new Date(D[1499]+'T20:00:00Z'),pause:0,SYM}, go=max=>ilStakes(s,{...o,max,until:Date.now()+60e3});
  const s1=await go(1); assert.equal(s1.asked,1); assert.equal(s1.left,2,'two listed companies; the third has no share on the exchange'); assert.equal(s.getDoc(ILLK_DOC).data,null);
  const s2=await go(10); assert.equal(s2.read,2); assert.equal(s2.left,0); assert.deepEqual(s.getDoc(STAKE_DOC).data.got['222'].hold,[['520000001',30]]);
  assert.equal(s2.pend,1,'Yahoo refused: the pair waits for the next run'); assert.ok(s.getDoc(ILLK_DOC).data.run);
  const s3=await go(10); assert.equal(s3.asked,0,'nothing asked of Maya again'); assert.equal(s3.pairs,1); const L=s.getDoc(ILLK_DOC).data;
  assert.deepEqual(L.pairs.map(x=>x.slice(0,3)),[['AAA','BBB',30]],'AAA holds 30% of BBB, matched by its number; 3% is no pair'); assert.equal(L.run,undefined);
  const own=L.lk.filter(c=>c.m==='il_ctl_own'); assert.ok(own.length>=5&&own.every(c=>c.pr==='TLV:AAA>TLV:BBB'&&c.a0>1),'a stake of 30% is control; the held one moved with the holder');
  const s4=await go(10); assert.equal(s4.pairs,undefined,'measured this week: not again');
});

test('16.12 a company incorporated abroad on a Tel Aviv list: kept by its English name and country, the American ones told', async()=>{
  const {stakeOf, US_RX}=await import('../server/ilhist.js');
  const row=(i,o)=>Object.entries(o).map(([k,v],j)=>`<SPAN id=Row${i}Field${j} STD-FieldAlias="${k}">${v}</SPAN>`).join('');
  const html='<p>מספר ברשם: 513834606</p>'+row(0,{IDNumber:'1234567',HolderNameEng:'Acme Corp',CitizenshipOrAssociateTable729:'התאגד בחו"ל',CountryOfCitizenship:'ארה"ב',EquityHoldingPercentage:'4'})
    +row(1,{IDNumber:'1234567',HolderNameEng:'Acme Corp',CitizenshipOrAssociateTable729:'התאגד בחו"ל',CountryOfCitizenship:'_________',EquityHoldingPercentage:'2.5'})
    +row(2,{IDNumber:'HS-1',HolderNameEng:'Noked Long L.P',CitizenshipOrAssociateTable729:'התאגד בחו"ל',CountryOfCitizenship:'איי קיימן',EquityHoldingPercentage:'2.25'})
    +row(3,{IDNumber:'X9195162',HolderNameEng:'Eli Ohayon',CitizenshipOrAssociateTable729:'אדם פרטי ללא אזרחות ישראלית',CountryOfCitizenship:'שוויץ',EquityHoldingPercentage:'9'});
  assert.deepEqual(stakeOf(html),{reg:'513834606',hold:[],fx:[['Acme Corp','ארה"ב',6.5]]},'rows of one holder summed; under 5% and a person from abroad: out');
  assert.ok(US_RX.test('ארה"ב')&&US_RX.test('United States')&&!US_RX.test('איי קיימן'));
});

// 16.12 (the owner: "תמשיך לשלב 2"): the market's own expected move for a report day, from the options, beside ours
test('16.12 report days: the straddle the evening before, the report\'s own move after the usual days are taken out, both ranges checked after', async()=>{
  const {optParse, optLog, OPT_LOG}=await import('../server/research.js'); const {BOOK_DOC}=await import('../server/evmodel.js');
  const s=new Store(':memory:'); s.setDoc(BOOK_DOC,{size:{earn:{n:500,lo:-4,hi:4,q:90}}}); s.setDoc('research/universe',{keys:['AAA','BBB']});
  const chain={data:{table:{rows:[{expirygroup:'December 16, 2026'},{strike:'100.00',c_Bid:'0.10',c_Ask:'0.20',p_Bid:'0.10',p_Ask:'0.20'},
    {expirygroup:'December 18, 2026'},{strike:'95.00',c_Bid:'6.10',c_Ask:'6.30',p_Bid:'1.00',p_Ask:'1.20'},{strike:'100.00',c_Bid:'3.00',c_Ask:'3.20',p_Bid:'2.90',p_Ask:'3.10'},{strike:'105.00',c_Bid:'--',c_Ask:'--',c_Last:'1.20',p_Bid:'6.00',p_Ask:'6.20'},
    {expirygroup:'January 15, 2027'},{strike:'100.00',c_Bid:'3.00',c_Ask:'3.00',p_Bid:'3.00',p_Ask:'3.00'}]}}};
  assert.deepEqual(optParse(chain,'2026-12-17'),{exp:'2026-12-18',k:100,st:6.1},'the first expiry after the report\'s session, the strike where the call and the put cost the same');
  // the share: a usual day of 1%, and +6% on the report's day (before the open)
  const D=[]; for(let t=Date.UTC(2026,8,1);t<=Date.UTC(2026,11,21);t+=864e5){const w=new Date(t).getUTCDay(); if(w&&w<6)D.push(new Date(t).toISOString().slice(0,10))}
  const C=[100]; for(let i=1;i<D.length;i++)C.push(C[i-1]*(D[i]==='2026-12-17'?1.06:i%2?1.01:0.99));
  const asked=[], f=async u=>{asked.push(u); if(/api\.nasdaq\.com\/api\/quote\/AAA\/option-chain.*fromdate=2026-12-17/.test(u))return {ok:true,status:200,json:async()=>chain};
    if(/finance\/chart\/AAA/.test(u))return {ok:true,status:200,json:async()=>({chart:{result:[{meta:{gmtoffset:0},timestamp:D.map(d=>Date.parse(d+'T15:00:00Z')/1000),indicators:{quote:[{close:C}]}}]}})};
    return {ok:false,status:404,json:async()=>({})}};
  const cal=async()=>({AAA:{date:'2026-12-17',hour:'bmo'},BBB:{date:'2026-12-17',hour:'amc'},ZZZ:{date:'2026-12-17',hour:'bmo'}});
  const a=await optLog(s,{fetch:f,now:new Date('2026-12-16T23:30:00Z'),cal,pause:0});
  assert.equal(a.added,1,'AAA before the open tomorrow; BBB after tomorrow\'s close (its night is tomorrow); ZZZ is not of the 400'); assert.equal(asked.length,1);
  const b=await optLog(s,{fetch:f,now:new Date('2026-12-21T23:30:00Z'),cal:async()=>({}),pause:0}), it=s.getDoc(OPT_LOG).data.items['AAA|2026-12-17'];
  assert.equal(b.scored,1); assert.equal(it.r,6); assert.equal(it.in,false,'ours, ±4 usual days of 1%: the 6% was outside');
  // 6.1 of 100 is σ 7.65% to Friday; Friday is a usual day (1%) taken out: σ 7.58%, nine of ten within ±12.47%
  assert.ok(Math.abs(it.m-12.47)<0.05,String(it.m)); assert.equal(it.min,true);
  assert.deepEqual(s.getDoc('research/newsscore').data.optLive,{n:1,since:'2026-12-17',ours:{in:0,w:8},mkt:{in:100,w:it.m*2}});
});

// 16.12 (the owner: "תמשיך לשלב 4"): the analysts' real surprise, a year back from Nasdaq, tested on the days after the report
test('16.12 the analysts\' surprise: Nasdaq\'s last four reports kept, joined to the report\'s day, the drift after it tested by the side said in advance', async()=>{
  const {nqEstimates, keepEstimates, EST_DOC}=await import('../server/evhist.js'); const {estTest}=await import('../server/evmodel.js');
  const s=new Store(':memory:'), rows=[{dateReported:'11/2/2026',eps:2.05,consensusForecast:'1.98'},{dateReported:'7/30/2026',eps:1.91,consensusForecast:'1.88'},{dateReported:'',eps:1,consensusForecast:'1'}];
  const asked=[], f=async u=>{asked.push(u); return /company\/AAA\/earnings-surprise/.test(u)?{ok:true,status:200,json:async()=>({data:{earningsSurpriseTable:{rows}}})}:{ok:false,status:404,json:async()=>({})}};
  const now=new Date('2026-12-16T23:00:00Z'), q=await nqEstimates(s,['AAA','BBB'],{fetch:f,now,pause:0});
  assert.equal(q.added,2); assert.deepEqual(s.getDoc(EST_DOC).data.by.AAA['2026-11-02'],{a:2.05,e:1.98,src:'nq'});
  assert.equal((await nqEstimates(s,['AAA','BBB'],{fetch:f,now,pause:0})).asked,0,'once a month a company, BBB too (Nasdaq had nothing)');
  keepEstimates(s,{AAA:[{date:'2026-11-02',eps:2.1,est:2}]},['AAA'],now); const E=s.getDoc(EST_DOC).data;
  assert.equal(E.by.AAA['2026-11-02'].e,1.98,'first seen is kept');
  // in the book: a report case on the day of the reaction (the next session) is joined to the report two days before it, not to an older one
  const {HIST}=await import('../server/evhist.js'); s.setDoc(HIST+'/AAA',{sym:'AAA',cases:[{p:'earn_up',d:'2026-11-03',sd:1,ar:[4,0.1,0.1]},{p:'earn_up',d:'2026-09-15',sd:1,ar:[2,0.1]},{p:'agreement',d:'2026-11-03',sd:1,ar:[1,0]}]});
  const B=modelBook(s,{now}); assert.equal(B.bt.est.n,1,JSON.stringify(B.bt.est)); assert.ok(E.nq.AAA,'Finnhub\'s keeping leaves Nasdaq\'s dates');
  // 200 reports on days of their own: a beat drifts 0.1% a day after, a miss -0.1%, in line nothing; all with noise
  const L=[]; for(let i=0;i<200;i++){const q=i%4===0?-0.03:i%4===1?0.02:0.08, g=q>=0.05?0.1:q<0?-0.1:0;
    L.push({d:new Date(Date.UTC(2025,0,2)+i*2*864e5).toISOString().slice(0,10),q,ar:[3,...Array.from({length:20},()=>g+((i*13)%7-3)*0.04)]})}
  const T=estTest(L); assert.equal(T.beat.n,100); assert.equal(T.miss.n,50);
  assert.ok(T.beat.m.ok&&T.beat.m.avg>1&&T.miss.m.ok&&T.miss.m.hit>60,JSON.stringify(T)); assert.equal(estTest(L.map((c,i)=>({...c,ar:c.ar.map((v,k)=>k?((i*13)%7-3)*0.04:v)}))).beat.m.ok,undefined,'no drift: no finding');
});

// 16.12 (the owner: "כן, להתחיל"): the reports' press releases read by AI, a pilot a year back: the release found in a
// filing's index, sent once in a batch, the answer kept by the report's day, joined to its case and tested by sides set before
test('16.12 the press releases read by AI: found in the index, sent once in a batch, the answer kept, joined and tested', async()=>{
  const {releaseOf, earnReadTask, READ_DOC, READ_G}=await import('../server/earnread.js'); const {estTest}=await import('../server/evmodel.js'); const {HIST}=await import('../server/evhist.js');
  assert.equal(releaseOf('<tr><td><a href="/Archives/edgar/data/1/9/a8k.htm">a8k.htm</a></td><td>8-K</td></tr><tr><td scope="row"><a href="/Archives/edgar/data/1/9/ex991.htm">ex991.htm</a></td><td scope="row">EX-99.1</td></tr>'),'/Archives/edgar/data/1/9/ex991.htm');
  assert.equal(releaseOf('<tr><td><a href="/a.htm">a</a></td><td>8-K</td></tr>'),null);
  const now=new Date('2026-12-16T12:00:00Z'), s=new Store(':memory:'); s.setDoc('research/secmap',{map:{AAA:1},updatedAt:now.toISOString()});
  s.setDoc(HIST+'/AAA',{sym:'AAA',cases:[{p:'earn_up',d:'2026-11-03',sd:1,ar:[2,0.5,0.1]}]});
  const sent=[], key0=process.env.ANTHROPIC_API_KEY; process.env.ANTHROPIC_API_KEY='test';
  const J=x=>({ok:true,status:200,json:async()=>x,text:async()=>typeof x==='string'?x:JSON.stringify(x)});
  const f=async(u,o={})=>{
    if(/submissions/.test(u))return J({filings:{recent:{form:['8-K','10-Q'],items:['2.02,9.01',''],acceptanceDateTime:['2026-11-02T21:05:00.000Z','2026-11-02T21:00:00.000Z'],filingDate:['2026-11-02','2026-11-02'],accessionNumber:['0000000001-26-000001','0000000001-26-000002']}}});
    if(/-index\.htm$/.test(u))return J('<tr><td><a href="/Archives/edgar/data/1/000000000126000001/ex991.htm">x</a></td><td>EX-99.1</td></tr>');
    if(/ex991\.htm$/.test(u))return J('<p>'+'AAA raises its full-year outlook. '.repeat(30)+'</p>');
    if(/batches$/.test(u)){sent.push(JSON.parse(o.body)); return J({id:'b1',processing_status:'in_progress'})}
    if(/batches\/b1$/.test(u))return J({processing_status:'ended',results_url:'https://api.example/results/b1'});
    if(/results\/b1$/.test(u))return J(JSON.stringify({custom_id:'r0',result:{type:'succeeded',message:{model:'claude-haiku-5-5',usage:{input_tokens:900,output_tokens:12},content:[{type:'text',text:'{"guidance":"raised","tone":"positive"}'}]}}})+'\n');
    return {ok:false,status:404,json:async()=>({}),text:async()=>''}};
  try{const a=await earnReadTask(s,{fetch:f,now,pause:0}); assert.equal(a.sent,1); assert.equal(sent[0].requests.length,1,'the 10-Q is not a report\'s release');
    const p=sent[0].requests[0].params; assert.equal(p.model,'claude-haiku-5-5'); assert.ok(/raises its full-year outlook/.test(p.messages[0].content)); assert.equal(p.output_config.format.type,'json_schema');
    const b=await earnReadTask(s,{fetch:f,now,pause:0}); assert.equal(b.read,1); assert.equal(b.open,0); assert.equal(b.n,1,'joined to its case'); assert.equal(sent.length,1,'nothing asked twice');
    assert.deepEqual(Object.values(s.getDoc(READ_DOC).data.by.AAA),[{g:'raised',t:'positive'}]);
  }finally{if(key0==null)delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY=key0}
  // the sides set before: a raised outlook drifting up passes; with no drift nothing does
  const L=[...Array(80)].map((_,i)=>({d:'2026-'+String(1+i%11).padStart(2,'0')+'-'+String(1+i%27).padStart(2,'0'),g:i<40?'raised':'kept',t:'neutral',ar:[0.5,...Array(20).fill((i<40?0.3:0)+((i*13)%7-3)*0.04)]}));
  const T=estTest(L,{groups:READ_G}); assert.ok(T.guide_up&&T.guide_up.m.ok,JSON.stringify(T)); assert.equal(T.guide_up.d0,100); assert.equal(T.guide_down,undefined);
  assert.equal(estTest(L.map(c=>({...c,g:'kept'})),{groups:READ_G}).guide_up,undefined);
});

// 22.12 (the owner: "התבניות לא מלאות בדאטה", "איפה הוא צדק ואיפה הוא טעה לא טוב")
test('22.12 thin patterns are filled from the history (a report against its forecast, the outlook its release states); the record counts one main event a share a day', async()=>{
  const {HIST}=await import('../server/evhist.js'); const s=new Store(':memory:'), now=new Date('2026-12-22T10:00:00Z'), cases=[], est={}, read={};
  for(let i=0;i<12;i++){const d='2026-'+String(1+i%12).padStart(2,'0')+'-10'; cases.push({p:i%2?'earn_up':'earn_down',d,sd:1,ar:[i%2?3:-3,0.1,0.1]});
    est[d]={a:i%2?1.2:0.8,e:1}; read[d]={g:i%2?'raised':'lowered',t:'positive'}}
  s.setDoc(HIST+'/AAA',{sym:'AAA',cases}); s.setDoc(HIST+'/_est',{by:{AAA:est}}); s.setDoc(HIST+'/_earnread',{by:{AAA:read}});
  const B=modelBook(s,{now}); assert.equal(B.pats.earn_beat.n,6); assert.equal(B.pats.earn_miss.n,6); assert.equal(B.pats.guide_up.n,6); assert.equal(B.pats.guide_down.ar1,-3);
  assert.equal(B.past,12,'the report cases themselves are counted once'); assert.deepEqual(Object.keys(B.know).sort(),['dir','held','size','train'],'what the tests say it knows goes on the open record');
  const o=(r1,r5)=>({d0:'x',p0:1,r1,r5,r20:null,t:1}), it=(id,sym,level,dir,how,out)=>({id,at:'2026-11-02T15:00:00Z',type:'earnings',level,cert:'fact',ev:id,he:id,aff:[{sym,how,dir}],out:{[sym]:out}});
  s.setDoc(ARC+'/2026-11',{items:[it('big','JNJ','crit','neg','direct',o(-3,-4)),it('small','JNJ','info','pos','direct',o(-3,-4)),it('tie1','KO','imp','pos','direct',o(1,1)),it('tie2','KO','imp','neg','direct',o(1,1)),
    it('far','AMD','crit','neg','competitor',o(2,2)),it('quiet','V','imp','pos','direct',o(0.5,-1)),{...it('column','PG','imp','pos','direct',o(1,1)),kind:'opinion'}]});
  const D=newsScore(s,{now,minN:1}); assert.equal(D.calls,6); assert.equal(D.views,1,'an opinion column is a view, counted apart');
  assert.equal(D.main.h[1].n,2,'JNJ by its critical event, V; KO pulled both ways and the competitor guess are out'); assert.equal(D.main.mixed,1); assert.equal(D.main.h[1].hit,100);
  assert.deepEqual(D.main.mv,{n:1,hit:100},'only JNJ moved 2% and more that day'); assert.equal(D.cut.kind.news.n,6);
});

// 22.12 (the partner's command "אימון מודל החדשות לניבוי כיוון"): the trained direction model
test('22.12 the trained direction model: finds a planted surprise on the later, unseen part; shows nothing on noise; news inside the session is not its own label', async()=>{
  const {dirTrain, dirSay, sessOf, trainTop}=await import('../server/evmodel.js');
  let s=7; const rnd=()=>{s=(s+0x6D2B79F5)|0; let t=Math.imul(s^(s>>>15),1|s); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296}, g=()=>{let t=0; for(let i=0;i<6;i++)t+=rnd(); return (t-3)*1.41};
  const mk=(n,sig)=>Array.from({length:n},(_,i)=>{const d=new Date(Date.UTC(2020,0,1)+Math.floor(i/n*1500)*864e5).toISOString().slice(0,10), q=g(), x={q,vol:g(),has_q:1}; return {d,x,y:{1:sig*q+g(),20:g()*6}}});
  const A=dirTrain(mk(6000,0.5),{H:[1,20]}), a=A.h[1];
  assert.ok(a.pass&&a.shown.hit>=58&&a.shown.lo>a.bar&&a.shown.n>=100, 'the planted surprise is found, beyond the bar: '+JSON.stringify(a.shown));
  assert.ok(a.from>='2021-08', 'the test starts after the first two fifths of the record: '+a.from);
  assert.ok(!A.h[20].pass, 'a label of noise passes nothing');
  const F=dirTrain(mk(6000,0.5),{H:[1],fwd:'2023-06-01'}).h[1], c70=F.curve.find(o=>o.c===70);
  assert.ok(F.fwd.from==='2023-06-01'&&F.fwd.c===70&&F.fwd.top.n>0&&F.fwd.top.n<c70.n&&F.fwd.top.hit>=58&&F.fwd.shown.n>0&&F.fwd.shown.n<F.shown.n, 'the calls from a set day on are counted apart: '+JSON.stringify(F.fwd));
  assert.equal(a.fwd.top.n, 0, 'no rows after the real day yet: nothing counted');
  const c75=a.curve.find(o=>o.c===75), c80=a.curve.find(o=>o.c===80), c70b=a.curve.find(o=>o.c===70);
  assert.ok(c75&&c80&&c80.n<=c75.n&&c75.n<=c70b.n, 'the report goes on to 75 and 80, each a part of the level under it: '+JSON.stringify([c70b,c75,c80]));
  assert.ok(dirTrain(mk(3000,0),{H:[1]}).h[1].curve.some(o=>o.c===80), 'the 80 level is reported also when nothing is said there');
  assert.deepEqual(trainTop({v:6,at:'x',news:A}).news[1], {70:[c70b.hit,c70b.n],75:[c75.hit??null,c75.n],80:[c80.hit??null,c80.n],fwd:[null,0]});
  const up=dirSay(a.m,{q:2,has_q:1}), dn=dirSay(a.m,{q:-2,has_q:1}); assert.ok(up.up&&up.show&&!dn.up&&dn.show&&up.p>0.7, 'the fit calls a new event, with its confidence');
  assert.equal(dirSay(a.m,{q:0,has_q:1}).show, false, 'no surprise: no direction is shown');
  const N=dirTrain(mk(3000,0),{H:[1]}); assert.ok(!N.h[1].pass, 'noise: nothing passes');
  assert.equal(dirTrain(mk(100,1)).h[1], undefined, 'too few rows: no model');
  // a group that simply rises (today's largest companies) is no forecast: a rise is a move above the group's own usual one
  const G=dirTrain(mk(4000,0).map((r,i)=>({...r,g:i%2?'big':'small',x:{...r.x,big:i%2},y:{1:r.y[1]+(i%2?0.6:-0.6)}})),{H:[1]});
  assert.ok(!G.h[1].pass&&G.h[1].all.hit<=53&&G.h[1].bar<=52, 'a group\'s drift is not counted as being right: '+JSON.stringify(G.h[1].all));
  assert.deepEqual([sessOf('2026-12-21T13:00:00Z'),sessOf('2026-12-21T15:00:00Z'),sessOf('2026-12-21T21:30:00Z')], ['pre','in','post']);
});

// 31.12 (the owner: "התקנתי, תעלה"): the training rows as a file: what dirTrain learns from, with no security named
test('31.12 the training rows for a comparison off the server: the history and the readings, no security named, nothing written', async()=>{
  const {trainRows, dirTrain, TRAIN_V}=await import('../server/evmodel.js'), {HIST}=await import('../server/evhist.js'); const s=new Store(':memory:'), now=new Date('2026-12-22T10:00:00Z'), cases=[];
  for(let i=0;i<40;i++)cases.push({p:i%2?'earn_up':'earn_down',d:new Date(Date.UTC(2025,0,6)+i*7*864e5).toISOString().slice(0,10),sd:1.234567,ru:2,ar:[i%2?3:-3,0.1,0.1,0.1,0.1]});
  s.setDoc(HIST+'/QQQZ',{sym:'QQQZ',sic:3674,cases});
  const days=Array.from({length:120},(_,i)=>new Date(Date.UTC(2026,7,3)+i*864e5)).filter(d=>d.getUTCDay()%6).map(d=>d.toISOString().slice(0,10)), ser=k=>({d:days,c:days.map((_,i)=>100+Math.sin(i*k)*3)});
  s.setDoc('quotes/c_JNJ',ser(1.3)); s.setDoc('quotes/c_IDX_SPX',ser(0.7));
  s.setDoc(ARC+'/2026-10',{items:[{id:'a',at:days[60]+'T12:00:00Z',type:'earnings',level:'crit',cert:'fact',ev:'a',he:'a',aff:[{sym:'JNJ',how:'direct',dir:'neg'}]}]});
  const before=[...s.allDocs()].length, R=trainRows(s,{now}), t=JSON.stringify(R);
  assert.equal(R.v,TRAIN_V); assert.equal(R.hist.length,40); assert.equal(R.news.length,1); assert.equal(R.news[0].x.d,-1); assert.equal(R.news[0].x.d_crit,-1);
  assert.deepEqual(Object.keys(R.hist[0]).sort(),['d','g','x','y']); assert.equal(R.hist[0].x.sic3,1); assert.ok(R.hist[0].y[1]===3||R.hist[0].y[1]===-3); assert.equal(R.hist[0].x.vol,0.21072);
  assert.ok(!/QQQZ|JNJ/.test(t),'no security is named'); assert.equal([...s.allDocs()].length,before,'nothing is written'); assert.equal(dirTrain(R.hist).rows,40,'the same function reads them');
});

// 22.12 (the owner: "כן, להתחיל"): closes for every share a reading named with a side, so the trained model can measure it
test('22.12 the closes of the shares the readings named: the most named first, once a week, an unknown symbol marked and left', async()=>{
  const {newsClosesTask}=await import('../server/tasks.js'); const store=new Store(':memory:'), now=new Date('2026-12-22T21:25:00Z'), it=(sym,how='direct',dir='pos')=>({id:sym+how+Math.random(),at:'2026-12-01T12:00:00Z',aff:[{sym,how,dir}]});
  store.setDoc(ARC+'/2026-12',{items:[it('AVGO'),it('AVGO'),it('TSM'),it('ZZZZ'),it('AMD','sector'),it('INTC','direct','mixed'),it('MSFT'),{...it('RULE'),rules:true}]});
  store.setDoc('quotes/c_MSFT',{key:'MSFT',d:['2026-12-21'],c:[1],w:{d:[1]},updatedAt:now.toISOString()});   // held: fresh from the night, not asked
  const asked=[], days=Array.from({length:30},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0')), get=async t=>{asked.push(t); if(t==='ZZZZ')throw new Error('HTTP 404'); return {d:days,c:days.map((_,i)=>100+i)}};
  const r=await newsClosesTask(store,{now,get,wait:0}); assert.deepEqual(asked,['AVGO','TSM','ZZZZ'],'only a share named directly with a side, without a fresh series; the most named first');
  assert.deepEqual([r.ok,r.due,r.named,r.gone],[2,3,4,1]); assert.equal(store.getDoc('quotes/c_AVGO').data.d.length,30); assert.equal(store.getDoc('quotes/c_ZZZZ').data.missing,true);
  await newsClosesTask(store,{now:new Date(now.getTime()+864e5),get,wait:0}); assert.equal(asked.length,3,'not again within the week');
  await newsClosesTask(store,{now:new Date(now.getTime()+7*864e5),get,wait:0}); assert.equal(asked.length,7,'again after a week (and a series nobody refreshed since)'); assert.ok(store.getDoc('quotes/c_MSFT').data.w,'what the night keeps beside a series stays');
  const s2=new Store(':memory:'); s2.setDoc(ARC+'/2026-12',{items:['A','B','C','D','E'].map(x=>it(x))}); let n=0;
  await newsClosesTask(s2,{now,wait:0,get:async()=>{n++; throw Object.assign(new Error('paused'),{paused:true})}}); assert.equal(n,1,'a source that refuses is left alone for the run');
  n=0; await newsClosesTask(s2,{now,wait:0,get:async()=>{n++; throw new Error('timeout')}}); assert.equal(n,3,'and so is one that fails three times in a row'); assert.equal(s2.getDoc('quotes/c_A').exists,false,'a failure of the moment marks nothing');
});

test('23.12 the site\'s own readings are measured from their minute too: after the registry\'s pairs, once their session is over, kept apart from what the training reads, and counted on the record', async()=>{
  const t0=Date.parse('2026-12-01T14:30:00Z')/1000, t=[], c=[]; for(let i=0;i<90;i++){t.push(t0+i*300); c.push(i<6?100:Math.min(110,100+(i-5)))}
  const s=new Store(':memory:'), at='2026-12-01T15:02:00.000Z', now=new Date('2026-12-02T10:00:00Z'); let calls=[];
  const item=(id,o)=>({id,at,kind:'news',rules:false,he:'x',type:'company',level:'imp',cert:'est',ev:id,aff:[{sym:'NVDA',how:'direct',dir:'pos'}],out:{NVDA:{r1:1,t:1}},...o});
  s.setDoc(ARC+'/2026-12',{items:[item('a1'),item('a2',{aff:[{sym:'AMD',how:'direct',dir:'neg'}],out:{AMD:{r1:1,t:1}}}),item('a3',{rules:true,aff:[{sym:'AAPL',how:'direct',dir:'pos'}]}),
    item('a4',{kind:'opinion',aff:[{sym:'MSFT',how:'direct',dir:'pos'}]}),item('a5',{aff:[{sym:'TSLA',how:'sector',dir:'pos'},{sym:'META',how:'direct',dir:'unclear'}]}),
    item('a6',{at:'2026-12-02T09:00:00.000Z',aff:[{sym:'INTC',how:'direct',dir:'pos'}]})]});
  const bars=async tk=>{calls.push(tk); return {t,c:tk==='SPY'?c.map(()=>50):c}};
  const r=await intraTask(s,{now,bars}); assert.equal(r.measured,0); assert.equal(r.readings,2); assert.deepEqual(calls,['NVDA','SPY','AMD'],'a reading by the rules, a writer\'s view, a share with no side and a session that is not over are not asked');
  const D=s.getDoc(INTRA_DOC).data, o=D.arc[intraKey('NVDA',at)]; assert.deepEqual([o.m30,o.eod,o.beod],[6,10,0]); assert.deepEqual(D.by,{},'what the training reads is as it was'); assert.equal(D.na,2);
  calls=[]; assert.equal((await intraTask(s,{now,bars})).readings,0); assert.deepEqual(calls,[],'asked once');
  // the registry's pairs first: a run with room for one takes the world's event
  const s2=new Store(':memory:'); s2.setDoc(ARC+'/2026-12',{items:[item('a1')]}); s2.setDoc('research/impact',{events:[{k:'ev:x',first:'2026-12-01T16:00:00.000Z',rels:{XOM:{rel:'direct'}}}]});
  const r2=await intraTask(s2,{now,bars,perRun:1}); assert.deepEqual([r2.measured,r2.readings,r2.readingsWaiting],[1,0,1]);
  // on the record: NVDA was said to rise and rose (right), AMD was said to fall and rose (wrong); both went on after the first half hour
  const S=newsScore(s,{now,minN:1}); assert.deepEqual(S.min.m30,{n:2,hit:50}); assert.deepEqual(S.min.eod,{n:2,hit:50}); assert.deepEqual(S.min.cont,{n:2,hit:100});
  assert.deepEqual(S.said,{n:3,of:4},'four readings named a share directly, three with a side'); assert.deepEqual(S.wide,{syms:2,top10:100}); assert.equal(S.chk.n,0);
});
