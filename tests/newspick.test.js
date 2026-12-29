// 30.11 the economical way of reading the news (the owner's brief: a world's short list of 8–11 events a day, the reader
// only on what was chosen, the securities' own news never limited by the world's list): the choice before the reader
// (server/newspick.js), and the two runs that use it (server/worldnews.js, server/newsx.js). No network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../server/store.js';
import {adminSchema} from '../server/admin/core.js';
import {newsId, newsAiMode, newsAiOn, newsReadCap, newsxTask, kindOf, ruleRead, _setSymNames} from '../server/newsx.js';
import {eventsOf, _setSectors, _setKinds} from '../server/pulse.js';
import {WORLD_FEED_DOC, WORLD_DOC, worldTask, worldTopCap, worldCritExtra, worldStatus} from '../server/worldnews.js';
import {stem, wordsOf, sameStory, storiesOf, fieldsOf, scoreStory, worldTop, coPick, geoOf, WORLD_FLOOR, FIELDS, FIELD_HE} from '../server/newspick.js';

process.env.ANTHROPIC_API_KEY=''; delete process.env.NEWS_AI; process.env.JOBS='0';
const at=new Date('2026-11-30T15:00:00Z'), h=n=>new Date(at.getTime()-n*3600e3).toISOString();
const mk=()=>{const s=new Store(':memory:'); adminSchema(s); return s};
const it=(title,pub,tier,ago,o={})=>({id:newsId('https://x.test/'+pub+'/'+title),title,pub,tier,lang:'en',reg:'gl',cc:'US',feed:'f',link:'https://x.test/'+encodeURIComponent(pub+'/'+title),at:h(ago),...o});
const sg=a=>({a,w:wordsOf(a.title),geo:geoOf(a.title),lang:a.lang||'en',t:Date.parse(a.at)});
// the day's headlines, as they came on 30.11.2026 (the three about Nvidia were counted as three stories by the old chooser)
const NV1=it('Nvidia expands compliance measures as U.S. Congress probes chip export controls','The Globe and Mail','h',3),
  NV2=it('Nvidia launches new measures to better comply with US export controls','Financial Times','h',2),
  NV3=it('Nvidia strengthens AI chip export controls as Jensen Huang heads to Congress','CNBC','h',4),
  MOVE=it('Seoul stocks jump over 6 pct on tech rally, market support fund hopes','Yonhap','h',2),
  COL=it('Mike Khouw: Costco has returned more than 700% in the past 10 years. I’m buying it into next week’s earnings','CNBC','h',2),
  ASK=it('Are We Closer Than We Think to World War III?','The New York Times','h',2),
  SPEECH=it('Christine Lagarde: Hearing of the Committee on Economic and Monetary Affairs of the European Parliament','European Central Bank','p',2),
  BOJ=it('Statement on Monetary Policy','Bank of Japan','p',2),
  FILM=it('Fired Warner Bros. Film Chiefs Land at Netflix','The New York Times','h',2),
  SMALL=it('Global shipping costs double as trade stalls','BusinessDay','m',20),
  ROBOT=it('China to impose export controls on certain robots','Nikkei Asia','h',3),
  PT=it('Empresas deverão informar ao governo redução de jornada a partir desta terça','Folha de S.Paulo','h',2,{lang:'pt'}),
  DE1=it('Volkswagen schließt zwei Werke in Deutschland','Handelsblatt','h',2,{lang:'de'}), DE2=it('Volkswagen schließt zwei Werke in Deutschland und streicht Stellen','Frankfurter Allgemeine','h',1,{lang:'de'});
const DAY=[NV1,NV2,NV3,MOVE,COL,ASK,SPEECH,BOJ,FILM,SMALL,ROBOT,PT,DE1,DE2];

