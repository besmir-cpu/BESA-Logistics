const {test,expect}=require('@playwright/test');
const url=process.env.BESA_WORKSPACE_URL||'http://127.0.0.1:4173';
test.use({viewport:{width:1366,height:800}});
// Pages send signed-out visitors to the sign-in form, so these tests hold a session.
const signIn=page=>page.addInitScript(()=>{window.besaClient={auth:{getSession:async()=>({data:{session:{access_token:'x',user:{id:'synthetic',email:'admin@example.test'}}},error:null})}};});
test.beforeEach(({page})=>signIn(page));
test('On a phone the menu opens, moves between pages and closes with Escape',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(url+'/payroll.html',{waitUntil:'domcontentloaded'});
  const menu=page.locator('.shell-side'),open=page.getByRole('button',{name:'Open menu'});
  await expect(menu).toBeHidden();await open.click();await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();await expect(open).toBeFocused();
  await open.click();await menu.getByRole('link',{name:'Pay'}).click();
  await expect(page).toHaveURL(/records.html#payments/);await expect(page.locator('.shell-tabs [aria-current]')).toHaveText('Invoices');
  await page.locator('.shell-tabs').getByText('Build pay').click();await expect(page).toHaveURL(/records.html#buildpay/);
});
test('Old page addresses still lead somewhere useful',async({page})=>{
  await page.goto(url+'/rota.html');await expect(page).toHaveURL(/records.html#rota$/);
  await page.goto(url+'/payments.html');await expect(page).toHaveURL(/payroll.html$/);
  await page.goto(url+'/payment-tracker.html');await expect(page).toHaveURL(/payroll.html$/);
  await page.goto(url+'/recruitment.html');await expect(page).toHaveURL(/records.html#drivers$/);
});
