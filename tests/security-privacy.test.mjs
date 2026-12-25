import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {requirePrivate} from '../scripts/require-private-repository.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const answer=(body,ok=true)=>async()=>({ok,status:ok?200:500,json:async()=>body});
const args={repository:'owner/repo',token:'synthetic'};
test('backups run only when GitHub confirms the repository is private',async()=>{
 await requirePrivate({...args,fetchImpl:answer({private:true})});
 for(const f of [answer({private:false}),answer({}),answer({private:true},false)])await assert.rejects(requirePrivate({...args,fetchImpl:f}));
 const flow=read('.github/workflows/foundations-backup.yml');
 assert.ok(flow.indexOf('require-private-repository')<flow.indexOf('run-backup-job'));
});
test('candidate documents are logged before they open and reject old origins',()=>{
 const edge=read('supabase/functions/besa-candidate-intake/index.ts');
 assert.ok(edge.indexOf("from('besa_document_access_log')")<edge.indexOf('.createSignedUrl('));
 assert.ok(!/localhost|github\.io/.test(edge));assert.match(edge,/Request length required',411/);
});
test('superseded applicant forms stay removed',()=>{for(const p of ['onboard.html','besa-fixed/index.html'])assert.ok(!existsSync(new URL('../'+p,import.meta.url)));});