test('30.11 one story: the headlines of several publishers about one thing, by their words; never two places at once; a word in its plainest form',()=>{
  assert.deepEqual(['raises','raised','controls','measures','launches','companies','rates','loss'].map(stem),['rais','rais','control','measur','launch','company','rate','loss']);
  assert.ok(sameStory(sg(NV1),sg(NV2)),'a third of the words, three at least, a name in common'); assert.ok(sameStory(sg(NV1),sg(NV3)));
  assert.ok(!sameStory(sg(it('Bank of Japan raises interest rates to 1 percent','Nikkei Asia','h',1)),sg(it('Bank of England raises interest rates to 5 percent','BBC','h',1))),'two places: two stories, however many words they share');
  assert.ok(!sameStory(sg(it('Stocks rise as rates fall','A','h',1)),sg(it('Oil prices rise as rates fall','B','h',1))),'only the words every headline has: not one story');
  assert.ok(!sameStory(sg(DE1),sg({...NV1})),'never across languages');
  // the first and the third share little, and are still one story through the second; the order they came in does not matter
  for(const L of [[NV1,NV2,NV3],[NV3,NV2,NV1],[NV2,NV3,NV1]]){const S=storiesOf(L); assert.equal(S.length,1,L.map(a=>a.pub).join(',')); assert.equal(S[0].length,3)}
  assert.deepEqual(fieldsOf(NV3.title),['tech','geo'],'a story may sit in several fields'); assert.deepEqual(fieldsOf('Bank of Japan raises interest rates'),['macro','finance']); assert.deepEqual(fieldsOf(FILM.title),[]);
  assert.equal(FIELDS.length,7); for(const k of FIELDS)assert.ok(FIELD_HE[k],k+' has a Hebrew name');
});

test('30.11 the world\'s short list: events only, by their importance; a slow day is not filled; a critical story is marked; a story that was read is not read again and takes its later headlines as sources',()=>{
  const T=worldTop(DAY,{now:at,n:11,kindOf}), ids=T.picks.map(s=>s.id), has=a=>T.picks.some(s=>s.members.some(m=>m.id===a.id));
  assert.equal(T.picks[0].pubs,3,'the story of three publishers leads'); assert.ok([NV1,NV2,NV3].some(a=>a.id===ids[0])); assert.equal(T.picks.filter(s=>s.members.some(m=>[NV1.id,NV2.id,NV3.id].includes(m.id))).length,1,'one reading of it');
  assert.equal(T.picks[0].crit,true,'three publishers and an event\'s words: critical'); assert.deepEqual(T.picks[0].fields,['tech','geo']);
  assert.ok(has(ROBOT)&&has(BOJ),'an event, and a central bank\'s decision'); assert.ok(has(DE1),'another language: told by two publishers');
  for(const [a,why] of [[MOVE,'a market\'s move of the day'],[COL,'a column'],[ASK,'a headline that asks'],[SPEECH,'a speech is not a decision'],[FILM,'no field of the markets'],[SMALL,'under the floor'],[PT,'another language, one publisher']])assert.ok(!has(a),why);
  assert.deepEqual([T.stats.headlines,T.stats.stories,T.stats.merged],[14,11,3]); assert.deepEqual(T.stats.dropped,{move:1,opinion:2,speech:1,nofield:1,lang:1}); assert.equal(T.stats.weak,1); assert.equal(T.stats.passed,4);
  assert.ok(T.picks.every(s=>s.score>=WORLD_FLOOR)); assert.equal(worldTop(DAY,{now:at,n:2,kindOf}).picks.length,2,'no more than asked for');
  assert.equal(scoreStory([sg(MOVE)],{now:at,kindOf}).drop,'move'); assert.equal(scoreStory([sg(it('Toyota shares jump after profit forecast raise','Nikkei Asia','h',1))],{now:at,kindOf}).drop,null,'a move with its event is that event\'s news');
  // read through one headline: the story is not chosen again, and the headlines that came since are its further sources
  const R=worldTop(DAY,{now:at,n:11,kindOf,read:new Set([NV1.id])}); assert.ok(!R.picks.some(s=>s.members.some(m=>m.id===NV2.id))); assert.equal(R.stats.read,1);
  assert.deepEqual(R.joins.map(j=>[j.to,j.items.map(a=>a.id).sort()]),[[NV1.id,[NV2.id,NV3.id].sort()]]);
  // a day with nothing of weight: nothing is chosen
  assert.equal(worldTop([SMALL,FILM,MOVE],{now:at,n:11,kindOf}).picks.length,0);
});

