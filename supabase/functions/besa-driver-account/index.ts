// Gives an existing driver record its own sign-in. Verified administrators only.
// No password is created or returned: drivers sign in with a code sent to their email.
import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
const ORIGINS=new Set(['https://besalogistics.co.uk','https://www.besalogistics.co.uk','https://besalogistics.netlify.app']);
const url=Deno.env.get('SUPABASE_URL')!,publicKey=Deno.env.get('SUPABASE_ANON_KEY')||Deno.env.get('SUPABASE_PUBLISHABLE_KEY')!;
const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default;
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
  const length=Number(req.headers.get('content-length'));if(!Number.isSafeInteger(length)||length<=0||length>2000)throw new Refused('Request length not accepted',411);
  const authorization=req.headers.get('authorization')||'';
  const staff=createClient(url,publicKey,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:who,error:whoError}=await staff.auth.getUser(authorization.replace(/^Bearer\s+/i,''));if(whoError||!who.user)throw new Refused('Sign in again',401);
  const {data:allowed,error:roleError}=await staff.rpc('besa_is_admin');if(roleError||allowed!==true)throw new Refused('Verified administrator access required',403);
  const {driverId,action}=await req.json();if(typeof driverId!=='string'||!/^[0-9a-f-]{36}$/i.test(driverId))throw new Refused('Choose a driver');
  if(action==='disable'){const {error}=await db.from('besa_driver_accounts').update({disabled_at:new Date().toISOString()}).eq('driver_id',driverId);if(error)throw new Refused('Could not turn off the sign-in',503);return answer({ok:true});}
  if(action==='code'){
   // Test drivers only, so the portal can be tried before an email sender is set up.
   const {data:profile}=await db.from('besa_driver_profiles').select('is_test').eq('driver_id',driverId).maybeSingle();if(profile?.is_test!==true)throw new Refused('Codes can only be shown for test drivers',403);
   const {data:account}=await db.from('besa_driver_accounts').select('user_id').eq('driver_id',driverId).is('disabled_at',null).maybeSingle();if(!account)throw new Refused('Turn on sign-in for this driver first');
   const {data:login}=await db.auth.admin.getUserById(account.user_id);if(!login?.user?.email)throw new Refused('Sign-in not found',404);
   const {error:logged}=await db.from('besa_driver_events').insert({driver_id:driverId,actor:who.user.id,event:'Test sign-in code shown'});if(logged)throw new Refused('Could not record this, so no code was made',503);
   const made=await db.auth.admin.generateLink({type:'magiclink',email:login.user.email});if(made.error||!made.data?.properties?.email_otp)throw new Refused('Could not make a code',503);
   return answer({email:login.user.email,code:made.data.properties.email_otp});
  }
  const {data:driver,error}=await db.from('besa_drivers').select('id,email,status').eq('id',driverId).maybeSingle();
  if(error||!driver)throw new Refused('Driver not found',404);if(!driver.email)throw new Refused('Add an email address first');if(driver.status==='Archived')throw new Refused('Archived drivers cannot sign in');
  const email=driver.email.trim().toLowerCase();let user=(await db.rpc('besa_user_by_email',{p_email:email})).data;
  if(!user){const made=await db.auth.admin.createUser({email,email_confirm:true});if(made.error||!made.data.user)throw new Refused('Could not create the sign-in',503);user=made.data.user.id;}
  const linked=await db.rpc('besa_link_driver_account',{p_driver:driverId,p_user:user});if(linked.error)throw new Refused('This email already belongs to another account',409);
  return answer({ok:true,email});
 }catch(e){return e instanceof Refused?answer({error:e.message},e.status):answer({error:'Unable to complete this request'},500);}
});
