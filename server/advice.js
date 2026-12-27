// 18.12 (the court, T-13): the server's own filter of what an AI text may say. A sentence that tells the person what to do
// with a security (buy, sell, hold, add, cut, enter, leave) or forecasts its price is dropped before anyone sees it: Chico's
// answers and the news readings. The page has its own filter too; this one holds also for a call made without the page.
const HE = 'א-ת', B = `(?:^|[^${HE}A-Za-z])`, E = `(?![${HE}A-Za-z])`;
const ACT = '(?:קנות|קנייה|קונה|מכור|מכירה|מוכר|ממש|מימוש|הגדיל|הגדלה|הקטין|הקטנה|צמצם|צמצום|הפחית|הפחתה|הוסיף|הוספה|מוסיף|היכנס|כניסה|צאת|יציאה|החזיק|מחזיק|הישאר)';
const TELL = [
  // "כדאי/עדיף/נכון יהיה/הייתי/זמן טוב/אפשר לשקול … להוסיף/למכור/להחזיק"
  new RegExp(`${B}[ושכ]?(?:כדאי|מומלץ|שווה|עדיף|נכון יהיה|רצוי|הגיע הזמן|זמן (?:טוב|מצוין|נכון)|הזדמנות|לשקול|הייתי)[^.!?\\n]{0,30}?${B}[ושכ]?(?:ל|ש)?${ACT}${E}`),
  // a command: at the start of a sentence, or "אל ת…"
  new RegExp(`^[\\s"'״׳(\\-–•*]*(?:אז\\s+)?(?:קנה|תקנה|תקני|תקנו|מכור|תמכור|תמכרי|תמכרו|תממש|תממשו|החזק|החזיקו|תחזיק|תחזיקי|הוסף|הוסיפו|תוסיף|תוסיפי|צמצם|תצמצם|הגדל|תגדיל|הקטן|תקטין|היכנס|צא)${E}`),
  new RegExp(`${B}אל\\s+ת(?:מכור|מכרי|מכרו|קנה|קני|קנו|ממש|צמצם|גדיל|קטין|וסיף|חזיק|צא)${E}`),
  new RegExp(`${B}[ושכ]?(?:ממליץ|ממליצה|ממליצים|אמליץ|המלצה שלי|המלצתי)${E}`),
  /\b(?:you should (?:buy|sell|hold|add|trim)|i(?:'d| would) (?:buy|sell|hold|add)|(?:strong )?(?:buy|sell) (?:signal|rating) from me)\b/i,
];
const FORECAST = [
  new RegExp(`${B}(?:צפוי|צפויה|צפויים|צפויות|עשוי|עשויה|עשויים|עשויות|סביר ש\\S+)\\s+(?:ל(?:המשיך|חזור)\\s+)?ל?(?:עלות|רדת|לטפס|טפס|זנק|לזנק|התאושש|צנוח|התחזק|היחלש)${E}`),
  new RegExp(`${B}(?:(?:ימשיך|ימשיכו|תמשיך)\\s+ל(?:עלות|רדת|טפס|צנוח|זנק|התחזק|היחלש|התאושש)|יעלה|יעלו|תעלה|תרד|ירדו בהמשך|יתאושש|יתאוששו|תתאושש|יזנק|תזנק|יזנקו|יקרוס|תקרוס|יקרסו)${E}`),
  new RegExp(`${B}ו?(?:ת|י)(?:תמוך|פגע|דחוף|רים|ריץ|זניק)\\s+(?:ב|את\\s+)?(?:מחיר|המחיר|המניה|מניית)`),
  new RegExp(`${B}פוטנציאל\\s+(?:ה)?(?:עלייה|ירידה|רווח|צמיחה|תשואה)`),
  new RegExp(`(?:מחיר|שווי)\\s+(?:ה)?הוגן`),
  /(?:בוודאות|מובטח|מובטחת|אין סיכוי ש|חייב(?:ת|ים)? לעלות|לא יכול(?:ה)? לרדת)/,
  /\b(?:will (?:rise|fall|go up|go down|recover|rally)|guaranteed|price target of \$?\d)/i,
];
// what quotes, and stays: the analysts', the person's own plan or rule. 21.12 (round 2, U-12): it lets a quoted "ממליצים" or a
// quoted forecast stay, never an instruction: "כדאי לקנות, אבל זו לא המלצה" goes
const QUOTE = /אנליסט|לפי התוכנית|בתוכנית שלך|הכלל ש|שקבעת/;
// 21.12 (round 2, U-12): a refusal is read apart: "אני לא יכול לומר מה המחיר ההוגן" was dropped as a forecast, and the person was
// left with no answer. The refusing clause is taken out and only what is left of the sentence is judged (the page's anaNoRef too)
const NO_T = String.raw`(?:(?!\s(?:אבל|אך|אלא|לכן|ולכן|ובכל)\s)[^,;:.!?–—\n])*`;
const NO = new RegExp(`(${B})ו?(?:(?:אני\\s+לא|איני|אינני|(?:הדף|האתר)\\s+לא)\\s+(?:יכול|יכולה|נותן|נותנת|קובע|קובעת|בוחר|בוחרת|אומר|אומרת|יודע|יודעת)|לא\\s+(?:נותן|נותנת|אתן|קובע|קובעת|אקבע|אבחר|אציין|אומר|אגיד|יודע|יודעת|יודעים|ניתן לדעת|(?:ממליץ|ממליצה|אמליץ)(?=\\s*(?:[,.;:!?]|$)|\\s+(?:לקנות,? או למכור|לקנות, למכור|על [^.,]{0,25}מסוי)))|אי אפשר\\s+(?:לדעת|לומר|לקבוע)|אין\\s+(?:לדעת|לי|בנתונים|כאן))(?![א-תA-Za-z])${NO_T}(?:,\\s*(?:(?:וגם |גם |ו)?לא\\s|לקנות|למכור|להחזיק|לממש|להגדיל|להקטין)${NO_T})*`,'g');
const noRef = t => t.replace(NO, '$1').replace(/^[\s,;:]+/, '');
const REC = TELL[3], SURE = FORECAST[5];
// 22.12 (round 2, U-20, DIF2-07): a computed "if" ("אם הדולר יעלה ב-5%, ..."), a forecast in its source's name ("לפי תחזית בנק
// ישראל") and the economy's figures are explanations, not a forecast of a security: only certainty words count in them
const ATTR = new RegExp(String.raw`^[\s"'״׳(\-–•*]*אם\s[^,.]*\d|לפי\s+ה?(?:תחזית|תחזיות|הערכת|הערכות|דוח|מאזן|נתוני)(?![^\s.,]*\s+(?:שלי|שלנו))|^[\s"'״׳(\-–•*]*(?:מדד המחירים|האינפלציה|הריבית|התוצר|האבטלה)`);
export const isAdvice = s => { const t = noRef(String(s || '')), q = QUOTE.test(t), a = ATTR.test(t); return TELL.some(r => (r !== REC || !q) && r.test(t)) || (!q && FORECAST.some(r => (!a || r === SURE) && r.test(t))) };
// a text without its advice sentences ("2.5%" is not a sentence end: only a stop followed by space or a line)
export function dropAdvice(text) {
  const parts = String(text || '').split(/(?<=[.!?…])(?=\s)|(?=\n)/);
  let n = 0; const kept = parts.filter(p => { if (isAdvice(p)) { n++; return false } return true });
  return { text: n ? kept.join('').trim() : String(text || ''), dropped: n };
}
const LEFT = 'החלק הזה הוסר, כי הוא נשמע כמו המלצה. האתר מסביר מספרים ולא ממליץ.';
// a JSON answer: every string value (keys and short codes stay as they are); otherwise the text's sentences
function walk(v, c) {
  if (typeof v === 'string') { if (v.length < 12) return v; const r = dropAdvice(v); c.n += r.dropped; return r.dropped && !r.text ? LEFT : r.text }
  if (Array.isArray(v)) return v.map(x => walk(x, c));
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = walk(v[k], c); return o }
  return v;
}
export function scrubAnswer(text) {
  const t = String(text || ''), c = { n: 0 };
  const f = t.match(/```(?:json)?\s*([\s\S]*?)```/), body = f ? f[1] : t.trim();
  if (/^[[{]/.test(body.trim())) { try { const out = JSON.stringify(walk(JSON.parse(body), c)); return { text: c.n ? out : t, dropped: c.n } } catch (e) {} }
  const r = dropAdvice(t); return { text: r.dropped && !r.text ? LEFT : r.text, dropped: r.dropped };
}
