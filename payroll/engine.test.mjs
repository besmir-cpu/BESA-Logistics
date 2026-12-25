import test from 'node:test';
import assert from 'node:assert/strict';
import {rulesFrom,RULES,calculateWeek,weekDays,sundayOf,dayRate} from './engine.mjs';
import {parseTable,readServiceDetails,readEntries,readPence,readDate,toCsv} from './import.mjs';
const W='2026-12-13',D=weekDays(W);
const work=(driver,n,extra={})=>D.slice(0,n).map(date=>({driver,date,routes:['R'+date],...extra}));
const cover=work('Cover Driver',7); // keeps every day of the week present
const run=(days,entries=[],more={})=>calculateWeek({weekStart:W,days:[...cover,...days],entries,...more});
const line=(r,name)=>r.lines.find(l=>l.driver===name);
const damage=(driver,amount,evidence='RPT1')=>({driver,type:'damage',amount,reason:'Mirror',evidence});
test('weeks run Sunday to Saturday',()=>{assert.equal(sundayOf('2026-12-19'),W);assert.throws(()=>calculateWeek({weekStart:'2026-12-14',days:[]}),/Sunday/);});
test('several routes on one day pay one day',()=>{
 const r=run([{driver:'Test One',date:D[0],routes:['A']},{driver:'test  one',date:D[0],routes:['B']}]);
 assert.equal(line(r,'Test One').net,13770);assert.equal(r.ready,true);
});
test('two-route driver stops exactly at the minimum wage and carries the rest',()=>{
 const r=run(work('Test Two',2),[damage('Test Two',25000)]),l=line(r,'Test Two');
 assert.equal(l.damage,4662);assert.equal(l.net,22878);assert.equal(r.carry[0].amount,20338);
});
test('route deductions come first, then damage, within the same limit',()=>{
 const r=run(work('Test Three',1),[damage('Test Three',5000),{driver:'Test Three',type:'deduction',amount:1500,reason:'Late return'}]),l=line(r,'Test Three');
 assert.equal(l.otherDeduction,1500);assert.equal(l.damage,831);assert.equal(l.net,11439);
});
test('damage is capped at £50 and one claim a week',()=>{
 const r=run(work('Test Four',5),[damage('Test Four',9000,'A'),damage('Test Four',700,'B')]);
 assert.equal(line(r,'Test Four').damage,5000);assert.deepEqual(r.carry.map(c=>c.amount),[4000,700]);
});
test('no driver finishes under the minimum wage for any mix of work and deductions',()=>{
 for(let routes=0;routes<=6;routes++)for(let hours=0;hours<=9;hours+=1.3)for(const due of [100,2331,5000,99999]){
  const e=[{driver:'Mix',type:'deduction',amount:due,reason:'x'},damage('Mix',due)];
  if(hours)e.push({driver:'Mix',type:'hourly',date:D[6],hours});
  const r=run(work('Mix',routes),e),l=line(r,'Mix');
  assert.ok(l.net>=Math.min(l.gross,l.floor));
  assert.equal(l.otherDeduction+l.damage+r.carry.reduce((n,c)=>n+c.amount,0),due*2);
  assert.equal(l.items.reduce((n,i)=>n+i.pence,0),l.net);
 }
});
test('ridealongs are paid only when Amazon shows the mentor, once each',()=>{
 const mentor=[{driver:'Mentor',date:D[1],routes:['M'],rideAlong:true}],ride=n=>({driver:n,type:'ridealong',date:D[1],mentor:'mentor'});
 const r=run(mentor,[ride('Trainee A'),ride('Trainee B'),{driver:'Trainee C',type:'ridealong',date:D[2],mentor:'Mentor'}]);
 assert.equal(line(r,'Trainee A').net,11700);assert.equal(r.held.length,2);assert.equal(line(r,'Trainee B'),undefined);
 assert.equal(run(mentor).issues.filter(i=>/no trainee/.test(i.text)).length,1);
});
test('hourly pay replaces the route day; training pay is protected',()=>{
 const r=run(work('Hourly',2),[{driver:'Hourly',type:'hourly',date:D[0],hours:7.4},{driver:'Hourly',type:'hourly',date:D[1],hours:7}]);
 assert.equal(line(r,'Hourly').net,22032);
 assert.equal(line(run([],[{driver:'New',type:'app-training'},damage('New',5000)]),'New').net,7500);
});
test('rates change on 3 January 2027 inside the correct week',()=>{
 assert.equal(dayRate('2027-01-02'),13770);assert.equal(dayRate('2027-01-03'),14040);
 assert.throws(()=>calculateWeek({weekStart:'2027-04-04',days:[]}),/minimum wage/);
});
test('wrong or partial weeks and bad entries stop the draft',()=>{
 assert.equal(calculateWeek({weekStart:W,days:work('A',6)}).ready,false);
 assert.equal(run([{driver:'A',date:'2026-12-20',routes:[]}]).ready,false);
 const e=damage('Cover Driver',700);
 assert.equal(run([],[e,e]).ready,false);
 assert.equal(run([],[{...e,evidence:''}]).ready,false);
 assert.equal(run([],[{driver:'Cover Driver',type:'office-day',date:D[0]}]).ready,false);
});
test('Service Details import ignores excluded and undelivered rows',()=>{
 const rows=parseTable('Report\nDate,Delivery Associate,Route,Service Type,Shipments Delivered,Excluded?\n13/12/2026,"Test, One",CX1,Standard Parcel,"1,120",No\n13/12/2026,B,CX2,Standard Parcel,90,Yes\n13/12/2026,C,CX3,Standard Parcel,0,No\n14/12/2026,D,CX4,Ride Along,80,No\n31/02/2026,E,CX5,Standard,10,No\n');
 const r=readServiceDetails(rows);
 assert.deepEqual(r.days.map(d=>d.driver),['Test, One','D']);assert.equal(r.days[1].rideAlong,true);
 assert.deepEqual(r.stats,{rows:5,excluded:1,noDeliveries:1});assert.equal(r.warnings.length,1);
 assert.throws(()=>readServiceDetails([['Name'],['x']]),/Choose the column/);
});
test('entries read back from their own export without loss',()=>{
 const rows=[['Driver','Type','Date','Amount','Hours','Reason','Evidence','Mentor'],['A','Van damage balance','2026-12-13','203.38','','Mirror, left','RPT1','']];
 const [e]=readEntries(parseTable(toCsv(rows)));
 assert.equal(e.type,'damage');assert.equal(e.amount,20338);assert.equal(e.reason,'Mirror, left');
 assert.ok(Number.isNaN(readPence('1.005')));assert.ok(Number.isNaN(readPence('-5')));assert.equal(readPence('£1,068.90'),106890);
 assert.equal(readDate(46369),'2026-12-13');assert.equal(readDate('31/02/2026'),'');
});

test('dated rates from the database give the built-in rules, and gaps stop the week',()=>{
 const R=(kind,pence,valid_from='2000-01-01',valid_to=null)=>({kind,pence,valid_from,valid_to});
 const all=[R('day',13770),R('day',14040,'2027-01-03'),R('ridealong',11700),R('app-training',7500),R('contract-hour',1530,'2000-01-01','2027-01-02'),R('minimum-wage',1271,'2026-04-01','2027-03-31'),R('damage-cap',5000)];
 const {dayRate:a,...x}=rulesFrom(all,W),{dayRate:b,...y}=RULES;assert.deepEqual(a,b);assert.deepEqual(x,y);
 assert.throws(()=>rulesFrom(all.filter(r=>r.kind!=='damage-cap'),W),/damage limit/);
 assert.throws(()=>calculateWeek({weekStart:'2027-04-04',days:[],rules:rulesFrom(all,'2027-04-04')}),/minimum wage/i);
 assert.equal(rulesFrom([...all,R('ridealong',12000,'2027-02-07')],'2027-02-07').ridealong,12000);assert.equal(rulesFrom([...all,R('ridealong',12000,'2027-02-07')],W).ridealong,11700);
});
