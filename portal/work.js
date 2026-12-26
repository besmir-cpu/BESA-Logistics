// The driver's days, days they cannot work, and the van photo check.
import {h,day,addDays,sunday,week,pill,formBox,prepare,upload} from './ui.mjs';
const NAMES={C1:'Cycle 1',C2:'Cycle 2',EW:'EW',RA:'Taking a trainee out',RT:'Training ridealong',SB:'Standby',H:'Holiday',R:'Day off',OFFICE:'Office',SWEEPER:'Sweeper',BRISTOL:'Bristol',GARAGE:'Garage'},ASK=c=>!['H','R'].includes(c);
const long=d=>new Intl.DateTimeFormat('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
const SIDES=['Front','Left side','Back','Right side','Dashboard with mileage'];
export function workPages({db,bucket,call,card,go,home:getHome,days:getDays,checkLink,draw}){
 const ask=(action,args)=>call(db,'besa_driver_dsp',action,args),answer=s=>s.reply==='Accepted'?pill('You said yes','good'):s.reply==='Declined'?pill('You said no','bad'):'';
 const buttons=s=>h('div',{class:'p-actions'},s.reply!=='Accepted'&&go('Yes, I can',async()=>{await ask('shift.reply',{day:s.day,reply:'Accepted'});await draw();},'p-primary'),s.reply!=='Declined'&&go('No, I cannot',async()=>{if(!confirm('Tell BESA you cannot do '+long(s.day)+'?'))return;await ask('shift.reply',{day:s.day,reply:'Declined'});await draw();}));
 function next(){
  const x=getDays(),s=x.shifts.find(q=>q.day>=x.today&&ASK(q.code)),today=x.shifts.find(q=>q.day===x.today);if(!s&&!today?.v&&!x.changes?.length)return '';
  const changed=x.changes?.length?card(h('h2',{},'Your rota has changed'),h('ul',{class:'p-list'},x.changes.map(c=>h('li',{},h('strong',{},long(c.day)),h('span',{},c.code?NAMES[c.code]:'Day off now')))),h('div',{class:'p-actions',style:'margin-top:12px'},go('OK, I have seen this',async()=>{await ask('changes.seen');await draw();},'p-primary'),h('a',{href:'#rota'},'See my days'))):'',near=s&&s.day<=addDays(x.today,1);
  const held=s&&s.stop&&near;
  return [changed,held?'':(s||today?.v)&&card(h('p',{class:'p-note'},s?.day===x.today?'Today':s?.day===addDays(x.today,1)?'Tomorrow':'Next day'),s&&h('p',{class:'big'},s.day<=addDays(x.today,1)?NAMES[s.code]:long(s.day)),s&&h('p',{},near?s.reg?'Van '+s.reg:'':NAMES[s.code],' ',answer(s)),s&&(s.time||x.place)&&h('p',{},h('strong',{},s.time?'Be there at '+s.time:''),x.place?(s.time?', ':'Report to ')+x.place:''),s?.allowed&&h('p',{class:'p-note'},'BESA has agreed that you can work this day. Please still send your new document.'),s?.code==='SB'&&h('p',{class:'p-note'},'Standby: keep your phone on. BESA may call you to work.'),s?.day_note&&h('p',{},s.day_note),s?.note&&h('p',{},s.note),s&&!s.reply&&buttons(s),today&&today.v&&h('p',{class:'p-actions',style:'margin-top:12px'},x.checked?pill('Van photos sent','good'):checkLink()?h('a',{class:'p-button',href:checkLink(),target:'_blank',rel:'noopener'},'Do your van check'):h('a',{class:'p-button',href:'#check'},'Send end of shift van photos')),h('p',{},h('a',{href:'#rota'},'See all my days')))];
 }
 function rota(){
  const x=getDays(),weeks=[...new Set(x.shifts.filter(s=>s.day>=sunday(x.today)).map(s=>sunday(s.day)))].sort();
  return [h('h1',{},'My days'),...weeks.map(w=>{const list=x.shifts.filter(s=>sunday(s.day)===w),open=list.filter(s=>s.day>=x.today&&ASK(s.code)&&!s.reply);
    return card(h('h2',{},week(w)),h('ul',{class:'p-list'},list.map(s=>h('li',{style:'display:block'},h('div',{class:'dayrow'},h('span',{},h('strong',{},long(s.day)),h('small',{},NAMES[s.code]+(s.time?' · '+s.time:'')+(s.reg?' · van '+s.reg:'')+(s.day_note?' · '+s.day_note:'')+(s.note?' · '+s.note:''))),answer(s)),s.day>=x.today&&ASK(s.code)&&h('details',{open:!s.reply&&open.length===1},h('summary',{},s.reply?'Change my answer':'Answer'),buttons(s))))),open.length>1&&h('div',{class:'p-actions',style:'margin-top:14px'},go('Yes to all '+open.length+' days',async()=>{await ask('week.accept',{from:w});await draw();},'p-primary')));}),
   weeks.length?'':card(h('p',{class:'p-note'},'Your days will show here once BESA publishes the rota.')),
   card(h('h2',{},'Days I cannot work'),x.unavailable.length?h('ul',{class:'p-list'},x.unavailable.map(u=>h('li',{},h('span',{},day(u.from)+(u.to!==u.from?' to '+day(u.to):''),u.note&&h('small',{},u.note)),go('Remove',async()=>{await ask('unavailable.cancel',{id:u.id});await draw();},'p-link')))):'',
    formBox([{name:'from',label:'From',type:'date',required:true},{name:'to',label:'To',type:'date',required:true},{name:'note',label:'Note, if you want'}],'Tell BESA',async v=>{const booked=x.shifts.filter(s=>s.day>=v.from&&s.day<=v.to&&ASK(s.code));if(booked.length&&!confirm('You are already on the rota for '+booked.map(s=>long(s.day)).join(', ')+'. BESA must agree before you are free. Send it?'))return 'Not sent.';await ask('unavailable.add',v);await draw();return '';}))];
 }
 async function check(){
  const x=getDays(),mine=x.shifts.find(s=>s.day===x.today)?.v||'',vans=await ask('vans'),picked=new Map(),list=h('ul',{class:'p-list shots'});
  for(const side of [...SIDES,'Damage or anything else']){
   const extra=side.startsWith('Damage'),input=h('input',{type:'file',accept:'image/*',hidden:true,'aria-label':side}),thumb=h('span',{class:'thumb','aria-hidden':'true'},'+'),status=h('small',{},extra?'Only if you need to':'Not added yet'),b=h('button',{type:'button',onclick:()=>input.click()},'Add photo');input.setAttribute('capture','environment');
   input.addEventListener('change',()=>{const f=input.files[0];if(!f)return;picked.set(side,f);thumb.className='thumb ok';thumb.textContent='✓';status.textContent='Added';b.textContent='Replace';});list.append(h('li',{},thumb,h('span',{class:'grow'},h('strong',{},side),status),input,b));}
  const form=formBox([{name:'vehicle_id',label:'Van',type:'select',options:[['','Choose your van'],...vans.map(v=>[v.id,v.reg])],value:mine,required:true},{name:'mileage',label:'Mileage',inputMode:'numeric',required:true},{name:'note',label:'Anything we should know?',type:'textarea',max:500}],'Send photos',async v=>{
   const missing=SIDES.filter(s=>!picked.has(s));if(missing.length)throw Error('Still to add: '+missing.join(', '));if(!/^\d{1,7}$/.test(v.mileage.replace(/[, ]/g,'')))throw Error('Enter the mileage as a number');
   const photos=[],say=form.querySelector('.p-status');for(const [side,f] of picked){say.textContent='Sending photo '+(photos.length+1)+' of '+picked.size+'…';photos.push({side,path:await upload(db,bucket,getHome().driver_id+'/driver',await prepare(f,1400,.75))});}
   await ask('check.add',{vehicle_id:v.vehicle_id,mileage:v.mileage.replace(/[, ]/g,''),note:v.note,photos});location.hash='home';return 'Sent. Thank you.';});
  return [h('p',{},h('a',{href:'#home'},'← Back')),h('h1',{},'End of shift van photos'),h('p',{class:'p-note'},'Stand back so the whole side is in the photo. Good photos protect you if someone else damages the van.'),card(list),card(form)];
 }
 return {next,rota,check,load:()=>ask('home')};
}
