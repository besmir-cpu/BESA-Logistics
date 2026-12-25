import {secureClient} from '../operations/secure-drafts.mjs?v=2';
import {call} from './ui.mjs';
export async function client(){
 const c=await secureClient(),{data}=await c.auth.getSession();
 if(!data.session)throw Error('Sign in on the main dashboard first, then come back here.');return c;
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
export const extras=async(action,args)=>call(await client(),'besa_extras',action,args);
export const operations=async(action,args)=>call(await client(),'besa_operations',action,args);
export async function driverAccount(driverId,action='enable'){
 const {data,error}=await (await client()).functions.invoke('besa-driver-account',{body:{driverId,action}});
 if(error){let message='The sign-in could not be changed.';try{message=(await error.context.json()).error||message;}catch{}throw Error(message);}return data;
}
