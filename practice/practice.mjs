import {PGlite} from './db/index.js';
import {createServer,adapt,session,ADMIN,EMAIL} from './server.mjs';
import {seed} from './seed.mjs';
const $=id=>document.getElementById(id),frame=$('frame'),say=t=>{$('step').textContent=t;};let people=[],server;
// A drawn van stands in for every photo.
const drawn=new Map();
async function photo(n){if(drawn.has(n))return drawn.get(n);const c=document.createElement('canvas');c.width=900;c.height=600;const g=c.getContext('2d'),box=(col,x,y,w,h,r=0)=>{g.fillStyle=col;g.beginPath();g.roundRect(x,y,w,h,r);g.fill();};box('#a9b8c6',0,0,900,600);box('#5c5f63',0,430,900,170);box('#eceef0',90,140,720,300,30);box('#3c4b5f',600,180,180,110,8);for(const x of [220,680]){g.fillStyle='#1e1e22';g.beginPath();g.arc(x,445,55,0,7);g.fill();g.fillStyle='#96969b';g.beginPath();g.arc(x,445,25,0,7);g.fill();}if(n<6){g.strokeStyle='#4a4a50';g.lineWidth=7;g.beginPath();g.moveTo(180+n*50,250+n*15);g.lineTo(320+n*50,290+n*15);g.stroke();}g.fillStyle='#222';g.font='20px sans-serif';g.fillText('Practice picture',20,34);const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.8));drawn.set(n,b);return b;}
const local=new Map(),tab=new Map(),OFFICE='sb-xyicnwfwsmbfcputqrbn-auth-token';
window.besaPractice={local,tab,handle:r=>server.handle(r),moved:l=>{if(/\/portal\//.test(l.pathname))return;$('office').setAttribute('aria-pressed','true');}};
function office(){local.set(OFFICE,JSON.stringify(session(ADMIN,EMAIL,'aal2')));document.body.classList.remove('phone');$('office').setAttribute('aria-pressed','true');$('driver').setAttribute('aria-pressed','false');frame.src='office/index.html';}
function phone(){const d=people.find(p=>p.id===$('who').value)||people[0];local.set('besa-driver',JSON.stringify(session(d.user,d.email,'aal1')));document.body.classList.add('phone');$('office').setAttribute('aria-pressed','false');$('driver').setAttribute('aria-pressed','true');frame.src='portal/index.html?'+d.id;}
async function start(){
 $('wait').hidden=false;frame.hidden=true;$('again').disabled=true;
 try{
  say('Opening the practice database');const day=v=>v,db=await PGlite.create({parsers:{1082:day,20:Number}});
  say('Building the platform');await db.exec(adapt(await (await fetch('platform.sql')).text()));server=createServer(db);await db.query('update besa_admins set email=$1',[EMAIL]).catch(()=>{});
  say('Adding 84 made-up drivers and 46 vans');people=(await seed({db:server,call:server.call,photo,say})).drivers.filter(p=>p.active).sort((a,b)=>a.name.localeCompare(b.name));
  $('who').replaceChildren(...people.map(p=>new Option(p.name,p.id)));for(const id of ['office','driver','who'])$(id).disabled=false;$('wait').hidden=true;frame.hidden=false;office();
 }catch(e){say('The practice copy could not start on this device. Try a newer browser, or a computer.');console.error(e);}finally{$('again').disabled=false;}
}
$('office').onclick=office;$('driver').onclick=phone;$('who').onchange=phone;$('again').onclick=()=>{if(confirm('Start again? Everything you did in the practice copy is cleared.'))location.reload();};start();
