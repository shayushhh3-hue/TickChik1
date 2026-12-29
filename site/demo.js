// 29.12 (the owner: "מצב אורח - כניסה פיקטיבית"): the guest mode, /index.html?demo=1. The page runs on a made-up portfolio
// (demo-data.js) kept in this tab's memory: nothing is asked of the server and nothing is saved, also for someone who is
// signed in. צ׳יקו and the community need an account, so they answer that they are closed here.
import {fixture} from './demo-data.js';
const NAMES={portfolio:'portfolio/main',settings:'settings/main',plan:'plan/main',history:'history/main',daily:'history/daily'};
export function demo(){
  const D=JSON.parse(JSON.stringify(fixture()).replaceAll('בדיקה','דוגמה')), L=new Map(), copy=x=>JSON.parse(JSON.stringify(x));
  const key=p=>{const m=/^data\/users\/demo\/(\w+)$/.exec(p); return m&&NAMES[m[1]]||p};
  const real=window.fetch.bind(window);
  window.fetch=(u,o)=>new URL(u&&u.url||u,location.href).pathname.startsWith('/api/')?Promise.resolve(new Response(JSON.stringify({error:{code:'demo',message:'זמין אחרי הרשמה.'}}),{status:403,headers:{'content-type':'application/json'}})):real(u,o);
  const snap=p=>{const d=D[key(p)]; return {id:p.split('/').pop(),v:'1',exists:!!d,data:()=>d?copy(d):undefined,metadata:{hasPendingWrites:false,fromCache:false}}};
  const put=(p,d)=>{D[key(p)]=copy(d); for(const f of L.get(key(p))||[])f(snap(p))};
  const doc=p=>({id:p.split('/').pop(),path:p,get:async()=>snap(p),set:async d=>{put(p,d); return [{data:d,v:'1'}]},update:async d=>put(p,{...(D[key(p)]||{}),...d}),delete:async()=>{delete D[key(p)]},
    onSnapshot:f=>{const k=key(p), s=L.get(k)||new Set(); s.add(f); L.set(k,s); setTimeout(()=>f(snap(p)),0); return()=>s.delete(f)},collection:c=>col(p+'/'+c)});
  const none={docs:[],size:0,empty:true};
  const col=p=>({id:p.split('/').pop(),path:p,doc:id=>doc(p+'/'+(id||Math.random().toString(36).slice(2))),where:()=>col(p),orderBy:()=>col(p),limit:()=>col(p),get:async()=>none,onSnapshot:f=>{setTimeout(()=>f(none),0); return()=>{}}});
  const db={doc,collection:col,save:async W=>W.map(x=>{put(x.path,x.data); return {data:x.data,v:'1'}})};
  const user={id:async()=>'demo',me:async()=>({id:'demo',name:'אורח',email:''}),isOwner:async()=>false,canEdit:async()=>false,can:async()=>true,profiles:async()=>({}),search:async()=>[]};
  return {use:async n=>({db,user})[n]||null}}
