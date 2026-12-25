import test from 'node:test';
import assert from 'node:assert/strict';
import {readPaySheet,matchPaySheet,sheetInvoice} from './sheet.mjs';
import {parseTable} from './import.mjs';
const top=[['Week 51','','','£137.70'],['Drivers pay details'],['Week No','51','','13/12/2026','£137.70','£75.00'],['','3','','8','1','1'],['Ref','Name of the driver','NI','No of Routes','Ridealong training','App training','Lead driver incentive','Performance Incentive','Other Pay','Other deduction','Van damages','Invoice pay','Actual pay','notes']];
const row=(name,...v)=>['',name,'SECRET',...v];
test('reads a week exactly as the pay sheet is laid out',()=>{
 const s=readPaySheet([...top,row('Ann One','2','','','£45.00','','£45.00','','£50.00','£315.40','£315.40'),row('Bob Two','4','1','1','','','','','£7.00','£756.50','£756.50'),row('Cy Three','','','','','','£220.32','','','£220.32','£220.32'),row('Di Four','1','','','','','','£23.31','','£114.39','£114.39'),row('','','')]);
 assert.equal(s.week,'2026-12-13');assert.equal(s.draft,false);assert.deepEqual(s.rates,{routes:13770,ridealongs:13770,training:7500});assert.deepEqual(s.rows.map(r=>[r.invoice,r.problem]),[[31540,''],[75650,''],[22032,''],[11439,'']]);assert.ok(!JSON.stringify(s).includes('SECRET'));
 const [a,b,c,d]=s.rows.map(r=>sheetInvoice({...r,driver_id:'x'},s.rates,1271));
 assert.deepEqual(a.income.map(l=>[l.description,l.quantity,l.rate]),[['Delivery routes',2,13770],['Lead driver incentive',1,4500],['Other pay',1,4500]]);assert.deepEqual(a.deductions,[{type:'Van damage',amount:5000,comment:'Van damage payment'}]);
 assert.equal(b.minimum,5*11439+7500);assert.equal(c.minimum,0);assert.equal(d.minimum,11439);
 assert.deepEqual(matchPaySheet(s,[{id:'1',pay_name:'ann  one',stage:'Active'},{id:'2',pay_name:'Bob Two',stage:'Active'},{id:'3',pay_name:'Cy Three'}],[{driver_id:'2',status:'Draft'}]).map(r=>r.state),['ready','done','missing','missing']);
});
test('stops a row that does not add up, is held, is repeated or is a draft',()=>{
 const s=readPaySheet([['Week 51 | DRAFT','','','137.7'],['','','',new Date('2026-12-13'),{result:137.7},75],top[4],row('Ann One',2,'','','','','','','',275.4000000001,275.4),row('Bob Two',2,'','','','','','','',300,300),row('Cy Three',1,'','','','','','','',137.7,''),row('Di Four',1,'','','','','','','','137.70','137.70'),row('di four',1,'','','','','','','','137.70','137.70')]);
 assert.equal(s.draft,true);assert.equal(s.rows[0].problem,'');assert.match(s.rows[1].problem,/adds up to £275.40/);assert.equal(matchPaySheet(s,[],[])[2].state,'held');assert.match(s.rows[3].problem,/twice/);
 assert.throws(()=>readPaySheet([['x']]),/not a weekly/);assert.throws(()=>readPaySheet([['','','','14/12/2026'],top[4]]),/not a Sunday/);
 assert.equal(readPaySheet(parseTable([...top,row('Ann One','1','','','','','','','','£137.70','£137.70')].map(r=>r.join('\t')).join('\n'))).rows.length,1);
});
