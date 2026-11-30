const {test,expect}=require('@playwright/test');
const home=process.env.BESA_PRODUCTION_URL||'http://127.0.0.1:4173/dist/company-site/';
for(const width of [360,768,1440,1920])test(`production layout, photos and enquiry form at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:width===360?640:900});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(home);
 if(process.env.BESA_SCREENSHOT_DIR)await page.screenshot({path:process.env.BESA_SCREENSHOT_DIR+'/besa-'+width+'.png',fullPage:true});
 await expect(page.getByRole('heading',{level:1})).toHaveText('BESA Logistics.Delivering with care.');
 expect(await page.getByRole('heading',{level:1}).innerText()).toMatch(/BESA Logistics\.\s+Delivering\s+with care\./);
 await expect(page.locator('.home-hero')).toContainText('OFFICIAL AMAZON DELIVERY SERVICE PARTNER');
 await expect(page.locator('.hero-description')).toContainText('Aylesford, Kent');
 await expect(page.locator('.home-route')).toContainText('Start at the Aylesford delivery station');
 await expect(page.locator('.home-mobile-offer')).toBeVisible();
 await expect(page.locator('.home-route img')).toHaveAttribute('src','./images/route-preparation.jpg');
 const heroImage=page.locator('.home-hero-photo img');
 await expect(heroImage).toHaveAttribute('src','./images/besa-prime-van-front.jpg');
 if(width<=768){
  const frame=await heroImage.boundingBox();
  expect(frame.width/frame.height).toBeCloseTo(1.5,1);
 }
 if(width<=768){
  await expect(page.locator('.home-mobile-offer')).toBeInViewport({ratio:1});
  await expect(page.locator('.hero-actions').getByRole('link',{name:'Apply to drive'})).toBeInViewport({ratio:1});
 }
 await expect(page.locator('#approach')).toContainText('Fatigue, illness or an unsafe delivery stop');
 if(width>=1440){
  const contentWidth=await page.locator('.home-hero-grid').evaluate(e=>{const s=getComputedStyle(e);return e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight);});
  expect(contentWidth).toBeGreaterThanOrEqual(width*.78);
 }
 for(const img of await page.locator('.delivery-photo img').all()){
  await img.scrollIntoViewIfNeeded();
  await expect(img).toBeVisible();
  await expect.poll(()=>img.evaluate(e=>e.complete&&e.naturalWidth>0)).toBe(true);
 }
 await expect(page.locator('form[name="besa-contact"]')).toBeVisible();
 expect(await page.locator('input[type=file]').count()).toBe(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 expect(errors).toEqual([]);
});

test('general driver enquiries include a required contact number in the notification',async({page})=>{
 let submitted;
 await page.route(new URL('/thanks',home).href,async route=>{
  if(route.request().method()!=='POST')return route.continue();
  submitted=new URLSearchParams(route.request().postData());
  await route.fulfill({status:303,headers:{location:new URL('thanks/',home).href},body:''});
 });
 await page.goto(home);
 const form=page.locator('form[name="besa-contact"]');
 await form.locator('[name="name"]').fill('BESA contact validation test');
 await form.locator('[name="email"]').fill('test@example.test');
 await form.locator('[name="message"]').fill('Synthetic website validation only.');
 await form.locator('[name="interest"]').selectOption('General enquiry');
 expect(await form.evaluate(e=>e.checkValidity())).toBe(true);
 await form.locator('[name="interest"]').selectOption('Driver opportunities');
 await expect(form.locator('[name="mobile"]')).toHaveJSProperty('required',true);
 await expect(form.locator('[data-mobile-requirement]')).toHaveText('(required)');
 await form.getByRole('button',{name:'Send message'}).click();
 expect(submitted).toBeUndefined();
 await form.locator('[name="mobile"]').fill('07700 900123');
 await form.getByRole('button',{name:'Send message'}).click();
 await expect(page).toHaveURL(new URL('thanks/',home).href);
 expect(submitted.get('form-name')).toBe('besa-contact');
 expect(submitted.get('subject')).toBe('BESA website enquiry — BESA contact validation test — 07700 900123');
 expect(submitted.get('mobile')).toBe('07700 900123');
 expect(submitted.get('whatsapp-contact')).toBe('https://wa.me/447700900123');
});
