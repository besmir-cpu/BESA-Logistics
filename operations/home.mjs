// Home: what needs doing, from drivers, pay and fleet together.
import {h,pounds,addDays,sunday,ukToday,weekNo} from '../platform/ui.mjs';
import {office,extras,operations,dsp} from '../platform/api.mjs';
const list=document.getElementById('home-needs'),stop=document.getElementById('home-stop'),people=document.getElementById('home-people');let turn=0;
// Opens the driver list showing only these people.
const show=(title,drivers)=>e=>{e.preventDefault();try{sessionStorage.setItem('besa-picked',JSON.stringify({title,ids:drivers.map(d=>d.id)}));}catch{/* private browsing: shows everyone */}location.href='records.html#drivers';};
const clear=()=>{for(const n of list.querySelectorAll('.home-person'))n.remove();stop.replaceChildren();people.replaceChildren();};
export function tidy(){const none=[...list.children].every(l=>l.hidden);document.getElementById('home-clear').hidden=!none;}
async function draw(){
 const mine=++turn,state=(d,key)=>d.progress?.find(p=>p.key===key)?.state,today=ukToday(),w=addDays(sunday(today),-7);
 try{
  const pay=['Owner','Payroll'].includes((await office('me')).role);document.documentElement.classList.toggle('no-pay',!pay);
  const next=addDays(today,1),[now,then,clash,fleet,harm,all,dash,sum,inv,inc,courses]=await Promise.all([dsp('today',{day:today}),dsp('today',{day:next}),dsp('clashes'),dsp('fleet'),dsp('damage'),office('drivers'),office('dashboard'),extras('summary'),pay?office('invoices',{week_start:w}):[],operations('incidents'),operations('courses')]);
  if(mine!==turn)return;
  const real=all.filter(d=>!d.test),active=real.filter(d=>d.stage==='Active'),starting=real.filter(d=>['Invited','In progress','Awaiting approval','Signing'].includes(d.stage)),live=inv.filter(i=>i.status!=='Void'&&!i.test),by=s=>live.filter(i=>i.status===s).length;
  const blocked=active.filter(d=>['right-to-work','licence'].some(k=>['expired','rejected','todo'].includes(state(d,k)))),soon=dash.expiring.filter(e=>e.expires_on>=today),ending=real.filter(d=>soon.some(e=>e.driver_id===d.id));
  const missing=courses.filter(c=>c.published_at&&!c.archived_at).map(c=>['Active drivers who have not passed: '+c.title,active.filter(d=>!c.passed.some(p=>p.driver_id===d.id&&(!p.expires_on||p.expires_on>=today))).length,'records.html#training']);
  const pick=(label,drivers,tone)=>[label,drivers.length,'records.html#drivers',tone,show(label,drivers)];
  const isIn=s=>!['No show','Cancelled'].includes(s.outcome),van=s=>isIn(s)&&['C1','C2','EW','RA','SWEEPER','BRISTOL'].includes(s.code)&&!s.v,at='records.html#today',short=[now,then].map(x=>{const t=x.target;if(!t)return 0;const n=f=>x.shifts.filter(isIn).filter(f).length;return Math.max(0,t.c1-n(s=>['C1','RA','EW'].includes(s.code)))+Math.max(0,t.c2-n(s=>s.code==='C2'));});
  const rows=[
   ['Drivers short today',short[0],at,'bad'],['Drivers short tomorrow',short[1],at,'bad'],
   ['Drivers with no van today',now.shifts.filter(van).length,at,'bad'],['Drivers with no van tomorrow',then.shifts.filter(van).length,at],
   ['Drivers who said no for today or tomorrow',[now,then].flatMap(x=>x.shifts).filter(s=>s.reply==='Declined').length,at],
   ['No shows today',now.shifts.filter(s=>s.outcome==='No show').length,at,'bad'],
   ['Days off that clash with the rota',clash.length,'records.html#rota'+(clash[0]?'/'+sunday(clash[0].day):'')],
   ['Vans back from repair later than expected',fleet.filter(v=>v.job?.due_on&&v.job.due_on<today).length,'records.html#vans'],
   ['Damage reports to decide',harm.filter(d=>d.status==='To review').length,'records.html#damage'],
   pick('Drivers whose details need your approval',starting.filter(d=>d.stage==='Awaiting approval')),
   pick('Drivers who have signed and are ready to confirm',starting.filter(d=>d.stage==='Signing'&&state(d,'agreements')==='done')),
   pick('Bank changes to check',real.filter(d=>state(d,'bank')==='review')),
   ['Active drivers with no approved bank details',sum.no_bank,'records.html#drivers','bad'],
   pick('Driver checks ending in the next 60 days',ending),
   ['Questions from drivers',dash.queries,'records.html#questions'],
   ['Deductions to approve',dash.deductions_waiting,'records.html#deductions'],
   ['Open incidents',inc.filter(i=>i.status!=='Closed').length,'records.html#incidents'],
   ['Invoices to approve, week '+weekNo(w),by('Draft'),'records.html#payments'],
   ['Approved invoices to publish, week '+weekNo(w),by('Approved'),'records.html#payments'],
   ['VAT numbers to check',sum.vat_waiting,'records.html#drivers'],...missing];
  clear();
  list.prepend(...rows.filter(r=>r[1]).map(([label,n,href,tone,go])=>h('li',{class:'home-person '+(tone||'')},h('a',{href,onclick:go},h('span',{},label),h('strong',{},n)))));
  const unsafe=now.shifts.filter(s=>isIn(s)&&s.van_block);
  if(unsafe.length)stop.append(h('div',{class:'p-alert'},h('strong',{},'Stop these vans: '),unsafe.map((s,n)=>[n?'. ':'',s.name+' is in '+s.reg+' ('+s.van_block+')']),'. ',h('a',{href:at},'Change the van')));
  if(blocked.length)stop.append(h('div',{class:'p-alert'},h('strong',{},blocked.length+(blocked.length===1?' active driver should':' active drivers should')+' not work until this is fixed: '),blocked.map((d,n)=>[n?', ':'',h('a',{href:'records.html#driver/'+d.id},d.name)]),'. Right to work or licence is missing, rejected or expired.'));
  const card=(title,items,...foot)=>h('section',{class:'p-card home-list'},h('h2',{},title),h('ul',{class:'p-list'},items.map(([t,n])=>h('li',{},h('span',{},t),h('strong',{},n)))),h('div',{class:'p-actions'},foot));
  people.replaceChildren(card('Drivers',[['Active',active.length],['Onboarding',starting.length],['Not started',real.filter(d=>!d.stage).length]],h('a',{href:'records.html#drivers'},'See drivers')),
   ...(pay?[card('Pay, week '+weekNo(w),[['Total',pounds(live.reduce((n,i)=>n+i.payable,0))],['Published',by('Published')],['Paid',by('Paid')]],h('a',{href:'records.html#payments'},'See invoices'))]:[]));
 }catch{if(mine===turn){clear();people.replaceChildren(h('p',{class:'p-alert'},'Driver and pay figures could not be loaded. Press Refresh to try again.'));}}
 tidy();
}
addEventListener('besa:office-ready',draw);
// On a slow connection the office can be ready before this file has arrived.
if(window.besaOfficeReady)draw();
addEventListener('besa:signed-out',()=>{turn++;clear();});
