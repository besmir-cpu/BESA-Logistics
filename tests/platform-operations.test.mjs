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
