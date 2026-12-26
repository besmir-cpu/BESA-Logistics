// The one menu and frame for every office page.
// Pages add nothing of their own: no second header, no second menu.
import {secureClient} from './secure-drafts.mjs?v=2';
const icon=d=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const MENU=[
 ['Home',icon('M4 11l8-7 8 7v9h-5v-6H9v6H4z'),[['Home','index.html#dashboard']]],
 ['Drivers',icon('M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.6-6 8-6s8 2 8 6'),[['Drivers','records.html#drivers'],['Checklist','records.html#checklist'],['Agreements','records.html#agreements'],['Training','records.html#training'],['Performance','records.html#performance']]],
 ['Rota',icon('M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'),[['Today','records.html#today'],['Rota','records.html#rota'],['Plan ahead','records.html#plan']]],
 ['Fleet',icon('M2 6h12v11H2zM14 10h4l4 4v3h-8M7 19.5a2 2 0 100-4 2 2 0 000 4zM17 19.5a2 2 0 100-4 2 2 0 000 4z'),[['Van status','records.html#vans'],['Vehicles','index.html#vehicles'],['Van checks','records.html#checks'],['Damage','records.html#damage'],['Due dates','index.html#compliance'],['Incidents','records.html#incidents'],['Equipment','records.html#equipment']]],
 ['Pay',icon('M17 7a4 4 0 00-7.5 2v7c0 2-1 3-2.5 4h11M6 13h8'),[['Invoices','records.html#payments'],['Build pay','records.html#buildpay'],['Deductions','records.html#deductions'],['Money','records.html#money']]],
 ['Messages',icon('M4 5h16v11H9l-5 4z'),[['Questions','records.html#questions'],['Announcements','records.html#announcements'],['Driver help','records.html#help']]],
 ['Reports',icon('M5 20V10M12 20V4M19 20v-7'),[['Reports','records.html#reports'],['Activity log','records.html#activity']]],
 ['Settings',icon('M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM9 19.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z'),[['Settings','records.html#settings']]]
];
const START={'index.html':'dashboard','records.html':'drivers'},DETAIL={driver:'drivers',payment:'payments',van:'vans',rotapaste:'rota',paysheet:'buildpay',vancosts:'money',prices:'damage'};
// Which menu item an address belongs to. Detail pages sit under their list.
export function where(path,hash){
 let file=path.split('/').pop()||'index.html';if(!file.endsWith('.html'))file+='.html';
 let part=hash.replace(/^#/,'').split('/')[0]||START[file]||'';part=DETAIL[part]||part;
 const find=t=>{for(const [name,,pages] of MENU)for(const p of pages)if(p[1]===t)return {file,group:name,page:p[1],title:p[0],pages};};
 if(file==='payroll.html')return {...find('records.html#buildpay'),file};
 return find(file+(part?'#'+part:''))||find(file+(START[file]?'#'+START[file]:''))||find('index.html#dashboard');
}
// Where to go after signing in. Only the office's own pages are accepted.
export const safeNext=v=>/^(records|payroll)\.html(#[\w/-]{0,80})?$/.test(v||'')?v:'';
const make=(tag,cls,html='')=>{const n=document.createElement(tag);if(cls)n.className=cls;n.innerHTML=html;return n;};
function mount(){
 const host=document.getElementById('app-shell')||document.body,home=host!==document.body;
 host.classList.add('shell-host');
 const side=make('aside','shell-side'),top=make('header','shell-top'),tabs=make('nav','shell-tabs'),shade=make('div','shell-shade');
 side.id='shell-menu';tabs.setAttribute('aria-label','Pages in this section');shade.hidden=true;
 const brand='<a class="shell-brand" href="index.html#dashboard"><img src="/favicon.svg" alt="" width="34" height="34"><span>BESA Logistics</span></a>';
 side.innerHTML=brand+'<div class="shell-find"><input type="search" placeholder="Find driver or van" aria-label="Find a driver, van or page" autocomplete="off"><div class="shell-found" hidden></div></div><nav aria-label="Main menu"></nav><div class="shell-foot"><span id="account-email"></span><button type="button" id="signout-button">Sign out</button></div>';
 top.innerHTML='<button type="button" class="shell-open" aria-label="Open menu" aria-controls="shell-menu" aria-expanded="false">'+icon('M4 7h16M4 12h16M4 17h16')+'</button><strong></strong>';
 const nav=side.querySelector('nav'),opener=top.querySelector('button');
 const local=(href,now)=>href.startsWith(now.file+'#')?href.slice(now.file.length):href;
 const phone=matchMedia('(max-width:900px)');
 const open=(yes,focus)=>{side.classList.toggle('open',yes);shade.hidden=!yes;opener.setAttribute('aria-expanded',String(yes));side.inert=phone.matches&&!yes;if(focus)(yes?nav.querySelector('a'):opener).focus();};
 const link=(text,href,on,mark='')=>{const a=make('a','',mark);a.href=href;a.append(text);if(on)a.setAttribute('aria-current','page');return a;};
 function paint(){
  const now=where(location.pathname,location.hash);
  nav.replaceChildren(...MENU.map(([name,mark,pages])=>link(name,local(pages[0][1],now),name===now.group,mark)));
  tabs.replaceChildren(...(now.pages.length>1?now.pages.map(([name,href])=>link(name,local(href,now),href===now.page)):[]));tabs.hidden=now.pages.length<2;
  top.querySelector('strong').textContent=now.group;document.title=now.title+' · BESA Logistics';
  const on=tabs.querySelector('[aria-current]');if(on)tabs.scrollLeft=on.offsetLeft-60;
  open(false);
 }
 host.prepend(side,shade,top,tabs);finder(side.querySelector('.shell-find'));
 opener.addEventListener('click',()=>open(true,true));shade.addEventListener('click',()=>open(false,true));
 side.addEventListener('click',e=>{if(e.target.closest('a'))open(false);});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&side.classList.contains('open'))open(false,true);});
 phone.addEventListener('change',()=>open(false));addEventListener('hashchange',paint);paint();
 if(!home)signedIn(side);
}
// Pay is left out of the menu for people whose role cannot open it. The database refuses it as well.
async function roleMenu(client){try{const {data}=await client.rpc('besa_office',{p_action:'me',p_args:{}});if(data?.role&&!['Owner','Payroll'].includes(data.role))document.documentElement.classList.add('no-pay');}catch{/* the pages say so themselves */}}
// Finds a driver, van or page from anywhere. The names load the first time it is used.
const squash=t=>t.toLowerCase().replace(/[^a-z0-9]/g,'');
export function search(text,items){const q=squash(text);if(!q)return [];return items.filter(i=>squash(i.name+' '+(i.more||'')).includes(q)).sort((a,b)=>squash(b.name).startsWith(q)-squash(a.name).startsWith(q)).slice(0,8);}
function finder(box){
 const input=box.querySelector('input'),found=box.querySelector('.shell-found'),pages=MENU.flatMap(([group,,list])=>list.map(([name,href])=>({name,href,kind:group})));let items=pages,loading;
 const load=()=>loading||=(async()=>{const {office,dsp}=await import('../platform/api.mjs'),[people,vans]=await Promise.all([office('drivers'),dsp('fleet')]);items=[...people.map(d=>({name:d.name,more:[d.email,d.phone,d.reference_no].filter(Boolean).join(' '),kind:d.stage||'Not started',href:'records.html#driver/'+d.id})),...vans.map(v=>({name:v.reg,kind:'Van',href:'records.html#van/'+v.id})),...pages];paint();})().catch(()=>{loading=null;});
 function paint(){const list=search(input.value,items);found.hidden=!input.value.trim();found.replaceChildren(...list.map(i=>{const a=document.createElement('a'),k=document.createElement('small');a.href=i.href;a.textContent=i.name;k.textContent=i.kind;a.append(k);return a;}));if(!list.length)found.textContent=items===pages?'Looking…':'Nothing found';}
 const clear=()=>{input.value='';found.hidden=true;};
 input.addEventListener('focus',load);input.addEventListener('input',()=>{load();paint();});
 box.addEventListener('keydown',e=>{const all=[...found.querySelectorAll('a')],at=all.indexOf(document.activeElement);if(e.key==='Escape'&&input.value){e.stopPropagation();clear();input.focus();}else if(e.key==='Enter'&&e.target===input&&all[0])all[0].click();else if(e.key==='ArrowDown'){e.preventDefault();all[Math.min(at+1,all.length-1)]?.focus();}else if(e.key==='ArrowUp'){e.preventDefault();(at>0?all[at-1]:input).focus();}});
 found.addEventListener('click',e=>{if(e.target.closest('a'))setTimeout(clear);});document.addEventListener('click',e=>{if(!box.contains(e.target))found.hidden=true;});
}
// The home page has the sign-in form. Every other page sends a signed-out person there and back.
async function signedIn(side){
 const away=()=>location.replace('index.html?next='+encodeURIComponent(location.pathname.split('/').pop().replace(/(\.html)?$/,'.html')+location.hash));
 try{
  const client=await secureClient(),{data,error}=await client.auth.getSession();if(error)return;if(!data.session)return away();
  try{if(JSON.parse(atob(data.session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).aal==='aal1')return away();}catch{/* the database checks this again */}
  side.querySelector('#account-email').textContent=data.session.user.email||'';
  roleMenu(client);
  side.querySelector('#signout-button').addEventListener('click',async e=>{e.target.disabled=true;const {error:failed}=await client.auth.signOut();if(failed)e.target.disabled=false;else location.replace('index.html');});
 }catch{/* offline: the page shows its own message */}
}
if(typeof document!=='undefined')mount();
