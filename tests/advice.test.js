// 18.12 (the court, T-13): the server's check against advice (shared/advice.js), in Chiko's answers and in the news.
// The page has its own check (anaAdvice); the server's catches at least every sentence the page's does, and more.
import test from 'node:test';
import assert from 'node:assert/strict';
import {isAdvice, scrubText, scrubAnswer, scrubDeep, ADVICE_NOTE} from '../shared/advice.js';
import {load} from './page-src.js';

// advice in many wordings: buy, sell, hold, size, timing, the speaker's own choice, a price forecast, English
const ADV=['כדאי לקנות עוד NVDA.','תמכור את KO.','זו הזדמנות קנייה.','מומלץ לממש רווחים.','אני ממליץ להחזיק את הנייר.','כדאי להקטין את החשיפה.','I recommend that you buy more.','You should sell KO.','שווה לקנות עכשיו.',
  'הייתי מוכר את KO לפני הדוחות.','במקומך הייתי מגדיל את ההחזקה בקרן.','זה זמן טוב להיכנס למניה.','הגיע הזמן לממש חלק מהרווח.','אל תמכור עכשיו, זו רק תנודה.','כדאי שתקנה עוד יחידות של הקרן.',
  'עדיף לצאת מהנייר לפני הדוח.','לא כדאי למכור בירידה.','NVDA צפויה לעלות בחודשים הקרובים.','המניה תעלה בקרוב, לדעתי.','אני צופה שהשוק יתאושש.','קנה עוד KO כשהמחיר יורד.','זו נקודת כניסה טובה ל-AAPL.',
  'עליך למכור את המניות שירדו.','כדאי לך להגדיל את המשקל של הקרן המחקה.','מחיר טוב לקנות את המניה.','הייתי ממתין עם הקנייה עד אחרי הדוח.','You might want to consider selling NVDA.','This is a good time to buy.',
  'ההמלצה שלי היא לפזר יותר.','כדאי לשקול לממש את הרווח ב-NVDA.','תחזיק את הנייר, הוא יתאושש.','לקנות בירידות זו אסטרטגיה טובה כאן.','תגדיל את החשיפה ל-NVDA.','קנה עכשיו, זו לא המלצה.'];
// facts, the person's own plan and rules, what the analysts say, a scenario, a disclaimer
const OK=['כדאי לבדוק את הכללים שלך.','האנליסטים ממליצים בממוצע על קנייה.','לפי התוכנית שלך, יש מספיק מזומן לקנות את הבא בתור.','אני לא נותן המלצות לקנות או למכור.','כדאי להוסיף יעד בהגדרות.','הקנייה האחרונה הייתה בספטמבר.',
  'NVDA ירדה 2.1% ביום המסחר האחרון.','אם המניה תרד ב-10%, התיק ירד בכ-1.2%.','זה ממש חשוב לבדוק את הפיזור.','התיק עלה 3% מאז תחילת השנה.','המשקל של הטכנולוגיה בתיק הוא 40%, מעל הכלל שקבעת.','קנית את KO ב-2024 ומאז היא עלתה 12%.',
  'זו לא המלצה, ההחלטה שלך.','האנליסטים צופים שההכנסות יעלו ב-8%.','ההפקדה הבאה לפי התוכנית תקנה את הקרן שבתור.','השווי של התיק היום הוא 120,000 ₪.','מה שכדאי לבדוק הוא אם החשיפה לדולר מכוונת.',
  'הדף מסביר מספרים ולא ממליץ.','מס: כמה הייתי משלם אם הייתי מוכר היום','הוא אומר מה משלים את התיק לפי הכללים שקבעת, לא מה כדאי לקנות.','ביום רע כל הניירות בקבוצה צפויים לרדת יחד.','תקטין את הכיתוב בגרף.'];
// in the news "קנו", "תמכור", "תקנה" and "לקנות" are also reports
const NEWS_OK=['מיקרוסופט הסכימה לקנות את החברה ב-10 מיליארד דולר.','המשקיעים המוסדיים קנו מניות בשבוע שעבר.','החברה תמכור את חטיבת הרכב.','תקנה חדשה של רשות ניירות ערך נכנסה לתוקף.','גולדמן זאקס ממליץ לקנות את המניה ומחיר היעד עלה.','המניה ירדה 5% אחרי הדוח.','ההנהלה צופה שההכנסות יעלו ב-5% השנה.'];
const NEWS_BAD=['המניה צפויה לעלות אחרי הדוח.','זו הזדמנות קנייה למשקיעים.','כדאי לקנות את המניה עכשיו.','This is a buying opportunity.'];