// a stand-in for the reader: answers by the headline
const ANS={[NV1.title]:{he:'אנבידיה מהדקת את הפיקוח על יצוא השבבים',what:'אנבידיה הודיעה על צעדי ציות חדשים.',type:'regulation',level:'imp',dir:'unclear',cert:'fact',cat:'trade',cc:['US'],ev:'nvda-export-controls',aff:[{sym:'NVDA',name:'Nvidia',as:'Nvidia',how:'direct',dir:'unclear',why:'החברה שהכתבה עליה'}],sectors:['Semiconductors'],regions:['us']},
  [ROBOT.title]:{he:'סין תטיל פיקוח על יצוא רובוטים',what:'סין הודיעה על פיקוח יצוא.',type:'sanctions',level:'imp',dir:'neg',cert:'fact',cat:'trade',cc:['CN'],ev:'china-robot-export-controls',aff:[],sectors:['Industrials'],regions:['china']},
  'Nvidia to acquire chip startup for $2 billion':{he:'אנבידיה רוכשת חברת שבבים',what:'אנבידיה תרכוש חברת שבבים ב-2 מיליארד דולר.',type:'ma',level:'imp',dir:'pos',cert:'fact',ev:'nvda-buys-startup',aff:[{sym:'NVDA',how:'direct',dir:'pos',why:'החברה שהכתבה עליה'}],sectors:['Semiconductors'],regions:['us']}};
ANS[NV2.title]=ANS[NV3.title]=ANS[NV1.title];
ANS[BOJ.title]={he:'בנק יפן מפרסם את החלטת המדיניות המוניטרית',what:'בנק יפן פרסם הודעה על המדיניות המוניטרית.',type:'macro_rates',level:'imp',dir:'unclear',cert:'fact',cat:'rates',cc:['JP'],ev:'boj-policy-statement',aff:[],sectors:['Finance'],regions:['japan']};
ANS[DE1.title]=ANS[DE2.title]={he:'פולקסווגן סוגרת שני מפעלים בגרמניה',what:'פולקסווגן הודיעה על סגירת שני מפעלים.',type:'company',level:'imp',dir:'neg',cert:'fact',cat:'industry',cc:['DE'],ev:'vw-closes-plants',aff:[],sectors:['Automotive'],regions:['europe']};
const asked=[], asker=async prompt=>{const A=JSON.parse(prompt.slice(prompt.lastIndexOf('ARTICLES:')+9)); asked.push(...A.map(a=>a.title)); return JSON.stringify(A.map(a=>({i:a.i,...(ANS[a.title]||{he:'x',what:'y',level:'info',ev:'ev-'+a.i})})))};
const noGather=async()=>({ok:0,fail:0,added:0}), noNet=async()=>new Response('',{status:404}), search=async()=>[];

test('30.11 the switch: off, economical, all; the caps of the economical way',()=>{
  const K={ANTHROPIC_API_KEY:'k'};
  assert.equal(newsAiMode(null,{...K}),'off'); assert.equal(newsAiMode(null,{...K,NEWS_AI:'1'}),'eco','switched on, the reading is the economical one'); assert.equal(newsAiMode(null,{...K,NEWS_AI:'on'}),'eco'); assert.equal(newsAiMode(null,{...K,NEWS_AI:'eco'}),'eco');
  assert.equal(newsAiMode(null,{...K,NEWS_AI:'all'}),'all','the reading as it was'); assert.equal(newsAiMode(null,{NEWS_AI:'1'}),'off','no key, no reading'); assert.equal(newsAiMode(null,{...K,NEWS_AI:'0'}),'off');
  assert.equal(newsAiMode(async()=>'[]',{}),'all','a test\'s own reader reads as before'); assert.ok(newsAiOn({NEWS_AI:'all'})&&newsAiOn({NEWS_AI:'eco'}));
  assert.deepEqual([worldTopCap(),worldCritExtra(),newsReadCap()],[11,4,40]);
  process.env.WORLD_TOP_DAY_CAP='8'; process.env.NEWS_READ_DAY_CAP='25'; assert.deepEqual([worldTopCap(),newsReadCap()],[8,25]); delete process.env.WORLD_TOP_DAY_CAP; delete process.env.NEWS_READ_DAY_CAP;
});

