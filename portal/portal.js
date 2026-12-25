import {h,pounds,day,week,weekNo,pill,FILES,ask,formBox,prepare,upload,openFile,sha256,call} from './ui.mjs';
import {setupSteps} from './setup.js';
import {workPages} from './work.js';
import {paymentDocument,printDocument} from './document.mjs';
const URL_='https://xyicnwfwsmbfcputqrbn.supabase.co',KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh5aWNud2Z3c21iZmNwdXRxcmJuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIwNzUzNTMsImV4cCI6MjEwNzY1MTM1M30.OKonsZOakM-_VQJ63mzXuB6UWCV-3h-Y28dz3guyuG4';
// Separate from the office sign-in, so the two never mix in one browser.
const db=window.besaPortalClient=window.supabase.createClient(URL_,KEY,{auth:{storageKey:'besa-driver'}});
const view=document.getElementById('view'),tabs=document.getElementById('tabs'),out=document.getElementById('out');
const portal=(action,args)=>call(db,'besa_portal',action,args),jobs=(action,args)=>call(db,'besa_driver_operations',action,args),BUCKET='besa-driver-private-evidence';
const FORM='BESA Logistics Onboarding Form';
let home,work={announcements:[],courses:[],devices:[],incidents:[],van_check_url:''},more={faqs:[],performance:[]},turn=0;
const STATE={done:['Done','good'],todo:['To do','grey'],review:['Being checked','warn'],rejected:['Fix needed','bad'],expired:['Expired','bad']};
const show=(...n)=>{view.replaceChildren(...n.flat().filter(Boolean));};
const card=(...c)=>h('section',{class:'p-card'},c);
const go=(label,fn,cls='')=>h('button',{type:'button',class:cls,onclick:async e=>{const b=e.currentTarget;b.disabled=true;try{await fn();}catch(x){let p=b.parentElement.querySelector('.p-alert');if(!p){p=h('p',{class:'p-alert',role:'alert'});b.after(p);}p.textContent=x.message;}finally{b.disabled=false;}}},label);
const {steps:allSteps}=setupSteps({db,portal,bucket:BUCKET,home:()=>home,card,form:(action,args)=>call(db,'besa_driver_form',action,args),apply:(action,args)=>call(db,'besa_driver_application',action,args)});
// Current drivers were vetted before, so they only confirm the essentials.
let steps=allSteps;
let days={shifts:[],unavailable:[],today:''};const jobsNow=workPages({db,bucket:BUCKET,call,card,go,home:()=>home,days:()=>days,checkLink:()=>work.van_check_url,draw:()=>draw()});
// Signing comes later, once the office has approved these details.
const short=()=>{steps=home.profile.existing?allSteps.filter(s=>!['background','work','declarations'].includes(s.key)):allSteps;};
const starting=()=>['Invited','In progress'].includes(home.profile.stage),nextStep=()=>steps.findIndex(s=>!s.done());
// Applicants see the onboarding form; drivers who have sent it see the driver portal and can sign out.
const mode=form=>{tabs.hidden=form;out.hidden=form;document.title=form?FORM:'BESA driver portal';document.getElementById('brand').replaceChildren('BESA ',h('span',{},form?'Logistics Onboarding Form':'Drivers'));};
// Reads the private link once, then removes it from the address bar.
let [,invite='',toSign='']=/^#invite=([^&]+)(&sign|&pay)?$/.exec(location.hash)||[];if(invite)history.replaceState(null,'',location.pathname);
function welcome(){
 mode(true);
 if(toSign==='&pay'){mode(false);tabs.hidden=true;out.hidden=true;show(h('h1',{},'Your invoice is ready'),card(go('See my invoice',redeem,'p-primary')),h('p',{class:'p-note'},'This link is only for you. Do not share it.'));return;}
 if(toSign){show(h('h1',{},'Sign your documents'),h('p',{},'Your details are approved. Read each document and tap Sign here. You do not need a password.'),card(go('Start',redeem,'p-primary')),h('p',{class:'p-note'},'This link is only for you. Do not share it.'));return;}
 show(h('h1',{},FORM),h('p',{},'Fill this in to drive with us. It takes about 20 minutes. You do not need a password or an account.'),card(h('h2',{},'Have these ready'),h('ul',{},['Your passport','Your driving licence','Your share code, if you do not have a British or Irish passport','Proof of address, less than 3 months old','Your addresses for the last 7 years','Bank details','Proof of your National Insurance number','Contact details for your next of kin'].map(t=>h('li',{},t))),h('p',{class:'p-note'},'Each step is saved, so you can stop and come back on this phone.'),go('Start',redeem,'p-primary')),h('p',{class:'p-note'},'This link is only for you. Do not share it. If you do not start with BESA, we keep your details for 3 years.'));
}
async function redeem(){
 const r=await fetch(URL_+'/functions/v1/besa-driver-invite',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',apikey:KEY},body:JSON.stringify({token:invite})}).catch(()=>{throw Error('No connection. Check your signal and try again.');});
 const x=await r.json().catch(()=>({}));if(!r.ok)throw Error(x.error||'Could not open your link. Try again.');
 await db.auth.signOut({scope:'local'});const {error}=await db.auth.verifyOtp({email:x.email,token:x.code,type:'email'});if(error)throw Error('Could not open your link. Press Start again.');
 invite='';home=await portal('home');short();location.hash=toSign==='&pay'?'pay':starting()?'setup/'+(nextStep()+1||steps.length+1):'home';await draw();
}
async function pageSetup(n){
 n=Math.min(Math.max(Number(n)||1,1),steps.length+1);const total=steps.length+1,bar=h('div',{class:'steps',role:'progressbar','aria-valuemin':1,'aria-valuemax':total,'aria-valuenow':n,'aria-label':'Registration progress'},Array.from({length:total},(_,i)=>h('i',{class:i<n-1?'done':i===n-1?'now':''})));
 const head=t=>[bar,h('p',{class:'p-note stepno'},'Step '+n+' of '+total),h('h1',{},t)],back=h('p',{class:'p-actions'},n>1&&h('a',{href:'#setup/'+(n-1)},'← Back'),h('a',{href:'#home'},'All steps'));
 if(n<=steps.length){const s=steps[n-1],next=async()=>{location.hash='setup/'+(n+1);};return [...head(s.title),...(await s.page({label:'Save and continue',next})),s.done()?h('p',{},h('a',{href:'#setup/'+(n+1)},'Skip, this step is done →')):'',back];}
 const left=steps.some(s=>!s.done());
 return [...head('Check and send'),card(h('ul',{class:'p-list'},steps.map((s,i)=>h('li',{},h('a',{href:'#setup/'+(i+1)},s.title),pill(s.done()?'Done':'To do',s.done()?'good':'warn'))))),left?h('p',{class:'p-note'},'Finish the steps marked To do, then send it.'):card(formBox([{name:'confirmed',label:'Everything I have given is true and these are my own documents',type:'checkbox',required:true}],'Send to BESA',async()=>{await portal('submit');location.hash='home';return '';})),back];
}
const single=key=>async()=>{const s=steps.find(x=>x.key===key);const back=home.profile.stage==='Active'?'me':'home';return [h('p',{},h('a',{href:'#'+back},back==='me'?'← My details':'← Back')),h('h1',{},s.title),...(await s.page({label:'Save',next:async()=>{location.hash=back;}}))];};
function pageMe(){return [home.profile.stage==='Active'?'':h('p',{},h('a',{href:'#home'},'← Back')),h('h1',{},'My details'),card(h('ul',{class:'p-list'},steps.map(s=>h('li',{},h('a',{href:'#'+s.key},s.title),pill(s.done()?'Done':'To do',s.done()?'good':'warn')))))];}
function signIn(){
 mode(false);tabs.hidden=true;out.hidden=true;let email='';
 const first=()=>show(h('h1',{},'Sign in'),h('p',{class:'p-note'},'For drivers already working with BESA. We’ll email you a code. There’s no password.'),h('p',{class:'p-note'},'New applicant? You do not need to sign in. Open the link BESA sent you.'),card(formBox([{name:'email',label:'Email address',type:'email',required:true,autocomplete:'email'}],'Email me a code',async v=>{email=v.email.toLowerCase();const {error}=await db.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:location.origin+location.pathname}});if(error&&error.status===429)throw Error('Too many tries. Wait a few minutes.');second();return '';}),h('button',{type:'button',class:'p-link',onclick:()=>{const box=view.querySelector('input[name=email]');if(!box.reportValidity())return;email=box.value.trim().toLowerCase();second(true);}},'I already have a code')));
 const second=(have)=>show(h('h1',{},have?'Enter your code':'Check your email'),h('p',{class:'p-note'},have?'For '+email+'.':'If '+email+' is registered with BESA, a code is on its way. Check your junk folder too.'),card(formBox([{name:'code',label:have?'Code':'Code from the email',required:true,inputMode:'numeric',autocomplete:'one-time-code',max:10}],'Sign in',async v=>{const {error}=await db.auth.verifyOtp({email,token:v.code.replace(/\s/g,''),type:'email'});if(error)throw Error('That code did not work. Check it, or ask for a new one.');await draw();return '';}),h('button',{type:'button',class:'p-link',onclick:first},'Use a different email')));
 first();
}
const TODO={details:'you','right-to-work':'right-to-work',licence:'licence',bank:'bank',tax:'tax',agreements:'documents',application:'me'};
function pageHome(){
 if(starting()){const n=nextStep();return [h('h1',{},'Hello '+home.person.first_name),home.profile.existing?jobsNow.next():'',h('p',{class:'p-note'},n<0?'Everything is filled in. Check it and send it to BESA.':steps.filter(s=>!s.done()).length+' of '+steps.length+' steps left. BESA then checks your details, and you sign your documents.'),card(h('ul',{class:'p-list'},steps.map((s,i)=>h('li',{},h('a',{href:'#setup/'+(i+1)},s.title),pill(s.done()?'Done':'To do',s.done()?'good':'warn')))),h('div',{class:'p-actions',style:'margin-top:16px'},h('button',{type:'button',class:'p-primary',onclick:()=>{location.hash='setup/'+(n<0?steps.length+1:n+1);}},n<0?'Check and send':n===0?'Start':'Continue'))),...work.announcements.filter(a=>a.must_confirm&&!a.confirmed_at).map(notice),trainingCard()];}
 const stage=home.profile.stage,part=n=>h('p',{class:'p-note stepno'},'Part '+n+' of 2'),notices=work.announcements.filter(a=>a.must_confirm&&!a.confirmed_at).map(notice);
 if(stage==='Awaiting approval'){const fixes=home.progress.filter(q=>['todo','rejected','expired'].includes(q.state)&&q.key!=='agreements');return [part(1),h('h1',{},fixes.length?'Something needs fixing':'Thank you, '+home.person.first_name),fixes.length?card(h('ul',{class:'p-list'},fixes.map(q=>h('li',{},h('span',{},h('a',{href:'#'+TODO[q.key]},q.label),q.reason&&h('small',{},q.reason)),pill(...STATE[q.state]))))):card(h('p',{},'All sent. BESA is checking your details.'),h('p',{class:'p-note'},'Once they are approved, BESA will message you to sign your documents. That takes a few minutes.')),...notices,trainingCard()];}
 if(stage==='Signing'){const docs=home.agreements,next=docs.find(a=>!a.signed_at),left=docs.filter(a=>!a.signed_at).length;return [part(2),h('h1',{},next?'You’re approved. Now sign':'All signed'),h('p',{class:'p-note'},next?'Read each document, then tap Sign here. Your name and signature are added for you.':'Thank you, '+home.person.first_name+'. BESA will confirm when you are ready to start.'),card(h('ul',{class:'p-list'},docs.map(a=>h('li',{},h('a',{href:'#agreement/'+a.id},a.title),pill(a.signed_at?'Signed':'To sign',a.signed_at?'good':'warn')))),next&&h('div',{class:'p-actions',style:'margin-top:16px'},h('button',{type:'button',class:'p-primary',onclick:()=>{location.hash='agreement/'+next.id;}},left===docs.length?'Read and sign':'Carry on, '+left+' left'))),...notices,trainingCard()];}
 const p=home.progress,left=p.filter(s=>['todo','rejected','expired'].includes(s.state)&&!(s.key==='agreements'&&!s.missing)),latest=home.invoices[0];
 return [h('h1',{},'Hello '+home.person.first_name),stage==='Active'?'':h('p',{class:'p-note'},left.length?left.length+(left.length===1?' thing':' things')+' to finish before you can start.':'Everything is filled in. Send it to BESA to check.'),
  ...work.announcements.filter(a=>a.must_confirm&&!a.confirmed_at).map(notice),
  jobsNow.next(),
  latest?card(h('p',{class:'p-note'},'Latest invoice · week '+weekNo(latest.week_start)),h('p',{class:'big'},pounds(latest.payable)),h('p',{},pill(latest.status==='Published'?'On its way':latest.status,latest.status==='Paid'?'good':'warn')),h('a',{href:'#payment/'+latest.id},'See how this was worked out')):'',
  card(h('h2',{},stage==='Active'?'Your record':'Get set up'),h('ul',{class:'p-list'},p.map(s=>h('li',{},h('span',{},h('a',{href:'#'+TODO[s.key]},s.label),s.reason&&s.state==='rejected'?h('small',{},s.reason):s.expires_on&&h('small',{},'Until '+day(s.expires_on))),pill(...STATE[s.state])))),
   ''),
  card(h('h2',{},'At work'),h('ul',{class:'p-list'},work.van_check_url?h('li',{},h('a',{href:work.van_check_url,target:'_blank',rel:'noopener'},'Do a van check')):h('li',{},h('a',{href:'#check'},'End of shift van photos')),h('li',{},h('a',{href:'#incident'},'Report an incident'),work.incidents.length?h('small',{},work.incidents.length+' sent'):''),h('li',{},h('a',{href:'#training'},'Safety training'),work.courses.length?pill(work.courses.some(c=>!c.passed_at)?work.courses.filter(c=>!c.passed_at).length+' to do':'Done',work.courses.some(c=>!c.passed_at)?'warn':'good'):''),h('li',{},h('a',{href:'#news'},'Messages from BESA')),more.performance.length>0&&h('li',{},h('a',{href:'#scores'},'My performance')),h('li',{},h('a',{href:'#help'},'Help'))),work.devices.length?h('p',{class:'p-note'},'You have: '+work.devices.map(d=>d.tag).join(', ')):''),
  stage!=='Active'?trainingCard():''];
}
const trainingCard=()=>home.profile.training_at?card(h('h2',{},'Your training'),h('p',{},new Intl.DateTimeFormat('en-GB',{dateStyle:'full',timeStyle:'short',timeZone:'Europe/London'}).format(new Date(home.profile.training_at))),h('p',{},[home.profile.training_location,home.profile.training_address].filter(Boolean).join(', '))):'';
const notice=a=>card(h('h2',{},a.title),h('p',{style:'white-space:pre-line'},a.body),h('p',{class:'p-note'},day(a.published_at)),a.must_confirm?a.confirmed_at?pill('Read','good'):go('I have read this',async()=>{await jobs('announcement.confirm',{id:a.id});await draw();},'p-primary'):'');
function pageNews(){return [h('h1',{},'Messages from BESA'),...work.announcements.map(notice),work.announcements.length?'':card(h('p',{class:'p-note'},'No messages.'))];}
function pageHelp(){return [h('h1',{},'Help'),card(more.faqs.map(f=>h('details',{class:'faq'},h('summary',{},f.question),h('p',{style:'white-space:pre-line'},f.answer))))];}
function pageScores(){return [h('h1',{},'My performance'),...more.performance.map(p=>card(h('h2',{},week(p.week_start)),h('ul',{class:'p-list'},Object.entries(p.scores).map(([k,v])=>h('li',{},h('span',{},k),h('strong',{},v))))))];}
function pageIncident(){
 return [h('h1',{},'Report an incident'),h('p',{class:'p-alert'},'If anyone is in danger, ring 999 first. Then ring the office.'),card(formBox([{name:'type',label:'What kind?',type:'select',options:['Collision','Van damage','Injury','Theft','Dog attack','Near miss','Customer complaint','Property damage','Other']},{name:'occurred_at',label:'When did it happen?',type:'datetime-local',required:true},{name:'registration',label:'Van registration',max:12},{name:'location',label:'Where?',required:true},{name:'description',label:'What happened?',type:'textarea',required:true,max:2000},{name:'third_party',label:'Anyone else involved? Name, phone, registration',max:500},{name:'photo1',label:'Photo 1',type:'file',accept:'image/*'},{name:'photo2',label:'Photo 2',type:'file',accept:'image/*'},{name:'photo3',label:'Photo 3',type:'file',accept:'image/*'},{name:'injured',label:'Someone was hurt',type:'checkbox'}],'Send report',async v=>{
  const photos=[];for(const k of ['photo1','photo2','photo3']){if(v[k]){const f=await prepare(v[k]),path=await upload(db,BUCKET,home.driver_id+'/driver',f);await portal('file.add',{kind:'incident',name:f.name.slice(-140),path});photos.push((await jobs('photo',{path})).id);}delete v[k];}
  const r=await jobs('incident.add',{...v,photos});return 'Sent. Your reference is INC'+r.number;})),work.incidents.length?card(h('h2',{},'Sent before'),h('ul',{class:'p-list'},work.incidents.map(i=>h('li',{},h('span',{},'INC'+i.number+' · '+i.type,h('small',{},day(i.occurred_at))),pill(i.status))))):''];
}
function pageTraining(){return [h('h1',{},'Safety training'),card(work.courses.length?h('ul',{class:'p-list'},work.courses.map(c=>h('li',{},h('span',{},h('a',{href:'#course/'+c.id},c.title),h('small',{},c.passed_at?'Passed '+day(c.passed_at)+(c.expires_on?' · again by '+day(c.expires_on):''):'Read it, then answer the questions')),pill(c.passed_at?'Passed':'To do',c.passed_at?'good':'warn')))):h('p',{class:'p-note'},'Nothing to do.'))];}
async function pageCourse(id){
 const c=await jobs('course',{id}),result=h('p',{role:'status','aria-live':'polite'});
 const form=h('form',{onsubmit:async e=>{e.preventDefault();const b=form.querySelector('button');b.disabled=true;try{const r=await jobs('course.submit',{id,answers:c.questions.map((_,n)=>{const x=form.querySelector('input[name=q'+n+']:checked');return x?Number(x.value):null;})});result.className=r.passed?'p-status':'p-status error';result.textContent=(r.passed?'You passed with ':'Not this time. You got ')+r.score+'%.'+(r.passed?'':' You need '+r.pass_mark+'%. Read it again and try once more.');}catch(x){result.className='p-status error';result.textContent=x.message;}finally{b.disabled=false;}}},
  c.questions.map((q,n)=>h('fieldset',{class:'quiz'},h('legend',{},(n+1)+'. '+q.q),q.options.map((o,k)=>h('label',{class:'p-check'},h('input',{type:'radio',name:'q'+n,value:k}),h('span',{},o))))),result,h('button',{class:'p-primary',type:'submit'},'Send answers'));
 return [h('p',{},h('a',{href:'#training'},'← Safety training')),h('h1',{},c.title),card(h('p',{style:'white-space:pre-line'},c.body)),card(h('h2',{},'Questions'),form)];
}
function pagePay(){
 return [h('h1',{},'My invoices'),card(home.invoices.length?h('ul',{class:'p-list'},home.invoices.map(i=>h('li',{},h('span',{},h('a',{href:'#payment/'+i.id},week(i.week_start)),h('small',{},i.number)),h('span',{style:'text-align:right'},h('strong',{},pounds(i.payable)),h('br'),pill(i.status==='Published'?'On its way':i.status,i.status==='Paid'?'good':i.status==='Void'?'bad':'warn'))))):h('p',{class:'p-note'},'Your invoices will show here each week.')),
  home.deductions.length?card(h('h2',{},'Deductions'),h('ul',{class:'p-list'},home.deductions.map(d=>h('li',{style:'display:block'},h('p',{},h('strong',{},d.type+' · '+pounds(d.amount)),h('small',{},day(d.occurred_on)+' · DE'+d.number+(d.reference?' · '+d.reference:''))),h('p',{},d.comment),h('p',{},d.taken>=d.amount?'Fully paid.':d.status==='Closed'?'Closed. '+pounds(d.taken)+' was taken.':pounds(d.taken)+' taken so far, '+pounds(d.amount-d.taken)+' left.'),d.queries.map(q=>h('p',{class:'p-note'},'You asked: '+q.message,q.reply?h('br'):'',q.reply?'BESA replied: '+q.reply:'')),h('div',{class:'p-actions'},d.evidence_id&&go('See photo',()=>openMine(d.evidence_id)),h('button',{type:'button',onclick:()=>query('deduction.query',d.id)},'Ask about this')))))):''];
}
const openMine=async id=>openFile(db,BUCKET,(await portal('file.open',{id})).path);
const query=(action,id)=>ask('Ask BESA',[{name:'message',label:'Your question',type:'textarea',required:true}],'Send',async v=>{await portal(action,{id,message:v.message});await draw();});
async function pagePayment(id){
 const i=await portal('invoice',{id});
 return [h('p',{class:'doc-noprint'},h('a',{href:'#pay'},'← All invoices')),paymentDocument(i,{evidence:e=>openMine(e).catch(x=>alert(x.message))}),i.queries.length?card(h('h2',{},'Your questions'),i.queries.map(q=>h('p',{},q.message,h('br'),h('span',{class:'p-note'},q.reply?'BESA: '+q.reply:'Waiting for a reply')))):'',h('div',{class:'p-actions',style:'margin-top:14px'},h('button',{type:'button',class:'p-primary',onclick:()=>query('invoice.query',id)},'Ask about this'),h('button',{type:'button',onclick:printDocument},'Save or print'))];
}
function pageDocuments(){return [h('h1',{},'Documents'),card(h('h2',{},'Agreements'),home.agreements.length?h('ul',{class:'p-list'},home.agreements.map(a=>h('li',{},h('span',{},h('a',{href:'#agreement/'+a.id},a.title),h('small',{},a.signed_at?'Signed '+day(a.signed_at)+(a.expires_on?' · renew by '+day(a.expires_on):''):'Read and sign')),pill(a.signed_at?'Signed':'To sign',a.signed_at?'good':'warn')))):h('p',{class:'p-note'},'Nothing to sign yet.')),card(h('h2',{},'Your uploads'),h('ul',{class:'p-list'},home.files.filter(f=>f.id).map(f=>h('li',{},h('span',{},FILES[f.kind],h('small',{},day(f.uploaded_at))),go('Open',()=>openMine(f.id),'p-link')))),home.files.length?'':h('p',{class:'p-note'},'Nothing uploaded yet.'))];}
const fullName=()=>[home.person.first_name,home.person.last_name].filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
async function agreementFile(id){
 const r=await portal('agreement.open',{id}),{data,error}=await db.storage.from('besa-agreements').download(r.path);if(error)throw Error('The document could not be loaded. Try again.');
 // The signature covers this exact file, so check it is the published one.
 if(await sha256(data)!==r.sha256)throw Error('This document does not match the published version. Do not sign it. Tell the office.');
 return {data,bytes:new Uint8Array(await data.arrayBuffer()),sha:r.sha256};
}
function pageAgreement(id){
 const a=home.agreements.find(x=>x.id===id);if(!a)return [h('h1',{},'Not found'),h('a',{href:'#documents'},'Back')];
 const list=home.profile.stage==='Signing'?'home':'documents',top=[h('p',{},h('a',{href:'#'+list},home.profile.stage==='Signing'?'← All documents':'← Documents')),h('h1',{},a.title)];
 if(a.signed_at)return [...top,h('p',{},pill('Signed '+day(a.signed_at),'good')),card(go('Open signed copy',async()=>(await import('/signing/signing.mjs')).openSigned(async()=>{const f=await agreementFile(id);return {bytes:f.bytes,details:{title:a.title,version:a.version,name:fullName(),at:a.signed_at,reference:home.profile.reference_no,fingerprint:f.sha}};}),'p-primary'))];
 const waiting=home.agreements.filter(q=>!q.signed_at),box=h('div',{class:'pdf'},h('p',{class:'p-note'},'Loading the document…')),link=h('p'),name=fullName();let seen='';
 const bar=h('div',{class:'signbar',hidden:true},h('div',{},h('span',{class:'signature'},name),h('small',{},name+' · '+day(new Date().toISOString()))),go('Sign here',async()=>{
  if(!seen)throw Error('Wait for the document to load first.');await portal('agreement.sign',{id,name,agreed:true,sha256:seen});const next=waiting.find(q=>q.id!==id);location.hash=next?'agreement/'+next.id:list;},'p-primary'),h('p',{},'Tapping Sign here means you have read this document and agree to it.'));
 (async()=>{try{
  const f=await agreementFile(id),url=URL.createObjectURL(new Blob([f.bytes],{type:'application/pdf'})),ready=()=>{seen=f.sha;bar.hidden=false;};link.append(h('a',{href:url,target:'_blank',rel:'noopener',onclick:ready},'Open as PDF'));
  try{const s=await import('/signing/signing.mjs');s.signatureFont();await s.showPdf(f.bytes,box);ready();}catch{box.replaceChildren(h('p',{},'This phone cannot show the document here. Tap Open as PDF to read it, then come back to sign.'));}
 }catch(e){box.replaceChildren(h('p',{class:'p-alert'},e.message),go('Try again',draw));}})();
 return [...top,h('p',{class:'p-note'},waiting.length===1?'This is the last one to sign.':waiting.length+' documents left to sign.'),link,box,bar];
}
const pages={home:pageHome,rota:jobsNow.rota,check:jobsNow.check,pay:pagePay,documents:pageDocuments,me:pageMe,you:single('you'),background:single('background'),work:single('work'),declarations:single('declarations'),kin:single('kin'),'right-to-work':single('right-to-work'),licence:single('licence'),bank:single('bank'),tax:single('tax'),incident:pageIncident,training:pageTraining,news:pageNews,help:pageHelp,scores:pageScores};
async function draw(){
 const mine=++turn,{data}=await db.auth.getSession();if(invite&&toSign==='&pay'&&data.session){invite='';location.hash='pay';return;}if(invite){welcome();return;}if(!data.session){signIn();return;}
 try{
  home=await portal('home');short();if(home.profile.stage!=='Offboarded')[work,more,days]=await Promise.all([jobs('home'),call(db,'besa_driver_extras','home'),jobsNow.load()]);if(mine!==turn)return;mode(!['Active','Offboarded'].includes(home.profile.stage)&&!home.profile.existing);const [page,id]=(location.hash.slice(1)||'home').split('/');
  for(const a of tabs.children){if(a.hash.slice(1)===({payment:'pay',agreement:'documents'}[page]||page))a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  const nodes=page==='setup'?await pageSetup(id):page==='payment'&&id?await pagePayment(id):page==='course'&&id?await pageCourse(id):page==='agreement'&&id?pageAgreement(id):await (pages[page]||pageHome)();if(mine===turn)show(nodes);
 }catch(e){if(mine!==turn)return;out.hidden=false;show(h('h1',{},'Something went wrong'),h('p',{},e.message),go('Try again',draw));}
}
out.addEventListener('click',async()=>{if(!confirm('Sign out? To come back you will need a new link or a code from BESA.'))return;await db.auth.signOut();home=null;location.hash='';signIn();});
window.addEventListener('hashchange',()=>{const m=/^#invite=([^&]+)(&sign|&pay)?$/.exec(location.hash);if(m){invite=m[1];toSign=m[2]||'';history.replaceState(null,'',location.pathname);}scrollTo(0,0);draw();});draw();