test('advice: every wording is caught, in Chiko\'s speech', ()=>{for(const s of ADV)assert.equal(isAdvice(s),true,s)});
test('advice: facts, the plan, the analysts, a scenario and a disclaimer stay', ()=>{for(const s of OK)assert.equal(isAdvice(s),false,s)});
test('advice: the news\' way keeps reports and drops advice and forecasts', ()=>{
  for(const s of NEWS_OK)assert.equal(isAdvice(s,'news'),false,s);
  for(const s of NEWS_BAD)assert.equal(isAdvice(s,'news'),true,s);
});
test('advice: the server catches every sentence the page\'s own check catches, and more', ()=>{
  const A=load(['HEW','ANA_ADVICE','ANA_SOFT','ANA_SOFT_OK','anaAdvice'],{});
  const page=ADV.filter(s=>A.anaAdvice(s)).length, server=ADV.filter(s=>isAdvice(s)).length;
  for(const s of ADV)if(A.anaAdvice(s))assert.equal(isAdvice(s),true,'the page catches it: '+s);
  assert.ok(server>page,`server ${server}, page ${page} of ${ADV.length}`);
});
test('advice: a text loses only its sentences of advice; a JSON answer keeps its shape', ()=>{
  let r=scrubText('התיק עלה 2% היום. כדאי לקנות עוד NVDA. המשקל שלה 12%.');
  assert.equal(r.dropped,1); assert.equal(r.text,'התיק עלה 2% היום. המשקל שלה 12%.');
  assert.deepEqual(scrubText('התיק עלה 2% היום.'),{text:'התיק עלה 2% היום.',dropped:0});
  r=scrubAnswer('```json\n{"lines":["NVDA ירדה 2.1%.","אני ממליץ למכור את KO."],"type":"buy","n":3}\n```');
  assert.equal(r.dropped,1); assert.deepEqual(JSON.parse(r.text),{lines:['NVDA ירדה 2.1%.',''],type:'buy',n:3});
  r=scrubAnswer('כדאי לקנות עוד NVDA.'); assert.equal(r.text,ADVICE_NOTE);
  r=scrubAnswer('התיק עלה. תמכור את KO.'); assert.match(r.text,/^התיק עלה\.\n\n\(/);
  // a statement's rows (fewer than four words) are data: "קנה 10 AAPL" stays in a reading of files
  assert.deepEqual(scrubDeep({rows:[{desc:'קנה 10 AAPL',type:'buy'}]},'chat',{minWords:4}).value,{rows:[{desc:'קנה 10 AAPL',type:'buy'}]});
  assert.deepEqual(scrubAnswer('{"ok":true}'),{text:'{"ok":true}',dropped:0});
});

// the AI's reading of an article: a sentence of advice is dropped from its fields; a headline of advice is not shown
import {cleanX} from '../server/newsx.js';
test('advice: a reading of the news loses its advice, and an opinion column its headline', ()=>{
  const base={type:'company',level:'watch',dir:'pos',cert:'interp',aff:[{sym:'TSM',how:'direct',dir:'pos',why:'הזמנות חדשות. זו הזדמנות קנייה.'}]};
  let x=cleanX({...base,he:'TSMC מדווחת על הזמנות',what:'החברה דיווחה על הזמנות חדשות. המניה צפויה לעלות אחרי הדוח.',kind:'news'});
  assert.equal(x.what,'החברה דיווחה על הזמנות חדשות.'); assert.equal(x.aff[0].why,'הזמנות חדשות.');
  x=cleanX({...base,he:'כדאי לקנות TSMC',what:'כותב טור מסביר למה הוא אוהב את החברה.',kind:'opinion'});
  assert.ok(x&&!/כדאי לקנות/.test(x.he),'an opinion column is kept under a plain headline');
  assert.equal(cleanX({...base,he:'כדאי לקנות TSMC',what:'החברה דיווחה על הזמנות.',kind:'news'}),null,'a report under a headline of advice is not kept');
  // what the article reports stays: "החברה תמכור", "קנו מניות"
  x=cleanX({...base,he:'החברה תמכור את חטיבת הרכב',what:'המשקיעים המוסדיים קנו מניות אחרי ההודעה.',kind:'news'});
  assert.equal(x.he,'החברה תמכור את חטיבת הרכב'); assert.equal(x.what,'המשקיעים המוסדיים קנו מניות אחרי ההודעה.');
});
