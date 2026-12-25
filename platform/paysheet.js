// Turns the finished weekly pay sheet into draft invoices.
import {h,pounds,day,week,weekNo,pill} from './ui.mjs';
import {office,paySheet} from './api.mjs';
import {readPaySheet,matchPaySheet,sheetInvoice} from '../payroll/sheet.mjs';
import {parseTable} from '../payroll/import.mjs';
import {loadExcelJS} from '../operations/lazy-excel.mjs';
const STATE={ready:['Ready','good'],done:['Already has an invoice','grey'],missing:['Not in the system','warn'],held:['Held, no Actual pay','warn'],problem:['Check the sheet','bad']};
export function paySheetPage({head,card,table,tell,openWeek}){
 const out=h('div'),paste=h('textarea',{rows:4,style:'width:100%','aria-label':'Copied pay sheet',placeholder:'Paste here'}),tabs=h('p'),file=h('input',{type:'file',accept:'.xlsx,.csv',hidden:true,'aria-label':'Pay sheet file'});
 const guard=async task=>{tell('');try{await task();}catch(e){out.replaceChildren();tell(e.message);}};
 async function read(rows){
  const sheet=readPaySheet(rows),[drivers,invoices,rates]=await Promise.all([office('drivers'),office('invoices',{week_start:sheet.week}),office('rates')]);
  const wage=rates.filter(r=>r.kind==='minimum-wage'&&r.valid_from<=sheet.week&&(!r.valid_to||r.valid_to>=sheet.week)).at(-1)?.pence;if(!wage)throw Error('No minimum wage is set for that week. Add it in Settings.');
  const list=matchPaySheet(sheet,drivers,invoices),of=s=>list.filter(l=>l.state===s),ready=of('ready'),bad=of('problem'),words=new Map(),stop=sheet.draft?'This week is still marked DRAFT. Remove the word when the pay is final, then load it again.':bad.length?bad.length+(bad.length===1?' row needs':' rows need')+' fixing in the pay sheet first. The reason is shown below.':'';
  const say=(l,k,label,value)=>l[k]?h('label',{class:'p-field'},h('span',{},label+' '+pounds(l[k])),h('input',{type:'text',maxLength:200,value,'aria-label':label+' for '+l.driver,oninput:e=>{words.set(l.driver,{...words.get(l.driver),[k]:e.target.value.trim()});}})):'';
  const make=h('button',{type:'button',class:'p-primary',disabled:Boolean(stop)||!ready.length,onclick:async()=>{
   if(!confirm('Create '+ready.length+' draft invoices for '+week(sheet.week)+'? Drivers see nothing until you publish.'))return;make.disabled=true;
   await guard(async()=>{const r=await paySheet({week_start:sheet.week,invoices:ready.map(l=>sheetInvoice(l,sheet.rates,wage,words.get(l.driver)))});openWeek(sheet.week,r.created+(r.created===1?' draft invoice':' draft invoices')+' created. Check each one, then approve and publish.');});make.disabled=false;}},'Create '+ready.length+(ready.length===1?' draft invoice':' draft invoices'));
  out.replaceChildren(card(week(sheet.week),h('div',{class:'p-kpis'},[['On the sheet',list.length],['Total on the sheet',pounds(sheet.total)],['Ready',ready.length],['Not in the system',of('missing').length]].map(([t,v])=>h('div',{},h('strong',{},v),h('span',{},t)))),
   stop?h('p',{class:'p-alert'},stop):'',of('missing').length?h('p',{class:'p-note'},'“Not in the system” means no driver record has that pay name. Add the driver, or correct Pay name on their record.'):'',h('p',{class:'p-note'},'Route '+pounds(sheet.rates.routes)+', ridealong '+pounds(sheet.rates.ridealongs)+', app training '+pounds(sheet.rates.training)+'. The weekly admin fee and any VAT are added for you. You can change the wording drivers see.'),h('p',{},make),
   table(['Driver','','#Pay on the sheet','What drivers will see'],[...bad,...ready,...of('held'),...of('missing'),...of('done')].map(l=>h('tr',{},h('td',{},h('strong',{},l.driver),l.problem&&h('small',{style:'color:#8f1f18'},l.problem)),h('td',{},pill(...STATE[l.state])),h('td',{class:'p-num'},pounds(l.invoice||0)),h('td',{},l.state==='ready'?[say(l,'other','Other pay','Other pay'),say(l,'deduction','Other deduction','Route deduction'),say(l,'damage','Van damage','Van damage payment')]:''))),'No drivers on this sheet.')));
 }
 const values=ws=>{const rows=[];ws.eachRow({includeEmpty:true},r=>rows.push(Array.from({length:20},(_,i)=>{const v=r.getCell(i+1).value;return v&&typeof v==='object'&&'result' in v?v.result:v;})));return rows;};
 file.addEventListener('change',()=>{const f=file.files[0];file.value='';if(!f)return;guard(async()=>{
  out.replaceChildren();tabs.replaceChildren();if(/\.csv$/i.test(f.name))return read(parseTable(await f.text()));if(f.size>15e6)throw Error('Choose a file smaller than 15 MB.');
  tell('Opening the file…',true);await loadExcelJS();const book=new window.ExcelJS.Workbook();await book.xlsx.load(await f.arrayBuffer());const weeks=book.worksheets.filter(w=>/^week\s*\d+/i.test(w.name));tell('');
  if(!weeks.length)throw Error('No tab called “Week …” was found in this file.');if(weeks.length===1)return read(values(weeks[0]));
  const pickTab=h('select',{'aria-label':'Which week?',onchange:()=>guard(()=>{out.replaceChildren();return read(values(weeks[pickTab.value]));})},weeks.map((w,i)=>h('option',{value:i,selected:i===weeks.length-1},w.name)));tabs.replaceChildren(h('label',{class:'p-field'},h('span',{},'Which week?'),pickTab));await read(values(weeks.at(-1)));});});
 return [head('Load the pay sheet','Turn a finished week into invoices.',h('a',{href:'#payments'},'Back to invoices')),card('',h('p',{},h('strong',{},'On a computer: '),'open the week in Google Sheets, press Ctrl+A, then Ctrl+C, and paste it below.'),paste,h('p',{},h('strong',{},'On a phone: '),'in the Google Sheets app, use Share and export, then save as Excel, and choose that file.'),h('p',{class:'p-actions'},h('button',{type:'button',class:'p-primary',onclick:()=>guard(()=>{if(!paste.value.trim())throw Error('Paste the pay sheet first.');tabs.replaceChildren();return read(parseTable(paste.value));})},'Read what I pasted'),h('button',{type:'button',onclick:()=>file.click()},'Choose a file'),file),tabs),out];
}
