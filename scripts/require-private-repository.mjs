// Fails closed: an unknown answer is treated as public.
import {pathToFileURL} from 'node:url';
export async function requirePrivate({repository,token,fetchImpl=fetch}){
 if(!/^[\w.-]+\/[\w.-]+$/.test(repository||'')||!token)throw Error('GitHub repository context is missing');
 const response=await fetchImpl('https://api.github.com/repos/'+repository,{headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error('Could not confirm repository privacy: '+response.status);
 if((await response.json()).private!==true)throw Error('This repository is public. Make it private before running backups, because backup archives contain staff and driver records.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{await requirePrivate({repository:process.env.GITHUB_REPOSITORY,token:process.env.GH_TOKEN});console.log('Repository is private. Backup may continue.');}
 catch(error){console.error('::error::'+error.message);process.exitCode=1;}
}
