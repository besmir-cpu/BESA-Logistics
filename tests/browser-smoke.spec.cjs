const {test,expect}=require('@playwright/test');
const url=process.env.BESA_WORKSPACE_URL||'http://127.0.0.1:4173';
test.use({viewport:{width:1366,height:800}});
// Pages send signed-out visitors to the sign-in form, so these tests hold a session.
const signIn=page=>page.addInitScript(()=>{window.besaClient={auth:{getSession:async()=>({data:{session:{access_token:'x',user:{id:'synthetic',email:'admin@example.test'}}},error:null})}};});
test.beforeEach(({page})=>signIn(page));
test('Rota and Van Allocation keep the sidebar and grid responsive',async({page})=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url+'/rota.html',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#sheet-body tr').first()).toBeVisible({timeout:20000});
  await expect(page.locator('.shell-side')).toBeVisible();
  await expect(page.locator('#besa-draft-bar')).toBeVisible();
  await page.locator('#next-4').click();
  await expect(page.locator('#range-title')).toContainText('W');
  await page.locator('.shell-tabs').getByText('Van allocation').click();
  await expect(page.locator('#vans-tab-panel')).toBeVisible();
  await expect(page.locator('.shell-tabs a').last()).toHaveAttribute('aria-current','page');
  await page.locator('.shell-tabs').getByText('Rota',{exact:true}).click();
  await expect(page.locator('#rota-tab-panel')).toBeVisible();
  await expect(page.locator('#besa-speed-button')).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('On a phone the menu opens, moves between pages and closes with Escape',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(url+'/rota.html',{waitUntil:'domcontentloaded'});
  const menu=page.locator('.shell-side'),open=page.getByRole('button',{name:'Open menu'});
  await expect(menu).toBeHidden();await open.click();await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();await expect(open).toBeFocused();
  await open.click();await menu.getByRole('link',{name:'Pay'}).click();
  await expect(page).toHaveURL(/records.html#payments/);await expect(page.locator('.shell-tabs [aria-current]')).toHaveText('Invoices');
  await page.locator('.shell-tabs').getByText('Work out pay').click();await expect(page).toHaveURL(/payroll.html/);
});
test('Old page addresses still lead somewhere useful',async({page})=>{
  await page.goto(url+'/payments.html');await expect(page).toHaveURL(/payroll.html$/);
  await page.goto(url+'/payment-tracker.html');await expect(page).toHaveURL(/payroll.html$/);
  await page.goto(url+'/recruitment.html');await expect(page).toHaveURL(/records.html#drivers$/);
});
test('Synthetic 400-driver rota renders without a major desktop freeze',async({page})=>{
  await page.goto(url+'/rota.html',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#sheet-body tr').first()).toBeVisible({timeout:20000});
  const milliseconds=await page.evaluate(()=>{
    const drivers=Array.from({length:400},(_,i)=>({
      id:'test-'+(i+1),name:'Synthetic Driver '+String(i+1).padStart(3,'0'),licence:i%2?'Auto':'Manual'
    }));
    const synthetic={schema:1,start:'2026-10-11',drivers,shifts:[],daily:[],calendar:[],nextId:400};
    const started=performance.now();
    window.besaDraftAPI.restore(synthetic);
    return performance.now()-started;
  });
  console.log('SYNTHETIC_400_DRIVER_ROTA_RENDER_MS='+Math.round(milliseconds));
  await expect(page.locator('#sheet-body tr.driver-row')).toHaveCount(400);
  // CI desktop threshold, not an Android guarantee. Log before tightening.
  expect(milliseconds).toBeLessThan(3000);
});
