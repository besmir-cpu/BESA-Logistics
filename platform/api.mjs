import {secureClient} from '../operations/secure-drafts.mjs?v=2';
import {call} from './ui.mjs';
export async function client(){
 const c=await secureClient(),{data}=await c.auth.getSession();
 if(!data.session)throw Error('Sign in on the main dashboard first, then come back here.');return c;
}
export const office=async(action,args)=>call(await client(),'besa_office',action,args);
export const extras=async(action,args)=>call(await client(),'besa_extras',action,args);
export const operations=async(action,args)=>call(await client(),'besa_operations',action,args);
export async function driverAccount(driverId,action='enable'){
 const {data,error}=await (await client()).functions.invoke('besa-driver-account',{body:{driverId,action}});
 if(error){let message='The sign-in could not be changed.';try{message=(await error.context.json()).error||message;}catch{}throw Error(message);}return data;
}
