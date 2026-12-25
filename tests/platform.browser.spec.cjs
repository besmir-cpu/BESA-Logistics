// Office and driver use the built pages against the real migration on a test Postgres.
const {test,expect}=require('@playwright/test');
const {Client}=require('pg');const {randomUUID}=require('node:crypto');
const site=process.env.BESA_PRODUCTION_URL||'http://127.0.0.1:4174/',shots=process.env.BESA_SHOTS;
const ADMIN='11111111-1111-4111-8111-111111111111',DRIVER='33333333-3333-4333-8333-333333333333',USER='d1111111-1111-4111-8111-111111111111',TRY='d2222222-2222-4222-8222-222222222222';
const jpg=Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z','base64'),pdf=Buffer.from('%PDF-1.4\nSynthetic agreement\n%%EOF');
const files=new Map();let db,line=Promise.resolve();
// One database connection, so requests take turns.
const inTurn=fn=>{const r=line.then(fn);line=r.catch(()=>{});return r;};
test.describe.configure({mode:'serial'});
test.skip(!process.env.BESA_TEST_DB,'needs a test database');
test.beforeAll(async()=>{db=new Client({connectionString:process.env.BESA_TEST_DB});await db.connect();await db.query('insert into auth.users values($1,$2) on conflict do nothing',[USER,'jordan@example.test']);await db.query("update besa_drivers set first_name='Jordan',last_name='Example',email='jordan@example.test',phone='07000000001' where id=$1",[DRIVER]);});
test.afterAll(()=>db.end());
const jwt=(sub,aal)=>[{alg:'none'},{sub,aal,role:'authenticated',exp:4102444800}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')+'.x';
async function open(browser,who,aal,key,size){
 const context=await browser.newContext({viewport:size,acceptDownloads:true}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await context.addInitScript(([key,token,id])=>localStorage.setItem(key,JSON.stringify({access_token:token,refresh_token:'x',token_type:'bearer',expires_in:9999999,expires_at:4102444800,user:{id,email:'x@example.test'}})),[key,jwt(who,aal),who]);
 await context.route('https://xyicnwfwsmbfcputqrbn.supabase.co/**',async route=>{
  const q=route.request(),path=decodeURIComponent(new URL(q.url()).pathname),cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
  if(q.method()==='OPTIONS')return route.fulfill({status:200,headers:cors});
  const send=(json,status=200)=>route.fulfill({status,headers:cors,json}),claims=JSON.parse(Buffer.from((q.headers().authorization||'').split('.')[1]||'e30','base64url'));
  const asUser=(sql,args)=>inTurn(async()=>{await db.query('begin');try{await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify(claims)]);await db.query('set local role authenticated');const r=await db.query(sql,args);await db.query('commit');return r;}catch(e){await db.query('rollback');throw e;}});
  try{
   const rpc=/\/rest\/v1\/rpc\/(besa_office|besa_portal|besa_operations|besa_driver_operations|besa_extras|besa_driver_extras)$/.exec(path);
   if(rpc){const b=q.postDataJSON();return send((await asUser(`select public.${rpc[1]}($1,$2) r`,[b.p_action,b.p_args])).rows[0].r);}
   if(path.endsWith('/functions/v1/besa-driver-account')&&q.postDataJSON().action==='code')return send({email:'try@example.test',code:'123456'});
   if(path.endsWith('/functions/v1/besa-driver-account')){await db.query('select besa_link_driver_account($1,$2)',[q.postDataJSON().driverId,q.postDataJSON().driverId===DRIVER?USER:(await db.query('select id from auth.users u where lower(email)=(select lower(email) from besa_drivers where id=$1)',[q.postDataJSON().driverId])).rows[0]?.id||TRY]);return send({ok:true});}
   const sign=/\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/.exec(path);if(sign)return send({signedURL:'/object/sign/'+sign[1]+'/'+sign[2]+'?token=x'});
   const object=/\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/.exec(path);
   if(object&&q.method()==='POST'){await asUser('insert into storage.objects(id,bucket_id,name) values($1,$2,$3)',[randomUUID(),object[1],object[2]]);files.set(object[2],q.postDataBuffer());return send({Id:'x',Key:object[2]});}
   if(object){const r=await asUser('select 1 from storage.objects where bucket_id=$1 and name=$2',[object[1],object[2]]);return r.rowCount?route.fulfill({status:200,headers:cors,contentType:'application/pdf',body:pdf}):send({message:'not found'},404);}
   return send([]);
  }catch(e){return send({code:e.code,message:e.message},e.code==='42501'?403:400);}
 });
 return {page,errors,shot:async n=>shots&&page.screenshot({path:shots+'/'+n+'.png',fullPage:true})};
}
const pick=(name,type,buffer)=>({name,mimeType:type,buffer});
test('from invitation to paid, in the office and on the driver’s phone',async({browser})=>{
 test.setTimeout(150000);
 const o=await open(browser,ADMIN,'aal2','sb-xyicnwfwsmbfcputqrbn-auth-token',{width:1400,height:950}),d=await open(browser,USER,'aal1','besa-driver',{width:390,height:844});
 o.page.setDefaultTimeout(8000);d.page.setDefaultTimeout(8000);const O=o.page,D=d.page,save=(p,name)=>p.getByRole('button',{name,exact:true}).click();
 await db.query("grant select,insert on storage.objects to authenticated");
 // Agreement: added, then published
 await O.goto(site+'office/records.html#agreements');await save(O,'Add agreement');await O.getByLabel('Title').fill('Service agreement');await O.getByLabel('PDF *').setInputFiles(pick('a.pdf','application/pdf',pdf));await save(O,'Upload as draft');
 // The stub returns the same bytes the browser hashed.
 await expect(O.getByText('Draft',{exact:true})).toBeVisible();await save(O,'Publish');await expect(O.getByText('Published',{exact:true})).toBeVisible();
 await O.goto(site+'office/records.html#drivers');await O.getByRole('button',{name:/Not started/}).click();await save(O,'Start onboarding');await expect(O.locator('#p-alert')).toContainText('Onboarding started');
 // Driver
 await D.goto(site+'portal/');await expect(D.getByRole('heading',{name:'Hello Jordan'})).toBeVisible();await d.shot('driver-1-start');
 await D.goto(site+'portal/#me');
 for(const [l,v] of Object.entries({'Date of birth *':'1992-04-05','Nationality *':'British','Address line 1 *':'1 Example Road','Town or city *':'Maidstone','Postcode *':'ME14 1AA','Emergency contact name *':'Sam Example','How do you know them? *':'Brother','Emergency contact number *':'07000000002'}))await D.getByLabel(l,{exact:true}).fill(v);
 await save(D,'Save');await expect(D.getByRole('heading',{name:'Hello Jordan'})).toBeVisible();
 const add=async kinds=>{for(const k of kinds){await D.getByLabel('Upload '+k).setInputFiles(pick(k+'.jpg','image/jpeg',jpg));await expect(D.locator('li',{hasText:k})).toContainText('Added');}};
 await D.goto(site+'portal/#right-to-work');await add(['Passport cover','Passport photo page']);await save(D,'Send for checking');await expect(D.getByRole('heading',{name:'Hello Jordan'})).toBeVisible();
 await D.goto(site+'portal/#licence');await add(['Licence front','Licence back']);await D.getByLabel('Licence number *').fill('EXAMP901234JX9AB');await D.getByLabel('Licence expiry date *').fill('2032-04-04');await save(D,'Send for checking');await expect(D.locator('.p-status')).toContainText('selfie');await add(['Selfie']);await d.shot('driver-2-licence');await save(D,'Send for checking');await expect(D.getByRole('heading',{name:'Hello Jordan'})).toBeVisible();
 await D.goto(site+'portal/#bank');await D.getByLabel('Name on the account *').fill('Jordan Example');await D.getByLabel('Bank name *').fill('Example Bank');await D.getByLabel('Sort code *').fill('12-34-56');await D.getByLabel('Account number *').fill('12345678');await save(D,'Send for approval');await expect(D.getByRole('heading',{name:'Hello Jordan'})).toBeVisible();
 await D.goto(site+'portal/#tax');await D.getByLabel('National Insurance number *').fill('AB123456C');await save(D,'Save');await expect(D.getByRole('heading',{name:'Hello Jordan'})).toBeVisible();
 await D.goto(site+'portal/#documents');await D.getByRole('link',{name:'Service agreement'}).click();await expect(D.getByRole('button',{name:'Sign',exact:true})).toBeHidden();await save(D,'Load document');const popup=D.waitForEvent('popup');await D.getByRole('link',{name:/Read Service agreement/}).click();await (await popup).close();
 await D.getByLabel('I have read this document and I agree to it').check();await D.getByLabel('Type your full name to sign *').fill('Wrong Name');await save(D,'Sign');await expect(D.locator('.p-status')).toContainText('exactly');await D.getByLabel('Type your full name to sign *').fill('Jordan Example');await d.shot('driver-3-sign');await save(D,'Sign');await expect(D.getByText('Signed',{exact:true})).toBeVisible();
 await D.goto(site+'portal/#home');await save(D,'Send to BESA');await expect(D.getByText('All sent. BESA is checking everything.')).toBeVisible();await d.shot('driver-4-sent');
 // Office approves
 await O.goto(site+'office/records.html#driver/'+DRIVER);await expect(O.getByText('New bank details are waiting')).toBeVisible();await save(O,'Activate driver');await expect(O.locator('#p-alert')).toContainText('Not ready');
 const approve=async(title,method,expiry)=>{await O.locator('section',{has:O.getByRole('heading',{name:title,exact:true})}).getByRole('button',{name:'Approve',exact:true}).click();const b=O.locator('dialog[open]');await b.getByLabel('How was it checked? *').selectOption(method);await b.getByLabel('Evidence on file').selectOption({index:1});if(expiry)await b.getByLabel('Expiry or next check date').fill(expiry);else await b.getByLabel('There is no expiry date').check();await b.getByLabel(/checked this myself/).check();await b.getByRole('button',{name:'Approve',exact:true}).click();await expect(O.locator('dialog[open]')).toHaveCount(0);};
 await approve('Right to work','Original document seen in person');await approve('Driving licence','DVLA check code','2032-04-04');
 await save(O,'Approve bank details');await O.getByLabel(/I rang the driver/).check();await save(O,'Approve');await expect(O.locator('dialog[open]')).toHaveCount(0);await save(O,'Activate driver');await expect(O.locator('#p-alert')).toContainText('now active');await o.shot('office-1-driver');
 // Deduction with evidence
 await O.goto(site+'office/records.html#deductions');await save(O,'New deduction');const b=O.locator('dialog[open]');await b.getByLabel('Driver *').selectOption({label:'Jordan Example'});await b.getByLabel('Total amount (£) *').fill('80');await b.getByLabel('Date it happened *').fill('2026-12-10');await b.getByLabel('Start in the week beginning *').fill('2026-12-13');await b.getByLabel('Report or claim reference').fill('RPT-104');await b.getByLabel(/What happened/).fill('Full nearside mirror replaced on van EX12 AMP');await b.getByLabel('Photo or evidence').setInputFiles(pick('m.jpg','image/jpeg',jpg));await b.getByRole('button',{name:'Save for approval'}).click();await expect(O.locator('#p-alert')).toContainText('Approve it');await save(O,'Approve');await expect(O.getByText('Approved',{exact:true})).toBeVisible();
 // Weekly pay to payment documents
 await O.goto(site+'office/payroll.html');await O.locator('#pay-week').fill('2026-12-13');await O.locator('#pay-week').blur();
 const rows='Date,Delivery Associate,Route,Service Type,Shipments Delivered,Excluded?\n'+Array.from({length:7},(_,i)=>`${13+i}/12/2026,${i<4?'Jordan Example':'Unknown Person'},CX${i},Standard Parcel,100,No`).join('\n');
 await O.locator('#pay-service').setInputFiles(pick('s.csv','text/csv',Buffer.from(rows)));await O.locator('#pay-register').click();await expect(O.locator('#pay-message')).toContainText('1 approved deductions loaded');await O.locator('#pay-register').click();await expect(O.locator('#pay-taken')).toHaveText('£50.00');
 await O.locator('#pay-documents').click();await expect(O.locator('#pay-message')).toContainText('Unknown Person');
 await O.locator('#pay-clear').click();await O.locator('#pay-service').setInputFiles(pick('s.csv','text/csv',Buffer.from(rows.replaceAll('Unknown Person','Jordan Example'))));await O.locator('#pay-register').click();await O.locator('#pay-documents').click();await expect(O.locator('#pay-message')).toContainText('1 drafts created');
 await O.goto(site+'office/records.html#payments');
 await expect(O.getByRole('heading',{name:'Payments',exact:true})).toBeVisible();
 for(let n=0;n<200&&!(await O.getByText('13 Dec 2026 to').count());n++){await save(O,Date.now()<Date.parse('2026-12-20')?'Later →':'← Earlier');await O.waitForTimeout(80);}
 await expect(O.getByRole('link',{name:'Jordan Example'})).toBeVisible();await D.goto(site+'portal/#pay');await expect(D.getByText('Your payments will show here each week.')).toBeVisible();
 await save(O,'1. Approve');await expect(O.locator('#p-alert')).toContainText('cannot see them yet');await save(O,'2. Publish to drivers');await expect(O.locator('#p-alert')).toContainText('Published');
 const [bank]=await Promise.all([O.waitForEvent('download'),save(O,'3. Download bank file')]);const text=require('node:fs').readFileSync(await bank.path(),'utf8');expect(text).toContain('"12345678","898.90","BLL-000001"');await o.shot('office-2-payments');
 // Driver sees it, asks, gets a reply, is paid
 await D.reload();await D.getByRole('link',{name:/Week 51/}).click();await expect(D.locator('.doc')).toContainText('£898.90');await expect(D.locator('.doc')).toContainText('£30.00 left to pay');await expect(D.locator('.doc')).toContainText('Payment statement');await expect(D.locator('.doc')).toContainText('Admin fee');await expect(D.locator('.doc')).not.toContainText('SELF-BILLING');await d.shot('driver-5-payment');
 await save(D,'Ask about this');await D.getByLabel('Your question *').fill('Can I see the damage photo?');await save(D,'Send');await expect(D.getByText('Waiting for a reply')).toBeVisible();
 await O.goto(site+'office/records.html#questions');await save(O,'Reply');await O.getByLabel('Your reply *').fill('Yes, press See photo on the deduction.');await save(O,'Send reply');await D.reload();await expect(D.getByText(/BESA: Yes, press/)).toBeVisible();
 await O.goto(site+'office/records.html#payments');await expect(O.getByRole('link',{name:'Jordan Example'})).toBeVisible();await save(O,'4. Mark as paid');await save(O,'Mark as paid');await expect(O.getByText('Paid',{exact:true}).last()).toBeVisible();await D.goto(site+'portal/#home');await expect(D.getByText('Paid',{exact:true})).toBeVisible();await d.shot('driver-6-home');
 for(const p of ['home','pay','documents','me','bank'])
 {await D.goto(site+'portal/#'+p);await D.waitForTimeout(150);expect(await D.evaluate(()=>document.documentElement.scrollWidth-innerWidth),p).toBeLessThanOrEqual(1);}
 await O.setViewportSize({width:390,height:844});for(const p of ['drivers','payments','deductions','agreements','driver/'+DRIVER]){await O.goto(site+'office/records.html#'+p);await O.waitForTimeout(250);expect(await O.evaluate(()=>document.documentElement.scrollWidth-innerWidth),p).toBeLessThanOrEqual(1);}
 expect(o.errors).toEqual([]);expect(d.errors).toEqual([]);
});