test('30.11 the world\'s run, the economical way: only the short list is read, within the day\'s eleven; the other headlines of a story join it unread; a critical story is read though the list is full',async()=>{
  const s=mk(); _setSymNames({NVDA:'NVIDIA Corporation'}); s.setDoc(WORLD_FEED_DOC,{items:DAY,feeds:{},updatedAt:at.toISOString()});
  asked.length=0; const late=at;   // 15:00 UTC: by this hour the day's share of the eleven is the whole of it and a batch (8+4)
  const st=await worldTask(s,{now:late,gather:noGather,ask:asker,search,pause:0,mode:'eco'});
  assert.equal(st.eco,true); assert.equal(st.cap,11,'the day\'s short list, not three hundred'); assert.equal(st.read,4,'the four events of the day, and nothing else'); assert.equal(st.usedNow,4);
  assert.equal(asked.length,4); for(const a of [MOVE,COL,ASK,SPEECH,FILM,SMALL,PT])assert.ok(!asked.includes(a.title),a.title+' is not sent to the reader');
  assert.equal(asked.filter(t=>[NV1.title,NV2.title,NV3.title].includes(t)).length,1,'one reading for the story of three publishers');
  const W=s.getDoc(WORLD_DOC).data, lead=[NV1,NV2,NV3].find(a=>W.by[a.id]&&!W.by[a.id].rules), sibs=[NV1,NV2,NV3].filter(a=>a!==lead);
  assert.ok(lead); assert.deepEqual(W.arts.find(a=>a.id===lead.id).fields,['tech','geo']); assert.equal(W.arts.find(a=>a.id===lead.id).pubs,3);
  for(const b of sibs){const x=W.by[b.id]; assert.ok(x&&x.rules===true&&x.sib===lead.id&&x.ev==='nvda-export-controls','a further source of the same event, not read: '+b.pub); assert.equal(x.level,'imp'); assert.ok(W.arts.some(a=>a.id===b.id&&a.sib===lead.id))}
  assert.equal(st.sibs,3,'the two of Nvidia and the second German headline'); assert.deepEqual([st.pick.headlines,st.pick.passed],[14,4]);
  // one event on the map, with its three publishers
  const ev=eventsOf(s,{now:late,days:3,world:'all'}).find(e=>e.k==='ev:nvda-export-controls'); assert.ok(ev); assert.equal(new Set(ev.arts.map(z=>z.a.pub)).size,3);
  // nothing is read twice; a headline that comes later joins its story unread
  asked.length=0; const NV4=it('Nvidia expands export controls ahead of Huang’s Congress hearing','Daily Sabah','m',0.2);
  s.setDoc(WORLD_FEED_DOC,{items:[...DAY,NV4],feeds:{},updatedAt:late.toISOString()});
  const st2=await worldTask(s,{now:late,gather:noGather,ask:asker,search,pause:0,mode:'eco'}); assert.equal(st2.read,0); assert.equal(asked.length,0); assert.equal(st2.sibs,1);
  assert.equal(s.getDoc(WORLD_DOC).data.by[NV4.id].ev,'nvda-export-controls');
  const WS=worldStatus(s,{now:late}); assert.equal(WS.used,4); assert.equal(WS.last.eco,true);
  // the list is full: an ordinary event waits for tomorrow, a critical story is read beyond it (and counted apart)
  const s2=mk(); s2.setDoc(WORLD_FEED_DOC,{items:[ROBOT,BOJ,NV1,NV2,NV3],feeds:{},updatedAt:at.toISOString()}); s2.setMeta('worldRead:2026-11-30','11'); asked.length=0;
  const st3=await worldTask(s2,{now:late,gather:noGather,ask:asker,search,pause:0,mode:'eco'}); assert.equal(st3.read,1); assert.deepEqual(asked.filter(t=>t===ROBOT.title||t===BOJ.title),[],'not critical: not beyond the list');
  assert.equal(st3.usedNow,11,'the list\'s count is the list\'s'); assert.equal(st3.critNow,1); assert.equal(s2.getMeta('worldCrit:2026-11-30'),'1');
  // the cap at 0 turns the world\'s reading off, the critical too
  const s3=mk(); s3.setDoc(WORLD_FEED_DOC,{items:DAY,feeds:{},updatedAt:at.toISOString()}); assert.equal((await worldTask(s3,{now:late,gather:noGather,ask:asker,search,pause:0,mode:'eco',dayCap:0})).read,0);
  _setSymNames(null);
});

