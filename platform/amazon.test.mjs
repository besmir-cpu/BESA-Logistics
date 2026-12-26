import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {pdfWords,readAmazonInvoice,readVanPayments,lineKind} from './amazon.mjs';
// A made-up invoice laid out the way Amazon's file is.
const words=['Invoice -',' INV-TEST-0000000001','Self-billed invoice','For deliveries made during week 1: 01/03/2027 to','01/09/2027','Description','Unit rate','Quantity','VAT rate','Amount',
 'Standard Parcel Medium Van - Block of 9 Hours','£100.00','3.0','20%','£300.00','Standard Parcel Ride Along (Ironhide) - Medium Van - Block of 9','Hours','£180.00','2.0','20%','£360.00','Training Day - Block of 9 Hours','£80.00','1.0','20%','£80.00','Variable Per Shipment - AMZL - Delivery Complete','£0.04','1500.0','20%','£60.00',
 'Subtotal','£800.00','VAT Rate','20%','VAT Total','£160.00','Total Due','£960.00','Date','Description','Rate','Quantity','Amount',
 '01/03/2027','Standard Parcel Medium Van - Block of 9','Hours','£100.00','1.0','£100.00','01/04/2027','Standard Parcel Medium Van - Block of 9','Hours','£100.00','2.0','£200.00','01/04/2027','Standard Parcel Ride Along (Ironhide) -','Medium Van - Block of 9 Hours','£180.00','2.0','£360.00','01/05/2027','Training Day - Block of 9 Hours','£80.00','1.0','£80.00','01/05/2027','Variable Per Shipment - AMZL - Delivery','Complete','£0.04','1500.0','£60.00'];
const pdf=()=>{const body=deflateSync(Buffer.from('BT\n'+words.map(w=>'1 0 0 -1 0 9 Tm [('+w.replace(/[\\()]/g,'\\$&').replace(/£/g,'\\243')+')] TJ').join('\n')+'\nET','latin1'));return new Uint8Array(Buffer.concat([Buffer.from('%PDF-1.4\n5 0 obj\n<< /Length 6 0 R /Filter /FlateDecode >>\nstream\n'),body,Buffer.from('\nendstream\nendobj\n6 0 obj\n'+body.length+'\nendobj\n')]));};
test('the weekly invoice is read to the penny and by day',async()=>{
 const x=readAmazonInvoice(await pdfWords(pdf()));
 assert.equal(x.number,'INV-TEST-0000000001');assert.equal(x.start,'2027-01-03');assert.equal(x.end,'2027-01-09');assert.equal(x.subtotal,80000);assert.equal(x.vat,16000);assert.equal(x.adds,true);
 assert.deepEqual([x.routes,x.ridealongs,x.training,x.cancelled],[5,2,1,0]);assert.equal(x.lines[1].title,'Standard Parcel Ride Along (Ironhide) - Medium Van - Block of 9 Hours');
 assert.deepEqual(x.days,{'2027-01-03':{route:1},'2027-01-04':{route:2,ridealong:2},'2027-01-05':{training:1}});
});
test('other files are refused with a plain reason',async()=>{
 await assert.rejects(pdfWords(new Uint8Array(Buffer.from('hello'))),/PDF/);assert.throws(()=>readAmazonInvoice(['Something','else']),/weekly invoice/);
 const bad=words.map(w=>w==='£800.00'?'£801.00':w);assert.equal(readAmazonInvoice(bad).adds,false);assert.equal(lineKind('Late Cancellation - Block of 9 Hours'),'cancelled');
});
test('van payments go in the month they pay for',()=>{
 const head=['Country','Station','Comment','Vehicle Registration No','VIN','Rental start date','Rental end date','Vehicle type','Occurences','Rate','Daily Rate','Number of days','Week','PO Number','Reason','Amount','Currency'],row=(comment,reg,vin,from,to,rate,amount)=>['UK','X',comment,reg,vin,from,to,'',null,rate,1,31,null,'INV-1','',amount,'GBP'];
 const got=readVanPayments([head,row('Prepayment January 2027 - Van','ab12 cde','VINA0000000000001',new Date('2026-06-19'),new Date('2027-01-05'),1280,1280),row('VPA - Reconciliation','','VINB0000000000002','11/15/2026','11/30/2026',1590,848),row('Backpay Oct-VINC','XY34ZZZ','VINC0000000000003',new Date('2026-07-17'),new Date('2027-07-10'),1000,1000),[null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,3128,null]],'2026-12-26');
 assert.deepEqual(got.map(r=>[r.month,r.reg,r.pence]),[['2027-01-01','AB12CDE',128000],['2026-11-01','',84800],['2026-10-01','XY34ZZZ',100000]]);assert.throws(()=>readVanPayments([['a','b']],'2026-12-26'),/Payment Details/);
});
