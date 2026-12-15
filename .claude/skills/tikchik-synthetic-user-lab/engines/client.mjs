// One synthetic user's browser, as far as the server can tell: a session cookie, an address of its own (the server
// trusts one proxy hop, as on Railway, so X-Forwarded-For gives each user a separate address for the rate limits), and a
// line in the action log for every request. Every line carries is_synthetic and the run's id.
export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export class Client{
  constructor(lab,{ip,persona=null,log=null}={}){this.base=lab.base; this.runId=lab.runId; this.ip=ip; this.persona=persona; this.log=log; this.cookie=''}
  async req(method,p,{query=null,body,headers={},action=''}={}){
    const url=new URL(this.base+p); for(const [k,v] of Object.entries(query||{}))url.searchParams.set(k,v);
    const h={'x-forwarded-for':this.ip,'x-synthetic-run':this.runId,'user-agent':'tikchik-synthetic-user-lab',...(method!=='GET'?{'x-tc':'1','content-type':'application/json'}:{}),...(this.cookie?{cookie:this.cookie}:{}),...headers};
    for(const k of Object.keys(h))if(h[k]===null)delete h[k];
    const t=performance.now(); let status=0, json=null, text='', err=null, ctype='';
    try{const res=await fetch(url,{method,headers:h,body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)}); status=res.status; ctype=res.headers.get('content-type')||'';
      for(const c of (res.headers.getSetCookie?res.headers.getSetCookie():[])){const m=/^tc_sid=([^;]*)/.exec(c); if(m)this.cookie=m[1]?'tc_sid='+m[1]:''}
      text=await res.text(); try{json=JSON.parse(text)}catch(e){}}
    catch(e){err=String(e&&e.message||e)}
    const ms=performance.now()-t;
    if(this.log)this.log({t:new Date().toISOString(),synthetic_run_id:this.runId,is_synthetic:true,persona:this.persona?this.persona.id:null,level:this.persona?this.persona.level:null,action,method,path:p+(query&&query.path?'?path='+query.path:''),status,ms:Math.round(ms*10)/10,...(err?{err}:{})});
    return {status,json,text,ms,err,ctype};
  }
  get(p,o){return this.req('GET',p,o)}
  post(p,body,o={}){return this.req('POST',p,{...o,body:body===undefined?{}:body})}
  doc(path,action='read'){return this.req('GET','/api/db/doc',{query:{path},action})}
  docs(paths,action='read-many'){return this.req('GET','/api/db/docs',{query:{paths:paths.join(',')},action})}
  save(path,data,base=null,action='save'){return this.req('PUT','/api/db/doc',{query:{path,...(base?{base}:{})},body:data,action})}
  patch(path,data,action='patch'){return this.req('PATCH','/api/db/doc',{query:{path},body:data,action})}
  del(path,action='delete'){return this.req('DELETE','/api/db/doc',{query:{path},action})}
}
