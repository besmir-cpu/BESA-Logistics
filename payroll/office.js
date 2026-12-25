import {office} from '../platform/api.mjs';
import {rulesFrom,RULES,calculateWeek,toDocuments,sundayOf,isDate,weekDays,pounds,ENTRY_TYPES} from './engine.mjs';
import {parseTable,detectColumns,readServiceDetails,readEntries,readPence,toCsv,cellText,REQUIRED,ENTRY_HEADINGS} from './import.mjs';
import {changed,contextChanged} from '../operations/draft-state.mjs';
import {loadExcelJS} from '../operations/lazy-excel.mjs';
const $=id=>document.getElementById(id),MAX=15*1024*1024;
const blank=()=>({days:[],stats:null,warnings:[],entries:[],ridealong:'117.00',serviceName:'',entryNames:[]});
const state={week:'',weeks:new Map(),result:null,pending:null};
let rates=null;
const rules=()=>rates?rulesFrom(rates,state.week):RULES;
const current=()=>{if(!state.weeks.has(state.week))state.weeks.set(state.week,{...blank(),ridealong:money(rates?.filter(r=>r.kind==='ridealong'&&r.valid_from<=state.week).sort((a,b)=>a.valid_from<b.valid_from?-1:1).at(-1)?.pence??RULES.ridealong)});return state.weeks.get(state.week);};
const identity=()=>({workspace:'payroll',key:state.week});
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const money=pence=>(pence/100).toFixed(2);
const ukDate=d=>d?d.split('-').reverse().join('/'):'';
function say(text,error=false){$('pay-message').textContent=text;$('pay-message').classList.toggle('error',error);}
async function readRows(file){
 if(file.size>MAX)throw Error('Choose a file smaller than 15 MB.');
 if(/\.csv$/i.test(file.name))return parseTable(await file.text());
 if(!/\.xlsx$/i.test(file.name))throw Error('Choose an .xlsx or .csv file.');
 await loadExcelJS();const book=new window.ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer());
 const sheets=book.worksheets.filter(s=>!s.state||s.state==='visible');
 if(sheets.length!==1)throw Error('This workbook has '+sheets.length+' visible sheets. Save the one you need as its own file.');
 const rows=[];sheets[0].eachRow(r=>rows.push(r.values.slice(1)));
 return rows;
}
function acceptService({rows,found,name,week}){
 const read=readServiceDetails(rows,found);
 const weeks=[...new Set(read.days.map(d=>sundayOf(d.date)))].sort();
 if(weeks.length!==1||weeks[0]!==week)throw Error('Wrong week. This file covers '+weeks.map(w=>ukDate(w)+' to '+ukDate(weekDays(w)[6])).join(' and ')+', but the page is set to '+ukDate(week)+'. Nothing was loaded.');
 const w=state.weeks.get(week);Object.assign(w,{days:read.days,stats:read.stats,warnings:read.warnings,serviceName:name});
 state.pending=null;$('pay-map').hidden=true;touch();
 if(state.week===week)say('Loaded '+read.days.length+' worked rows. Left out: '+read.stats.excluded+' excluded, '+read.stats.noDeliveries+' with no deliveries.');
}
function askColumns(){
 const box=$('pay-map'),{rows,found}=state.pending,names=(rows[found.header]||[]).map(cellText);box.replaceChildren();
 for(const key of [...REQUIRED,'route']){
  const label=el('label','Column: '+key+(key==='route'?' (optional)':'')+' '),select=el('select');
  select.append(new Option('Choose…',''));names.forEach((n,i)=>select.append(new Option(n||'Column '+(i+1),i)));
  select.value=found.columns[key]??'';select.addEventListener('change',()=>{if(select.value==='')delete found.columns[key];else found.columns[key]=Number(select.value);});
  label.append(select);box.append(label);
 }
 const go=el('button','Use these columns','payment-build');go.type='button';
 go.addEventListener('click',()=>{try{acceptService(state.pending);}catch(e){say(e.message,true);}});
 box.append(go);box.hidden=false;
}
async function loadService(file){
 const week=state.week;current();const rows=await readRows(file),found=detectColumns(rows);
 if(REQUIRED.some(k=>!Number.isInteger(found.columns[k]))){
  if(week!==state.week)return;
  state.pending={rows,found,name:file.name,week};askColumns();say('Some columns were not recognised. Match them below.',true);return;
 }
 acceptService({rows,found,name:file.name,week});
}
async function loadEntries(file){
 const w=current(),week=state.week,added=readEntries(await readRows(file));
 if(!added.length)throw Error('That entries file is empty.');
 if(w.entryNames.includes(file.name)&&!window.confirm(file.name+' is already loaded. Add it again?'))return;
 w.entries.push(...added);w.entryNames.push(file.name);touch();
 if(state.week===week)say('Added '+added.length+' entries.');
}
function touch(){changed(identity());refresh();}
function refresh(){
 const w=current();$('pay-week').value=state.week;$('pay-ridealong').value=w.ridealong;
 state.result=null;$('pay-results').hidden=true;
 $('pay-files').textContent=w.serviceName||w.entries.length?'Amazon file: '+(w.serviceName||'none yet')+'. Entries: '+w.entries.length+(w.entryNames.length?' from '+w.entryNames.join(', '):'')+'.':
  'Entries cover ridealongs, app training, lead pay, extras, deductions and damage. Last week’s “carried over” file can be added on top.';
 if(!w.days.length)return;
 const rate=readPence(w.ridealong);
 if(!Number.isSafeInteger(rate)||rate<=0){say('Enter a valid ridealong rate.',true);return;}
 try{state.result=calculateWeek({weekStart:state.week,days:w.days,entries:w.entries,ridealongRate:rate,rules:rules()});}
 catch(e){say(e.message,true);return;}
 for(const text of w.warnings)state.result.issues.push({level:'stop',driver:'',text});
 if(w.warnings.length)state.result.ready=false;
 render();
}
function render(){
 const r=state.result,t=r.totals,stops=r.issues.filter(i=>i.level==='stop').length;
 $('pay-results').hidden=false;
 $('pay-total').textContent=pounds(t.net);$('pay-drivers').textContent=t.drivers;$('pay-days').textContent=t.routes+t.ridealongs;$('pay-taken').textContent=pounds(t.otherDeduction+t.damage);
 $('pay-verdict').className='pay-verdict'+(stops?' stop':'');
 $('pay-verdict').textContent=stops?stops+(stops===1?' problem':' problems')+' to fix before this draft can be exported.':'Draft calculated. Check it against the Amazon invoice before anyone is paid.';
 $('pay-issues-box').hidden=!r.issues.length;$('pay-issues-box').open=stops>0;
 $('pay-issues-title').textContent=r.issues.length+(r.issues.length===1?' thing':' things')+' to check';
 $('pay-issues').replaceChildren(...[...r.issues].sort((a,b)=>(b.level==='stop')-(a.level==='stop')).map(i=>el('li',(i.driver?i.driver+': ':'')+i.text,i.level)));
 $('pay-export').disabled=stops>0;$('pay-documents').disabled=stops>0;$('pay-carry').disabled=stops>0||!r.carry.length;
 rows();
}
function rows(){
 const q=$('pay-search').value.trim().toLowerCase();
 $('pay-rows').replaceChildren(...state.result.lines.filter(l=>l.driver.toLowerCase().includes(q)).map(l=>{
  const tr=el('tr'),first=el('td'),name=el('button',l.driver);name.type='button';name.addEventListener('click',()=>statement(l));first.append(name);
  tr.append(first,...[l.routes,l.ridealongs,pounds(l.gross),pounds(l.otherDeduction),pounds(l.damage),pounds(l.net)].map(v=>el('td',v)));return tr;
 }));
}
function statement(l){
 const body=$('pay-statement-body'),title=el('h2',l.driver),table=el('table'),tb=el('tbody');title.id='pay-statement-name';
 for(const i of l.items){
  const tr=el('tr'),what=el('td',i.text);
  const extra=[i.date&&'Date '+ukDate(i.date),i.evidence&&'Reference '+i.evidence,i.balance>0&&pounds(i.balance)+' still to pay'].filter(Boolean).join(' · ');
  if(extra)what.append(el('small',extra));tr.append(what,el('td',pounds(i.pence)));tb.append(tr);
 }
 const total=el('tr',null,'total');total.append(el('td','To pay'),el('td',pounds(l.net)));tb.append(total);table.append(tb);
 body.replaceChildren(title,el('p','Week '+ukDate(state.week)+' to '+ukDate(weekDays(state.week)[6])+' · DRAFT, not for payment'),table);
 $('pay-statement').showModal();
}
function download(name,rows){
 const url=URL.createObjectURL(new Blob([toCsv(rows)],{type:'text/csv;charset=utf-8'})),a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const none=p=>p?money(p):'';
function exportSheet(){
 const r=state.result;if(!r?.ready)return;
 // Same order as the current pay sheet, from the driver name onwards.
 download('BESA-weekly-pay-'+state.week+'-DRAFT.csv',[['DRAFT - not for payment','Week starting '+ukDate(state.week)],
  ['Name of the driver','NI number','No of Routes','Ridealong training','App training','Lead driver incentive','Performance Incentive','Other Pay','Other deduction','Van damages','Pay','Notes'],
  ...r.lines.map(l=>[l.driver,'',l.routes||'',l.ridealongs||'',l.training?1:'',none(l.lead),none(l.performance),none(l.other),none(l.otherDeduction),none(l.damage),money(l.net),
   l.items.filter(i=>i.kind==='deduction').map(i=>i.text+(i.evidence?' ('+i.evidence+')':'')).join('; ')]),
  ['TOTAL','',r.totals.routes,r.totals.ridealongs,'','','','',money(r.totals.otherDeduction),money(r.totals.damage),money(r.totals.net),'']]);
}
function exportCarry(){
 if(!state.result?.ready)return;
 download('BESA-carried-over-from-'+state.week+'.csv',[ENTRY_HEADINGS,...state.result.carry.map(c=>[c.driver,ENTRY_TYPES[c.type],ukDate(c.date),money(c.amount),'',c.reason,c.evidence,''])]);
}
function restore(d){
 const text=(v,n)=>typeof v==='string'&&v.length<=n;
 if(d?.schema!==1||d.kind!=='payroll-draft'||d.week!==state.week||!Array.isArray(d.days)||d.days.length>5000||!Array.isArray(d.entries)||d.entries.length>5000||
  d.days.some(x=>!text(x?.driver,200)||!isDate(x.date)||!Array.isArray(x.routes)||x.routes.some(v=>!text(v,100)))||
  d.entries.some(x=>!text(x?.driver,200)||!Object.hasOwn(ENTRY_TYPES,x.type)||!Number.isSafeInteger(x.amount)))throw Error('This saved draft is not a valid pay draft for this week.');
 state.weeks.set(state.week,{...blank(),days:d.days,entries:d.entries,ridealong:String(d.ridealong),stats:d.stats||null,warnings:Array.isArray(d.warnings)?d.warnings.map(String):[],serviceName:String(d.serviceName||''),entryNames:Array.isArray(d.entryNames)?d.entryNames.map(String):[]});
 refresh();
}
window.besaDraftAPI={identify:identity,snapshot(){
 const w=current();if(!w.days.length&&!w.entries.length)throw Error('Load this week’s files before saving.');
 return {schema:1,kind:'payroll-draft',week:state.week,...w};
},restore};
function setWeek(day){
 if(!isDate(day))return;
 state.week=sundayOf(day);state.pending=null;$('pay-map').hidden=true;say(day===state.week?'':'Moved to the Sunday that starts that week.');refresh();contextChanged();
}
const picker=(id,load)=>$(id).addEventListener('change',e=>{const file=e.target.files[0];if(file)load(file).catch(x=>say(x.message||'That file could not be read.',true)).finally(()=>{e.target.value='';});});
picker('pay-service',loadService);picker('pay-entries',loadEntries);
$('pay-week').addEventListener('change',e=>setWeek(e.target.value));
$('pay-ridealong').addEventListener('change',e=>{current().ridealong=e.target.value.trim();say('');touch();});
$('pay-search').addEventListener('input',rows);
async function loadRegister(){
 const w=current(),week=state.week,open=await office('deductions',{open:true});
 // Reloading replaces the earlier copy, so a balance is never taken twice.
 w.entries=w.entries.filter(e=>!e.deductionId);let n=0;
 for(const d of open){
  const left=d.amount-d.taken;if(left<=0||d.start_week>week)continue;
  w.entries.push({driver:d.pay_name||d.driver,type:d.type==='Van damage'?'damage':'deduction',date:d.occurred_on,amount:left,hours:0,reason:d.type+': '+d.comment,evidence:d.reference||'Photo on file',mentor:'',deductionId:d.id,weeklyMax:d.weekly_max||0});n++;
 }
 touch();if(state.week===week)say(n+' approved deductions loaded from the register.');
}
async function loadRates(){rates=await office('rates');}
async function createDocuments(){
 // Payment documents always use the rates kept in the database, not the built-in copy.
 await loadRates();refresh();
 const week=state.week,{documents,unmatched,loose}=toDocuments(state.result,await office('drivers'));
 if(unmatched.length)throw Error('No driver record uses these pay names: '+unmatched.join(', ')+'. Set the pay name on each driver record. Nothing was created.');
 if(loose.length)throw Error('Add these deductions to the register first, so the driver can see the evidence: '+loose.join(', ')+'. Nothing was created.');
 if(!window.confirm('Create '+documents.length+' draft payment documents for the week starting '+ukDate(week)+'? Drivers see nothing until you publish.'))return;
 const r=await office('invoices.create',{week_start:week,invoices:documents});say(r.created+' drafts created. Open Driver records, then Payments, to approve and publish.');
}
const run=(id,task)=>$(id).addEventListener('click',async()=>{$(id).disabled=true;try{await task();}catch(e){say(e.message,true);}finally{$(id).disabled=false;}});
run('pay-register',loadRegister);run('pay-documents',createDocuments);
$('pay-export').addEventListener('click',exportSheet);$('pay-carry').addEventListener('click',exportCarry);
$('pay-template').addEventListener('click',()=>download('BESA-pay-entries-template.csv',[ENTRY_HEADINGS]));
$('pay-clear').addEventListener('click',()=>{if(!window.confirm('Clear the files loaded for this week? Saved versions stay.'))return;state.weeks.set(state.week,blank());say('Cleared.');touch();});
$('pay-close').addEventListener('click',()=>$('pay-statement').close());
$('pay-print').addEventListener('click',()=>{document.body.classList.add('pay-printing');window.print();});
window.addEventListener('afterprint',()=>document.body.classList.remove('pay-printing'));
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London'}).format(new Date());
setWeek(sundayOf(new Date(Date.parse(today)-7*86400000).toISOString().slice(0,10)));say('');
loadRates().then(refresh).catch(()=>{}); // Signed out: the built-in rates still allow a draft.
