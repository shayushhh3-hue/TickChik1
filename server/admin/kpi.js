// 24.12 (Ori's command "שכבת תפעול לסוכני תיק צ׳יק", part 3): the KPI and profitability screen. One management screen for the
// figures the managers ask about: the new and the active users, the activation, the retention, the cost per user, the revenue,
// and the profit or the loss. Nothing is worked out here a second time: the people are the executive dashboard's own figures
// (server/admin/metrics.js), the money is the business screen's months (server/admin/biz.js). A figure with no real source
// behind it is null with the reason in words ("חסר"), never an estimate and never a number made up.
// The research lab's calls to the model are kept in the lab's own record and not in the AI usage the business screen
// computes from; so a month's cost here is the business screen's plus what the lab really paid in that month, unless an AI
// bill was typed in for the month (the bill has the lab in it already).
import {executive, portfolioState} from './metrics.js';
import {business} from './biz.js';
import {ilParts} from '../../shared/market.js';

const heMonth=m=>`${+m.slice(5,7)}.${m.slice(2,4)}`;
const r2=n=>Math.round(n*100)/100;
export function kpiView(store,{fx=null,q={},labCost=null}={}){
  const E=executive(store,q), by=Object.fromEntries(E.metrics.map(m=>[m.k,m])), R=E.range, now=new Date().toISOString();
  const B=business(store,{months:6,fx}), mons=B.months.map(m=>{const bill=m.byCat&&m.byCat.ai>0, lab=labCost?+labCost(m.month)||0:0, add=bill?0:lab, cost=m.cost==null&&!add?null:r2((m.cost||0)+add);
    return {...m,lab,labIn:add>0,cost,perUser:cost!=null&&m.active?r2(cost/m.active):null}}), cur=mons[mons.length-1], prev=mons[mons.length-2]||null;
  const M=[], pick=(k,more={})=>{const m=by[k]; if(m)M.push({...m,go:m.go||null,...more})};
  // ---- the people: as the executive dashboard counts them ----
  pick('new',{label:`משתמשים חדשים ב-${R.len} ימים`});
  pick('mau',{label:'משתמשים פעילים ב-30 ימים'}); pick('wau'); pick('dau');
  // the activation: of the people who signed up in the range, how many entered a portfolio (only whether one exists is read)
  {const fresh=store.users().filter(u=>{const d=ilParts(new Date(u.created_at)).iso; return d>=R.from&&d<=R.to}), got=fresh.filter(u=>portfolioState(store,u).has).length;
    M.push({k:'activation',label:'אקטיבציה: נרשמו והזינו תיק',value:fresh.length?got:null,of:fresh.length||null,unit:'of',src:'תאריך ההרשמה ומסמכי התיק',how:'מתוך מי שנרשם בטווח, כמה הזינו תיק עם ניירות. נבדק רק אם קיים תיק; התוכן לא נקרא',at:now,go:'users',
      note:!fresh.length?'לא נרשם אף משתמש בטווח, ולכן אין ממה לחשב':fresh.length<10?`מעט משתמשים (${fresh.length}): לקרוא כמספרים, לא כאחוז`:null})}
  pick('retention',{label:'שימור מול התקופה הקודמת',note:by.retention&&by.retention.value==null?'לא היו פעילים בתקופה הקודמת להשוות אליהם':by.retention&&by.retention.note});
  // ---- the money: the current month as the business screen keeps it ----
  const bizSrc={src:'Business Intelligence',at:now,go:'biz'}, mo=`חודש ${heMonth(cur.month)}`;
  M.push({k:'cost',label:`עלות, ${mo}`,value:cur.cost,unit:'usd',...bizSrc,how:'מה שהוזן ידנית ביומן העלויות, עלות ה-AI המחושבת מהטוקנים ומהמחירים, ומה שמעבדת המחקר שילמה בפועל (אם לא הוזן חשבון AI לחודש)',
    note:cur.cost==null?'לא הוזנה עלות לחודש הזה ואין עלות AI רשומה':[cur.ai!=null?`AI של המשתמשים, מחושב: $${cur.ai.toFixed(2)}`:cur.aiMissing?'עלות ה-AI חסרה: אין מחיר למודל':'',cur.labIn?`מעבדת המחקר, בפועל: $${cur.lab.toFixed(2)}`:'',cur.entered?`הוזן ידנית: $${cur.entered.toFixed(2)}`:'עלות שרתים וספקים לא הוזנה',cur.fxMissing?'חסר שער דולר לסכומים בשקלים':''].filter(Boolean).join(' · ')});
  M.push({k:'perUser',label:`עלות למשתמש פעיל, ${mo}`,value:cur.perUser,unit:'usd',...bizSrc,how:'עלות החודש חלקי מספר המשתמשים שהיו פעילים בחודש (active_days)',
    note:cur.perUser==null?(cur.cost==null?'אין עלות רשומה לחודש':'לא היו משתמשים פעילים בחודש'):`${cur.active} פעילים בחודש`});
  M.push({k:'revenue',label:`הכנסות, ${mo}`,value:cur.revenue,unit:'usd',...bizSrc,how:'רק מה שהוזן ידנית ביומן ההכנסות. אין חיבור למערכת תשלומים',
    note:cur.revenue==null?(B.hasRevenue?'לא הוזנה הכנסה לחודש הזה':'לא הוזנה אף הכנסה. לאתר אין מנויים בתשלום'):null});
  // the profit or the loss only when both sides are real figures; one side missing leaves it missing
  {const ok=cur.cost!=null&&cur.revenue!=null&&!cur.fxMissing, v=ok?Math.round((cur.revenue-cur.cost)*100)/100:null;
    M.push({k:'profit',label:`${v==null?'רווח או הפסד':v<0?'הפסד':'רווח'}, ${mo}`,value:v==null?null:Math.abs(v),unit:'usd',...bizSrc,how:'הכנסות החודש פחות עלות החודש, רק כשלשניהם יש מקור',state:v==null?null:v<0?'warn':'ok',
      note:v==null?`${[cur.revenue==null?'אין הכנסה רשומה':'',cur.cost==null?'אין עלות רשומה':'',cur.fxMissing?'חסר שער דולר':''].filter(Boolean).join(', ')}`:v<0?'ההכנסות קטנות מהעלות':'ההכנסות גדולות מהעלות'})}
  return {at:now,range:R,metrics:M,months:mons.map(m=>({month:m.month,active:m.active,cost:m.cost,lab:m.labIn?m.lab:null,revenue:m.revenue,perUser:m.perUser,profit:m.cost!=null&&m.revenue!=null&&!m.fxMissing?r2(m.revenue-m.cost):null})),
    prev:prev?prev.month:null,notes:['מספר בלי מקור אמיתי מוצג כ"חסר", עם הסיבה. אין כאן הערכות ואין מספרים משוערים.',...B.notes.slice(0,2),'העלות של מעבדת המחקר נרשמת במעבדה עצמה, לפי מה ששולם בפועל על כל קריאה למודל, ונוספת כאן לעלות החודש.']}}