test('30.11 the securities\' own events, the economical way: of the articles about held shares only the events are read, one a story, within a cap of their own; the rest keeps the rules\' reading',async()=>{
  _setSymNames({NVDA:'NVIDIA Corporation',AAPL:'Apple Inc.',AMD:'Advanced Micro Devices, Inc.'}); _setSectors({NVDA:'Technology',AAPL:'Technology'}); _setKinds({NVDA:'S',AAPL:'S'});
  const s=mk(), now=at, iso=now.toISOString(), A=(title,pub,syms,ago)=>({title,pub,link:'https://n.test/'+encodeURIComponent(title),at:h(ago),syms,seen:iso}), id=a=>newsId(a.link);
  s.setDoc('portfolio/main',{positions:[{sym:'NVDA',qty:10}],cash:[]});
  const BUY=A('Nvidia to acquire chip startup for $2 billion','Reuters',['NVDA'],2), BUY2=A('Nvidia agrees to buy chip startup in $2 billion deal','CNBC',['NVDA'],1),
    MV=A('Why Nvidia stock is falling today','Yahoo Finance',['NVDA'],1), TIP=A('3 chip stocks to buy now','Motley Fool',['NVDA','AMD'],1), OTHER=A('Apple unveils a new phone lineup','Reuters',['AAPL'],1), LISTED=A('Chip sector outlook improves on strong demand','Reuters',['NVDA'],1);
  s.setDoc('research/news',{items:[BUY,BUY2,MV,TIP,OTHER,LISTED]});
  // the choice itself
  const P=coPick([BUY,BUY2,MV,TIP,OTHER,LISTED].map(a=>({...a,id:id(a),src:'co'})),{held:new Set(['NVDA']),by:{},now,kindOf,ruleRead});
  assert.deepEqual(P.picks.map(p=>p.a.title),[BUY.title],'one article of the story'); assert.deepEqual(P.picks[0].sibs.map(a=>a.title),[BUY2.title]);
  assert.deepEqual([P.stats.held,P.stats.dropped.kind,P.stats.dropped.unnamed,P.stats.stories,P.stats.merged],[5,2,1,1,1],'not held: not weighed; a move and a tip: no events; listed under the share and not about it');
  // 29.12: a story older than a day is not read any more, whatever its points
  const OLD=[{...A('Nvidia to acquire chip startup for $2 billion','Reuters',['NVDA'],30),src:'co'}].map(a=>({...a,id:id(a)})), pick=o=>coPick(OLD,{held:new Set(['NVDA']),by:{},now,kindOf,ruleRead,...o});
  assert.equal(pick({}).picks.length,0); assert.equal(pick({}).stats.dropped.old,1); assert.equal(pick({freshH:48}).picks.length,1);
  // 29.12 (the owner: "תמשוך כל שעה 8 ידיעות הכי חשובות לאותה שעה"): eight an hour, a few every run; a story of two hours ago is dead, unless no run could have read it (the night)
  {const sp=async(t,{used=0,ago=0,last=null,o={}}={})=>{const z=mk(), T=new Date(t); z.setDoc('portfolio/main',{positions:[{sym:'NVDA',qty:10}],cash:[]}); z.setDoc('research/news',{items:[A('Nvidia to acquire chip startup for $2 billion','Reuters',['NVDA'],ago)]});
      z.setMeta('newsxHour',t.slice(0,13)+'|'+used); if(last!=null)z.setMeta('newsxAt',String(T-last*3600e3)); const st=await newsxTask(z,{now:T,general:null,fed:null,fetch:noNet,ask:asker,mode:'eco',genCap:0,dayCap:100,...o}); return [st.read,z.getMeta('newsxHour')]};
    assert.deepEqual(await sp('2026-11-30T15:05:00Z',{used:2}),[1,'2026-11-30T15|3'],'three by five past'); assert.equal((await sp('2026-11-30T15:05:00Z',{used:3}))[0],0); assert.equal((await sp('2026-11-30T15:45:00Z',{used:7}))[0],1); assert.equal((await sp('2026-11-30T15:45:00Z',{used:8}))[0],0,'the hour is full');
    assert.equal((await sp('2026-11-30T16:05:00Z',{used:0}))[0],0,'told 65 minutes ago: dead'); assert.equal((await sp('2026-11-30T16:05:00Z',{ago:5,last:0.2}))[0],0); assert.equal((await sp('2026-11-30T16:05:00Z',{ago:5,last:7}))[0],1,'the night\'s news at the morning\'s first run');
    assert.equal((await sp('2026-11-30T15:05:00Z',{used:3,o:{hourCap:20}}))[0],1,'the hour\'s cap is a variable')}
  // the run (the last one was three hours ago, so the two-hour-old telling is still within its window)
  asked.length=0; s.setMeta('newsxAt',String(now-3*3600e3)); const st=await newsxTask(s,{now,general:null,fed:null,fetch:noNet,ask:asker,mode:'eco',genCap:0});
  assert.equal(st.read,1); assert.deepEqual(asked,[BUY.title],'one call\'s worth: the event, once'); assert.equal(st.eco.cap,40); assert.equal(st.eco.usedNow,1); assert.equal(s.getMeta('newsxRead:2026-11-30'),'1'); assert.equal(st.waiting,0,'nothing waits: the rest was not chosen');
  const by=s.getDoc('research/newsx').data.by; assert.equal(by[id(BUY)].rules,undefined); assert.equal(by[id(BUY)].ev,'nvda-buys-startup');
  assert.deepEqual([by[id(BUY2)].rules,by[id(BUY2)].ev,by[id(BUY2)].sib],[true,'nvda-buys-startup',id(BUY)],'the second telling joins the event, unread');
  for(const a of [MV,TIP,OTHER,LISTED])assert.equal(by[id(a)].rules,true,a.title+': the rules\' reading of the headline'); assert.equal(by[id(MV)].kind,'move');
  // one event for the alerts, of two sources
  const E=eventsOf(s,{now,days:3}).filter(e=>e.k==='ev:nvda-buys-startup'); assert.equal(E.length,1); assert.equal(E[0].arts.length,2);
  // the next run reads nothing again; a third telling that comes later joins the event unread
  asked.length=0; const BUY3=A('Nvidia buys chip startup for $2 billion as regulators review the deal','Bloomberg',['NVDA'],0.2);
  s.setDoc('research/news',{items:[BUY,BUY2,MV,TIP,OTHER,LISTED,BUY3]});
  const st2=await newsxTask(s,{now,general:null,fed:null,fetch:noNet,ask:asker,mode:'eco',genCap:0}); assert.equal(st2.read,0); assert.deepEqual(asked,[]); assert.equal(s.getDoc('research/newsx').data.by[id(BUY3)].ev,'nvda-buys-startup');
  // the day's cap is the securities' own: reached, nothing more is read (the world's list has nothing to do with it)
  const s2=mk(); s2.setDoc('portfolio/main',{positions:[{sym:'NVDA',qty:10}],cash:[]}); s2.setDoc('research/news',{items:[BUY]}); s2.setMeta('worldRead:2026-11-30','11'); asked.length=0;
  assert.equal((await newsxTask(s2,{now,general:null,fed:null,fetch:noNet,ask:asker,mode:'eco',genCap:0,dayCap:0})).read,0); assert.equal(s2.getDoc('research/newsx').data.full,now.toISOString().slice(0,10),'18.12 (T-33): the page is told the day\'s reading is used up'); s2.setMeta('newsxAt',String(now-3*3600e3)); assert.equal((await newsxTask(s2,{now,general:null,fed:null,fetch:noNet,ask:asker,mode:'eco',genCap:0})).read,1,'the world\'s full list does not stop it'); assert.equal(s2.getDoc('research/newsx').data.full,undefined,'room left: not full');
  // the reading as it was (NEWS_AI=all, and a test\'s own reader by default): every article is read
  const s3=mk(); s3.setDoc('portfolio/main',{positions:[{sym:'NVDA',qty:10}],cash:[]}); s3.setDoc('research/news',{items:[BUY,BUY2,MV,TIP,OTHER,LISTED]});
  assert.equal((await newsxTask(s3,{now,general:null,fed:null,fetch:noNet,ask:asker})).read,6);
  _setSymNames(null);
});

