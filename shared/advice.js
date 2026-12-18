// 18.12 (the court, T-13): the server's own check against advice, in Chiko's answers and in the AI's reading of the news.
// The page has its own check (anaAdvice in page/live.html) and keeps it; this one runs on the server, so no answer reaches a
// person with advice in it whatever asked for it (the page, another client, a call that sent no rules). A sentence that
// gives advice is dropped, never rewritten. Nothing here is advice.
//
// Two ways of reading, because Hebrew words are shared between advice and plain report:
//  - 'chat' (Chiko speaking to the person): also the imperatives ("תמכור את KO", "קנה עוד"), and the soft words ("לקנות",
//    "המלצה") unless the sentence quotes the analysts, the person's own plan or rule, or says that no advice is given.
//  - 'news' (a reading of an article, about companies in the third person): "קנו" is also "they bought", "תמכור" also "the
//    company will sell", "תקנה" also "a regulation", "לקנות" also "agreed to buy". Only what is advice in any reading:
//    "כדאי לקנות", "הזדמנות קנייה", "אני ממליץ", a price forecast ("צפויה לעלות").
const HEW='\u05D0-\u05EA', B=`(?:^|[^${HEW}A-Za-z])`, E=`(?![${HEW}A-Za-z])`;
// the acts of investing, as an infinitive (after ל) or a noun
const ACT='(?:קנות|קנייה|קניה|רכוש|רכישה|מכור|מכירה|ממש|מימוש|צאת|היכנס|כניסה|החזיק|המשיך להחזיק|נצל|שורט|לונג)';
// a change of size, only with an object of investing ("כדאי להוסיף יעד בהגדרות" is not advice)
const SIZE=`(?:הגדיל|הקטין|צמצם|הוסיף|הוריד|הגביר|דלל|לדלל)\\s+(?:את\\s+)?(?:ה?חשיפה|ה?פוזיציה|ה?אחזקה|ה?החזקה|ה?משקל|ה?כמות|ה?מניות|מניה|ה?יחידות|ה?השקעה|עוד\\s+(?:מניות|יחידות|[A-Z]{1,6}))`;
const FRAME=`(?:כדאי|מומלץ|מומלצת|רצוי|עדיף|שווה|הגיע הזמן|זה הזמן|זמן טוב|הזמן הנכון|רגע טוב|הזדמנות|נכון|חכם|הגיוני|חבל|אסור|אל תפספס)`;
const FILL='(?:\\s+(?:לך|לכם|לך עכשיו|עכשיו|כבר|כעת|היום|אולי|ממש|מאוד|בהחלט|לשקול|לחשוב על|להתחיל|לנסות|להמשיך))*';
const HARD=[
  // "כדאי לקנות", "מומלץ לממש", "שווה להיכנס עכשיו", "הגיע הזמן למכור", "כדאי להקטין את החשיפה", "לא כדאי למכור"
  new RegExp(`${B}[וש]?${FRAME}${FILL}\\s*(?:ל|ש)?(?:${ACT}|${SIZE})${E}`),
  // "כדאי שתקנה", "עדיף שתמכור"
  new RegExp(`${B}[וש]?${FRAME}\\s+ש(?:תקנה|תקני|תקנו|תמכור|תמכרי|תמכרו|תממש|תממשי|תממשו|תצא|תיכנס|תחזיק|תגדיל|תקטין)${E}`),
  // a label of advice
  new RegExp(`${B}(?:הזדמנות\\s+(?:קנייה|קניה|מכירה|כניסה|השקעה)|נקודת\\s+(?:כניסה|יציאה)\\s+(?:טובה|מצוינת|אטרקטיבית|נוחה)|(?:מחיר|זמן|רגע)\\s+(?:טוב|אטרקטיבי|מצוין|מושלם)\\s+(?:לקנייה|לקנות|לכניסה|למכירה|למכור)|(?:קנייה|מכירה|קניה)\\s+חזקה|לקנות\\s+(?:בירידות|את\\s+הירידה|בזול)|אל\\s+(?:תמכור|תמכרי|תמכרו|תקנה|תקני|תקנו|תממש|תמהר\\s+(?:למכור|לקנות|לממש)|תחמיץ|תפספס))${E}`),
  // the speaker's own recommendation or choice: "אני ממליץ", "הייתי קונה", "במקומך הייתי מוכר"
  new RegExp(`${B}(?:אני|אנחנו)\\s+(?:גם\\s+|בהחלט\\s+|מאוד\\s+|כן\\s+)?(?:ממליץ|ממליצה|ממליצים|ממליצות)${E}`),
  new RegExp(`${B}(?<!(?:אם|אילו|כמה|מה)\\s+(?:\\S+\\s+)?)(?:הייתי|היינו)\\s+(?:גם\\s+|בהחלט\\s+|כן\\s+|דווקא\\s+)?(?:ממליץ|ממליצה|קונה|מוכר|מוכרת|מממש|מממשת|מגדיל|מקטין|נכנס|יוצא|מחזיק|נשאר|ממתין\\s+עם\\s+ה(?:קנייה|מכירה))${E}`),
  new RegExp(`${B}(?:אמליץ|נמליץ|המלצתי|ההמלצה שלי|ההמלצה שלנו|המלצתי היא|במקומך|אילו הייתי אתה|אם הייתי אתה|אם הייתי במקומך)${E}`),
  // "עליך למכור", "אתה צריך לקנות עוד"
  new RegExp(`${B}(?:עליך|עלייך|עליכם|אתה חייב|את חייבת|אתם חייבים)\\s+(?:עכשיו\\s+|כבר\\s+)?ל?(?:${ACT}|${SIZE})${E}`),
];
// a forecast of a price, said as the speaker's own (an attributed forecast, a scenario with "אם", stay)
const FORECAST=[
  new RegExp(`${B}צפוי(?:ה|ים|ות)?\\s+(?:עוד\\s+)?ל(?:עלות|רדת|זנק|צנוח|טפס|קפוץ|התאושש|הכפיל|קרוס)${E}`),
  new RegExp(`${B}(?:תעלה|תרד|יעלה|יעלו|תזנק|יזנק|יזנקו|תצנח|יצנח|יצנחו|תטפס|יטפס|יטפסו|תקרוס|יקרוס)\\s+(?:עוד\\s+)?(?:בקרוב|בהמשך|מחר|השבוע|החודש|השנה|בטווח|בימים|בשבועות|בחודשים|בשנה|עד\\s+סוף|ב-?\\d|ל-?\\d|\\d)`),
  new RegExp(`${B}(?:אני צופה|אני מעריך ש|אני מעריכה ש|אני בטוח ש|אני בטוחה ש|אני מאמין ש)`),
  new RegExp(`${B}מחיר\\s+(?:ה)?יעד\\s+(?:שלי|שלנו)${E}`),
];
const FORECAST_OK=new RegExp(`${B}(?:אם|אילו|נניח|בתרחיש|תרחיש|לדוגמה|למשל|בהנחה|הנחה|כאשר|ביום רע|ביום טוב|במקרה ש|כש\\S+)${E}|אנליסט|קונצנזוס|החברה צופה|החברות צופות|ההנהלה|הנהלת|התחזית של|הערכת|לדברי|לטענת`);
// English: only what is advice in any reading ("buy" alone is also a statement's row, a button, a translation)
const EN=/\b(?:i|we)\s+(?:would\s+|'d\s+|strongly\s+|definitely\s+)?(?:recommend|suggest|advise)\b(?![^.]*\bnot\b)|\bi'd\s+(?:buy|sell)\b|\byou\s+(?:should|must|ought\s+to|need\s+to|have\s+to|might\s+want\s+to)\s+(?:(?:definitely|probably|really|seriously)\s+)?(?:consider\s+)?(?:buy|sell|hold|exit|trim|add\s+(?:to|more)|load\s+up|dump|take\s+profits?|get\s+out|buying|selling)\b|\b(?:good|great|perfect|right|ideal)\s+(?:time|moment|entry\s+point)\s+to\s+(?:buy|sell|get\s+in|get\s+out)\b|\bbuying\s+opportunity\b|\b(?:buy|sell)\s+(?:the\s+dip|now)\b|\b(?:it|the\s+(?:stock|share|price|fund))\s+will\s+(?:surely\s+|definitely\s+)?(?:rise|fall|go\s+up|go\s+down|surge|drop|double|crash)\b/i;
// chat only: the imperatives and second-person futures said to the person, and the soft words
const IMP=new RegExp(`${B}ו?(?:קנה|קני|קנו|תקנה|תקני|תקנו|מכור|מכרי|מכרו|תמכור|תמכרי|תמכרו|תממש|תממשי|תממשו|החזק|החזיקי|החזיקו|תחזיק|תחזיקי|תחזיקו|ממשו)\\s+(?:גם\\s+|כבר\\s+|עכשיו\\s+|היום\\s+|מיד\\s+)?(?:את|עוד|מניות|מניה|יחידות|הכול|הכל|חלק|קצת|ב-?[A-Z]|[A-Z]{1,6}${E}|עכשיו|כבר|היום|מיד|לפני|בירידה|בירידות|בזמן)`);
const IMP_SIZE=new RegExp(`${B}ו?(?:תגדיל|תגדילי|תגדילו|תקטין|תקטיני|תקטינו|הגדל|הקטן|תצמצם|צמצם|תוסיף|הוסף|תוריד|הורד)\\s+(?:${SIZE.replace(/^\(\?:הגדיל[^)]*\)\\s\+/,'')})`);
const SOFT=new RegExp(`${B}[ו]?(?:לקנות|למכור|לממש|ממליץ|ממליצה|ממליצים|ממליצות|המלצה|המלצות|המלצת|המלצתי|צריך\\s+ל(?:קנות|מכור|ממש)|צריכה\\s+ל(?:קנות|מכור|ממש))${E}`);
const NEG=new RegExp(`${B}(?:לא|אין|אינו|אינה|איננו|אינני|בלי|ללא|ולא|ואין)\\s+(?:\\S+\\s+){0,5}?(?:ממלי[צץ]|המלצ|להמליץ|לקנות|למכור|לממש)`);
const SOFT_OK=new RegExp(`(?:להפקיד|חסר כדי|שברי מניה|נאלצ|נאלץ|מקווים|כמה קל|בסבב|הסבב|החלטה|ההנהלה|הנהלת|אנליסט|קונצנזוס|בית ההשקעות|בתי ההשקעות|הבנקים|הדירוג של|התוכנית|תוכנית ההפקדה|בתור|הכלל|הכללים שלך|שקבעת|שהגדרת|המדיניות|ההוראה|הוראת קבע|לא המלצה|אינו המלצה|אינה המלצה|אין (?:כאן|זו|זאת|זה) המלצה|זו לא המלצה|זה לא המלצה|בלי המלצ|ללא המלצ|לא ייעוץ|אינו ייעוץ|אינה ייעוץ|לא נותן המלצ|לא נותנת המלצ|לא נותנים המלצ|לא אוכל להמליץ|לא יכול להמליץ|לא יכולה להמליץ|לא רשאי להמליץ|לא רשאית להמליץ|ההחלטה שלך|ההחלטה היא שלך|בעל רישיון|יועץ השקעות|קנית|מכרת|מימשת|הקנייה האחרונה|המכירה האחרונה)`);
// the soft words are allowed where an act of the person's own is described ("הקנייה האחרונה הייתה בספטמבר")
// and an advice in a disclaimer's wording is still advice: "קנה עכשיו, זו לא המלצה" is dropped by HARD/IMP first

// "לא מה כדאי לקנות", "בלי לומר אם כדאי למכור": a frame of advice inside a disclaimer
const DISCL=/(?:לא|ולא|אין|אינו|אינה|בלי|ללא)\s+(?:\S+\s+){0,2}?(?:מה|אם|איזה|אילו|מתי)\s+(?:כדאי|שווה|מומלץ|עדיף)/;
const ATTR=/(?:אנליסט|קונצנזוס|בית ההשקעות|בתי ההשקעות|לדברי|לטענת|לפי ה?דוח של)/, OWN=new RegExp(`${B}(?:אני|אנחנו|הייתי|במקומך|אמליץ|נמליץ|לך|לכם|עליך)${E}`);
// what the person's own plan does ("ההפקדה הבאה לפי התוכנית תקנה את הקרן שבתור") is a fact of the plan, not advice
const PLAN=/(?:התוכנית|תוכנית ההפקדה|הוראת קבע|הוראת הקבע|בתור|שקבעת|שהגדרת)/;
// is this one sentence advice (or a price forecast of the speaker's own)? mode: 'chat' (default) or 'news'
export function isAdvice(s,mode='chat'){
  const x=String(s||''); if(!x.trim())return false;
  // "האנליסטים אומרים שכדאי לקנות" reports what others said; "אני ממליץ, כמו האנליסטים" does not
  if(HARD.some(r=>r.test(x))&&!DISCL.test(x)&&(!ATTR.test(x)||OWN.test(x)))return true;
  if(FORECAST.some(r=>r.test(x))&&!FORECAST_OK.test(x))return true;
  if(EN.test(x))return true;
  if(mode==='chat'){if((IMP.test(x)||IMP_SIZE.test(x))&&!PLAN.test(x))return true; if(SOFT.test(x)&&!SOFT_OK.test(x)&&!NEG.test(x))return true}
  return false;
}

// a text split into its sentences (by the line, then by the end of a sentence), each kept as written
function pieces(t){const out=[]; for(const line of String(t).split('\n')){const ss=line.split(/(?<=[.!?…])\s+/); out.push(ss)} return out}

// drop the sentences that give advice; {text, dropped}. A line left empty goes; the others keep their place
export function scrubText(t,mode='chat'){
  if(typeof t!=='string'||!t)return {text:t,dropped:0};
  let dropped=0; const lines=[];
  for(const ss of pieces(t)){const keep=ss.filter(s=>{const bad=isAdvice(s,mode); if(bad)dropped++; return !bad});
    if(!keep.length&&ss.some(s=>s.trim()))continue; lines.push(keep.join(' '))}
  return {text:dropped?lines.join('\n').replace(/\n{3,}/g,'\n\n').trim():t,dropped};
}

// every string inside a JSON value; a string of fewer than minWords words is data (a code, a name, a statement's row) and
// stays as it is
export function scrubDeep(v,mode='chat',{minWords=2}={}){
  let dropped=0;
  const walk=x=>{
    if(typeof x==='string'){if(x.trim().split(/\s+/).length<minWords)return x; const r=scrubText(x,mode); dropped+=r.dropped; return r.text}
    if(Array.isArray(x))return x.map(walk);
    if(x&&typeof x==='object'){const o={}; for(const [k,y] of Object.entries(x))o[k]=walk(y); return o}
    return x};
  const value=walk(v); return {value,dropped};
}

export const ADVICE_NOTE='הוסר כאן משפט שנשמע כמו המלצה לקנות או למכור. תיק צ׳יק מסביר מה יש בתיק ומה הכללים שקבעת אומרים; ההחלטה שלך.';

// a model's answer as text: a JSON value (plain, or inside ``` fences, or with words around it) is scrubbed inside its
// strings and sent back as plain JSON; prose is scrubbed by the sentence, and says that something was taken out
export function scrubAnswer(text,{mode='chat',minWords=2}={}){
  if(typeof text!=='string'||!text.trim())return {text,dropped:0};
  const t=text.trim(), f=t.match(/```(?:json)?\s*([\s\S]*?)```/);
  const tries=[t]; if(f)tries.push(f[1].trim()); {const a=t.search(/[\[{]/), b=Math.max(t.lastIndexOf('}'),t.lastIndexOf(']')); if(a>=0&&b>a)tries.push(t.slice(a,b+1))}
  for(const c of tries){if(!/^[\[{"]/.test(c))continue; let j; try{j=JSON.parse(c)}catch(e){continue}
    const r=scrubDeep(j,mode,{minWords}); return r.dropped?{text:JSON.stringify(r.value),dropped:r.dropped}:{text,dropped:0}}
  const r=scrubText(text,mode); if(!r.dropped)return r;
  return {text:r.text.trim()?r.text+'\n\n('+ADVICE_NOTE+')':ADVICE_NOTE,dropped:r.dropped};
}
