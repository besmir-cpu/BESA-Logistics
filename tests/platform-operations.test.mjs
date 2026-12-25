import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// The screen file imports browser-only modules, so test its two pure helpers on their own.
const src=readFileSync(new URL('../platform/operations.js',import.meta.url),'utf8'),take=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
const {readQuestions,csvText}=await import('data:text/javascript,'+encodeURIComponent(take('export function readQuestions','function save(')));
test('typed questions are read and mistakes are explained',()=>{
 assert.deepEqual(readQuestions('One?\n- a\n* b\n\nTwo?\n*c\n-d'),[{q:'One?',options:['a','b'],answer:1},{q:'Two?',options:['c','d'],answer:0}]);
 for(const [t,e] of [['',/at least one/],['- a',/Start/],['Q\n- a\n- b',/right one/],['Q\n* a\n* b',/more than one/]])assert.throws(()=>readQuestions(t),e);
});
test('spreadsheet exports cannot carry formulas',()=>{const t=csvText([['=1+1','-5.00','@x','a"b']]);assert.equal(t,'\uFEFF"\'=1+1","-5.00","\'@x","a""b"');});
test('performance files are matched to pay names and unknown names are reported',async()=>{
 const x=readFileSync(new URL('../platform/extras.js',import.meta.url),'utf8');
 const {matchScores}=await import('data:text/javascript,'+encodeURIComponent("const nameKey=n=>String(n).replace(/\\s+/g,' ').trim().toLowerCase();"+x.slice(x.indexOf('export function matchScores'),x.indexOf('export function screens'))));
 const r=matchScores([['Week 51'],['Delivery Associate','Transporter ID','DCR'],['ann  LEE','A1','99%'],['Who','A2','1%'],['','','']],[{id:'1',name:'Ann B Lee',pay_name:'Ann Lee'}]);
 assert.deepEqual(r,{rows:[{driver_id:'1',scores:{'Transporter ID':'A1',DCR:'99%'}}],unmatched:['Who']});assert.throws(()=>matchScores([['a']],[]),/name column/);
});

test('phone numbers become WhatsApp numbers only when clearly a UK mobile',async()=>{
 const x=readFileSync(new URL('../platform/extras.js',import.meta.url),'utf8');const {whatsappNumber:w}=await import('data:text/javascript,'+encodeURIComponent(x.slice(x.indexOf('export function whatsappNumber'),x.indexOf('export async function sendInvite'))));
 for(const v of ['07700 900123','+44 7700 900123','00447700900123','+44 (0)7700 900123'])assert.equal(w(v),'447700900123',v);for(const v of ['','01622 123456','7700900123',null])assert.equal(w(v),'');
});
