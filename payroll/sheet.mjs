// Reads one week of the weekly payment sheet and turns it into invoices. Nothing here is sent until the office confirms.
import {cellText,readDate,readPence} from './import.mjs';
import {cleanName,nameKey,sundayOf,pounds} from './engine.mjs';
const COLUMNS={driver:/^name of the driver/i,routes:/^no\.? of routes/i,ridealongs:/^ridealong/i,training:/^app training/i,lead:/^lead driver/i,performance:/^performance/i,other:/^other pay/i,deduction:/^other deduction/i,damage:/^van damage/i,invoice:/^invoice pay/i,actual:/^actual pay/i};
const count=v=>{const t=cellText(v).replace(/,/g,'');return !t?0:/^\d+(\.\d{1,2})?$/.test(t)?Number(t):NaN;};
// Sheets keep fractions of a penny now and then, so 868.3199999 is read as 868.32.
const money=v=>{const n=typeof v==='number'?v:typeof v?.result==='number'?v.result:null;return n!==null&&n>=0&&Math.abs(n*100-Math.round(n*100))<1e-3?Math.round(n*100):readPence(v);};
export function readPaySheet(rows){
 const top=rows.findIndex(r=>(r||[]).some(v=>COLUMNS.driver.test(cellText(v))));if(top<0)throw Error('This is not a weekly pay sheet. The “Name of the driver” heading was not found.');
 const names=rows[top].map(cellText),at={};for(const [k,p] of Object.entries(COLUMNS)){at[k]=names.findIndex(n=>p.test(n));if(at[k]<0)throw Error('The column “'+k+'” was not found in the pay sheet.');}
 const above=rows.slice(0,top),rate=k=>{for(const r of above){const v=r?.[at[k]];if(!cellText(v)||readDate(v))continue;const p=money(v);if(p>=1000&&p<=100000)return p;}return 0;};
 const date=above.flatMap(r=>r||[]).map(readDate).find(Boolean);if(!date)throw Error('The start date was not found above the headings.');
 if(sundayOf(date)!==date)throw Error('The sheet starts on '+date.split('-').reverse().join('/')+', which is not a Sunday.');
 const rates={routes:rate('routes'),ridealongs:rate('ridealongs'),training:rate('training')},list=[];
 for(const r of rows.slice(top+1)){
  const driver=cleanName(cellText(r?.[at.driver]));if(!driver||/^total/i.test(driver))continue;
  const l={driver};for(const k of ['routes','ridealongs','training'])l[k]=count(r[at[k]]);for(const k of ['lead','performance','other','deduction','damage','invoice','actual'])l[k]=money(r[at[k]]);
  l.held=!cellText(r[at.actual]);if(!Object.values(l).some(v=>typeof v==='number'&&v!==0))continue;
  l.gross=Math.round(l.routes*rates.routes)+Math.round(l.ridealongs*rates.ridealongs)+Math.round(l.training*rates.training)+l.lead+l.performance+l.other;
  l.problem=Object.values(l).some(v=>Number.isNaN(v))?'A figure on this row could not be read':l.gross-l.deduction-l.damage!==l.invoice?'The row adds up to '+pounds(l.gross-l.deduction-l.damage)+' but Invoice pay says '+pounds(l.invoice):!l.held&&l.actual!==l.invoice?'Actual pay is different from Invoice pay':'';
  list.push(l);
 }
 const double=list.map(l=>nameKey(l.driver)).filter((n,i,all)=>all.indexOf(n)!==i);for(const l of list)if(double.includes(nameKey(l.driver)))l.problem='This name is on the sheet twice';
 return {week:date,draft:above.some(r=>(r||[]).some(v=>/\bdraft\b/i.test(cellText(v)))),rates,rows:list,total:list.reduce((n,l)=>n+(l.invoice||0),0)};
}
// One line for each driver, saying whether an invoice can be made.
export function matchPaySheet(sheet,drivers,invoices){
 const by=new Map(drivers.filter(d=>d.pay_name&&d.stage).map(d=>[nameKey(d.pay_name),d])),done=new Set(invoices.filter(i=>i.status!=='Void').map(i=>i.driver_id));
 return sheet.rows.map(l=>{const d=by.get(nameKey(l.driver));return {...l,driver_id:d?.id,state:l.problem?'problem':l.held?'held':!d?'missing':done.has(d.id)?'done':'ready'};});
}
export function sheetInvoice(l,rates,wage,words={}){
 const income=[['Delivery routes',l.routes,rates.routes],['Ridealong training',l.ridealongs,rates.ridealongs],['App training',l.training,rates.training],['Lead driver incentive',l.lead?1:0,l.lead],['Performance incentive',l.performance?1:0,l.performance],[words.other||'Other pay',l.other?1:0,l.other]].filter(([,q])=>q).map(([description,quantity,rate])=>({description,quantity,rate}));
 const deductions=[['Route deduction',l.deduction,words.deduction||'Route deduction'],['Van damage',l.damage,words.damage||'Van damage payment']].filter(([,a])=>a).map(([type,amount,comment])=>({type,amount,comment}));
 return {driver_id:l.driver_id,minimum:Math.min(l.gross,Math.ceil((l.routes+l.ridealongs)*9*wage)+Math.round(l.training*rates.training)),income,deductions};
}
