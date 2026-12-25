import {secureClient} from '../operations/secure-drafts.mjs?v=2';
import {call} from './ui.mjs';
export async function client(){
 const c=await secureClient(),{data}=await c.auth.getSession();
 if(!data.session)throw Error('Please sign in again.');return c;
}
export const office=async(action,args)=>call(await client(),'besa_office',action,args);
// A private link the office sends to one driver. Creating a new one stops the old one.
export async function inviteLink(driverId){
 const {data,error}=await (await client()).rpc('besa_driver_invite',{p_driver:driverId});if(error)throw Error(error.code==='P0001'?error.message:'The invite link could not be created.');
 return {...data,link:'https://besalogistics.co.uk/portal/#invite='+data.token};
}
// opening=true shows the convictions answer and records who looked.
export async function application(driverId,opening=false){
 const {data,error}=await (await client()).rpc('besa_office_application',{p_driver:driverId,p_open:opening});if(error)throw Error(error.code==='P0001'?error.message:'The application answers could not be opened.');return data;
}
export async function paySheet(args){
 const {data,error}=await (await client()).rpc('besa_pay_sheet',{p_args:args});if(error)throw Error(error.code==='P0001'?error.message:'The invoices could not be created. Nothing was saved.');return data;
}
export async function toldWeek(week){const {data,error}=await (await client()).rpc('besa_told',{p_week:week});return error?{}:data;}
// Emails each driver once. Returns ready:false until an email sender is set up.
export async function notifyDrivers(ids){
 const c=await client(),sum={ready:true,sent:0,failed:0};
 for(let i=0;i<ids.length;i+=25){const {data,error}=await c.functions.invoke('besa-notify',{body:{ids:ids.slice(i,i+25)}});if(error){let m='The emails could not be sent.';try{m=(await error.context.json()).error||m;}catch{}throw Error(m);}if(!data.ready)return data;sum.sent+=data.sent;sum.failed+=data.failed;}
 return sum;
}
export const extras=async(action,args)=>call(await client(),'besa_extras',action,args);
export const operations=async(action,args)=>call(await client(),'besa_operations',action,args);
export async function driverAccount(driverId,action='enable'){
 const {data,error}=await (await client()).functions.invoke('besa-driver-account',{body:{driverId,action}});
 if(error){let message='The sign-in could not be changed.';try{message=(await error.context.json()).error||message;}catch{}throw Error(message);}return data;
}
// Name, email and phone sit on the driver register itself.
export async function saveContact(id,values){
 const {data,error}=await (await client()).from('besa_drivers').update(values).eq('id',id).select('id');
 if(error)throw Error(error.code==='23505'?'Another driver already uses that email.':'The details could not be saved.');if(!data?.length)throw Error('The details could not be saved.');
}
export const dsp=async(action,args)=>call(await client(),'besa_dsp',action,args);
