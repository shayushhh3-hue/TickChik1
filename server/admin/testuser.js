// 30.12 (command 14 of 19, "סימולציה ומשתמש פיקטיבי"): one made-up user for walking the site from end to end. users.test marks
// it, and store.users() leaves it out, so every count, list, mail and message to people goes on without it; what it may not
// do is one rule in server/index.js. A reset is a new account in place of the old one, so nothing of the old walk stays.
import {randomBytes} from 'node:crypto';
import {fixture} from '../../site/demo-data.js';

export const TEST_EMAIL='test@tikchik.invalid', TEST_NAME='משתמש בדיקה (פיקטיבי)';   // .invalid: an address no mail can reach

// the guest mode's made-up portfolio, without its two Israeli funds: their made-up symbols can meet a real index's price on the
// live site. Their cost becomes cash, so the deposits still explain the total
function sample(){
  const D=fixture(), P=D['portfolio/main'], S=D['settings/main'], out=P.positions.filter(p=>p.group==='il');
  P.positions=P.positions.filter(p=>p.group!=='il'); P.cash[0].amount+=out.reduce((t,p)=>t+p.costIls,0);
  S.name='בדיקה (פיקטיבי)'; S.profile={...S.profile,first:'בדיקה',last:'(פיקטיבי)'}; S.targets.cash+=S.targets.il; delete S.targets.il;
  return {portfolio:P,settings:S,plan:D['plan/main'],history:D['history/main'],daily:D['history/daily']}}

export function testDrop(store){const u=store.testUser(); if(u)store.removeUser(u.id); return u}
// the password is made here, shown once to who asked and kept only as a hash
export function testMake(store){
  testDrop(store); const password=randomBytes(12).toString('base64url'), user=store.addUser({email:TEST_EMAIL,name:TEST_NAME,password,role:'friend',test:true});
  store.setDoc('seen/'+user.id,{at:{}},{silent:true});   // as a sign-up: what was written about a security before is not opened to it
  for(const [n,d] of Object.entries(sample()))store.setDoc(`data/users/${user.id}/${n}`,d);
  return {user,password}}
