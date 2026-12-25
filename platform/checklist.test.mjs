import test from 'node:test';
import assert from 'node:assert/strict';
import {flip,STEPS} from './checklist.js';
import {readFileSync} from 'node:fs';
test('ticking a step records the day and keeps older details',()=>{
 const row={checklist:{sam1:true},details:{recruitmentNotes:'kept',dates:{dbs:'2026-12-01'}},version:3};
 const on=flip(row,'amazon','2026-12-26');assert.deepEqual(on,{checklist:{sam1:true,amazon:true},details:{recruitmentNotes:'kept',dates:{dbs:'2026-12-01',amazon:'2026-12-26'}}});
 const off=flip({...row,...on},'amazon','2026-12-27');assert.equal(off.checklist.amazon,false);assert.equal(off.details.dates.amazon,undefined);assert.equal(row.checklist.amazon,undefined);
});
test('the database accepts every step',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/20261021091328_foundations_security_storage.sql',import.meta.url),'utf8'),allowed=/item\.key<>all\(array\[([^\]]+)\]/.exec(sql)[1];
 for(const [key] of STEPS)assert.ok(allowed.includes("'"+key+"'"),key);
});
