// A pretend server for the practice copy. It answers the same requests as the live database,
// from a small database inside this browser tab. Nothing is sent anywhere and nothing is kept.
export const ADMIN='11111111-1111-4111-8111-111111111111',EMAIL='practice@example.test';
const b64=o=>btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export const token=(sub,aal)=>[{alg:'none'},{sub,aal,role:'authenticated',exp:4102444800}].map(b64).join('.')+'.eA';
export const session=(id,email,aal)=>({access_token:token(id,aal),refresh_token:'x',token_type:'bearer',expires_in:9999999,expires_at:4102444800,user:{id,email,factors:[]}});
const claims=h=>{try{const p=(h.get('authorization')||'').split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(decodeURIComponent(escape(atob(p))));}catch{return {};}};
const plain=v=>v&&typeof v==='object'?JSON.stringify(v):v;
export function createServer(db){
 const files=new Map(),q=(sql,args)=>db.query(sql,args),send=(j,status=200,headers={})=>new Response(status===204?null:JSON.stringify(j,(k,v)=>typeof v==='bigint'?Number(v):v),{status,headers:{'content-type':'application/json',...headers}});
 const as=(who,sql,args)=>db.transaction(async t=>{await t.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify(who)]);await t.query('set local role authenticated');return t.query(sql,args);});
 const userOf=async email=>(await q('select id,email from auth.users where lower(email)=lower($1)',[email||''])).rows[0];
 const link=async(driver,email)=>{let u=await userOf(email);if(!u){u={id:crypto.randomUUID(),email};await q('insert into auth.users values($1,$2)',[u.id,email]);}await q('select besa_link_driver_account($1,$2)',[driver,u.id]);return u;};
 async function answer(request){
  const url=new URL(request.url),p=decodeURIComponent(url.pathname),who=claims(request.headers),method=request.method;let m;
  if(m=/\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/.exec(p)&&method==='POST'?/\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/.exec(p):null){const f=files.get(m[1]+'/'+m[2]);return f?send({signedURL:'/practice-file?key='+encodeURIComponent(m[1]+'/'+m[2])}):send({message:'not found'},404);}
  if(m=/\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)(?:\/(.+))?$/.exec(p)){
   if(method==='DELETE'){for(const n of (await request.json()).prefixes||[])files.delete(m[1]+'/'+n);return send([]);}
   if(method==='POST'){const type=request.headers.get('content-type')||'';let file;if(/multipart/.test(type)){for(const v of (await request.formData()).values())if(typeof v!=='string')file=v;}else file=await request.blob();await as(who,'insert into storage.objects(id,bucket_id,name) values($1,$2,$3)',[crypto.randomUUID(),m[1],m[2]]);files.set(m[1]+'/'+m[2],file);return send({Id:'x',Key:m[2]});}
   const seen=(await as(who,'select 1 from storage.objects where bucket_id=$1 and name=$2',[m[1],m[2]])).rows.length,f=files.get(m[1]+'/'+m[2]);return seen&&f?new Response(f,{headers:{'content-type':f.type||'image/jpeg'}}):send({message:'not found'},404);}
  let j={};if(!['GET','HEAD'].includes(method))try{j=await request.json();}catch{/* no body */}
  if(m=/\/rest\/v1\/rpc\/(besa_\w+)$/.exec(p)){const ks=Object.keys(j).filter(k=>/^\w+$/.test(k)),r=await as(who,`select * from public.${m[1]}(${ks.map((k,i)=>k+'=>$'+(i+1)).join(',')})`,ks.map(k=>plain(j[k]))),one=r.fields?.length===1&&r.fields[0].name===m[1];return send(one?r.rows[0]?.[m[1]]??null:r.rows);}
  if(p.endsWith('/functions/v1/besa-notify'))return send({ready:false,sent:0,failed:0});
  if(p.endsWith('/functions/v1/besa-driver-invite')){const r=(await q('select public.besa_redeem_invite($1) r',[j.token])).rows[0].r;if(!r)return send({error:'This link has been used or has run out. Ask BESA for a new one.'},401);await link(r.driver_id,r.email);return send({email:r.email,code:'123456'});}
  if(p.endsWith('/functions/v1/besa-driver-account')){const e=(await q('select email from besa_drivers where id=$1',[j.driverId])).rows[0]?.email;if(j.action==='disable'){await q('update besa_driver_accounts set disabled_at=now() where driver_id=$1',[j.driverId]);return send({ok:true});}if(!e)return send({error:'Add an email first.'},400);await link(j.driverId,e);return send(j.action==='code'?{email:e,code:'123456'}:{ok:true});}
  if(/\/auth\/v1\/(verify|token)$/.test(p)){const u=await userOf(j.email);return u?send(session(u.id,u.email,'aal1')):send({code:'otp_expired',message:'x'},403);}
  if(p.endsWith('/auth/v1/user'))return send({id:who.sub,email:who.sub===ADMIN?EMAIL:'',factors:[]});
  if(p.includes('/auth/v1/'))return send({});
  if(m=/\/rest\/v1\/(besa_\w+)$/.exec(p)){
   if(who.sub!==ADMIN)return send([]);const w=[],a=[];for(const [k,v] of url.searchParams)if(/^(eq|gt|gte|lt|lte)\./.test(v)&&/^\w+$/.test(k)){a.push(v.slice(v.indexOf('.')+1));w.push('"'+k+'"'+{eq:'=',gt:'>',gte:'>=',lt:'<',lte:'<='}[v.split('.')[0]]+'$'+a.length);}
   const where=w.length?' where '+w.join(' and '):'',one=(request.headers.get('accept')||'').includes('vnd.pgrst.object'),give=rows=>one?rows.length?send(rows[0]):send({code:'PGRST116',message:'no rows'},406):send(rows,200,{'content-range':`0-${rows.length}/${rows.length}`});
   if(method==='GET'){const o=/^(\w+)\.?(asc|desc)?/.exec(url.searchParams.get('order')||'');let rows;try{rows=(await q(`select * from public.${m[1]}${where}${o?` order by ${o[1]} ${o[2]||'asc'}`:''} limit ${Number(url.searchParams.get('limit'))||1000} offset ${Number(url.searchParams.get('offset'))||0}`,a)).rows;}catch(e){if(e.code==='42P01')rows=[];else throw e;}return give(m[1]==='besa_admins'?rows.map(r=>({...r,email:EMAIL})):rows);}
   const row=Array.isArray(j)?j[0]:j,ks=Object.keys(row).filter(k=>/^\w+$/.test(k)),vals=ks.map(k=>plain(row[k]));return give((method==='PATCH'?await q(`update public.${m[1]} set ${ks.map((k,i)=>'"'+k+'"=$'+(a.length+i+1))}${where} returning *`,[...a,...vals]):await q(`insert into public.${m[1]}(${ks.map(k=>'"'+k+'"')}) values(${ks.map((_,i)=>'$'+(i+1))}) returning *`,vals)).rows);}
  return send([]);
 }
 const handle=async r=>{try{return await answer(r);}catch(e){return send({code:e.code,message:e.message},e.code==='42501'?403:400);}};
 const call=async(path,body,sub=ADMIN,aal='aal2',type='application/json')=>{const r=await handle(new Request('https://practice.invalid'+path,{method:'POST',headers:{authorization:'Bearer '+token(sub,aal),'content-type':type},body:type==='application/json'?JSON.stringify(body):body})),j=await r.json();if(!r.ok)throw Error(path+' '+JSON.stringify(j));return j;};
 return {handle,call,query:q,file:key=>files.get(key)};
}
// The stand-in for the parts Supabase provides, then the platform's own database files.
export const adapt=sql=>sql.replace(/^(begin|commit);\s*$/gm,'');
