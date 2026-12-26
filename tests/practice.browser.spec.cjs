// The practice copy must work by itself, never contact the live database and never touch a real sign-in.
const {test,expect}=require('@playwright/test'),site=process.env.BESA_PRODUCTION_URL;test.skip(!site,'needs the built website');
test('the practice copy runs by itself, for the office and for a driver',async({page})=>{
 test.setTimeout(120000);const errors=[],outside=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.on('request',r=>{if(!r.url().startsWith(site)&&!/^(data|blob):|fonts\.g/.test(r.url()))outside.push(r.url());});
 // The home page must fill in even when its script arrives late, as it does on a slow phone.
 await page.route('**/office/operations/home.mjs',async r=>{await new Promise(done=>setTimeout(done,3000));await r.continue();});
 await page.goto(site);await page.evaluate(()=>localStorage.setItem('sb-xyicnwfwsmbfcputqrbn-auth-token','real'));await page.goto(site+'practice/');const inside=page.frameLocator('#frame');
 await expect(inside.getByRole('heading',{name:'Needs you'})).toBeVisible({timeout:90000});await expect(inside.getByText('Drivers short today')).toBeVisible({timeout:15000});await inside.locator('.shell-side nav').getByText('Rota').click();await expect(inside.getByText('Fix before they leave')).toBeVisible();await inside.getByRole('button',{name:/^Give .* instead$/}).click();await expect(inside.getByText('MOT has ended')).toHaveCount(1);
 await page.getByRole('button',{name:'Driver’s phone'}).click();await expect(inside.getByText('Hello Aaron')).toBeVisible();await inside.getByRole('link',{name:'My days',exact:true}).click();await expect(inside.getByRole('heading',{name:'My days'})).toBeVisible();
 expect(await page.evaluate(()=>localStorage.getItem('sb-xyicnwfwsmbfcputqrbn-auth-token'))).toBe('real');expect(outside).toEqual([]);expect(errors).toEqual([]);
});