test('incident, training, announcement, equipment, rates and a test driver',async({browser})=>{
 test.setTimeout(120000);
 const o=await open(browser,ADMIN,'aal2','sb-xyicnwfwsmbfcputqrbn-auth-token',{width:1400,height:950}),d=await open(browser,USER,'aal1','besa-driver',{width:390,height:844});
 o.page.setDefaultTimeout(8000);d.page.setDefaultTimeout(8000);const O=o.page,D=d.page,save=(p,name)=>p.getByRole('button',{name,exact:true}).click(),box=O.locator('dialog[open]');
 await O.goto(site+'office/records.html#announcements');await save(O,'New announcement');await box.getByLabel('Title *').fill('Icy roads');await box.getByLabel('Message *').fill('Leave more space today.');await box.getByLabel(/must confirm/).check();await save(O,'Publish now');await expect(O.getByRole('heading',{name:'Icy roads'})).toBeVisible();
 await O.goto(site+'office/records.html#training');await save(O,'Add training');await box.getByLabel('Title *').fill('Safe parking');await box.getByLabel('What drivers must read *').fill('Always use the handbrake and take the key with you.');await box.getByLabel(/^Questions/).fill('What do you take with you?\n- Nothing\n- The parcels');await save(O,'Save as draft');await expect(box.locator('.p-status')).toContainText('right one');
 await box.getByLabel(/^Questions/).fill('What do you take with you?\n- Nothing\n* The key');await save(O,'Save as draft');await save(O,'Publish');await expect(O.getByText('0 of 1 active drivers have passed.')).toBeVisible();await o.shot('office-3-training');
 await O.goto(site+'office/records.html#equipment');await save(O,'Add item');await box.getByLabel(/Label/).fill('Phone 12');await save(O,'Add');await save(O,'Give to driver');await box.getByLabel('Driver *').selectOption({label:'Jordan Example'});await save(O,'Save');await expect(O.getByText('With driver',{exact:true})).toBeVisible();
 await D.goto(site+'portal/');await expect(D.getByText('Icy roads')).toBeVisible();await expect(D.getByText('You have: Phone 12')).toBeVisible();await d.shot('driver-7-work');await save(D,'I have read this');await expect(D.getByText('Icy roads')).toBeHidden();
 await D.getByRole('link',{name:'Safety training'}).click();await D.getByRole('link',{name:'Safe parking'}).click();await D.getByLabel('Nothing').check();await save(D,'Send answers');await expect(D.getByText(/Not this time/)).toBeVisible();await D.getByLabel('The key').check();await d.shot('driver-8-training');await save(D,'Send answers');await expect(D.getByText('You passed with 100%.')).toBeVisible();
 await D.goto(site+'portal/#incident');await D.getByLabel('What kind?').selectOption('Van damage');await D.getByLabel('When did it happen? *').fill('2026-12-16T14:30');await D.getByLabel('Van registration').fill('EX12 AMP');await D.getByLabel('Where? *').fill('High Street, Maidstone');await D.getByLabel('What happened? *').fill('Scraped the rear corner on a bollard');await D.getByLabel('Photo 1').setInputFiles(pick('a.jpg','image/jpeg',jpg));await d.shot('driver-9-incident');await save(D,'Send report');await expect(D.locator('.p-status')).toContainText('INC1001');
 await O.goto(site+'office/records.html#incidents');await expect(O.getByText('INC1001')).toBeVisible();await o.shot('office-4-incidents');await save(O,'Deduct');await box.getByLabel('Total amount (£) *').fill('70');await save(O,'Create for approval');await expect(O.locator('#p-alert')).toContainText('created');await expect(O.getByText('Under review')).toBeVisible();
 await O.goto(site+'office/records.html#settings');await save(O,'Add a rate');await box.getByLabel('Amount (£) *').fill('20');await box.getByLabel(/Starts on/).fill('2026-01-04');await save(O,'Add');await expect(box.locator('.p-status')).toContainText('future');await box.getByLabel('Rate').selectOption('admin-fee');await box.getByLabel(/Starts on/).fill('2099-01-04');await save(O,'Add');await expect(O.getByText('Upcoming')).not.toHaveCount(0);await expect(O.getByText('admin@example.test')).toBeVisible();await o.shot('office-5-settings');
 await O.goto(site+'office/records.html#reports');await O.setViewportSize({width:390,height:844});for(const p of ['reports','incidents','training','announcements','equipment','settings']){await O.goto(site+'office/records.html#'+p);await O.waitForTimeout(250);expect(await O.evaluate(()=>document.documentElement.scrollWidth-innerWidth),p).toBeLessThanOrEqual(1);}
 for(const p of ['home','incident','training','news']){await D.goto(site+'portal/#'+p);await D.waitForTimeout(200);expect(await D.evaluate(()=>document.documentElement.scrollWidth-innerWidth),p).toBeLessThanOrEqual(1);}
 expect(o.errors).toEqual([]);expect(d.errors).toEqual([]);
});

