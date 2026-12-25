// Overview, manual payments, performance, pay items, driver help and inviting drivers.
import {h,pounds,day,week,ukToday,sunday,addDays,toPence,pill,ask,formBox} from './ui.mjs';
import {office,operations,extras,inviteLink} from './api.mjs';
import {parseTable} from '../payroll/import.mjs';
import {nameKey} from '../payroll/engine.mjs';
// First column that looks like a name is matched to the pay name on each driver record.
export function matchScores(rows,drivers){
 const at=rows.findIndex(r=>r.some(c=>/driver|associate|name/i.test(String(c))));if(at<0)throw Error('No driver name column was found in that file');
 const heads=rows[at].map(c=>String(c??'').trim()),who=heads.findIndex(c=>/^(driver|delivery associate|associate|name|driver name|delivery associate name)$/i.test(c)),col=who<0?heads.findIndex(c=>/name|associate|driver/i.test(c)):who;
 const names=new Map();for(const d of drivers)for(const n of [d.pay_name,d.name])if(n)names.set(nameKey(n),d.id);
 const saved=new Map(),unmatched=[];
 for(const r of rows.slice(at+1)){const name=String(r[col]??'').trim();if(!name)continue;const id=names.get(nameKey(name));if(!id){unmatched.push(name);continue;}
  const scores={};heads.forEach((k,i)=>{const v=String(r[i]??'').trim();if(k&&i!==col&&v&&Object.keys(scores).length<40)scores[k.slice(0,60)]=v.slice(0,60);});saved.set(id,scores);}
 return {rows:[...saved].map(([driver_id,scores])=>({driver_id,scores})),unmatched};
}
// UK numbers typed as 07... become 447... for WhatsApp. Anything unclear opens WhatsApp without a number.
export function whatsappNumber(v){const t=String(v||'').replace(/\D/g,'').replace(/^00/,'');return /^07\d{9}$/.test(t)?'44'+t.slice(1):/^447\d{9}$/.test(t)?t:/^4407\d{9}$/.test(t)?'44'+t.slice(3):'';}
export async function sendInvite(id,why=''){
 const x=await inviteLink(id);if(why)x.link+='&'+why;const text='Hi '+x.first_name+(why==='sign'?', your details are approved. Please read and sign your documents here: ':why==='pay'?', your BESA Logistics invoice is ready. See it here: ':', welcome to BESA Logistics. Please register here and add your passport and driving licence: ')+x.link+'\n\nThis link is only for you. It lasts 7 days and works once.';
 const box=h('dialog',{class:'p-dialog','aria-label':'Send invite'}),input=h('input',{type:'text',readOnly:true,value:x.link,'aria-label':'Invite link'}),status=h('p',{class:'p-status',role:'status'});
 box.append(h('h2',{},(why==='sign'?'Approved. Signing link for ':why==='pay'?'Invoice link for ':'Invite link for ')+x.first_name),h('p',{class:'p-note'},'Send this only to '+x.first_name+'. It lasts until '+day(x.expires_at)+' and works once. Any earlier link has stopped working.'),h('div',{class:'p-field'},input),status,h('div',{class:'p-actions'},h('a',{class:'p-button',href:'https://wa.me/'+whatsappNumber(x.phone)+'?text='+encodeURIComponent(text),target:'_blank',rel:'noopener noreferrer'},'Send on WhatsApp'),h('button',{type:'button',onclick:async()=>{try{await navigator.clipboard.writeText(x.link);status.textContent='Copied.';}catch{input.focus();input.select();status.textContent='Press and hold the link to copy it.';}}},'Copy link'),h('button',{type:'button',onclick:()=>box.close()},'Done')));
 box.addEventListener('close',()=>box.remove());document.body.append(box);box.showModal();
}
export function screens({draw,tell,act,plain,table,head,card,show}){
 let scoreWeek=addDays(sunday(ukToday()),-7);
 const state=(d,key)=>d.progress?.find(p=>p.key===key)?.state;
 async function overview(){
  const w=addDays(sunday(ukToday()),-7);
  const role=(await office('me')).role,seePay=['Owner','Payroll'].includes(role);
  const [all,dash,sum,inv,inc,courses]=await Promise.all([office('drivers'),office('dashboard'),extras('summary'),seePay?office('invoices',{week_start:w}):[],operations('incidents'),operations('courses')]);
  const real=all.filter(d=>!d.test),active=real.filter(d=>d.stage==='Active'),starting=real.filter(d=>['Invited','In progress','Awaiting approval','Signing'].includes(d.stage)),live=inv.filter(i=>i.status!=='Void'&&!i.test);
  const stop=active.filter(d=>['right-to-work','licence'].some(k=>['expired','rejected','todo'].includes(state(d,k))));
  const box=(title,rows)=>card(title,h('ul',{class:'p-list'},rows.map(([t,n,go,tone])=>h('li',{},go?h('button',{type:'button',class:'p-link',onclick:go},t):h('span',{},t),n&&tone?pill(String(n),tone):h('strong',{},n)))));
  const open=(title,list)=>()=>show(title,list),count=(list,key,s)=>list.filter(d=>state(d,key)===s),live2=courses.filter(c=>c.published_at&&!c.archived_at);
  const docs=(title,key)=>box(title,[['Waiting for the driver',count(real,key,'todo').length,open(title+': waiting for the driver',count(real,key,'todo'))],['To review',count(real,key,'review').length,open(title+': to review',count(real,key,'review')),'warn'],['Expiring in 60 days',dash.expiring.filter(e=>e.kind===key&&e.expires_on>=ukToday()).length,open(title+': expiring',real.filter(d=>dash.expiring.some(e=>e.driver_id===d.id&&e.kind===key&&e.expires_on>=ukToday()))),'warn'],['Expired',count(real,key,'expired').length,open(title+': expired',count(real,key,'expired')),'bad']]);
  return [head('Overview','What needs you today.',h('a',{href:'#drivers'},'All drivers')),
   stop.length?h('div',{class:'p-alert'},h('strong',{},stop.length+(stop.length===1?' active driver should':' active drivers should')+' not work until this is fixed: '),stop.map((d,n)=>[n?', ':'',h('a',{href:'#driver/'+d.id},d.name)]),'. Right to work or licence is missing, rejected or expired.'):'',
   h('div',{class:'p-grid'},box('Drivers',[['Active',active.length,open('Active drivers',active)],['Onboarding',starting.length,open('Onboarding',starting)],['Ready for you to approve',starting.filter(d=>d.stage==='Awaiting approval').length,open('Ready to approve',starting.filter(d=>d.stage==='Awaiting approval')),'warn'],['Signed, ready to confirm',starting.filter(d=>d.stage==='Signing'&&state(d,'agreements')==='done').length,open('Ready to confirm',starting.filter(d=>d.stage==='Signing'&&state(d,'agreements')==='done')),'warn'],['Active without a sign-in',sum.no_login]]),
    docs('Right to work','right-to-work'),docs('Driving licence','licence'),
    box('Money details',[['No approved bank details',sum.no_bank,null,'bad'],['Bank changes to review',dash.bank_review,open('Bank changes to review',count(real,'bank','review')),'warn'],['No UTR',sum.no_utr],['VAT registered',sum.vat],['VAT numbers to check',sum.vat_waiting,null,'warn']]),
    seePay?box('Pay, '+week(w).split(' · ')[0].toLowerCase(),[['Total to pay',pounds(live.reduce((n,i)=>n+i.payable,0)),()=>{location.hash='payments';}],...['Draft','Approved','Published','Part paid','Paid'].map(s=>[s,live.filter(i=>i.status===s).length]),['Under minimum wage after the fee',live.filter(i=>i.admin_fee&&i.income-i.deducted-i.admin_fee<i.minimum).length,null,'warn']]):'',
    box('To do',[['Questions to answer',dash.queries,()=>{location.hash='questions';},'warn'],['Deductions to approve',dash.deductions_waiting,()=>{location.hash='deductions';},'warn'],['Open incidents',inc.filter(i=>i.status!=='Closed').length,()=>{location.hash='incidents';},'warn'],...live2.map(c=>['Not passed: '+c.title,active.filter(d=>!c.passed.some(p=>p.driver_id===d.id&&(!p.expires_on||p.expires_on>=ukToday()))).length,()=>{location.hash='training';}])]))];
 }
 const invite=()=>ask('Add new driver',[{name:'first_name',label:'First name',required:true},{name:'last_name',label:'Last name',required:true},{name:'email',label:'Email',type:'email',required:true},{name:'phone',label:'Mobile number',type:'tel'},{name:'role',label:'Role',type:'select',options:['Driver','Lead driver','Helper','Dispatcher','Office']},{name:'depot',label:'Depot',value:'DME4'},{name:'training_location',label:'Onsite training location'},{name:'training_address',label:'Training address'},{name:'training_at',label:'Training date and time',type:'datetime-local'}],'Add driver',async v=>{const d=await extras('driver.add',v);await draw();tell(v.first_name+' '+v.last_name+' added.',true);await sendInvite(d.id);},'This is for real drivers. Use Add test driver to try things out.');
 // A payment typed by hand. The database still works out every total.
 async function newPayment(weekStart){
  const [cards,drivers,ded,rates]=await Promise.all([extras('cards',{on:weekStart}),office('drivers'),office('deductions',{open:true}),office('rates')]);
  const wage=rates.filter(r=>r.kind==='minimum-wage'&&r.valid_from<=weekStart&&(!r.valid_to||r.valid_to>=weekStart)).at(-1)?.pence;if(!wage)throw Error('No minimum wage is set for that week. Add it in Settings');
  const items=cards.map(c=>({name:'c_'+c.id,label:c.name+' · '+pounds(c.pence),value:'',inputMode:'decimal',hint:'How many?'}));
  ask('New invoice · '+week(weekStart),[{name:'driver_id',label:'Driver',type:'select',options:[['','Choose a driver'],...drivers.filter(d=>d.stage&&d.stage!=='Offboarded').map(d=>[d.id,d.name+(d.test?' (test)':'')])],required:true,wide:true},...items,{name:'extra_text',label:'Extra pay: what for?'},{name:'extra',label:'Extra pay (£)',inputMode:'decimal'},{name:'take',label:'Take approved deductions, up to the weekly limits',type:'checkbox',value:true}],'Create draft',async v=>{
   const lines=[];let gross=0,hours=0;
   for(const c of cards){const q=v['c_'+c.id];if(!q)continue;const n=Number(q);if(!(n>0&&n<=100))throw Error('Check the number for '+c.name);lines.push({kind:'income',description:c.name,quantity:n,rate:c.pence});gross+=Math.round(n*c.pence);hours+=n*Number(c.hours);}
   if(v.extra){if(!v.extra_text)throw Error('Say what the extra pay is for');const p=toPence(v.extra);lines.push({kind:'income',description:v.extra_text,quantity:1,rate:p});gross+=p;}
   if(!gross)throw Error('Add at least one pay item');
   const minimum=Math.min(gross,Math.ceil(hours*wage));let room=gross-minimum;
   if(v.take)for(const d of ded.filter(d=>d.driver_id===v.driver_id&&d.start_week<=weekStart)){const take=Math.min(room,d.amount-d.taken,d.weekly_max||Infinity);if(take>0){lines.push({kind:'deduction',description:d.type+': '+d.comment.slice(0,200),quantity:1,rate:take,deduction_id:d.id});room-=take;}}
   await office('invoices.create',{week_start:weekStart,invoices:[{driver_id:v.driver_id,minimum,lines}]});await draw();tell('Draft created. The admin fee and any VAT were added for you.',true);},'Deductions never take pay under the minimum wage.');
 }
 const scoreTable=(list,byDriver)=>{const keys=[...new Set(list.flatMap(r=>Object.keys(r.scores)))].slice(0,12);return table([byDriver?'Week':'Driver',...keys],list.map(r=>h('tr',{},h('td',{},byDriver?week(r.week_start).split(' · ')[0]:h('a',{href:'#driver/'+r.driver_id},r.driver)),keys.map(k=>h('td',{},r.scores[k]||'—')))),'No scores for this week. Load the Amazon weekly file.');};
 async function performance(){
  const list=await extras('performance',{week_start:scoreWeek}),pick=h('input',{type:'file',accept:'.csv',hidden:true,'aria-label':'Weekly performance file'});
  pick.addEventListener('change',async()=>{const f=pick.files[0];pick.value='';if(!f)return;try{if(f.size>5e6)throw Error('That file is too big');const m=matchScores(parseTable(await f.text()),(await office('drivers')).filter(d=>d.stage));if(!m.rows.length)throw Error('None of the names in that file match a driver record');if(!confirm('Save scores for '+m.rows.length+' drivers for '+week(scoreWeek)+'? Drivers can see their own.'))return;await extras('performance.import',{week_start:scoreWeek,rows:m.rows});await draw();tell('Saved for '+m.rows.length+' drivers.'+(m.unmatched.length?' Not matched: '+m.unmatched.slice(0,20).join(', '):''),true);}catch(e){tell(e.message);}});
  return [head('Performance',week(scoreWeek),plain('← Earlier',()=>{scoreWeek=addDays(scoreWeek,-7);draw();}),plain('Later →',()=>{scoreWeek=addDays(scoreWeek,7);draw();}),plain('Load Amazon file (CSV)',()=>pick.click(),'p-primary'),pick),card('',scoreTable(list,false))];
 }
 async function help(){const all=await extras('faqs'),edit=f=>ask(f?'Edit question':'Add question',[{name:'question',label:'Question',value:f?.question,required:true,wide:true},{name:'answer',label:'Answer',type:'textarea',value:f?.answer,required:true,max:4000}],'Save',async v=>{await extras('faq.save',{id:f?.id||'',...v});await draw();});
  return [head('Driver help','Drivers see these questions in their portal.',plain('Add question',()=>edit(),'p-primary')),card('',h('ul',{class:'p-list'},all.map(f=>h('li',{},h('span',{style:'flex:1 1 300px'},h('strong',{},f.question),h('small',{},f.answer)),h('div',{class:'p-actions'},plain('Edit',()=>edit(f)),act('Remove',()=>confirm('Remove this question?')&&extras('faq.archive',{id:f.id}),'p-danger'))))))];}
 async function payItems(){const all=await extras('cards');return card('Pay items',h('p',{class:'p-note'},'Used when you type a payment by hand. Hours are used for the minimum wage check.'),table(['Item','#Amount','#Hours',''],all.map(c=>h('tr',{},h('td',{},c.name,c.rate_kind?h('small',{},'Follows the rate above'):''),h('td',{class:'p-num'},pounds(c.pence)),h('td',{class:'p-num'},Number(c.hours)),h('td',{},!c.rate_kind&&act('Remove',()=>confirm('Remove '+c.name+'?')&&extras('card.archive',{id:c.id}),'p-danger')))),'None.'),plain('Add pay item',()=>ask('Add pay item',[{name:'name',label:'Name',required:true,max:80},{name:'amount',label:'Amount each (£)',inputMode:'decimal',required:true},{name:'hours',label:'Hours each',value:'9',inputMode:'decimal'}],'Add',async v=>{await extras('card.save',{name:v.name,pence:toPence(v.amount),hours:v.hours});await draw();})));}
 async function driverExtras(id){
  const [inc,dev,courses,scores]=await Promise.all([operations('incidents',{driver_id:id}),operations('devices'),operations('courses'),extras('performance',{driver_id:id})]),mine=dev.filter(d=>d.driver_id===id),live=courses.filter(c=>c.published_at&&!c.archived_at);
  return [card('Performance',scoreTable(scores.slice(0,12),true)),card('Incidents',inc.length?h('ul',{class:'p-list'},inc.map(i=>h('li',{},h('span',{},'INC'+i.number+' · '+i.type,h('small',{},i.description)),pill(i.status,i.status==='Closed'?'grey':'warn')))):h('p',{class:'p-empty'},'None.')),
   card('Safety training',live.length?h('ul',{class:'p-list'},live.map(c=>{const p=c.passed.find(p=>p.driver_id===id);return h('li',{},h('span',{},c.title,p?h('small',{},p.score+'% on '+day(p.at)):''),pill(p?'Passed':'To do',p?'good':'warn'));})):h('p',{class:'p-empty'},'No training published.')),
   card('Equipment',mine.length?h('p',{},mine.map(d=>d.tag+' ('+d.kind+')').join(', ')):h('p',{class:'p-empty'},'None.'))];
 }
 return {overview,invite,newPayment,performance,help,payItems,driverExtras};
}
