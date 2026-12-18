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
  new RegExp(`${B}(?:יעלה|יעלו|תעלה|תרד|ירדו בהמשך|ימשיך|ימשיכו|תמשיך|יתאושש|יתאוששו|תתאושש|יזנק|תזנק|יזנקו|יקרוס|תקרוס|יקרסו)${E}`),
  new RegExp(`${B}ו?(?:ת|י)(?:תמוך|פגע|דחוף|רים|ריץ|זניק)\\s+(?:ב|את\\s+)?(?:מחיר|המחיר|המניה|מניית)`),
  new RegExp(`${B}פוטנציאל\\s+(?:ה)?(?:עלייה|ירידה|רווח|צמיחה|תשואה)`),
  new RegExp(`(?:מחיר|שווי)\\s+(?:ה)?הוגן`),
  /(?:בוודאות|מובטח|מובטחת|אין סיכוי ש|חייב(?:ת|ים)? לעלות|לא יכול(?:ה)? לרדת)/,
  /\b(?:will (?:rise|fall|go up|go down|recover|rally)|guaranteed|price target of \$?\d)/i,
];
// what quotes or denies, and stays: the analysts', the person's own plan or rule, "no one knows", "this is not advice"
const OK = /אנליסט|לפי התוכנית|בתוכנית שלך|הכלל ש|שקבעת|לא נותן המלצ|לא המלצה|אינו המלצה|אין המלצה|בלי המלצ|לא ממליץ|איננו ממליץ|אי אפשר לדעת|אין לדעת|לא ניתן לדעת|אף אחד לא יודע|לא יודע(?:ים|ת)? אם/;
export const isAdvice = s => { const t = String(s || ''); return !OK.test(t) && (TELL.some(r => r.test(t)) || FORECAST.some(r => r.test(t))) };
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
