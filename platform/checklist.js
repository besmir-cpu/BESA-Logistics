// Onboarding steps the office ticks off itself. Stored with version checks, so two people cannot overwrite each other.
import {h,day,pill,ukToday} from './ui.mjs';
import {office,client} from './api.mjs';
export const STEPS=[['amazon','Amazon account'],['dbs','Accurate check'],['amiigo','Amiigo training'],['ctdone','Classroom day'],['hs','Health and safety'],['ra1','Ridealong 1'],['ra2','Ridealong 2']];
const blank={checklist:{},details:{},version:0};
async function journeys(id){
 let q=(await client()).from('besa_driver_journey').select('driver_id,checklist,details,version');if(id)q=q.eq('driver_id',id);
 const {data,error}=await q;if(error)throw Error('The checklist could not be loaded.');return new Map(data.map(j=>[j.driver_id,j]));
}
// Flips one step and keeps everything else that is stored for the driver.
export function flip(row,key,today){
 const checklist={...row.checklist,[key]:row.checklist?.[key]!==true},dates={...row.details?.dates};if(checklist[key])dates[key]=today;else delete dates[key];
 return {checklist,details:{...row.details,dates}};
}
async function save(id,row,key){
 const next=flip(row,key,ukToday()),{data,error}=await (await client()).rpc('besa_save_driver_journey',{p_driver_id:id,p_checklist:next.checklist,p_details:next.details,p_expected_version:row.version});
 const r=Array.isArray(data)?data[0]:data;if(error)throw Error('That step could not be saved.');if(!r?.saved)throw Error('Someone else just changed this driver. The page now shows the latest; try again.');
}
export function checklistScreens({draw,tell,act,table,head,card}){
 let everyone=false;
 const tick=(id,name,row,[key,label],words)=>{const on=row.checklist?.[key]===true,when=row.details?.dates?.[key];
  const b=act(on?(when?day(when).replace(/ \d{4}$/,''):'Done'):words?'Not done':'—',async()=>{try{await save(id,row,key);}catch(e){await draw();tell(e.message);return false;}},'p-tick');
  b.setAttribute('aria-pressed',String(on));b.setAttribute('aria-label',name+', '+label+': '+(on?'done':'not done'));return b;};
 async function checklist(){
  const [all,saved]=await Promise.all([office('drivers'),journeys()]),list=all.filter(d=>d.stage!=='Offboarded'&&(everyone||d.stage!=='Active'));
  return [head('Onboarding checklist','The steps you do outside this system. Tap a box when it is done.',h('button',{type:'button','aria-pressed':String(everyone),onclick:()=>{everyone=!everyone;draw();}},everyone?'Hide active drivers':'Show active drivers too')),
   card('',table(['Driver',...STEPS.map(s=>s[1])],list.map(d=>{const row=saved.get(d.id)||blank;return h('tr',{},h('td',{},h('a',{href:'#driver/'+d.id},h('strong',{},d.name||'Unnamed')),d.test?pill('TEST','warn'):'',h('small',{},d.stage||'Not started')),STEPS.map(s=>h('td',{},tick(d.id,d.name,row,s))));}),'Nobody is being onboarded right now.'))];
 }
 async function steps(id,name){
  const row=(await journeys(id)).get(id)||blank;
  return card('Onboarding checklist',h('ul',{class:'p-list'},STEPS.map(s=>h('li',{},h('span',{},s[1]),tick(id,name,row,s,true)))));
 }
 return {checklist,steps};
}
