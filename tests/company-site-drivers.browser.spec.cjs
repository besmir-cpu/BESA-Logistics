const {test,expect}=require('@playwright/test');
const home=process.env.BESA_PRODUCTION_URL||'http://127.0.0.1:4173/dist/company-site/';
const drivers=new URL('drivers/',home).href;
for(const width of [360,768,1440])test(`driver page, confirmed offer and contacts at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:width===360?640:900});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(drivers);
 await expect(page.getByRole('heading',{level:1})).toHaveText('Delivery driver jobsAylesford, Kent');
 await expect(page.locator('.driver-rate')).toHaveText(/£140\.40base day rate from 3 January 2027 · plus VAT where applicable/);
 if(width===360){
  await expect(page.locator('.driver-rate')).toBeInViewport({ratio:1});
  const apply=page.locator('.hero-actions').getByRole('link',{name:'Apply to drive',exact:true});
  await expect(apply).toBeInViewport({ratio:1});
  await apply.click();
  await expect(page).toHaveURL(/#apply$/);
  await expect(page.getByRole('form',{name:'Driver interest form'})).toBeInViewport();
  await expect(page.locator('.recruitment-mobile-actions')).toBeHidden();
 }
 for(const label of ['Modern 2026 automatic vans','No vehicle insurance costs','No delivery fuel costs','Paid training','A friendly, supportive team','Free accountancy benefits'])await expect(page.getByRole('heading',{name:label,exact:true})).toBeVisible();
 if(width<=800)await expect(page.locator('.driver-hero-photo')).toBeHidden();else await expect(page.locator('.driver-hero-photo')).toBeVisible();
 await expect(page.locator('.driver-story-photo')).toBeVisible();
 for(const img of await page.locator('.delivery-photo img').all()){if(!await img.isVisible())continue;await img.scrollIntoViewIfNeeded();await expect.poll(()=>img.evaluate(e=>e.complete&&e.naturalWidth>0)).toBe(true);}
 await expect(page.locator('form[name="driver-application"]')).toBeVisible();
 expect(await page.locator('input[type="file"]').count()).toBe(0);
 await expect(page.locator('.application-contact a').first()).toHaveAttribute('href',/^https:\/\/wa\.me\/447477177362\?text=/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 expect(errors).toEqual([]);
});
test('driver interest validates required details and posts only to its own form handler',async({page})=>{
 let submitted;await page.route('**/drivers/thanks/',async route=>{
  const request=route.request();if(request.method()!=='POST')return route.continue();
  submitted=new URLSearchParams(request.postData());await route.fulfill({status:303,headers:{location:new URL('thanks/',drivers).href},body:''});
 });
 await page.goto(drivers);await page.locator('.driver-interest-form button').click();expect(submitted).toBeUndefined();
 await page.locator('#driver-name').fill('BESA website validation test');
 await page.locator('#driver-mobile').fill('07700 900123');await page.locator('#driver-postcode').fill('ME20');await page.locator('#driver-start').selectOption({label:'Within two weeks'});
 await page.locator('.driver-interest-form button').click();expect(submitted).toBeUndefined();
 await page.locator('#driver-privacy').check();await page.locator('.driver-interest-form button').click();
 await expect(page).toHaveURL(new URL('thanks/',drivers).href);await expect(page.getByRole('heading',{level:1})).toHaveText('Thanks for getting in touch.');
 expect(submitted.get('form-name')).toBe('driver-application');expect(submitted.get('subject')).toContain('BESA website validation test — 07700 900123');expect(submitted.get('mobile')).toBe('07700 900123');expect(submitted.get('whatsapp-contact')).toBe('https://wa.me/447700900123');expect(submitted.get('email')).toBe('');expect(submitted.get('contact-preference')).toBe('WhatsApp');expect(submitted.get('postcode-area')).toBe('ME20');expect(submitted.get('privacy-notice-read')).toBe('yes');
 expect([...submitted.keys()]).not.toContain('password');expect(submitted.get('landing-path')).toContain('/drivers/');
});

// Exercise the recruitment funnel without sending a real enquiry or WhatsApp message.
test('campaign source survives homepage navigation and is included in an enquiry',async({page})=>{
 let submitted;await page.route('**/drivers/thanks/',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  submitted=new URLSearchParams(route.request().postData());
  await route.fulfill({status:303,headers:{location:new URL('thanks/',drivers).href},body:''});
 });
 await page.goto(home+'?utm_source=facebook&utm_medium=social&utm_campaign=kent_drivers&email=do-not-capture@example.test&fbclid=do-not-capture');
 await page.locator('.hero-actions').getByRole('link',{name:'Apply to drive',exact:true}).click();
 await expect(page).toHaveURL(/utm_source=facebook/);
 expect(new URL(page.url()).searchParams.has('email')).toBe(false);
 expect(new URL(page.url()).searchParams.has('fbclid')).toBe(false);
 await page.locator('#driver-name').fill('BESA campaign validation test');await page.locator('#driver-mobile').fill('07700 900123');
 await page.locator('#driver-postcode').fill('ME20');await page.locator('#driver-start').selectOption({label:'Within two weeks'});
 await page.locator('#driver-privacy').check();await page.locator('.driver-interest-form button').click();
 await expect(page).toHaveURL(new URL('thanks/',drivers).href);
 expect(submitted.get('utm_source')).toBe('facebook');expect(submitted.get('utm_campaign')).toBe('kent_drivers');
 expect(submitted.get('landing-path')).toBe(new URL(home).pathname);
 expect(submitted.toString()).not.toContain('do-not-capture');
});
test('optional email and experience can be included and invalid phone is rejected',async({page})=>{
 await page.goto(drivers);await page.locator('#driver-name').fill('BESA optional fields test');
 await page.locator('#driver-mobile').fill('not-a-phone');await page.locator('#driver-postcode').fill('ME20');
 await page.locator('#driver-start').selectOption({label:'Within two weeks'});await page.locator('#driver-privacy').check();
 expect(await page.locator('form[name="driver-application"]').evaluate(form=>form.checkValidity())).toBe(false);
 await page.locator('#driver-mobile').fill('+44 7700 900123');
 await expect(page.locator('input[name="whatsapp-contact"]')).toHaveValue('https://wa.me/447700900123');
 await page.locator('.application-extra summary').click();await page.locator('#driver-email').fill('optional@example.test');
 await page.locator('#driver-source').selectOption({label:'Recommended by someone'});
 expect(await page.locator('form[name="driver-application"]').evaluate(form=>form.checkValidity())).toBe(true);
 await expect(page.locator('[data-driver-whatsapp]').first()).toHaveAttribute('href',/text=.*Aylesford/);
});
test('the initial application still works with JavaScript disabled',async({browser})=>{
 const context=await browser.newContext({javaScriptEnabled:false});const page=await context.newPage();let submitted;
 await page.route('**/drivers/thanks/',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  submitted=new URLSearchParams(route.request().postData());await route.fulfill({status:303,headers:{location:new URL('thanks/',drivers).href},body:''});
 });
 await page.goto(drivers);await page.locator('#driver-name').fill('BESA no-JS validation test');await page.locator('#driver-mobile').fill('07700 900123');
 await page.locator('#driver-postcode').fill('ME20');await page.locator('#driver-start').selectOption({label:'Within two weeks'});await page.locator('#driver-privacy').check();
 await page.locator('.driver-interest-form button').click();await expect(page).toHaveURL(new URL('thanks/',drivers).href);
 expect(submitted.get('form-name')).toBe('driver-application');expect(submitted.get('mobile')).toBe('07700 900123');await context.close();
});
