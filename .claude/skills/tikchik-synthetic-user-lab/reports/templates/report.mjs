// The one report every run writes: report.json (everything, for comparing versions), findings.json, report.md (Hebrew,
// the summary first) and court-brief.md / court.json (the same facts in the form the court skill takes).
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {LAB} from '../../engines/lab-server.mjs';
import {trend} from '../../engines/regression-engine.mjs';

const SEV=['Critical','High','Medium','Low','Informational'];
const SCEN_HE={onboarding:'הרשמה וכניסה','portfolio-management':'ניהול תיק','financial-calculations':'חישובים פיננסיים','plan-and-cash':'תוכנית ההפקדה והמזומן','risk-analysis':'מחשבון סיכונים ותרחישים','news-and-alerts':'חדשות והתראות','impact-analysis':'TikChik Impact','user-experience':'חוויית משתמש (דפדפן)',security:'אבטחה והפרדת נתונים','edge-cases':'מקרי קצה',sessions:'הדמיית התנהגות',load:'עומס',safety:'בטיחות ובידוד',lab:'המעבדה עצמה',regression:'רגרסיה'};
const DEFAULT_FIX={'financial-calculations':'לבדוק את הפונקציה שמחשבת את המספר (model, cashLedger) מול ההגדרה ב-skill tikchik, ולהוסיף בדיקה ל-tests/page-math.test.js',security:'לבדוק את access() ב-server/store.js ואת הנתיב ב-server/index.js; להוסיף בדיקה ל-tests/unit.test.js','risk-analysis':'לבדוק את stressRun() בדף','portfolio-management':'לבדוק את /api/db/doc ואת השמירה בדף','news-and-alerts':'לבדוק את partnerView() ב-server/store.js','impact-analysis':'לבדוק את impactForUser() ב-server/impact.js','user-experience':'לפתוח את המסך ברוחב 390 ולתקן לפי הראיה','edge-cases':'לטפל בקלט החריג במקום שבו הוא נקרא'};
const short=v=>{if(v==null)return '—'; const s=typeof v==='string'?v:JSON.stringify(v); return s.length>300?s.slice(0,300)+'…':s};

export function buildFindings(checks,regression){
  const by=new Map(); for(const c of checks){if(c.status!=='fail'&&c.status!=='blocked')continue; const k=c.scenario+'|'+c.id; if(!by.has(k))by.set(k,[]); by.get(k).push(c)}
  const was=new Set((regression&&regression.stillFailing)||[]);
  const F=[...by.entries()].map(([key,L])=>{const c=L[0], sev=SEV[Math.min(...L.map(x=>SEV.indexOf(x.severity)).filter(i=>i>=0))]||'Medium';
    return {id:'LAB-'+createHash('sha1').update(key).digest('hex').slice(0,8).toUpperCase(),key,scenario:c.scenario,title:c.title,severity:sev,component:c.component,blocked:c.status==='blocked',
      description:`${c.title}: ${L.length} ${L.length===1?'מקרה':'מקרים'}`+(L.some(x=>x.persona)?` אצל ${new Set(L.map(x=>x.persona)).size} משתמשים סינתטיים`:''),
      count:L.length,personas:[...new Set(L.map(x=>x.persona).filter(Boolean))].slice(0,8),byLevel:L.reduce((o,x)=>{if(x.level)o[x.level]=(o[x.level]||0)+1; return o},{}),
      steps:c.steps||[`להריץ: node .claude/skills/tikchik-synthetic-user-lab/scripts/run-lab.mjs run --only ${c.scenario}`+(c.persona?` (המשתמש ${c.persona})`:''),`הבדיקה: ${c.scenario} / ${c.id}`],
      expected:c.expected,actual:c.actual,evidence:L.slice(0,3).map(x=>({persona:x.persona,expected:x.expected,actual:x.actual,...(x.evidence?{evidence:x.evidence}:{})})),
      fix:c.fix||DEFAULT_FIX[c.scenario]||'לשחזר לפי השלבים ולתקן במקום שהרכיב מצביע עליו',status:was.has(key)?'חוזר (היה גם בהרצה הקודמת)':'חדש'}});
  if(regression&&regression.calcDrift&&regression.calcDrift.count)F.push({id:'LAB-CALCDRIFT',key:'regression|calc-drift',scenario:'regression',title:'מספר כספי השתנה לאותו תיק סינתטי מאז ההרצה הקודמת',severity:'High',component:'page/live.html: model()',
    description:`${regression.calcDrift.count} מתוך ${regression.calcDrift.compared} תיקים שנבדקו בשתי ההרצות מציגים שווי, מזומן, עלות או רווח אחרים, אף שהתיק והמחירים קבועים`,count:regression.calcDrift.count,personas:regression.calcDrift.sample.map(d=>d.persona),byLevel:{},
    steps:[`להשוות את ${regression.previous} להרצה הזו (fingerprints ב-report.json)`],expected:'אותם מספרים לאותו תיק ולאותם מחירים',actual:'מספרים שונים',evidence:regression.calcDrift.sample,fix:'אם השינוי בחישוב מכוון: לוודא שהוא תואם את ההגדרות ב-skill tikchik ולהריץ שוב (ההרצה הבאה תשווה לחדש). אם לא: רגרסיה בחישוב.',status:'חדש'});
  if(regression&&regression.p95&&regression.p95.worse)F.push({id:'LAB-SLOWER',key:'regression|slower',scenario:'regression',title:'השרת איטי יותר מההרצה הקודמת',severity:'Low',component:'server',description:`p95 של קריאות ה-API עלה מ-${regression.p95.was}ms ל-${regression.p95.now}ms`,count:1,personas:[],byLevel:{},steps:['להשוות את timings בשני הדוחות'],expected:`עד ${Math.round(regression.p95.was*(1+LAB.regression.p95WorseBy))}ms`,actual:regression.p95.now+'ms',evidence:[regression.p95],fix:'לבדוק מה נוסף בנתיב הקריאה (timings.actions.byAction בדוח)',status:'חדש'});
  return F.sort((a,b)=>SEV.indexOf(a.severity)-SEV.indexOf(b.severity)||b.count-a.count);
}