test('a test driver gets a code from the office and can type it in',async({browser})=>{
 await db.query('insert into auth.users values($1,$2) on conflict do nothing',[TRY,'try@example.test']);
 const o=await open(browser,ADMIN,'aal2','sb-xyicnwfwsmbfcputqrbn-auth-token',{width:1400,height:950}),O=o.page;O.setDefaultTimeout(8000);
 await O.goto(site+'office/records.html#drivers');await O.getByRole('button',{name:'Add test driver'}).click();await O.getByLabel(/^Email/).fill('try@example.test');await O.getByRole('button',{name:'Create',exact:true}).click();await expect(O.locator('#p-alert')).toContainText('Test driver ready');await O.getByRole('link',{name:'Test One'}).click();await O.getByRole('button',{name:'Get sign-in code'}).click();await expect(O.locator('dialog[open]')).toContainText('123456');await O.getByRole('button',{name:'Done'}).click();
 const page=await (await browser.newContext({viewport:{width:390,height:844}})).newPage();let sent;await page.route('**/auth/v1/verify**',r=>{sent=r.request().postDataJSON();return r.fulfill({status:403,headers:{'access-control-allow-origin':'*'},json:{code:'otp_expired',message:'x'}});});
 await page.goto(site+'portal/');await page.getByLabel('Email address *').fill('Try@example.test');await page.getByRole('button',{name:'I already have a code'}).click();await page.getByLabel('Code *').fill('123 456');await page.getByRole('button',{name:'Sign in'}).click();await expect(page.locator('.p-status')).toContainText('did not work');expect(sent.token).toBe('123456');expect(sent.email).toBe('try@example.test');expect(o.errors).toEqual([]);
});

