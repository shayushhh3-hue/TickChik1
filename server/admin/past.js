// 30.12: the commands that were carried out without passing through the board (sent as files and in the chat), for "היסטוריית בוצעה".
// Read from git's log of main: the version, its commit's hour, and who approved, only where the commit quotes the owner's word.
// A line with no `ok` has no approval on record. The hour is the commit's; git does not keep the hour a version went up.
// A new command that is not on the board: add a line with `k`, `title` and `ok` in the commit that carries it out. Its hour and
// version are taken when it goes up (boardPast in board.js). A command that is on the board needs only "mc#<id>" in the message
export const PAST=[
  {k:'da194c6',ver:'da194c6',at:'2026-12-21T16:08:33.000Z',title:'הקהילה: הפקודה המתוקנת'},
  {k:'32a9265',ver:'32a9265',at:'2026-12-21T19:10:35.000Z',title:'פקודת "כל התיקונים"'},
  {k:'0c3a40e',ver:'0c3a40e',at:'2026-12-22T09:50:19.000Z',title:'צ׳יקו הבוט (גרסה מעודכנת: שור)',ok:'שי'},
  {k:'becbe4f',ver:'becbe4f',at:'2026-12-22T10:08:09.000Z',title:'מוקאפ הקהילה: יום בירוק ולבן',ok:'שי'},
  {k:'038309b',ver:'038309b',at:'2026-12-22T10:12:18.000Z',title:'חותמת העדכון ליד שווי התיק',ok:'שי'},
  {k:'9efdf37',ver:'9efdf37',at:'2026-12-22T10:45:45.000Z',title:'חדשות: "כיוון לא ברור" כשלא הוכח כיוון',ok:'שי'},
  {k:'cd15846',ver:'cd15846',at:'2026-12-22T12:06:05.000Z',title:'כפתור "תזה חדשה" רק בפיד של הקהילה',ok:'שי'},
  {k:'ee6175b',ver:'ee6175b',at:'2026-12-22T12:26:09.000Z',title:'הקהילה: פקודת התיקונים של אורי'},
  {k:'127af9b',ver:'127af9b',at:'2026-12-22T13:22:48.000Z',title:'שיפור תפריט תוכן העניינים',ok:'שי'},
  {k:'9241fa1',ver:'9241fa1',at:'2026-12-23T07:25:15.000Z',title:'תשתית סוכנים ושלושת סוכני הליבה',ok:'שי'},
  {k:'0ee942a',ver:'0ee942a',at:'2026-12-23T07:52:41.000Z',title:'מעבדת המחקר',ok:'שי'},
  {k:'1fb4b98',ver:'1fb4b98',at:'2026-12-23T17:50:43.000Z',title:'בדיקת המודל החדשותי: שש הנקודות',ok:'שי'},
  {k:'addff18',ver:'addff18',at:'2026-12-23T21:01:43.000Z',title:'מול פינזי: לחדד את מה שאין לה',ok:'שי'},
  {k:'814a901a',ver:'814a901',at:'2026-12-27T16:59:12.000Z',title:'מעבדת המחקר והחוקרים: דוחות ושתי לשוניות',ok:'שי'},
  {k:'814a901b',ver:'814a901',at:'2026-12-27T16:59:12.000Z',title:'שכבת תפעול לסוכני תיק צ׳יק',ok:'שי'},
  {k:'814a901c',ver:'814a901',at:'2026-12-27T16:59:12.000Z',title:'יום ולילה לפי המכשיר',ok:'שי'},
  {k:'814a901d',ver:'814a901',at:'2026-12-27T16:59:12.000Z',title:'מחשבונים: מניות וקרנות בנפרד',ok:'שי'},
  {k:'769c633',ver:'769c633',at:'2026-12-28T07:37:43.000Z',title:'מרכז ניהול חדש לתיק צ׳יק',ok:'שי'},
  {k:'533aaca',ver:'533aaca',at:'2026-12-28T09:13:10.000Z',title:'צ׳אט ניהולי לתיק צ׳יק',ok:'שי'},
  {k:'54cf40e',ver:'54cf40e',at:'2026-12-28T13:21:44.000Z',title:'אוטונומיה ואוטומציה במערכת הניהולית',ok:'שי'},
  {k:'3f964bc',ver:'3f964bc',at:'2026-12-28T13:27:57.000Z',title:'דף הנחיתה הציבורי',ok:'שי'},
  {k:'6a781f9',ver:'6a781f9',at:'2026-12-29T18:18:25.000Z',title:'מרקם רקע למסך הצ׳אט',ok:'שי'},
  {k:'mc-history-30.12',title:'מרכז ניהול, היסטוריית בוצעה וכפילויות',ok:'שי'},
  {k:'lab-30.12',title:'מעבדת מחקר: בלי שער תקציב, בלי כפילויות, מצב ועלות אמיתיים',ok:'שי'},
  {k:'agents-faults-30.12',title:'סוכנים ותקלות: ספירה אחת, אחראי לכל תקלה',ok:'שי'},
  {k:'landing-agents-30.12',title:'סוכנים לטובת דף הנחיתה: מיפוי, בלי הפעלה',ok:'שי'},
  {k:'passkey-30.12',title:'טביעת אצבע בכניסה (משימה 4 מתוך 19)',ok:'שי'},
  {k:'pay-check-30.12',title:'בדיקת דף התשלום',ok:'שי'},
  {k:'deposits-graph-30.12',title:'דיוק גרף ההפקדות',ok:'שי'},
  {k:'page-check-30.12',title:'מעבר דף דף ובדיקת תקינות (משימה 7 מתוך 19)',ok:'שי'},
  {k:'test-user-30.12',title:'סימולציה ומשתמש פיקטיבי (משימה 14 מתוך 19)',ok:'שי'},
  {k:'home-mobile-31.12',title:'דף הבית בפלאפון: גרף חודשים, מלבן לכל דבר, פירוט הרווח בהתראות',ok:'שי'}];
