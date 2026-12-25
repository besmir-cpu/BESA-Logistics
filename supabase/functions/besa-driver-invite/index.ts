// Swaps a driver's private invite link for a one-time sign-in code. The link is the only credential,
// so it is random, expires, works once and is stored only as a hash.
import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
const ORIGINS=new Set(['https://besalogistics.co.uk','https://www.besalogistics.co.uk','https://besalogistics.netlify.app']);
const url=Deno.env.get('SUPABASE_URL')!,secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default;
const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
class Refused extends Error{status:number;constructor(message:string,status=400){super(message);this.status=status;}}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const headers:Record<string,string>={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
 if(ORIGINS.has(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'});
 const answer=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(!ORIGINS.has(origin))return answer({error:'Origin not permitted'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return answer({error:'Method not allowed'},405);
 try{
  const length=Number(req.headers.get('content-length'));if(!Number.isSafeInteger(length)||length<=0||length>500)throw new Refused('Request length not accepted',411);
  const {token}=await req.json();if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token))throw new Refused('This link is not valid. Ask BESA for a new one.',401);
  const {data:invite,error}=await db.rpc('besa_redeem_invite',{p_token:token});if(error)throw new Refused('Could not open your link. Try again.',503);
  if(!invite?.email)throw new Refused('This link has been used or has run out. Ask BESA for a new one.',401);
  let user=(await db.rpc('besa_user_by_email',{p_email:invite.email})).data;
  if(!user){const made=await db.auth.admin.createUser({email:invite.email,email_confirm:true});if(made.error||!made.data.user)throw new Refused('Could not open your link. Try again.',503);user=made.data.user.id;}
  const linked=await db.rpc('besa_link_driver_account',{p_driver:invite.driver_id,p_user:user});if(linked.error)throw new Refused('This email is used by another account. Contact BESA.',409);
  const made=await db.auth.admin.generateLink({type:'magiclink',email:invite.email});if(made.error||!made.data?.properties?.email_otp)throw new Refused('Could not open your link. Try again.',503);
  return answer({email:invite.email,code:made.data.properties.email_otp});
 }catch(e){return e instanceof Refused?answer({error:e.message},e.status):answer({error:'Unable to complete this request'},500);}
});