test('30.11 the markets\' summary, the economical way: a few events of the general news are read a day (a cap of their own, spread over the day), one a story, and the summary is written from them',async()=>{
  _setSymNames({TSLA:'Tesla, Inc.',NVDA:'NVIDIA Corporation'});
  const now=at, G=(title,pub,ago,o={})=>({title,pub,link:'https://g.test/'+encodeURIComponent(pub+'/'+title),at:h(ago),sum:null,cat:'general',tickers:[],...o}), id=a=>newsId(a.link);
  const T1=G('Tesla rises as SpaceX merger talks advance, report says','Reuters',1), T2=G('Tesla shares rally as SpaceX merger talks advance','Yahoo',2), FED=G('Fed holds interest rates steady, signals patience on cuts','Reuters',3),
    OPEC=G('OPEC agrees to raise oil output by half a million barrels a day','Bloomberg',2), MV=G('Why Nvidia stock is falling today','Yahoo',1), TIP=G('3 chip stocks to buy now','Motley Fool',1), SOFT=G('Lessons for stocks from an old selloff','Yahoo',1);
  const A2={[T1.title]:{he:'טסלה וספייס־אקס מתקרבות למיזוג',what:'לפי דיווח, שיחות המיזוג מתקדמות.',type:'ma',level:'imp',dir:'unclear',cert:'interp',ev:'tesla-spacex-merger',aff:[{sym:'TSLA',how:'direct',dir:'unclear',why:'החברה שהכתבה עליה'}],sectors:['Automotive'],regions:['us']},
    [FED.title]:{he:'הפד הותיר את הריבית ללא שינוי',what:'הפד הותיר את הריבית ללא שינוי.',type:'macro_rates',level:'crit',dir:'unclear',cert:'fact',ev:'fed-holds-rates',aff:[],sectors:['Finance'],regions:['us']},
    [OPEC.title]:{he:'אופ״ק תגדיל את תפוקת הנפט',what:'אופ״ק הסכימה להגדיל את התפוקה.',type:'energy',level:'imp',dir:'unclear',cert:'fact',ev:'opec-raises-output',aff:[],sectors:['Energy'],regions:['middle_east']}};
  const got=[], briefs=[], reader=async prompt=>{if(!prompt.includes('ARTICLES:')){briefs.push(prompt); return JSON.stringify({lines:[{t:'לפי רויטרס, הפד הותיר את הריבית ללא שינוי.',ev:[0]},{t:'לפי רויטרס, טסלה וספייס־אקס מתקרבות למיזוג.',ev:[1]}],mkt:''})}
    const A=JSON.parse(prompt.slice(prompt.lastIndexOf('ARTICLES:')+9)); got.push(...A.map(a=>a.title)); return JSON.stringify(A.map(a=>({i:a.i,...(A2[a.title]||{he:'x',what:'y',level:'info',ev:'ev-'+a.i})})))};
  const s=mk(), general=async()=>[T1,T2,FED,OPEC,MV,TIP,SOFT];
  const st=await newsxTask(s,{now,general,fed:null,fetch:noNet,ask:reader,mode:'eco'});
  assert.deepEqual(got.slice().sort(),[FED.title,OPEC.title,T1.title].sort(),'the three events, the leading publisher\'s telling of the story; no price move, no tip, nothing under the floor');
  assert.equal(st.read,3); assert.deepEqual([st.eco.gen.cap,st.eco.gen.usedNow,st.eco.usedNow],[8,3,0],'counted in the general news\' own cap, not in the held shares\''); assert.equal(s.getMeta('newsxGen:2026-11-30'),'3');
  const D=s.getDoc('research/newsx').data; assert.deepEqual([D.by[id(T2)].rules,D.by[id(T2)].ev,D.by[id(T2)].sib],[true,'tesla-spacex-merger',id(T1)],'the second telling joins the event, unread');
  for(const a of [MV,TIP,SOFT])assert.equal(D.by[id(a)].rules,true);
  assert.equal(briefs.length,1,'the summary is asked for once'); assert.ok(D.brief&&D.brief.lines.length===2&&D.brief.n===3,'and written from the three events');
  // the next run: nothing is read again, and the same events do not write the summary again
  got.length=0; const st2=await newsxTask(s,{now:new Date(now.getTime()+10*60e3),general,fed:null,fetch:noNet,ask:reader,mode:'eco'}); assert.equal(st2.read,0); assert.deepEqual(got,[]); assert.equal(briefs.length,1);
  // the cap is the general news' own: at 0 none is read; a small one takes the story with the most points first
  const s2=mk(); assert.equal((await newsxTask(s2,{now,general,fed:null,fetch:noNet,ask:reader,mode:'eco',genCap:0})).read,0);
  got.length=0; const s3=mk(); assert.equal((await newsxTask(s3,{now,general,fed:null,fetch:noNet,ask:reader,mode:'eco',genCap:1})).read,1); assert.deepEqual(got,[T1.title],'told by two publishers, a merger');
  // spread over the day: early in the morning only a part of the day's eight may be read
  const s4=mk(), many=async()=>['Boeing to acquire parts supplier in takeover deal','Pfizer recalls heart drug after FDA warning','Exxon agrees merger with shale rival','Intel announces layoffs at chip plants','Walmart chief executive resigns after probe',
    'Toyota halts production at Japan plants after earthquake','Citigroup faces sanctions fine over lending','Airbus wins record aircraft order from India airline'].map(t=>G(t,'Reuters',1,{at:new Date(Date.parse('2026-11-30T05:00:00Z')-36e5).toISOString()}));
  assert.equal((await newsxTask(s4,{now:new Date('2026-11-30T05:00:00Z'),general:many,fed:null,fetch:noNet,ask:reader,mode:'eco'})).read,4,'by 05:00 UTC two of the eight and two more');
  _setSymNames(null);
});