test('overview, new driver, typed payment, scores and help',async({browser})=>{
 test.setTimeout(90000);
 const o=await open(browser,ADMIN,'aal2','sb-xyicnwfwsmbfcputqrbn-auth-token',{width:1400,height:950}),d=await open(browser,USER,'aal1','besa-driver',{width:390,height:844}),O=o.page,D=d.page,box=O.locator('dialog[open]'),save=n=>O.getByRole('button',{name:n,exact:true}).click();
 O.setDefaultTimeout(8000);D.setDefaultTimeout(8000);
 await O.goto(site+'office/records.html');await expect(O.getByRole('heading',{name:'Overview'})).toBeVisible();await o.shot('office-6-overview');await save('Active');await expect(O.getByText('Showing: Active drivers')).toBeVisible();await expect(O.getByRole('link',{name:'Jordan Example'})).toBeVisible();
 await save('Add new driver');await box.getByLabel('First name *').fill('Robin');await box.getByLabel('Last name *').fill('Sample');await box.getByLabel('Email *').fill('robin@example.test');await db.query('insert into auth.users values($1,$2) on conflict do nothing',['d3333333-3333-4333-8333-333333333333','robin@example.test']);await save('Add driver');await expect(O.locator('#p-alert')).toContainText('Robin Sample added');
 await O.goto(site+'office/records.html#payments');await save('← Earlier');await save('New payment');await box.getByLabel('Driver *').selectOption({label:'Jordan Example'});await box.getByLabel(/Standard route/).fill('5');await box.getByLabel('Extra pay: what for?').fill('Van wash');await box.getByLabel('Extra pay (£)',{exact:true}).fill('10');await o.shot('office-7-new-payment');await save('Create draft');await expect(O.locator('#p-alert')).toContainText('Draft created');await expect(O.getByText('£683.50').first()).toBeVisible();
 await O.goto(site+'office/records.html#performance');await O.getByLabel('Weekly performance file').setInputFiles(pick('s.csv','text/csv',Buffer.from('Delivery Associate,DCR,Packages\nJordan Example,99.1%,812\nNobody Known,90%,3\n')));await expect(O.locator('#p-alert')).toContainText('Not matched: Nobody Known');await expect(O.getByText('99.1%')).toBeVisible();
 await O.goto(site+'office/records.html#agreements');await O.getByLabel('Agreement PDFs').setInputFiles([pick('01 Drug policy.pdf','application/pdf',pdf),pick('02 Self-billing agreement.pdf','application/pdf',pdf)]);await expect(O.locator('#p-alert')).toContainText('2 drafts added');await expect(O.getByText('Drug policy')).toBeVisible();
 await O.goto(site+'office/records.html#driver/'+DRIVER);await expect(O.getByRole('heading',{name:'Performance'})).toBeVisible();await O.goto(site+'office/records.html#settings');await expect(O.getByRole('heading',{name:'Pay items'})).toBeVisible();await O.goto(site+'office/records.html#help');await expect(O.getByText('When will I see my pay?')).toBeVisible();
 await D.goto(site+'portal/#help');await D.getByText('When will I see my pay?').click();await expect(D.getByText(/once the office publishes/)).toBeVisible();await D.goto(site+'portal/#scores');await expect(D.getByText('812')).toBeVisible();
 await O.setViewportSize({width:390,height:844});for(const p of ['overview','performance','help']){await O.goto(site+'office/records.html#'+p);await O.waitForTimeout(300);expect(await O.evaluate(()=>document.documentElement.scrollWidth-innerWidth),p).toBeLessThanOrEqual(1);}
 expect(o.errors).toEqual([]);expect(d.errors).toEqual([]);
});
