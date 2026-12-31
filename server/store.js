// The database: one SQLite file (node:sqlite, no native build). Documents are JSON at a path, exactly as the page
// keeps them ("portfolio/main", "reports/archive/items/<id>", "data/users/<uid>/settings/main"); users and sessions
// live beside them. The access matrix below mirrors the rules the page had as a claude.ai artifact.
import {DatabaseSync} from 'node:sqlite';
import {randomBytes, scryptSync, timingSafeEqual, randomUUID, createHash, createCipheriv, createDecipheriv} from 'node:crypto';
import fs from 'node:fs';
const sidH=s=>createHash('sha256').update(String(s)).digest('hex');
// 20.12 (the court, T-18, SEC-04; the owner: yes): with TOTP_KEY in the environment a two-step secret is kept sealed
// (AES-256-GCM), so a copy of the database alone cannot make codes. A secret kept in the clear still reads, and is sealed
// at the next start. Without the key a sealed secret cannot be read: removing TOTP_KEY leaves only the backup codes
const totpK=()=>{const k=String(process.env.TOTP_KEY||''); return k.length>=16?createHash('sha256').update('totp:'+k).digest():null};
export const sealTotp=v=>{const k=totpK(); if(!v||!k||String(v).startsWith('enc1:'))return v; const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',k,iv), x=Buffer.concat([c.update(String(v),'utf8'),c.final()]); return 'enc1:'+Buffer.concat([iv,c.getAuthTag(),x]).toString('base64')};
export const openTotp=v=>{if(!v||!String(v).startsWith('enc1:'))return v||null; const k=totpK(); if(!k)return null; try{const b=Buffer.from(String(v).slice(5),'base64'), d=createDecipheriv('aes-256-gcm',k,b.subarray(0,12)); d.setAuthTag(b.subarray(12,28)); return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8')}catch(e){return null}};
import path from 'node:path';
import {can} from './admin/core.js';

const isMap=v=>v&&typeof v==='object'&&!Array.isArray(v);
export function deepMerge(a,b){const o={...(isMap(a)?a:{})};for(const [k,v] of Object.entries(b||{})){if(v===undefined)continue;o[k]=isMap(v)&&isMap(o[k])?deepMerge(o[k],v):v}return o}

export const NOT_TEST='uid not in (select id from users where test=1)';   // for a count over people's rows
export class Store{
  constructor(file){
    if(file!==':memory:')fs.mkdirSync(path.dirname(file),{recursive:true});
    this.db=new DatabaseSync(file);
    this.db.exec(`pragma journal_mode=wal; pragma synchronous=normal;
      create table if not exists docs(path text primary key, coll text not null, id text not null, data text not null, updated_at text not null);
      create index if not exists docs_coll on docs(coll);
      create table if not exists users(id text primary key, email text unique not null, name text, hash text not null, salt text not null, role text not null, created_at text not null, must_change integer default 0);
      create table if not exists sessions(sid text primary key, uid text not null, created_at text not null, expires_at text not null, ua text);
      create table if not exists passkeys(id text primary key, uid text not null, pub text not null, count integer not null default 0, name text, created_at text not null, last_used text);
      create table if not exists meta(k text primary key, v text not null);
      create table if not exists ai_usage(uid text not null, day text not null, calls integer not null default 0, input integer not null default 0, output integer not null default 0, primary key(uid,day));
      create table if not exists ai_models(day text not null, model text not null, calls integer not null default 0, input integer not null default 0, output integer not null default 0, primary key(day,model));`);
    // the quick reads of statements, counted apart from the daily quota (14.10.2026): a database from before gets the column
    if(!this.db.prepare("select 1 from pragma_table_info('ai_usage') where name='quick'").get())this.db.exec('alter table ai_usage add column quick integer not null default 0');
    // two-step sign-in (21.10.2026): the authenticator's secret, whether it is on, the last code's counter (a code is good
    // once), and the hashes of the backup codes
    for(const [c,t] of [['test','integer not null default 0'],['totp_secret','text'],['totp_on','integer not null default 0'],['totp_last','integer not null default -1'],['totp_backup','text'],['ref_code','text'],['ref_by','text']])   // 29.12: a person's own invitation code, and who invited them
      if(!this.db.prepare("select 1 from pragma_table_info('users') where name=?").get(c))this.db.exec(`alter table users add column ${c} ${t}`);
    // 18.12 (the court, T-18, SEC-04): a session is kept by the sha256 of its id (hex, 64), so a leaked database or backup opens
    // no session; the cookie keeps the id itself. Sessions from before (43 characters) are hashed in place: nobody is signed out
    for(const r of this.db.prepare('select sid from sessions where length(sid)<>64').all())this.db.prepare('update sessions set sid=? where sid=?').run(sidH(r.sid),r.sid);
    if(totpK())for(const r of this.db.prepare("select id,totp_secret from users where totp_secret is not null and totp_secret not like 'enc1:%'").all())this.db.prepare('update users set totp_secret=? where id=?').run(sealTotp(r.totp_secret),r.id);
    this.listeners=new Set();
  }
  sidH(s){return sidH(s)}
  // ---- documents ----
  getDoc(p){const r=this.db.prepare('select data, updated_at from docs where path=?').get(p); return r?{exists:true,data:JSON.parse(r.data),updatedAt:r.updated_at,id:p.slice(p.lastIndexOf('/')+1)}:{exists:false,data:null,id:p.slice(p.lastIndexOf('/')+1)}}
  setDoc(p,data,{silent=false}={}){const i=p.lastIndexOf('/'); const now=new Date().toISOString();
    this.db.prepare('insert into docs(path,coll,id,data,updated_at) values(?,?,?,?,?) on conflict(path) do update set data=excluded.data, updated_at=excluded.updated_at').run(p,p.slice(0,i),p.slice(i+1),JSON.stringify(data===undefined?null:data),now);
    if(!silent)this.emit({op:'set',path:p,at:now}); return now}
  updateDoc(p,data){const cur=this.getDoc(p); return this.setDoc(p,deepMerge(cur.exists?cur.data:{},data))}
  deleteDoc(p){const r=this.db.prepare('delete from docs where path=?').run(p); if(r.changes)this.emit({op:'delete',path:p,at:new Date().toISOString()})}
  // the documents of one collection (direct children only), optionally sorted by a top-level field
  listDocs(coll,{orderBy=null,dir='asc',limit=0,where=null}={}){
    let rows=this.db.prepare('select id, data, updated_at from docs where coll=?').all(coll).map(r=>({id:r.id,data:JSON.parse(r.data),updatedAt:r.updated_at}));
    if(where)rows=rows.filter(r=>{const v=(r.data||{})[where.f];return where.op==='=='?v===where.v:where.op==='!='?v!==where.v:where.op==='>'?v>where.v:where.op==='>='?v>=where.v:where.op==='<'?v<where.v:where.op==='<='?v<=where.v:true});
    if(orderBy)rows.sort((a,b)=>{const x=(a.data||{})[orderBy],y=(b.data||{})[orderBy];const c=x==null&&y==null?0:x==null?1:y==null?-1:x>y?1:x<y?-1:0;return dir==='desc'?-c:c});
    if(limit>0)rows=rows.slice(0,limit);
    return rows;
  }
  // every document under a prefix (for wiping and exporting)
  pathsUnder(prefix){return this.db.prepare("select path from docs where path like ? escape '\\'").all(prefix.replace(/[%_\\]/g,'\\$&')+'/%').map(r=>r.path)}
  // 31.12 (task 20): what one person's documents take on the disk
  docBytes(p){return (this.db.prepare('select length(cast(data as blob)) n from docs where path=?').get(p)||{n:0}).n}
  userBytes(uid){return this.db.prepare('select coalesce(sum(length(cast(data as blob))+length(path)+100),0) n from docs where (path>=? and path<?) or path=?').get('data/users/'+uid+'/','data/users/'+uid+'0','watch/'+uid).n}
  allDocs(){return this.db.prepare('select path, data from docs').all().map(r=>[r.path,JSON.parse(r.data)])}
  batch(writes){const at=[]; this.db.exec('begin'); try{for(const w of writes){if(w.delete){this.deleteDoc(w.path); at.push(null)} else at.push(this.setDoc(w.path,w.data))} this.db.exec('commit')}catch(e){this.db.exec('rollback');throw e} return at}
  // ---- change notifications (one process, so an in-memory list is enough) ----
  onChange(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn)}
  emit(ev){for(const fn of this.listeners){try{fn(ev)}catch(e){}}}
  // ---- meta ----
  getMeta(k){const r=this.db.prepare('select v from meta where k=?').get(k);return r?r.v:null}
  setMeta(k,v){this.db.prepare('insert into meta(k,v) values(?,?) on conflict(k) do update set v=excluded.v').run(k,String(v))}
  // ---- Claude usage per user per day (Israel date) ----
  // calls: what counts in the daily quota (a question to צ׳יקו, a statement read by the strongest model); quick: the quick
  // read of a statement that runs next to that read, with a cap of its own
  aiUsage(uid,day){return this.db.prepare('select calls, input, output, quick from ai_usage where uid=? and day=?').get(uid,day)||{calls:0,input:0,output:0,quick:0}}
  aiAdd(uid,day,{calls=0,input=0,output=0,quick=0}={}){this.db.prepare('insert into ai_usage(uid,day,calls,input,output,quick) values(?,?,?,?,?,?) on conflict(uid,day) do update set calls=calls+excluded.calls, input=input+excluded.input, output=output+excluded.output, quick=quick+excluded.quick').run(uid,day,calls|0,input|0,output|0,quick|0)}
  // per model and day, for the cost: the models differ a lot in price
  aiModelAdd(day,model,{calls=0,input=0,output=0}={}){this.db.prepare('insert into ai_models(day,model,calls,input,output) values(?,?,?,?,?) on conflict(day,model) do update set calls=calls+excluded.calls, input=input+excluded.input, output=output+excluded.output').run(day,String(model||'?').slice(0,60),calls,input,output)}
  aiModelsSince(day){return this.db.prepare('select model, sum(calls) calls, sum(input) input, sum(output) output from ai_models where day>=? group by model order by model').all(day)}
  aiSince(day){return this.db.prepare(`select uid, sum(calls) calls, sum(input) input, sum(output) output, sum(quick) quick from ai_usage where day>=? and ${NOT_TEST} group by uid`).all(day)}
  // ---- users ----
  static hash(pw,salt){return scryptSync(String(pw),salt,64).toString('hex')}
  userByEmail(email){return this.db.prepare('select * from users where email=?').get(String(email||'').trim().toLowerCase())||null}
  userById(id){return this.db.prepare('select * from users where id=?').get(id)||null}
  // 30.12: the people of the site. The fictional test user (server/admin/testuser.js) is not one of them: only a caller that asks gets it too
  users({test=false}={}){return this.db.prepare(`select id, email, name, role, created_at, must_change, test from users${test?'':' where test=0'} order by created_at`).all()}
  testUser(){return this.db.prepare('select * from users where test=1').get()||null}
  setRole(id,role){if(!['admin','friend'].includes(role))throw new Error('bad_role'); const u=this.userById(id); if(!u)throw new Error('not_found'); if(u.role==='owner')throw new Error('owner'); if(u.test)throw new Error('test_user'); this.db.prepare('update users set role=? where id=?').run(role,id); try{this.db.prepare('update users set perms=null where id=?').run(id)}catch(e){} return this.userById(id)}
  addUser({email,name='',password,role='friend',mustChange=false,test=false}){
    email=String(email||'').trim().toLowerCase(); if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('bad_email');
    if(String(password||'').length<8)throw new Error('short_password');
    if(this.userByEmail(email))throw new Error('exists');
    const salt=randomBytes(16).toString('hex'), id='u_'+randomUUID().replace(/-/g,'').slice(0,20);
    this.db.prepare('insert into users(id,email,name,hash,salt,role,created_at,must_change,test) values(?,?,?,?,?,?,?,?,?)').run(id,email,String(name||''),Store.hash(password,salt),salt,role,new Date().toISOString(),mustChange?1:0,test?1:0);
    return this.userById(id);
  }
  setPassword(id,password,{mustChange=false}={}){if(String(password||'').length<8)throw new Error('short_password'); const salt=randomBytes(16).toString('hex'); this.db.prepare('update users set hash=?, salt=?, must_change=? where id=?').run(Store.hash(password,salt),salt,mustChange?1:0,id)}
  checkPassword(user,password){if(!user)return false; const h=Buffer.from(Store.hash(password,user.salt),'hex'), g=Buffer.from(user.hash,'hex'); return h.length===g.length&&timingSafeEqual(h,g)}
  // ---- two-step sign-in ----
  totpOf(id){const u=this.userById(id); if(!u)return null; let b=[]; try{b=JSON.parse(u.totp_backup||'[]')}catch(e){} return {secret:openTotp(u.totp_secret),on:!!u.totp_on,last:u.totp_last==null?-1:+u.totp_last,backup:Array.isArray(b)?b:[]}}
  totpPending(id,secret){this.db.prepare('update users set totp_secret=?, totp_on=0, totp_last=-1, totp_backup=null where id=?').run(sealTotp(secret),id)}
  totpEnable(id,hashes,counter){this.db.prepare('update users set totp_on=1, totp_last=?, totp_backup=? where id=?').run(counter,JSON.stringify(hashes),id)}
  totpOff(id){this.db.prepare('update users set totp_secret=null, totp_on=0, totp_last=-1, totp_backup=null where id=?').run(id)}
  totpUsed(id,counter){this.db.prepare('update users set totp_last=? where id=?').run(counter,id)}
  totpBackupUse(id,hash){const t=this.totpOf(id); if(!t||!t.backup.includes(hash))return false; this.db.prepare('update users set totp_backup=? where id=?').run(JSON.stringify(t.backup.filter(h=>h!==hash)),id); return true}
  // ---- fingerprint sign-in (30.12): a device's public key, never a fingerprint ----
  passkeys(uid){return this.db.prepare('select id, name, created_at, last_used from passkeys where uid=? order by created_at').all(uid)}
  passkey(id){return this.db.prepare('select * from passkeys where id=?').get(String(id||''))||null}
  passkeyAdd(uid,{id,pub,count,name}){this.db.prepare('insert into passkeys(id,uid,pub,count,name,created_at) values(?,?,?,?,?,?)').run(id,uid,pub,count,name,new Date().toISOString())}
  passkeyUsed(id,count){this.db.prepare('update passkeys set count=?, last_used=? where id=?').run(count,new Date().toISOString(),id)}
  passkeyDrop(uid,id){return id==null?this.db.prepare('delete from passkeys where uid=?').run(uid).changes:this.db.prepare('delete from passkeys where uid=? and id=?').run(uid,String(id)).changes}
  // 29.12 (the owner: a friend brought = 50% off a month, two = a month free): the personal invitation. Only accounts that exist
  // count, so opening and deleting one earns nothing. There is no payment yet: what was earned is only told
  refCode(id,make){const u=this.userById(id); if(u.ref_code)return u.ref_code; const c=make(); this.db.prepare('update users set ref_code=? where id=?').run(c,id); return c}
  refOwner(code){return code?this.db.prepare('select * from users where ref_code=?').get(code)||null:null}
  refSet(id,by){this.db.prepare('update users set ref_by=? where id=?').run(by,id)}
  refCount(id){return this.db.prepare('select count(*) n from users where ref_by=?').get(id).n}
  endSessionsBut(uid,sid){this.db.prepare('delete from sessions where uid=? and sid<>?').run(uid,sid?sidH(sid):'')}
  // 16.12 (the audit): what is kept about a person goes with the account: their documents, what they saw, their AI use, their
  // days and their devices (they stayed). The sign-in log and the audit log stay: they are the site's security record
  removeUser(id){this.db.prepare('delete from sessions where uid=?').run(id); this.passkeyDrop(id); this.db.prepare('delete from users where id=?').run(id);
    for(const p of ['seen/'+id,'watch/'+id,...this.pathsUnder('data/users/'+id)])this.deleteDoc(p);
    for(const q of ['delete from ai_usage where uid=?','delete from active_days where uid=?','delete from subs where uid=?','delete from meta where k=?'])try{this.db.prepare(q).run(q.includes('meta')?'push:'+id:id)}catch(e){}
    for(const k of ['mail:'+id,'reset:'+id,'live:'+id,'pf1:'+id])try{this.db.prepare('delete from meta where k=?').run(k)}catch(e){}
    // 20.12: what they wrote in the community, what others wrote under it, and every trace of them there
    // 31.12 (task 20): and their inquiries to the support, with the answers
    for(const q of ['delete from ticket_msgs where ticket_id in (select id from tickets where uid=:id)','delete from tickets where uid=:id','delete from cm_comments where uid=:id or post in (select id from cm_posts where uid=:id)','delete from cm_marks where uid=:id or target=:id or target in (select id from cm_posts where uid=:id)','delete from cm_notes where uid=:id or frm=:id or post in (select id from cm_posts where uid=:id)','delete from cm_posts where uid=:id','delete from cm_profiles where uid=:id',
      // 21.12: their quiet settings, votes, messages both ways, rooms (a room they opened closes) and memberships
      'delete from cm_prefs where uid=:id','delete from cm_votes where uid=:id','delete from cm_guess where uid=:id','delete from cm_dm where frm=:id or too=:id','delete from cm_clinic where uid=:id or cid in (select id from cm_clinic where uid=:id)',"update cm_rooms set status='gone' where owner=:id",'delete from cm_live where host=:id or room in (select id from cm_rooms where owner=:id)','delete from cm_members where uid=:id or room in (select id from cm_rooms where owner=:id)'])try{this.db.prepare(q).run({id})}catch(e){}}   // 18.12 (the court, T-57, SEC-08): the mail and password-reset leftovers too   // active_days is the management centre's table: absent in a bare store
  // ---- sessions ----
  newSession(uid,ua=''){const sid=randomBytes(32).toString('base64url'); const now=Date.now(); this.db.prepare('insert into sessions(sid,uid,created_at,expires_at,ua) values(?,?,?,?,?)').run(sidH(sid),uid,new Date(now).toISOString(),new Date(now+30*864e5).toISOString(),String(ua||'').slice(0,200)); return sid}
  session(sid){if(!sid)return null; const h=sidH(sid), s=this.db.prepare('select * from sessions where sid=?').get(h); if(!s)return null; if(s.expires_at<new Date().toISOString()){this.db.prepare('delete from sessions where sid=?').run(h);return null} return this.userById(s.uid)}
  endSession(sid){this.db.prepare('delete from sessions where sid=?').run(sidH(sid))}
  endSessions(uid){this.db.prepare('delete from sessions where uid=?').run(uid)}
  close(){this.db.close()}
}

// 30.10: an admin (role 'admin') runs the site as the owner does, in every respect: the users and their roles, the
// system's health, the research, the prices and the news of every security, the jobs, the mails. 31.10: and invests
// apart, with their own portfolio, plan, history and settings under data/users/<id>/; the owner's own documents
// (portfolio/main, settings/main and the rest) are the owner's, as the admin's are the admin's. ownerLike is for
// running the site, isOwner for the owner's own documents.
export const ownerLike=u=>!!u&&(u.role==='owner'||u.role==='admin');
export const isOwner=u=>!!u&&u.role==='owner';
// the owner's own documents: the portfolio, the plan, the settings, the history (not history/prices), the reports, the
// alerts, the usage and the news' state
export const OWN_DOCS=new Set(['portfolio','plan','settings','history','reports','alerts','usage','news','journal']);   // 1.11: journal/main, the theses and the journal
// ---- who may read and write a path: the same matrix as the artifact's rules ----
// user: {id, role:'owner'|'friend'} or null; returns 'rw' | 'r' | ''
const newsIdOf=link=>createHash('sha1').update(String(link||'')).digest('hex').slice(0,12);
export function access(user,p){
  if(!user)return '';
  // 31.12 (task 20): the shared documents are written by the owner, or by an admin who has "system". An admin whose
  // permissions were taken away kept writing them all; without "view" the management's own are not read either
  const seg=p.split('/'), owner=isOwner(user)||(user.role==='admin'&&can(user,'system'));
  if(seg[0]==='data'&&seg[1]==='users')return seg[2]===user.id?'rw':'';
  // each person's list of symbols is theirs alone; the price job reads them on the server, not through this matrix
  if(seg[0]==='watch')return seg[1]===user.id?'rw':'';
  // 15.12 (the audit): seen/<uid> says which securities a person holds and system/consist the owner's totals; ACCESS.md: an admin sees no one's holdings
  if(seg[0]==='seen')return '';
  if(p==='system/consist')return isOwner(user)?'rw':'';
  if(p==='system/selfcheck')return isOwner(user)?'rw':'';   // 28.12 (the security pass): the page's self-check keeps shekel totals of the screens; an admin read it through /api/db/doc
  if(seg[0]==='research'&&seg[1]==='newsarc')return isOwner(user)?'rw':'';   // 2.12: the owner's alone, as its comment always said
  if(seg[0]==='research'&&seg[1]==='newsscore_own')return isOwner(user)?'rw':'';   // 29.11: the model's last calls name the securities: the owner's alone   // the archive of the readings about everybody's securities: the owner's alone
  if(seg[0]==='research'&&/^pressure/.test(seg[1]||''))return isOwner(user)?'rw':'';   // 8.11: the pressure gauge and its record: the owner's alone until it is calibrated
  // 19.11 TikChik WORLD IMPACT: the global event graph, its daily snapshots and the admins' corrections are the management's;
  // read-only even for them through this API (a correction goes through /api/admin/impact/fix, which checks "edit" and is
  // audited). A user's own view comes from /api/impact, cut on the server to their portfolio
  if(seg[0]==='research'&&/^impact/.test(seg[1]||''))return isOwner(user)?'r':'';   // 20.12 (round 2, U-09; ACCESS.md): an admin sees no list of what is held, so this, the world and the topics are the owner's
  // 24.11 TikChik WORLD: the world's news (the headlines gathered, the readings, the symbols confirmed) are large, and are
  // served to a user through /api/impact (the map's view of the whole world), never as documents
  if(seg[0]==='research'&&/^world/.test(seg[1]||''))return isOwner(user)?'r':'';
  // 25.11: the search phrases of every held company's business (server/topicnews.js) are keyed by the securities people hold
  if(seg[0]==='research'&&seg[1]==='topics')return isOwner(user)?'r':'';
  if(seg[0]==='quotes'||seg[0]==='research')return owner?'rw':'r';
  if(seg[0]==='history'&&seg[1]==='prices')return owner?'rw':'r';
  if(OWN_DOCS.has(seg[0]))return isOwner(user)?'rw':'';
  return owner?'rw':user.role==='admin'&&can(user,'view')?'r':'';
}
// a document that is everybody's, not one person's own
export const isShared=p=>{const s=String(p).split('/'); return s[0]!=='watch'&&!(s[0]==='data'&&s[1]==='users')&&(!OWN_DOCS.has(s[0])||(s[0]==='history'&&s[1]==='prices'))};
export const canRead=(u,p)=>access(u,p)!=='';
export const canWrite=(u,p)=>access(u,p)==='rw';

// ---- the shared documents as a partner sees them: only the securities of their own portfolio, history, settings and
// watch list. The prices, the monthly closes and the research all cover everybody's securities (the owner's and the
// other partners'), and a list of what someone holds is private even without the quantities.
const SHARED_BY_SYM=new Set(['quotes/latest','history/prices','research/latest','research/comove','research/longterm','research/news','research/newsx','research/x','research/stories','research/ecocal','research/insiders','research/etf','research/quiet']);
export function symsOfUser(store,uid){
  const out=new Set(), walk=v=>{if(Array.isArray(v)){for(const x of v)walk(x)}else if(isMap(v)){for(const [k,x] of Object.entries(v)){if(k==='sym'&&typeof x==='string')out.add(x); else walk(x)}}};
  for(const d of ['portfolio','history','settings']){const r=store.getDoc(`data/users/${uid}/${d}`); if(r.exists)walk(r.data)}
  const st=store.getDoc(`data/users/${uid}/settings`); if(st.exists&&isMap(st.data.pxAlerts))for(const k of Object.keys(st.data.pxAlerts))out.add(k.replace(/^TLV:/,''));
  const w=store.getDoc('watch/'+uid); if(w.exists)for(const k of ['syms','marks','held','seen','pots'])for(const s of ((w.data||{})[k]||[]))if(typeof s==='string')out.add(s.replace(/^TLV:/,''));
  return out;
}
// 2.12 (the security review, high): a symbol a person has just put on their own lists does not open the shared documents
// at once: what is already in them would tell that somebody else holds or follows it. It opens once the document was
// written after it came in (the next price run, the next research run, which then cover it for this person's own sake).
// The first look after this rule came in counts the lists as they were (nothing hidden that was shown before).
// shortcut: a symbol's time is kept per person in seen/<uid> (a server document no one reads through the API), never pruned
export function seenOfUser(store,uid,ok){
  const p='seen/'+uid, d=store.getDoc(p), was=d.exists&&d.data&&isMap(d.data.at)?d.data.at:null, at=was?{...was}:{};
  const now=new Date().toISOString(), base=was?now:'1970-01-01T00:00:00.000Z'; let ch=!was;
  for(const s of ok)if(!at[s]){at[s]=base; ch=true}
  if(ch)store.setDoc(p,{at},{silent:true});
  return at}
// 20.12 (round 2, U-09): was this security on the person's lists when the article or the event (its time) came out? What is
// older would tell that somebody else followed it before them
export function symSince(store,uid){const ok=symsOfUser(store,uid), at=seenOfUser(store,uid,ok); return (s,when)=>ok.has(s)&&String(at[s]||'')<=String(when||'')}
// may this person see a security's own documents (research/s_<KEY>, quotes/c_<KEY>)? The owner: yes. Anyone else: a
// security of their own lists that was there before the document was written, or one of the public list everyone gets
export function symDocOk(store,user,key,writtenAt,uni){
  if(isOwner(user))return true; if(uni&&uni.has(key))return true;
  const ok=symsOfUser(store,user.id), keyOf=s=>String(s).replace(':','_').replace(/[^A-Za-z0-9_.\-]/g,'_'), at=seenOfUser(store,user.id,ok);
  for(const s of ok)if(keyOf(s)===key||keyOf('TLV:'+s)===key)return !writtenAt||String(at[s]||'')<=String(writtenAt);
  return false}
export function partnerView(store,user,p,data){
  if(!user||isOwner(user)||!SHARED_BY_SYM.has(p)||!isMap(data))return data;   // 2.12: the admin too (ACCESS.md: the admin sees no one's holdings)
  const ok0=symsOfUser(store,user.id), at=seenOfUser(store,user.id,ok0), w=String(store.getDoc(p).updatedAt||data.updatedAt||'');
  const ok=new Set([...ok0].filter(s=>!w||String(at[s]||'')<=w)), has=s=>ok.has(s), pick=m=>isMap(m)?Object.fromEntries(Object.entries(m).filter(([k])=>has(k))):m;
  const both=a=>Array.isArray(a)?a.filter(o=>o&&has(o.a)&&has(o.b)):a, only=a=>Array.isArray(a)?a.filter(has):a;
  // 11.11: the splits too (they name everybody's securities)
  // 20.12 (round 2, U-09): nor the fund run's record (maya) and the reason of the last run: both may name somebody else's security
  if(p==='quotes/latest'){const {errors,maya,lastReason,...rest}=data; return {...rest,prices:pick(data.prices),prev:pick(data.prev),stale:pick(data.stale),meta:pick(data.meta),...(data.splits?{splits:pick(data.splits)}:{})}}
  if(p==='history/prices')return {...data,px:pick(data.px)};
  if(p==='research/latest')return {...data,companies:pick(data.companies),events:Array.isArray(data.events)?data.events.filter(e=>!e||!e.sym||has(e.sym)):data.events};
  if(p==='research/longterm')return {...data,pairs:both(data.pairs)};
  if(p==='research/news')return {...data,items:Array.isArray(data.items)?data.items.filter(it=>it&&Array.isArray(it.syms)&&it.syms.some(has)).map(it=>({...it,syms:it.syms.filter(has),...(it.mxs?{mxs:pick(it.mxs)}:{})})):data.items};
  // 29.10: the readings of the articles: a partner gets the readings of the articles they may see (their own securities')
  // and all of the general news, which is nobody's holding
  if(p==='research/x')return {...data,askedAt:undefined,items:Array.isArray(data.items)?data.items.filter(it=>it&&has(it.sym)):data.items};
  const artsOk=X=>{const N=store.getDoc('research/news').data, Xd=store.getDoc('research/x').data, ok2=new Set(); for(const it of ((N&&N.items)||[]))if(it&&it.link&&Array.isArray(it.syms)&&it.syms.some(has))ok2.add(newsIdOf(it.link));
    for(const it of ((Xd&&Xd.items)||[]))if(it&&it.link&&has(it.sym))ok2.add(newsIdOf(it.link));
    for(const it of (Array.isArray(X&&X.gen)?X.gen:[]))if(it&&it.id)ok2.add(it.id); return ok2};
  if(p==='research/newsx'){const ok2=artsOk(data);
    return {...data,by:isMap(data.by)?Object.fromEntries(Object.entries(data.by).filter(([k])=>ok2.has(k))):data.by}}
  if(p==='research/insiders')return {...data,by:isMap(data.by)?Object.fromEntries(Object.entries(data.by).filter(([k])=>has(k))):data.by,checked:undefined};
  if(p==='research/quiet')return {...data,by:pick(data.by)};
  if(p==='research/etf')return {...data,none:undefined,status:undefined,by:isMap(data.by)?Object.fromEntries(Object.entries(data.by).filter(([k])=>has(k))):data.by};
  if(p==='research/ecocal')return {...data,items:Array.isArray(data.items)?data.items.filter(it=>it&&(!it.sym||has(it.sym))):data.items};
  // 31.10: the stories: of the events that have an article the partner may read
  if(p==='research/stories'){const X=store.getDoc('research/newsx').data||{}, ok2=artsOk(X), evs=new Set(); for(const [id,x] of Object.entries(X.by||{}))if(x&&x.ev&&ok2.has(id))evs.add(x.ev);
    return {...data,by:isMap(data.by)?Object.fromEntries(Object.entries(data.by).filter(([k])=>evs.has(k))):data.by}}
  // research/comove
  return {...data,groups:Array.isArray(data.groups)?data.groups.map(g=>{const syms=only(g&&g.syms), all=(g&&g.syms)||[];   // 20.12 (round 2, U-09): a name made of the symbols ("DRAM, SPY, VOO") is made again of those that are seen
      return {...g,syms,...(Array.isArray(syms)&&all.some(s=>String(g.name||'').includes(s))?{name:syms.slice(0,3).join(', ')+(syms.length>3?' ועוד':'')}:{})}}).filter(g=>g.syms&&g.syms.length>1):data.groups,
    pairs:both(data.pairs),opposite:both(data.opposite),solo:only(data.solo),nodata:only(data.nodata),
    whyPairs:isMap(data.whyPairs)?Object.fromEntries(Object.entries(data.whyPairs).filter(([k])=>k.split('|').every(has))):data.whyPairs};
}
