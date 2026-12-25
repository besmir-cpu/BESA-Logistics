// Emails drivers when their invoice is published. Verified administrators only.
// The sender's details are kept in the function's secrets: MAIL_USER, MAIL_PASSWORD and optionally MAIL_HOST.
import {createClient} from 'npm:@supabase/supabase-js@2.117.3';
import nodemailer from 'npm:nodemailer@11.2.0';
const ORIGINS=new Set(['https://besalogistics.co.uk','https://www.besalogistics.co.uk','https://besalogistics.netlify.app']);
const url=Deno.env.get('SUPABASE_URL')!,publicKey=Deno.env.get('SUPABASE_ANON_KEY')||Deno.env.get('SUPABASE_PUBLISHABLE_KEY')!;
const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default;
const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
class Refused extends Error{status:number;constructor(message:string,status=400){super(message);this.status=status;}}
const day=(d:string,add=0)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(Date.parse(d)+add*86400000));
const safe=(t:string)=>t.replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
type Notice={id:string,number:string,week_start:string,email:string,first_name:string,token:string|null};
function letter(n:Notice,from:string){
 const link='https://besalogistics.co.uk/portal/'+(n.token?'#invite='+n.token+'&pay':'#pay'),when=day(n.week_start)+' to '+day(n.week_start,6);
 return {from:{name:'BESA Logistics',address:from},to:n.email,subject:'Your invoice for '+when+' is ready',
  text:'Hi '+n.first_name+',\n\nYour BESA Logistics invoice '+n.number+' for '+when+' is ready.\n\nSee it here:\n'+link+'\n\nThis link is only for you, so please do not forward it. If something looks wrong, press Ask about this on the invoice.\n\nBESA Logistics',
  html:'<div style="font:16px/1.5 Arial,sans-serif;color:#192443;max-width:520px"><p>Hi '+safe(n.first_name)+',</p><p>Your BESA Logistics invoice <strong>'+safe(n.number)+'</strong> for '+when+' is ready.</p><p><a href="'+link+'" style="display:inline-block;background:#4957d9;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">See my invoice</a></p><p>This link is only for you, so please do not forward it. If something looks wrong, press Ask about this on the invoice.</p><p>BESA Logistics</p></div>'};
}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const headers:Record<string,string>={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
 if(ORIGINS.has(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'});
 const answer=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(!ORIGINS.has(origin))return answer({error:'Origin not permitted'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return answer({error:'Method not allowed'},405);
 try{
  const length=Number(req.headers.get('content-length'));if(!Number.isSafeInteger(length)||length<=0||length>4000)throw new Refused('Request length not accepted',411);
  const authorization=req.headers.get('authorization')||'',staff=createClient(url,publicKey,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:who,error:whoError}=await staff.auth.getUser(authorization.replace(/^Bearer\s+/i,''));if(whoError||!who.user)throw new Refused('Sign in again',401);
  const {data:allowed,error:roleError}=await staff.rpc('besa_is_admin');if(roleError||allowed!==true)throw new Refused('Verified administrator access required',403);
  const {ids}=await req.json();if(!Array.isArray(ids)||!ids.length||ids.length>25||ids.some(i=>typeof i!=='string'||!/^[0-9a-f-]{36}$/i.test(i)))throw new Refused('Choose up to 25 invoices');
  const user=Deno.env.get('MAIL_USER'),pass=Deno.env.get('MAIL_PASSWORD');if(!user||!pass)return answer({ready:false,sent:0,failed:0});
  const {data:list,error}=await db.rpc('besa_notice_batch',{p_ids:ids,p_actor:who.user.id});if(error)throw new Refused('Could not prepare the emails',503);
  // Port 465, because the host blocks 25 and 587.
  const mail=nodemailer.createTransport({host:Deno.env.get('MAIL_HOST')||'smtp.gmail.com',port:465,secure:true,pool:true,maxConnections:3,auth:{user,pass:pass.replace(/\s/g,'')},connectionTimeout:15000,socketTimeout:20000});
  let sent=0,failed=0;await Promise.all((list as Notice[]).map(async n=>{let problem='';try{await mail.sendMail(letter(n,user));sent++;}catch(e){failed++;problem=(e as {code?:string}).code==='EAUTH'?'The email sign-in was refused':'The email could not be sent';}await db.rpc('besa_notice_done',{p_id:n.id,p_sent:!problem,p_problem:problem});}));
  mail.close();return answer({ready:true,sent,failed});
 }catch(e){return e instanceof Refused?answer({error:e.message},e.status):answer({error:'Unable to complete this request'},500);}
});
