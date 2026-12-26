import test from 'node:test';
import assert from 'node:assert/strict';
import {readRotaSheet,readVanSheet,readDriverList,readCode,matchName,dayCount,payWeek,payDocuments,compareAmazon} from './rota.mjs';
import {RULES} from '../payroll/engine.mjs';
const row=(...c)=>c.join('\t'),A='00000000-0000-4000-8000-00000000000a',B='00000000-0000-4000-8000-00000000000b',C='00000000-0000-4000-8000-00000000000c';
const drivers=[{id:A,name:'Alex Sample',pay_name:'Alex Sample'},{id:B,name:'Billie Sample',pay_name:'Billie J Sample'},{id:C,name:'Casey Other',pay_name:'Casey Other'}];
test('the ROTA tab reads with its own spellings, targets and odd cells',()=>{
 const x=readRotaSheet([row('','Target C1','24','25','6'),row('','Target C2','8','8',''),row('','Day','Sunday','Monday','Total days'),row('Auto DL','Date','20/12/2026','21/12/2026',''),row('','Alex Sample','C1','sb','2'),row('Auto','Billie Sample (Auto DL)','1C','NO SHOW',''),row('','','',''),row('','Casey Other','Ride along','rr','1')].join('\n'));
 assert.deepEqual(x.people.map(p=>[p.name,p.auto,p.shifts.map(s=>s.code)]),[['Alex Sample',false,['C1','SB']],['Billie Sample (Auto DL)',true,['C1']],['Casey Other',false,['RA','R']]]);
 assert.deepEqual(x.targets[1],{day:'2026-12-21',c1:25,c2:8});assert.deepEqual(x.odd,[{name:'Billie Sample (Auto DL)',day:'2026-12-21',text:'NO SHOW'}]);assert.throws(()=>readRotaSheet('a\tb\nc\td'),/No dates/);
 assert.equal(readRotaSheet([row('','Date','20/12/2026','27/12/2026'),row('','Alex Sample','C1','C2')].join('\n'),'2026-12-26').people[0].shifts.length,1);assert.equal(readCode('Garage '),'GARAGE');
});
test('names match exactly, then one close spelling, and never guess between two people',()=>{
 assert.equal(matchName('alex  SAMPLE (Auto DL)',drivers).id,A);assert.equal(matchName('Billie J Sample',drivers).id,B);assert.equal(matchName('Casey Othr',drivers).id,C);assert.equal(matchName('Nobody Here',drivers),null);assert.equal(matchName('Sam Lee',[{id:1,name:'Sam Leo'},{id:2,name:'Sam Les'}]),null);
});
test('the Van Allocation tab gives one driver per van per day',()=>{assert.deepEqual(readVanSheet([row('Van','Ins.','20/12/2026'),row('AA11 AAA','YES','Alex Sample'),row('','','keys'),row('BB22 BBB','YES','')].join('\n')),[{reg:'AA11AAA',day:'2026-12-20',name:'Alex Sample'}]);});
test('driver lists read with or without headings',()=>{
 assert.deepEqual(readDriverList('Name\tEmail\tPhone\nAlex Van Sample\talex@example.test\t7000000001')[0],{first_name:'Alex',last_name:'Van Sample',email:'alex@example.test',phone:'07000000001',transporter_id:'',auto:false});
 assert.equal(readDriverList('Alex Sample\t07000000001\talex@example.test')[0].email,'alex@example.test');
});
const week='2026-12-13',days=['13','14','15','16','17','18','19'].map(d=>'2026-12-'+d),shift=(d,day,code,outcome)=>({d,day,code,outcome}),base={drivers,items:[],leads:{}};
test('a week on the rota becomes the right pay',()=>{
 const data={...base,shifts:[...days.map(d=>shift(A,d,'C1')),shift(B,days[0],'RA'),shift(C,days[0],'RT'),shift(C,days[1],'RT'),shift(B,days[1],'C1','No show'),shift(B,days[2],'OFFICE')],leads:{[A]:1500},items:[{id:'i1',driver_id:A,day:days[0],kind:'Extra pay',pence:2000,note:'Rescue'}]};
 const r=payWeek({week,data,rules:RULES,deductions:[{id:'x',driver_id:A,type:'Van damage',amount:25000,taken:0,start_week:week,comment:'Dent on the left',occurred_on:days[0],weekly_max:5000}]}),line=id=>r.lines.find(l=>l.driver===id);
 assert.equal(line(A).net,7*13770+7*1500+2000-5000);assert.equal(line(B).net,2*13770);assert.equal(line(C).net,11700);assert.equal(r.held.length,1);assert.equal(r.special.length,1);assert.ok(r.issues.every(i=>!/[0-9a-f]{8}-/.test(i.text+i.driver)));
 const docs=payDocuments(r);assert.equal(docs.length,3);assert.equal(docs.find(d=>d.driver_id===A).lines.at(-1).deduction_id,'x');
 const held=payWeek({week,data,rules:RULES,amazon:{days:[{driver:'Billie J Sample',date:days[0],routes:['1'],rideAlong:false}]}});assert.equal(held.held.length,2,'a trainee waits until Amazon shows the ridealong');
});
test('Amazon and the rota are compared by day',()=>{
 const data={...base,shifts:[shift(A,days[0],'C1'),shift(B,days[0],'C2')]},x=compareAmazon({week,data,amazon:{days:[{driver:'Alex Sample',date:days[0]},{driver:'Casey Other',date:days[0]},{driver:'Mystery Person',date:days[0]}]}});
 assert.deepEqual([x.onlyRota.map(r=>r.name),x.onlyAmazon.map(r=>r.name),x.unknown],[['Billie Sample'],['Casey Other'],['Mystery Person']]);assert.deepEqual(compareAmazon({week,data,amazon:{days:[{driver:'A',date:'2026-12-20'}]}}).wrongWeek,['2026-12-20']);
 assert.deepEqual(dayCount([{code:'C1'},{code:'RA',v:'1'},{code:'C2',reply:'Declined'},{code:'SB'}]),{c1:2,c2:1,sb:1,noVan:2,no:1,here:0});
});

test('a no-show is not counted, long runs are found across weeks, and week numbers follow Amazon',async()=>{
 const {dayCount,longestRun}=await import('./rota.mjs'),{weekNo}=await import('./ui.mjs');
 assert.deepEqual((({c1,noVan})=>({c1,noVan}))(dayCount([{code:'C1',v:1},{code:'C1',outcome:'No show'},{code:'C2',v:2}])),{c1:1,noVan:0});
 assert.equal(longestRun(['2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-05','2027-01-06','2027-01-07'],['2027-01-03']),7);assert.equal(longestRun(['2027-01-01','2027-01-03'],['2027-01-03']),1);
 assert.deepEqual(['2026-07-26','2026-12-13','2026-12-20','2026-12-27','2027-01-03','2027-12-26','2028-01-02'].map(weekNo),[31,51,52,53,1,52,1]);
});
