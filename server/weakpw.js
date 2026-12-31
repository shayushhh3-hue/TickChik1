// 31.12 (task 20, the security check): "12345678" and "password" opened an account. A new password that is one of the
// everyday ones, a run of keys or digits, or the account's own address is refused where a person chooses it (sign-up,
// an account a manager opens, a reset, a change). A password already in use keeps working.
const WORDS=new Set(('password passw0rd p@ssword p@ssw0rd pass passpass qwerty qwert qwertyui qwertyuiop asdf asdfgh asdfghjk asdfghjkl zxcvbn zxcvbnm qazwsx qazwsxedc qweasd qweasdzxc abc abcd abcde abcdef abcdefgh '+
  'admin administrator root user guest test testtest login welcome letmein master secret changeme default temp temporary iloveyou love loveyou sunshine princess monkey dragon football baseball basketball '+
  'superman batman pokemon starwars shadow michael jordan jennifer charlie freedom whatever trustno computer internet samsung google facebook instagram whatsapp apple iphone money bitcoin '+
  'israel shalom jerusalem telaviv haifa maccabi hapoel beitar tikchik tickchik סיסמה סיסמא שלום ישראל אהבה ירושלים קווערטי').split(' '));
const RUNS=['01234567890123456789','09876543210987654321','qwertyuiopasdfghjklzxcvbnm','abcdefghijklmnopqrstuvwxyz'], KEYS=new Set(['1q2w3e4r','1q2w3e4r5t','q1w2e3r4','1qaz2wsx','1qaz2wsx3edc','zaq12wsx','147258369','1a2b3c4d','a1b2c3d4']);
export const WEAK={error:{code:'weak_password',message:'הסיסמה הזו קלה לניחוש. בחר אחרת, למשל שלוש מילים שלא קשורות זו לזו.'}};
export function weakPw(password,email=''){
  const s=String(password||'').toLowerCase(), mail=String(email||'').trim().toLowerCase(), word=s.replace(/^[^\p{L}]+|[^\p{L}]+$/gu,'');   // "Password2026!" is "password"
  if(s.length<8)return false;   // too short is said as such, by the store
  const kinds=new Set(s).size;
  return kinds<=2||(/^\d+$/.test(s)&&kinds<=4)||KEYS.has(s)||WORDS.has(s)||WORDS.has(word)||RUNS.some(r=>r.includes(s))||(!!mail&&(s===mail||word===mail.split('@')[0]||s===mail.split('@')[0]));
}
