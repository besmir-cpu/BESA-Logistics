import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
const url=process.env.BESA_TEST_DB,ADMIN='11111111-1111-4111-8111-111111111111',SECOND='22222222-2222-4222-8222-222222222222',U='c1111111-1111-4111-8111-111111111111';
test('operations, roles, fees and test drivers on a real database',{skip:!url},async t=>{
 const db=new pg.Client({connectionString:url});await db.connect();t.after(()=>db.end());
 const as=async(sub,aal,fn,action,args={})=>{await db.query('begin');try{await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub,aal})]);await db.query('set local role authenticated');const r=await db.query(`select public.${fn}($1,$2) r`,[action,args]);await db.query('commit');return r.rows[0].r;}catch(e){await db.query('rollback');throw e;}};
 const office=(a,b,who=ADMIN)=>as(who,'aal2','besa_office',a,b),ops=(a,b,who=ADMIN)=>as(who,'aal2','besa_operations',a,b),mine=(a,b,who=U)=>as(who,'aal1','besa_driver_operations',a,b),no=(p,x)=>assert.rejects(p,x);
 const file=(name)=>db.query("insert into storage.objects(id,bucket_id,name) values(gen_random_uuid(),'besa-driver-private-evidence',$1)",[name]);
 let id;
 await t.test('a test driver is marked everywhere and never reaches the bank file',async()=>{
  await no(office('driver.test',{email:'bad'}),/email/);id=(await office('driver.test',{email:'try@example.test',name:'One'})).id;await no(office('driver.test',{email:'TRY@example.test'}),/already/);
  await db.query('insert into auth.users values($1,$2)',[U,'try@example.test']);await db.query('select besa_link_driver_account($1,$2)',[id,U]);
  await db.query("update besa_driver_finance set bank_holder='T',sort_code='112233',account_number='12345678',bank_approved_at=now() where driver_id=$1",[id]);await db.query("insert into besa_driver_addresses(driver_id,line1,city,postcode,from_date) values($1,'1 Test','Town','T1 1TT','2026-01-01')",[id]);
  const make=(week,rate=13770)=>office('invoices.create',{week_start:week,invoices:[{driver_id:id,minimum:0,lines:[{kind:'income',description:'Days',quantity:1,rate}]}]});
  await make('2026-12-13');let [i]=await office('invoices',{week_start:'2026-12-13'});assert.deepEqual([i.income,i.admin_fee,i.payable,i.test],[13770,1500,12270,true]);
  await office('invoices.approve',{ids:[i.id]});await office('invoices.publish',{ids:[i.id]});assert.equal((await office('invoice',{id:i.id})).number,'TEST-000001');await no(office('invoices.bankfile',{week_start:'2026-12-13'}),/left out/);
  await no(db.query('update besa_invoices set admin_fee=0,payable=payable+1500 where id=$1',[i.id]),/cannot be changed/);
  await make('2026-12-06',1000);assert.equal((await office('invoices',{week_start:'2026-12-06'}))[0].payable,0);
  await office('driver.save',{driver_id:id,fields:{admin_fee_exempt:true}});await make('2026-11-29');assert.equal((await office('invoices',{week_start:'2026-11-29'}))[0].admin_fee,0);
 });
 await t.test('rates only change in the future',async()=>{
  await no(office('rate.add',{kind:'admin-fee',pence:0,valid_from:'2026-01-01'}),/future/);await office('rate.add',{kind:'admin-fee',pence:2000,valid_from:'2099-01-04'});assert.ok((await office('rates')).some(r=>r.pence===2000));
 });
 await t.test('roles limit what office staff can do',async()=>{
  await db.query("insert into besa_admins(email,user_id) values('other@example.test',$1)",[SECOND]);assert.equal((await office('me',{},SECOND)).role,'Owner');
  await office('staff.role',{user_id:SECOND,role:'Operations'});for(const x of ['driver.unlock','driver.offboard','bank.decide'])await no(office(x,{driver_id:id},SECOND),/role/);
  await no(office('staff.role',{user_id:SECOND,role:'Owner'},SECOND),/role/);await no(office('invoices',{week_start:'2026-12-13'},SECOND),/role/);await no(office('company.save',{},SECOND),/role/);assert.ok((await office('drivers',{},SECOND)).length);
  await no(office('staff.role',{user_id:ADMIN,role:'Payroll'}),/at least one owner/);
  await office('staff.role',{user_id:SECOND,role:'Payroll'});await no(ops('announcement.add',{title:'Hello',body:'Text'},SECOND),/role/);assert.ok(await office('driver.unlock',{driver_id:id},SECOND));
 });
 await t.test('incidents',async()=>{
  const a={type:'Van damage',occurred_at:'2026-12-10T10:00',registration:'ab12 cde',location:'Maidstone',description:'Scraped the gate post'};
  await no(mine('incident.add',{...a,occurred_at:'2099-01-01T10:00'}),/date/);await no(mine('incident.add',{...a,photos:[id]}),/photo/);
  const path=id+'/driver/p.jpg';await file(path);await as(U,'aal1','besa_portal','file.add',{kind:'incident',name:'p.jpg',path});const photo=(await mine('photo',{path})).id;
  await mine('incident.add',{...a,photos:[photo]});const [i]=await ops('incidents');assert.equal(i.registration,'AB12CDE');assert.equal(i.by_driver,true);
  await no(ops('incident.save',{id:i.id,status:'Closed'}),/outcome/);await ops('incident.save',{id:i.id,status:'Closed',outcome:'No charge'});assert.equal((await mine('home')).incidents[0].status,'Closed');
  await no(ops('incidents',{},U),/Administrator/);await no(mine('home',{},SECOND),/not linked/);
 });
 await t.test('training is marked by the database and hides the answers',async()=>{
  const questions=[{q:'Seat belt?',options:['Always','Never'],answer:0},{q:'Speed limit?',options:['Ignore','Follow'],answer:1}];
  await no(ops('course.add',{title:'Safe driving',body:'Read this carefully please.',questions:[{q:'Bad',options:['One'],answer:0}],pass_mark:80}),/two answers/);
  const c=(await ops('course.add',{title:'Safe driving',body:'Read this carefully please.',questions,pass_mark:80,valid_months:12})).id;await no(mine('course',{id:c}),/not found/);await ops('course.publish',{id:c});
  assert.ok(!JSON.stringify(await mine('course',{id:c})).includes('answer'));await no(mine('course.submit',{id:c,answers:[0]}),/every/);await no(mine('course.submit',{id:c,answers:[0,null]}),/every/);
  assert.equal((await mine('course.submit',{id:c,answers:[0,0]})).passed,false);assert.equal((await mine('home')).courses[0].passed_at,null);assert.equal((await mine('course.submit',{id:c,answers:[0,1]})).passed,true);
  assert.equal((await ops('courses'))[0].passed[0].score,100);await no(db.query('update besa_course_results set passed=true'),/permanent/);
 });
 await t.test('announcements and devices',async()=>{
  await ops('announcement.add',{title:'Snow day',body:'Drive slowly.',must_confirm:true});const n=(await mine('home')).announcements[0];await mine('announcement.confirm',{id:n.id});await mine('announcement.confirm',{id:n.id});assert.equal((await ops('announcements'))[0].confirmed,1);
  const v=(await ops('device.add',{tag:'P-01',kind:'Phone',serial:'123'})).id;await no(ops('device.add',{tag:'p-01',kind:'Phone'}),/already/);await no(ops('device.set',{id:v,status:'With driver'}),/Choose/);
  await ops('device.set',{id:v,status:'With driver',driver_id:id});assert.equal((await mine('home')).devices[0].tag,'P-01');await no(ops('device.set',{id:v,status:'With driver',driver_id:id}),/Take it back/);await ops('device.set',{id:v,status:'Available'});assert.equal((await ops('devices'))[0].history.length,3);
 });
 await t.test('backup covers the new tables',async()=>{const s=(await db.query('select private.besa_export_backup() s')).rows[0].s;assert.ok(s.data['public.besa_incidents'].length);assert.equal((await db.query('select private.besa_rehearse_backup($1) r',[s])).rows[0].r.verified,true);});
});