export function verdictOf(summary,findings){
  const block=findings.filter(f=>LAB.pass.blocking.includes(f.severity)&&!f.blocked), gaps=[];
  if(summary.stopped)gaps.push('ההרצה נעצרה באמצע');
  if(!summary.users.count)gaps.push('אף משתמש סינתטי לא נרשם');
  for(const f of findings.filter(x=>x.blocked))gaps.push('חסום: '+f.title);
  for(const s of summary.planned){const t=summary.scenarios[s]; if(!t||!((t.pass||0)+(t.fail||0)))gaps.push('התרחיש לא רץ: '+(SCEN_HE[s]||s))}
  if(block.length)return {code:'fail',he:'נכשל',why:`${block.length} ממצאים ברמת Critical/High`,gaps};
  if(gaps.length)return {code:'insufficient',he:'לא נבדק באופן מספק',why:gaps.join('; '),gaps};
  return {code:'pass',he:'עבר',why:summary.level==='3'?'כל 200 המשתמשים, כל התרחישים':'בהיקף של רמה '+summary.level+' ('+summary.users.count+' משתמשים); מעבדה מלאה היא רמה 3',gaps};
}

export function writeReport(summary,checks,outDir){
  const findings=buildFindings(checks,summary.regression), verdict=verdictOf(summary,findings);
  summary.verdict=verdict; summary.failing=[...new Set(checks.filter(c=>c.status==='fail').map(c=>c.scenario+'|'+c.id))];
  summary.findings={total:findings.length,bySeverity:Object.fromEntries(SEV.map(s=>[s,findings.filter(f=>f.severity===s).length]))};
  const notTested=checks.filter(c=>c.status==='not_run'||c.status==='not_implemented');
  summary.notTested=[...new Map(notTested.map(c=>[c.scenario+'|'+c.id,{scenario:c.scenario,title:c.title,status:c.status,why:c.actual}])).values()];
  const j=f=>path.join(outDir,f); fs.writeFileSync(j('report.json'),JSON.stringify(summary,null,1)); fs.writeFileSync(j('findings.json'),JSON.stringify(findings,null,1));
  // ---- report.md ----
  const L=[], T=summary.timings, row=(...c)=>L.push('| '+c.join(' | ')+' |'), fin=findings.filter(f=>f.scenario==='financial-calculations'||f.scenario==='risk-analysis'||f.id==='LAB-CALCDRIFT'), sec=findings.filter(f=>f.scenario==='security'||f.scenario==='safety');
  L.push(`# דוח מעבדת המשתמשים הסינתטיים של תיק צ׳יק`,'',`## סיכום מנהלים`,'',`**התוצאה: ${verdict.he}.** ${verdict.why}.`,'',
    `- הרצה \`${summary.runId}\`, רמה ${summary.level}, ${summary.startedAt.slice(0,16).replace('T',' ')} UTC, ${summary.durationSec} שניות, גרסה \`${summary.environment.commit||'?'}\`${summary.environment.dirty?` (+${summary.environment.dirty} קבצים שלא נכנסו לגרסה)`:''}`,
    `- ${summary.users.count} משתמשים סינתטיים (${Object.entries(summary.users.byLevel).map(([k,v])=>v+' '+({beginner:'מתחילים',intermediate:'בינוניים',advanced:'מתקדמים'}[k]||k)).join(', ')}) מתוך אוכלוסייה קבועה של ${summary.population.total} (${Object.values(summary.population.distribution).join('/')})`,
    `- ${summary.actions.count} פעולות מול השרת, ${summary.checks.total} בדיקות: ${summary.checks.pass} עברו, ${summary.checks.fail} נכשלו, ${summary.checks.other} לא רצו. שיעור הצלחה ${summary.successRate}%`,
    `- ממצאים: ${SEV.map(s=>`${summary.findings.bySeverity[s]} ${s}`).join(', ')}`,
    `- סביבה: שרת מבודד על המחשב הזה בלבד; ${summary.safety.outboundBlocked} ניסיונות יציאה לרשת נחסמו; האתר החי לא נגעו בו`,'');
  if(verdict.gaps.length)L.push('**מה חסר כדי שהבדיקה תהיה מספקת:** '+verdict.gaps.join('; '),'');
  L.push('## תרחישים','',); row('תרחיש','עברו','נכשלו','לא רצו'); row('---','---','---','---');
  for(const [s,t] of Object.entries(summary.scenarios))row(SCEN_HE[s]||s,t.pass||0,t.fail||0,(t.not_run||0)+(t.not_implemented||0)+(t.blocked||0));
  L.push('','## ממצאים',''); if(!findings.length)L.push('אין ממצאים.','');
  for(const f of findings){L.push(`### ${f.id} · ${f.severity} · ${f.title}`,'',`- **תיאור:** ${f.description}`,`- **רכיב:** ${f.component||'—'} (${SCEN_HE[f.scenario]||f.scenario})`,`- **שלבי שחזור:** ${f.steps.join(' ← ')}`,
    `- **Expected Result:** ${short(f.expected)}`,`- **Actual Result:** ${short(f.actual)}`,`- **ראיות:** ${short(f.evidence)}`,`- **משתמשים לדוגמה:** ${f.personas.join(', ')||'—'}`,`- **המלצת תיקון:** ${f.fix}`,`- **סטטוס טיפול:** ${f.status}`,'')}
  L.push('## ממצאים פיננסיים','',fin.length?fin.map(f=>`- ${f.id} (${f.severity}): ${f.description}`).join('\n'):`אין. ${Object.keys(summary.fingerprints).length} תיקים חושבו בפונקציות של הדף עצמו ונמצאו שווים לחישוב העצמאי של המעבדה.`,'');
  L.push('## ממצאי אבטחה','',sec.length?sec.map(f=>`- ${f.id} (${f.severity}): ${f.description}`).join('\n'):'אין: אף משתמש סינתטי לא קיבל מסמך, מחיר או ידיעה של משתמש אחר.','');
  L.push('## זמני תגובה','',`קריאות API (כל ההרצה): ${T.api.n} קריאות, חציון ${T.api.p50}ms, p95 ${T.api.p95}ms, מקסימום ${T.api.max}ms.`,'');
  if(Object.keys(T.db).length){row('קריאת מסד','מספר','חציון ms','p95 ms','מקס׳ ms'); row('---','---','---','---','---'); for(const [m,s] of Object.entries(T.db))row(m,s.n,s.p50,s.p95,s.max); L.push('')}
  if(T.load){L.push('### עומס','',T.load.note,''); row('במקביל','בקשות','בקשות/שנ׳','חציון ms','p95 ms','שגיאות שרת','429','הצלחה','עיכוב לולאה p95 ms','זיכרון MB','עבר'); row('---','---','---','---','---','---','---','---','---','---','---');
    for(const s of T.load.steps)row(s.concurrent,s.requests,s.rps,s.p50,s.p95,s.errors5xx,s.r429,s.successPct+'%',s.loopLagP95,s.rssMb,s.passed?'כן':'לא'); L.push('',T.load.stoppedAt?`הסולם נעצר ב-${T.load.stoppedAt} במקביל: ${T.load.why}`:`כל המדרגות שתוכננו עברו (עד ${T.load.max} במקביל).`,'')}
  if(T.ux)L.push('### דפדפן','',`${T.ux.users} משתמשים, ${T.ux.screens} מסכים; כניסה עד שהתיק מוצג: חציון ${T.ux.login.p50}ms; מעבר מסך: חציון ${T.ux.nav.p50}ms, p95 ${T.ux.nav.p95}ms.`,'');
  if(T.sessions)L.push('### הדמיית התנהגות','',`${T.sessions.sessions} שיחות, ${T.sessions.actions} פעולות (${T.sessions.abandoned} נטישות, ${T.sessions.userErrors} טעויות משתמש שתוקנו בניסיון חוזר). התסריטים נגזרים מה-seed וניתנים לשחזור: \`${T.sessions.planHash}\`.`,'');
  const S=summary.safety; L.push('## בטיחות ובידוד','',`- משתמשים סינתטיים מסומנים: ${S.synthetic}; אנשים שאינם סינתטיים במסד: ${S.strangers}`,`- משתני סביבה רגישים שהוסרו לפני טעינת השרת: ${S.envRemoved}`,`- ניסיונות יציאה לרשת שנחסמו: ${S.outboundBlocked}${S.outboundHosts.length?' ('+S.outboundHosts.slice(0,6).join(', ')+')':''}`,`- קריאות לשליחת מייל שנבלעו: ${S.mailCalls}`,`- ניקוי: ${S.cleanup.users} משתמשים ו-${S.cleanup.docs} מסמכים הוסרו, ${S.cleanup.left} נשארו; משתמש הביקורת שאינו סינתטי לא נגעו בו`,'');
  const R=summary.regression; L.push('## רגרסיה מול ההרצה הקודמת','',R.previous?[`מול \`${R.previous}\` (רמה ${R.previousLevel}, גרסה ${R.previousCommit||'?'}):`,`- כשלים חדשים: ${R.newFailures.length?R.newFailures.join(', '):'אין'}`,`- תוקנו: ${R.fixed.length?R.fixed.join(', '):'אין'}`,`- עדיין נכשלים: ${R.stillFailing.length}`,`- מספרים כספיים שזזו לאותו תיק: ${R.calcDrift.count} מתוך ${R.calcDrift.compared}`,`- p95: ${R.p95.was}ms ← ${R.p95.now}ms`].join('\n'):R.note,'');
  L.push('## מה לא נבדק','',summary.notTested.length?summary.notTested.map(n=>`- ${SCEN_HE[n.scenario]||n.scenario}: ${n.title} (${n.status==='not_implemented'?'Not Implemented':'לא רץ'}${n.why?': '+short(n.why):''})`).join('\n'):'כל מה שתוכנן רץ.','');
  L.push('## המלצות לתיקון','',findings.length?findings.filter(f=>f.severity!=='Informational').slice(0,12).map((f,i)=>`${i+1}. ${f.id} (${f.severity}): ${f.fix}`).join('\n')||'אין המלצות מחייבות.':'אין.','');
  fs.writeFileSync(j('report.md'),L.join('\n'));
  // ---- for the court: the same facts, as a case ----
  const court={schema:'tikchik-lab-report/1',runId:summary.runId,at:summary.startedAt,commit:summary.environment.commit,level:summary.level,verdict:verdict.code,users:summary.users.count,successRate:summary.successRate,
    findings:findings.map(f=>({id:f.id,severity:f.severity,title:f.title,component:f.component,area:f.scenario,count:f.count,expected:f.expected,actual:f.actual,evidence:f.evidence,status:f.status})),
    ux:findings.filter(f=>f.scenario==='user-experience').map(f=>f.id),calculation:fin.map(f=>f.id),performance:{api:T.api,load:T.load?T.load.steps:null},security:sec.map(f=>f.id),
    retests:{fixed:R.fixed||[],stillFailing:R.stillFailing||[],newFailures:R.newFailures||[]},trend:trend(10),notTested:summary.notTested};
  fs.writeFileSync(j('court.json'),JSON.stringify(court,null,1));
  fs.writeFileSync(j('court-brief.md'),[`# תיק לבית המשפט: האם גרסה ${summary.environment.commit||'?'} של תיק צ׳יק ראויה לשימוש`,'',`הטענה לדיון: "גרסה ${summary.environment.commit||'?'} של תיק צ׳יק עומדת באיכות הנדרשת".`,'',
    `ראיות ממעבדת המשתמשים הסינתטיים (הרצה ${summary.runId}, רמה ${summary.level}, ${summary.users.count} משתמשים, ${summary.checks.total} בדיקות, הצלחה ${summary.successRate}%):`,'',
    `- פסיקת המעבדה: ${verdict.he} (${verdict.why})`,...findings.slice(0,15).map(f=>`- ${f.id} [${f.severity}] ${f.title}: צפוי ${short(f.expected)}, בפועל ${short(f.actual)} (${f.count} מקרים, ${f.status})`),
    `- ביצועים: p95 של ה-API ${T.api.p95}ms${T.load?`; עומס עד ${T.load.max} במקביל${T.load.stoppedAt?', נעצר ב-'+T.load.stoppedAt:''}`:''}`,`- מגמה: ${trend(5).map(t=>`${t.at.slice(5,10)} ${t.verdict||'?'} ${t.successRate}%`).join(' ← ')||'הרצה ראשונה'}`,
    `- מה לא נבדק: ${summary.notTested.map(n=>n.title).slice(0,8).join('; ')||'אין'}`,'','הנתונים המלאים: court.json, report.json, findings.json באותה תיקייה.'].join('\n'));
  fs.writeFileSync(path.join(outDir,'..','LATEST'),summary.runId);
  return {findings,verdict,md:j('report.md'),json:j('report.json'),court:j('court-brief.md')};
}