test('23.12 a headline carried word for word by other sites is one telling: the points and "critical" stand on the publishers that told it themselves', ()=>{
  const T='Acme to acquire chip maker Widget in $5 billion takeover';
  const copies=scoreStory(['Reuters','SiteA','SiteB','SiteC'].map((p,i)=>sg(it(T+(i?' - Reuters':''),p,i?'m':'h',1-i/10))),{now:at});
  assert.deepEqual([copies.pubs,copies.own,copies.pts.pubs],[4,1,0],'four names, one telling');
  const told=scoreStory([sg(it(T,'Reuters','h',1)),sg(it('Chip maker Widget agrees to $5 billion sale to Acme, sources say','Bloomberg','h',0.8)),sg(it('Acme strikes chip deal for rival Widget in biggest takeover this year','CNBC','h',0.6))],{now:at});
  assert.deepEqual([told.pubs,told.own,told.pts.pubs,told.crit],[3,3,4,true],'three publishers that each told it: as before');
});

test('23.12 the second reading of an important event: asked once, within its own cap, also in a later run than the first; only the comparison is kept and the first reading stays', async()=>{
  _setSymNames({NVDA:'NVIDIA Corporation'}); _setSectors({NVDA:'Technology'}); _setKinds({NVDA:'S'});
  const s=mk(), now=at, iso=now.toISOString(), BUY={title:'Nvidia to acquire chip startup for $2 billion',pub:'Reuters',link:'https://n.test/second-reading',at:h(2),syms:['NVDA'],seen:iso}, id=newsId(BUY.link);
  s.setDoc('portfolio/main',{positions:[{sym:'NVDA',qty:10}],cash:[]}); s.setDoc('research/news',{items:[BUY]});
  let n=0; const twice=async prompt=>{const A=JSON.parse(prompt.slice(prompt.lastIndexOf('ARTICLES:')+9)), d=++n===1?'pos':'neg';
    return JSON.stringify(A.map(a=>({i:a.i,he:'אנבידיה רוכשת חברת שבבים',what:'אנבידיה תרכוש חברת שבבים.',type:'ma',level:'imp',dir:d,cert:'fact',ev:'nvda-buys-startup',aff:[{sym:'NVDA',how:'direct',dir:d,why:'החברה שהכתבה עליה'}],sectors:['Semiconductors'],regions:['us']})))};
  const run=chkCap=>newsxTask(s,{now,general:null,fed:null,fetch:noNet,ask:twice,mode:'eco',genCap:0,chkCap}), arc=()=>s.getDoc('research/newsarc/2026-11').data.items.find(x=>x.id===id);
  s.setMeta('newsxAt',String(now-3*3600e3)); const st=await run(0); assert.equal(st.read,1); assert.equal(n,1,'the cap at 0: no second reading'); assert.equal(arc().aff[0].d2,undefined);
  const st2=await run(10); assert.equal(st2.read,0); assert.equal(n,2); assert.deepEqual([st2.chk.n,st2.chk.diff,st2.chk.used],[1,1,1]); assert.equal(s.getMeta('newsxChk:2026-11-30'),'1');
  const y=s.getDoc('research/newsx').data.by[id]; assert.deepEqual([y.dir,y.aff[0].dir,y.aff[0].d2,y.chk],['pos','pos','neg',1],'the first reading stays the site\'s; the second is kept beside it');
  assert.deepEqual([arc().aff[0].dir,arc().aff[0].d2,arc().chk],['pos','neg',1],'and reaches the archive though the item was already there');
  await run(10); assert.equal(n,2,'an event is read a second time once');
  _setSymNames(null);
});
