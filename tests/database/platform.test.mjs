// Runs the real migration on a blank Postgres. Set BESA_TEST_DB to its address.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
const url=process.env.BESA_TEST_DB;
const ADMIN='11111111-1111-4111-8111-111111111111',OTHER='22222222-2222-4222-8222-222222222222';
const A={driver:'33333333-3333-4333-8333-333333333333',user:'a1111111-1111-4111-8111-111111111111'},B={driver:'b3333333-3333-4333-8333-333333333333',user:'b1111111-1111-4111-8111-111111111111'};
const W='2026-12-13';
test('driver platform on a real database',{skip:!url},async t=>{
 const db=new pg.Client({connectionString:url});await db.connect();t.after(()=>db.end());
 const as=async(sub,aal,sql,args=[],role='authenticated')=>{await db.query('begin');try{await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub,aal})]);await db.query('set local role '+role);const r=await db.query(sql,args);await db.query('commit');return r.rows;}catch(e){await db.query('rollback');throw e;}};
 const office=async(action,args={},who=ADMIN,aal='aal2')=>(await as(who,aal,'select public.besa_office($1,$2) r',[action,args]))[0].r;
 const portal=async(user,action,args={})=>(await as(user,'aal1','select public.besa_portal($1,$2) r',[action,args]))[0].r;
 const no=(promise,pattern)=>assert.rejects(promise,pattern);
 const file=async(bucket,name)=>db.query('insert into storage.objects(id,bucket_id,name) values(gen_random_uuid(),$1,$2)',[bucket,name]);
 await db.query(`insert into auth.users values($1,'a@example.test'),($2,'b@example.test')`,[A.user,B.user]);
 await db.query(`update besa_drivers set last_name='Driver',phone='07000000000',email='a@example.test' where id=$1`,[A.driver]);
 await db.query(`insert into besa_drivers(id,first_name,last_name,email) values($1,'Second','Person','b@example.test')`,[B.driver]);
 await t.test('only a verified administrator can use the office',async()=>{
  await no(office('drivers',{},OTHER),/Administrator/);await no(office('drivers',{},ADMIN,'aal1'),/Administrator/);
  await no(as(null,null,"select public.besa_office('drivers','{}')",[],'anon'),/permission denied/);
  for(const name of ['besa_driver_finance','besa_invoices','besa_driver_files','besa_agreement_signatures'])await no(as(ADMIN,'aal2','select * from public.'+name),/permission denied/);
  await no(portal(OTHER,'home'),/not linked/);
 });
 for(const x of [A,B]){await office('driver.start',{driver_id:x.driver});await db.query('select besa_link_driver_account($1,$2)',[x.driver,x.user]);}
 await no(db.query('select besa_link_driver_account($1,$2)',[A.driver,B.user]),/different sign-in|duplicate/);
 let sha='a'.repeat(64),service,billing;
 await t.test('agreements are published by version',async()=>{
  await no(office('agreement.add',{title:'Service agreement',path:'x.pdf',sha256:sha}),/did not finish/);
  await file('besa-agreements','x.pdf');await file('besa-agreements','y.pdf');
  service=(await office('agreement.add',{title:'Service agreement',path:'x.pdf',sha256:sha})).id;billing=(await office('agreement.add',{title:'Self-billing',purpose:'self-billing',path:'y.pdf',sha256:sha})).id;
  await no(portal(A.user,'agreement.sign',{id:service,name:'Synthetic Driver',sha256:sha,agreed:true}),/replaced/);
  for(const id of [service,billing])await office('agreement.publish',{id});
 });
 await t.test('a driver completes onboarding',async()=>{
  await no(portal(A.user,'submit'),/Still to finish/);await no(office('driver.activate',{driver_id:A.driver}),/details first/);await no(office('driver.approve',{driver_id:A.driver}),/first: Personal details/);
  const details={date_of_birth:'1990-01-01',nationality:'British',phone:'07000000001',line1:'1 Test Road',city:'Maidstone',postcode:'me1 1aa',kin_name:'Test Kin',kin_relationship:'Parent',kin_phone:'07000000002'};
  await no(portal(A.user,'details.save',{...details,date_of_birth:'2015-01-01'}),/date of birth/);await portal(A.user,'details.save',details);
  const add=async(kind)=>{const path=A.driver+'/driver/'+kind;await file('besa-driver-private-evidence',path);await portal(A.user,'file.add',{kind,name:kind+'.jpg',path});};
  await no(portal(A.user,'file.add',{kind:'selfie',name:'x',path:B.driver+'/driver/x'}),/did not finish/);
  await no(portal(A.user,'check.submit',{kind:'licence',details:{number:'TEST12345',type:'UK Manual',expires_on:'2031-01-01'}}),/selfie/);
  for(const kind of ['licence-front','licence-back','selfie','passport-page'])await add(kind);
  await portal(A.user,'check.submit',{kind:'licence',details:{number:'TEST12345',type:'UK Manual',expires_on:'2031-01-01'}});
  await no(portal(A.user,'check.submit',{kind:'right-to-work',details:{type:'Share code',share_code:'123'}}),/share code/);
  await portal(A.user,'check.submit',{kind:'right-to-work',details:{type:'British or Irish passport'}});
  await no(portal(A.user,'bank.save',{holder:'S Driver',bank:'Test',sort_code:'12-34',account_number:'12345678'}),/6 digits/);
  await portal(A.user,'bank.save',{holder:'S Driver',bank:'Test Bank',sort_code:'12-34-56',account_number:'12345678'});
  await no(portal(A.user,'tax.save',{ni:'ZZ1'}),/National Insurance/);await portal(A.user,'tax.save',{ni:'AB 12 34 56 C',utr:'1234567890'});
  await no(portal(A.user,'agreement.sign',{id:service,name:'Synthetic Driver',sha256:sha,agreed:true}),/approve your details/);
  await no(portal(A.user,'submit'),/Background and declarations/);for(const kind of ['proof-of-address','proof-of-ni'])await add(kind);await db.query("insert into besa_driver_applications(driver_id,background,work,declared_at) values($1,'{}','{}',now())",[A.driver]);
  await portal(A.user,'submit');assert.equal((await portal(A.user,'home')).profile.stage,'Awaiting approval');
 });
 await t.test('approval needs evidence, a method and a phone check',async()=>{
  const full=await office('driver',{driver_id:A.driver}),ev=full.files.find(f=>f.kind==='passport-page').id,check={driver_id:A.driver,kind:'right-to-work',approve:true,evidence_id:ev,no_expiry:true,method:'Original document seen in person'};
  assert.equal(full.finance.account_number,null);assert.equal(full.finance.bank_pending,true);assert.ok(!JSON.stringify(full).includes('AB123456C'));
  await no(office('check.decide',{...check,method:'Looked fine'}),/accepted/);await no(office('check.decide',{...check,evidence_id:billing}),/evidence/);await no(office('check.decide',{...check,no_expiry:false}),/expiry/);
  await office('check.decide',check);await office('check.decide',{...check,kind:'licence',no_expiry:false,expires_on:'2031-01-01',method:'DVLA check code'});
  await no(office('bank.decide',{driver_id:A.driver,approve:true}),/phone/);await office('bank.decide',{driver_id:A.driver,approve:true,confirmed:true});
  assert.equal((await office('driver',{driver_id:A.driver})).finance.account_number,'•••• 5678');assert.equal((await office('driver.unlock',{driver_id:A.driver})).account_number,'12345678');
  await no(office('driver.activate',{driver_id:A.driver}),/Approve the driver/);await office('driver.approve',{driver_id:A.driver});await no(office('driver.approve',{driver_id:A.driver}),/already approved/);await no(office('driver.activate',{driver_id:A.driver}),/Still to finish: Agreements/);
  await no(portal(A.user,'agreement.sign',{id:service,name:'Someone Else',sha256:sha,agreed:true}),/full name/);
  await no(portal(A.user,'agreement.sign',{id:service,name:'Synthetic Driver',sha256:'b'.repeat(64),agreed:true}),/read the document/);
  await portal(A.user,'agreement.sign',{id:service,name:'synthetic  driver',sha256:sha,agreed:true});await no(portal(A.user,'agreement.sign',{id:service,name:'Synthetic Driver',sha256:sha,agreed:true}),/already signed/);
  await office('driver.activate',{driver_id:A.driver});assert.ok((await office('driver',{driver_id:A.driver})).events.some(e=>e.event==='Bank and tax details viewed'));
 });
 let ded,id;
 await t.test('deductions need evidence and never exceed the balance',async()=>{
  const d={driver_id:A.driver,type:'Van damage',amount:7000,weekly_max:5000,occurred_on:'2026-12-10',comment:'Nearside mirror broken on van TEST1',start_week:W};
  ded=(await office('deduction.add',d)).id;await no(office('deduction.decide',{id:ded,approve:true}),/photo/);
  await file('besa-driver-private-evidence',A.driver+'/evidence/p');const photo=(await office('file.add',{driver_id:A.driver,kind:'deduction-evidence',name:'p.jpg',path:A.driver+'/evidence/p'})).id;
  ded=(await office('deduction.add',{...d,evidence_id:photo,reference:'RPT-1'})).id;await no(portal(A.user,'file.open',{id:photo}),/not found/);
  await office('deduction.decide',{id:ded,approve:true});assert.ok((await portal(A.user,'file.open',{id:photo})).path);await no(portal(B.user,'file.open',{id:photo}),/not found/);
 });
 const lines=(n,take)=>[{kind:'income',description:'Delivery days',quantity:n,rate:13770},...(take?[{kind:'deduction',description:'Van damage',quantity:1,rate:take,deduction_id:ded}]:[])];
 const create=(l,minimum=0,driver=A.driver,week=W)=>office('invoices.create',{week_start:week,invoices:[{driver_id:driver,minimum,lines:l}]});
 await t.test('payment documents are checked, frozen and published',async()=>{
  await no(create(lines(2,4663),22878),/minimum wage/);await no(create(lines(5,5001)),/weekly limit/);await no(create([{kind:'income',description:'x',quantity:1,rate:-5}]),/amounts/);
  await no(office('invoices.create',{week_start:W,invoices:[{driver_id:A.driver,minimum:0,lines:lines(3)},{driver_id:B.driver,minimum:0,lines:lines(1,100)}]}),/not an approved/);assert.equal((await office('invoices',{week_start:W})).length,0);
  await create(lines(2,4662),22878);await no(create(lines(2)),/already has/);
  const [i]=await office('invoices',{week_start:W});id=i.id;assert.equal(i.admin_fee,1500);assert.equal(i.payable,21378);assert.equal(i.vat,0);
  assert.equal((await portal(A.user,'home')).invoices.length,0);await no(portal(A.user,'invoice',{id}),/not found/);await no(office('invoices.publish',{ids:[id]}),/Approve/);
  await office('invoices.approve',{ids:[id]});await no(db.query('update besa_invoices set payable=payable+1,income=income+1 where id=$1',[id]),/cannot be changed/);await no(db.query('delete from besa_invoices where id=$1',[id]),/never deleted/);await no(db.query('update besa_invoice_lines set total=1'),/cannot be changed/);
  await office('invoices.publish',{ids:[id]});const seen=await portal(A.user,'invoice',{id});assert.equal(seen.number,'BLL-000001');assert.equal(seen.lines[1].remaining,2338);assert.equal(seen.supplier.address,'1 Test Road, Maidstone, ME1 1AA, United Kingdom');
  await no(portal(B.user,'invoice',{id}),/not found/);await no(portal(B.user,'invoice.query',{id,message:'Not mine'}),/not found/);
 });
 await t.test('questions, bank file and payments',async()=>{
  await portal(A.user,'invoice.query',{id,message:'Why was this taken?'});const [q]=await office('queries');await office('query.reply',{id:q.id,reply:'See the photo'});assert.equal((await portal(A.user,'invoice',{id})).queries[0].reply,'See the photo');
  const [row]=await office('invoices.bankfile',{week_start:W});assert.deepEqual([row.sort_code,row.amount,row.reference],['123456',21378,'BLL-000001']);
  await no(office('invoices.paid',{ids:[id],amount:99999,paid_on:'2026-12-22'}),/balance/);await office('invoices.paid',{ids:[id],amount:10000,paid_on:'2026-12-22'});await no(office('invoice.void',{id,reason:'late'}),/paid/);await office('invoices.paid',{ids:[id],paid_on:'2026-12-22'});
  assert.equal((await portal(A.user,'invoice',{id})).status,'Paid');await no(db.query('delete from besa_payments'),/permanent/);await no(db.query('update besa_driver_events set event=$1',['x']),/permanent/);
 });
 await t.test('a bank change waits for approval and blocks payment',async()=>{
  await create(lines(1),0,A.driver,'2026-12-20');const [i]=await office('invoices',{week_start:'2026-12-20'});await portal(A.user,'bank.save',{holder:'Fraud',bank:'Other',sort_code:'999999',account_number:'99999999'});
  await no(office('invoices.approve',{ids:[i.id]}),/waiting for approval/);await office('bank.decide',{driver_id:A.driver,approve:false,reason:'Not confirmed'});assert.equal((await office('driver.unlock',{driver_id:A.driver})).account_number,'12345678');
  await office('invoices.approve',{ids:[i.id]});await office('invoice.void',{id:i.id,reason:'Wrong days'});await create(lines(2),0,A.driver,'2026-12-20');
 });
 await t.test('VAT needs a verified number and a current self-billing agreement',async()=>{
  await portal(A.user,'tax.save',{vat_number:'GB123456789'});let [i]=(await office('invoices',{week_start:'2026-12-20'})).filter(x=>x.status==='Draft');await office('invoice.void',{id:i.id,reason:'VAT added'});
  await office('company.save',{name:'BESA LOGISTICS LTD',address:'x',vat_number:'111111111'});await office('vat.decide',{driver_id:A.driver,status:'Verified'});await create(lines(2),0,A.driver,'2026-12-20');[i]=(await office('invoices',{week_start:'2026-12-20'})).filter(x=>x.status==='Draft');
  assert.equal(i.vat,5508);assert.equal(i.payable,31548);await no(office('invoices.approve',{ids:[i.id]}),/self-billing/);
  await portal(A.user,'agreement.sign',{id:billing,name:'Synthetic Driver',sha256:sha,agreed:true});await office('invoices.approve',{ids:[i.id]});
  await portal(A.user,'tax.save',{vat_number:'987654321'});assert.equal((await portal(A.user,'home')).progress.find(p=>p.key==='agreements').state,'todo');
 });
 await t.test('an offboarded driver keeps past documents only',async()=>{
  await office('driver.offboard',{driver_id:A.driver,reason:'Left'});assert.ok((await portal(A.user,'invoice',{id})).number);await no(portal(A.user,'bank.save',{}),/closed/);
 });
 await t.test('backup covers the new tables and restores in rehearsal',async()=>{
  const snap=(await db.query('select private.besa_export_backup() s')).rows[0].s;assert.equal(snap.data['public.besa_payments'].length,2);
  const r=(await db.query('select private.besa_rehearse_backup($1) r',[snap])).rows[0].r;assert.equal(r.verified,true);
 });
});
