import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {MENU,where,safeNext} from './shell.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const pages=MENU.flatMap(m=>m[2]);
test('the menu is short and lists every page once',()=>{
 assert.deepEqual(MENU.map(m=>m[0]),['Home','Drivers','Rota','Fleet','Pay','Messages','Reports','Settings']);
 assert.equal(new Set(pages.map(p=>p[1])).size,pages.length);assert.equal(new Set(pages.map(p=>p[0])).size,pages.length);
 for(const [,href] of pages)assert.ok(existsSync(new URL('../'+href.split('#')[0],import.meta.url)),href);
});
test('every menu address leads to a page that exists in the code',()=>{
 const routes=/const routes=\{(.*)\};/.exec(read('platform/office.js'))[1],app=read('app.js');
 for(const [,href] of pages){const [file,part]=href.split('#');if(file==='records.html')assert.match(routes,new RegExp('(^|[,{])'+part+'[:,]|,'+part+'$'),href);if(file==='index.html')assert.ok(app.includes('    '+part+': ['),href);}
});
test('each address highlights its own place, and detail pages sit under their list',()=>{
 for(const [path,hash,group,title] of [['/office/','','Home','Home'],['/office/index.html','#compliance','Fleet','Due dates'],['/office/records.html','','Drivers','Drivers'],['/office/records.html','#driver/abc','Drivers','Drivers'],['/office/records.html','#payment/abc','Pay','Invoices'],['/office/records','#incidents','Fleet','Incidents'],['/office/records.html','#today','Rota','Today'],['/office/records.html','#van/abc','Fleet','Van status'],['/office/records.html','#paysheet','Pay','Build pay'],['/office/payroll.html','','Pay','Build pay'],['/office/records.html','#nothing','Drivers','Drivers']]){const w=where(path,hash);assert.deepEqual([w.group,w.title],[group,title],path+hash);}
});
test('signing in only returns to office pages',()=>{
 assert.equal(safeNext('records.html#driver/abc-1'),'records.html#driver/abc-1');assert.equal(safeNext('rota.html'),'');
 for(const bad of ['https://evil.example','//evil.example','javascript:alert(1)','records.html?x=1','../portal/','',null])assert.equal(safeNext(bad),'');
 assert.ok(read('app.js').includes("/^(records|payroll)\\.html(#[\\w/-]{0,80})?$/"),'the sign-in page uses the same rule');
});
test('every page uses the shared frame and none brings its own header or menu',()=>{
 for(const f of ['index.html','records.html','payroll.html']){const s=read(f);assert.ok(s.includes('operations/shell.mjs')&&s.includes('operations/shell.css'),f);assert.doesNotMatch(s,/class="(top|sidebar|topbar|operation-tabs|p-tabs)"/,f);}
 for(const [f,to] of [['rota.html','records.html#rota'],['payments.html','payroll.html'],['payment-tracker.html','payroll.html'],['recruitment.html','records.html#drivers']])assert.ok(read(f).includes('url='+to),f);
});
