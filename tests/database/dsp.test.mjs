import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
const url=process.env.BESA_TEST_DB,ADMIN='11111111-1111-4111-8111-111111111111',U='c1111111-1111-4111-8111-111111111111',U2='c2222222-2222-4222-8222-222222222222';
const add=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London'}).format(new Date()),sun=d=>add(d,-new Date(d+'T00:00:00Z').getUTCDay());
test('rota, vans, damage, pay and money on a real database',{skip:!url},async t=>{
 const db=new pg.Client({connectionString:url});await db.connect();t.after(()=>db.end());
 const as=async(sub,aal,fn,action,args={})=>{await db.query('begin');try{await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub,aal})]);await db.query('set local role authenticated');const r=await db.query(`select public.${fn}($1,$2) r`,[action,args]);await db.query('commit');return r.rows[0].r;}catch(e){await db.query('rollback');throw e;}};
 const office=(a,b)=>as(ADMIN,'aal2','besa_office',a,b),dsp=(a,b,who=ADMIN,aal='aal2')=>as(who,aal,'besa_dsp',a,b),mine=(a,b,who=U)=>as(who,'aal1','besa_driver_dsp',a,b),no=(p,x)=>assert.rejects(p,x);
 const file=name=>db.query("insert into storage.objects(id,bucket_id,name) values(gen_random_uuid(),'besa-driver-private-evidence',$1)",[name]);
 const van=async(reg,extra='')=>(await db.query(`insert into besa_vehicles(registration${extra?',mot_due':''}) values($1${extra?`,'${extra}'`:''}) returning id`,[reg])).rows[0].id;
 let A,B,C,v1,v2,v3;const next=add(today,1);
 await t.test('only a verified administrator, and no direct table access',async()=>{
  await no(dsp('today',{day:today},ADMIN,'aal1'),/verification/);await no(dsp('today',{day:today},U),/verification/);await no(mine('home'),/not linked/);
  await db.query('begin');await db.query('set local role authenticated');await no(db.query('select * from besa_shifts'),/permission denied/);await db.query('rollback');
 });
 await t.test('current drivers are added once and can be rostered at once',async()=>{
  const rows=[{first_name:'Alex',last_name:'Sample',email:'alex@example.test',phone:'07000000001',auto:true},{first_name:'Billie',last_name:'Sample',email:'billie@example.test'},{first_name:'Casey',last_name:'Sample'},{first_name:'Alex',last_name:'Sample'},{first_name:'Dee',last_name:'Bad',email:'nope'}];
  const r=await dsp('drivers.import',{rows});assert.equal(r.added,3);assert.deepEqual(r.skipped.map(x=>x.why),['Already in the system','Email is not valid']);
  const all=await office('drivers');[A,B,C]=['Alex Sample','Billie Sample','Casey Sample'].map(n=>all.find(d=>d.name===n).id);const a=all.find(d=>d.id===A);assert.equal(a.existing,true);assert.equal(a.stage,'Invited');assert.equal(a.progress.find(p=>p.key==='application').state,'done');
  for(const [u,d,e] of [[U,A,'alex@example.test'],[U2,B,'billie@example.test']]){await db.query('insert into auth.users values($1,$2) on conflict do nothing',[u,e]);await db.query('select besa_link_driver_account($1,$2)',[d,u]);}
  v1=await van('AA11AAA');v2=await van('BB22BBB');v3=await van('CC33CCC',add(today,-3));
  const rota=await dsp('rota',{from:today,to:add(today,6)});assert.equal(rota.drivers.find(d=>d.id===A).block,null);assert.equal(rota.drivers.find(d=>d.id===A).auto,true);assert.match(rota.vans.find(v=>v.id===v3).block,/MOT/);
 });
 await t.test('a van goes out once a day, and only when it can',async()=>{
  for(const [d,code] of [[A,'C1'],[B,'C2'],[C,'SB']])await dsp('shift.set',{driver_id:d,day:next,code});
  await dsp('van.set',{driver_id:A,day:next,vehicle_id:v1});await no(dsp('van.set',{driver_id:B,day:next,vehicle_id:v1}),/already with Alex/);await no(dsp('van.set',{driver_id:B,day:next,vehicle_id:v3}),/MOT/);await no(dsp('van.set',{driver_id:C,day:next,vehicle_id:v2}),/not on a van shift/);
  await dsp('van.insured',{vehicle_id:v2,insured:false});await no(dsp('van.set',{driver_id:B,day:next,vehicle_id:v2}),/insured/);let f=await dsp('vans.fill',{day:next});assert.deepEqual(f,{filled:0,short:1});
  await dsp('van.insured',{vehicle_id:v2,insured:true});f=await dsp('vans.fill',{day:next});assert.deepEqual(f,{filled:1,short:0});
  const j=await dsp('job.open',{vehicle_id:v2,reason:'Gearbox',garage:'Test Garage'});assert.equal(j.released,1);let day=await dsp('today',{day:next});assert.equal(day.shifts.find(s=>s.d===B).v,null);assert.match(day.blocked.find(v=>v.id===v2).why,/Gearbox/);
  await no(dsp('job.open',{vehicle_id:v2,reason:'Again'}),/already/);const fleet=await dsp('fleet');await dsp('job.close',{id:fleet.find(v=>v.id===v2).job.id,cost:12000});assert.equal((await dsp('fleet')).find(v=>v.id===v2).spent,12000);
  await dsp('shift.set',{driver_id:A,day:next,code:'SB'});day=await dsp('today',{day:next});assert.equal(day.shifts.find(s=>s.d===A).v,null);assert.ok(day.free.some(v=>v.id===v1));await dsp('shift.set',{driver_id:A,day:next,code:'C1'});
  assert.ok((await dsp('shift.log',{driver_id:A,day:next})).length>=3);
 });
 await t.test('drivers see only published days, only their own, and can answer',async()=>{
  assert.equal((await mine('home')).shifts.length,0);await no(mine('shift.reply',{day:next,reply:'Accepted'}),/changed/);await dsp('rota.publish',{week_start:sun(next)});const h=await mine('home');assert.equal(h.shifts.length,1);assert.equal(h.shifts[0].code,'C1');
  await mine('shift.reply',{day:next,reply:'Declined'});assert.equal((await dsp('today',{day:next})).shifts.find(s=>s.d===A).reply,'Declined');await dsp('shift.set',{driver_id:A,day:next,code:'C2'});assert.equal((await dsp('today',{day:next})).shifts.find(s=>s.d===A).reply,null);
  await mine('week.accept',{from:sun(next)});assert.equal((await dsp('today',{day:next})).shifts.find(s=>s.d===A).reply,'Accepted');assert.equal((await dsp('today',{day:next})).shifts.find(s=>s.d===B).reply,null);
  await mine('unavailable.add',{from:next,to:next,note:'Dentist'});assert.equal((await dsp('today',{day:next})).shifts.find(s=>s.d===A).away,true);await no(mine('unavailable.add',{from:add(today,-2),to:today}),/dates/);
  const [u]=(await mine('home')).unavailable;await no(mine('unavailable.cancel',{id:u.id},U2),/removed/);await mine('unavailable.cancel',{id:u.id});
 });
 await t.test('van checks need the driver’s own photos',async()=>{
  const photos=['Front','Back','Left','Right'].map(side=>({side,path:`${A}/driver/${side}.jpg`}));await no(mine('check.add',{vehicle_id:v1,photos}),/uploading/);for(const p of photos)await file(p.path);
  await no(mine('check.add',{vehicle_id:v1,photos},U2),/uploading/);await no(mine('check.add',{vehicle_id:v1,photos:photos.slice(1)}),/every side/);await mine('check.add',{vehicle_id:v1,photos,mileage:1200});assert.equal((await dsp('van',{vehicle_id:v1})).checks[0].photos.length,4);assert.equal((await dsp('van',{vehicle_id:v1})).van.mileage,1200);
 });
 await t.test('damage goes to the last driver, and a charge shows the driver the photo',async()=>{
  const past=add(today,-2);await dsp('shift.set',{driver_id:B,day:past,code:'C1'});await dsp('van.many',{items:[{d:B,day:past,v:v1}]});
  await no(dsp('damage.add',{vehicle_id:v1,part:'Panel dent, deep scratch or cut',area:'Left side',description:'Dent',photos:[{path:'vans/'+v2+'/x.jpg'}]}),/uploading/);const path=`vans/${v1}/d.jpg`;await file(path);
  const first=await dsp('damage.add',{vehicle_id:v1,part:'Panel dent, deep scratch or cut',area:'Left side',description:'Dent behind the door',photos:[{path}]});assert.equal(first.driver,'Billie Sample');assert.equal(first.shift_day,past);
  await dsp('damage.add',{vehicle_id:v1,part:'Mirror cover',area:'Left mirror',description:'Cover missing'});let list=await dsp('damage');assert.equal(list.length,2);const cover=list.find(x=>x.part==='Mirror cover'),dent=list.find(x=>x.id!==cover.id);assert.equal(cover.before.length,1);assert.equal(cover.always_new,true);assert.equal(dent.price_list,25000);
  const seen=async who=>{await db.query('begin');await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:who,aal:'aal1'})]);await db.query('set local role authenticated');const r=await db.query('select private.besa_my_evidence($1) r',[path]);await db.query('rollback');return r.rows[0].r;};assert.equal(await seen(U2),false);
  await no(dsp('damage.decide',{id:dent.id,status:'Charge',price:25000,weekly:5000,comment:'short',start_week:sun(today)}),/driver will read/);
  const r=await dsp('damage.decide',{id:dent.id,status:'Charge',price:25000,weekly:5000,comment:'Dent on the left side of van AA11AAA',start_week:sun(past)});assert.ok(r.deduction);assert.equal(await seen(U2),true);assert.equal(await seen(U),false);
  await no(dsp('damage.decide',{id:dent.id,status:'No charge',reason:'Old'}),/already decided/);await no(dsp('damage.decide',{id:cover.id,status:'No charge',reason:''}),/why/);await dsp('damage.decide',{id:cover.id,status:'No charge',reason:'Old damage'});
  const d=(await office('deductions')).find(x=>x.number===r.deduction);assert.equal(d.status,'Approved');assert.equal(d.weekly_max,5000);assert.ok(d.evidence_id);
 });
 await t.test('pay items, app training once, and weekly money',async()=>{
  const w=sun(add(today,-2));await dsp('payitem.add',{driver_id:B,day:add(today,-2),kind:'Extra pay',pence:2000,note:'Rescue'});await no(dsp('payitem.add',{driver_id:B,day:today,kind:'Extra pay',pence:2000}),/what it is for/);
  await dsp('payitem.add',{driver_id:B,day:add(today,-2),kind:'App training'});await no(dsp('payitem.add',{driver_id:B,day:today,kind:'App training'}),/already been paid/);await dsp('driver.set',{driver_id:B,lead_pay:1500});
  const p=await dsp('pay',{week_start:w});assert.equal(p.items.length,2);assert.equal(p.leads[B],1500);assert.ok(p.shifts.some(s=>s.d===B));
  await office('invoices.create',{week_start:w,invoices:[{driver_id:B,minimum:0,lines:[{kind:'income',description:'Days',quantity:1,rate:13770}]}]});await dsp('money.save',{week_start:w,amazon:50000,routes:1});const m=(await dsp('money')).find(x=>x.week_start===w);assert.deepEqual([m.amazon,m.pay,m.routes],[50000,13770,1]);
  await dsp('cost.save',{vehicle_id:v1,provider:'Lease Co',lease:45000,amazon:50000});assert.equal((await dsp('costs')).find(x=>x.id===v1).lease,45000);
 });
 await t.test('office roles still apply',async()=>{
  const S='22222222-2222-4222-8222-222222222222';await db.query("insert into besa_admins(email,user_id) values('other@example.test',$1) on conflict do nothing",[S]);await office('staff.role',{user_id:S,role:'Operations'});
  await dsp('shift.set',{driver_id:A,day:add(today,3),code:'C1'},S);for(const x of ['pay','money','costs','damage.decide'])await no(dsp(x,{week_start:sun(today)},S),/role/);await no(dsp('drivers.import',{rows:[]},S),/role/);await no(dsp('driver.set',{driver_id:A,lead_pay:5},S),/role/);
 });
});
