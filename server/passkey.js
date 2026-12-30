// 30.12 (the command "טביעת אצבע בכניסה"): sign-in with the device's own fingerprint, face or PIN (WebAuthn, a passkey).
// The recognition stays in the device; the server keeps a public key and checks a signature with it.
import {createHash, createPublicKey, randomBytes, verify} from 'node:crypto';

const sha=b=>createHash('sha256').update(b).digest();
const bytes=s=>Buffer.from(String(s||''),'base64url');
const UP=1, UV=4;   // the authenticator's flags: a person was there, and was recognised

// what waits for an answer: a challenge (good once) or a ticket for the two-step code; five minutes, in memory
// shortcut: one process, lost on a restart (the person presses again); move to the database when there is a second server
export function waiting(ms=5*60e3,max=5000){
  const m=new Map(), sweep=()=>{const t=Date.now(); for(const [k,v] of m)if(v.exp<t)m.delete(k); while(m.size>=max)m.delete(m.keys().next().value)};
  const get=k=>{const v=m.get(String(k||'')); return v&&v.exp>Date.now()?v:null};
  return {add:v=>{if(m.size>=max)sweep(); const k=randomBytes(32).toString('base64url'); m.set(k,{...v,exp:Date.now()+ms}); return k}, get, take:k=>{const v=get(k); m.delete(String(k||'')); return v}};
}

// the part both answers share: the right kind, from this site's own page, for this site, with the person recognised
export function challengeOf(clientData){try{return String(JSON.parse(bytes(clientData)).challenge||'')}catch(e){return ''}}
function common({clientData,authData},type,origin){
  let c; try{c=JSON.parse(bytes(clientData))}catch(e){throw new Error('bad_client')}
  if(c.type!==type)throw new Error('bad_type'); if(c.origin!==origin||c.crossOrigin===true)throw new Error('bad_origin');
  const a=bytes(authData); if(a.length<37||!a.subarray(0,32).equals(sha(new URL(origin).hostname)))throw new Error('bad_site');
  if((a[32]&(UP|UV))!==(UP|UV))throw new Error('not_verified');
  return {a,count:a.readUInt32BE(33)};
}
const keyOf=pub=>{const k=createPublicKey({key:bytes(pub),format:'der',type:'spki'}), d=k.asymmetricKeyDetails||{};
  if(!(k.asymmetricKeyType==='ec'&&d.namedCurve==='prime256v1')&&!(k.asymmetricKeyType==='rsa'&&d.modulusLength>=2048))throw new Error('bad_key'); return k};

// a new key: no attestation is asked for, so what is checked is that the answer is this site's and names the same key
export function checkNew({id,clientData,authData,pub},origin){
  const {a,count}=common({clientData,authData},'webauthn.create',origin), n=a.length>=55?a.readUInt16BE(53):0;
  if(!n||n>1023||a.length<55+n||!a.subarray(55,55+n).equals(bytes(id)))throw new Error('bad_id');
  try{keyOf(pub)}catch(e){throw new Error('bad_key')}
  return {count};
}
// a sign-in: the signature is over the authenticator's data and the hash of what the browser signed
export function checkUse({clientData,authData,sig},{pub,count:last},origin){
  const {count}=common({clientData,authData},'webauthn.get',origin);
  let ok=false; try{ok=verify('sha256',Buffer.concat([bytes(authData),sha(bytes(clientData))]),keyOf(pub),bytes(sig))}catch(e){}
  if(!ok)throw new Error('bad_signature');
  if((count||last)&&count<=last)throw new Error('bad_count');   // a copied key; one kept in an account (iCloud, Google) always says 0
  return {count};
}
export const deviceName=ua=>{const s=String(ua||''); return /iPhone/.test(s)?'אייפון':/iPad/.test(s)?'אייפד':/Android/.test(s)?'אנדרואיד':/Windows/.test(s)?'מחשב Windows':/Macintosh/.test(s)?'מחשב Mac':'מכשיר'};
