const {test,expect}=require('@playwright/test');
const url=process.env.BESA_WORKSPACE_URL||'http://127.0.0.1:4173';
test.use({viewport:{width:1366,height:800}});
test('Rota and Van Allocation keep the sidebar and grid responsive',async({page})=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url+'/rota.html',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#sheet-body tr').first()).toBeVisible({timeout:20000});
  await expect(page.locator('.besa-standalone-sidebar')).toBeVisible();
  await expect(page.locator('#besa-draft-bar')).toBeVisible();
  await page.locator('#next-4').click();
  await expect(page.locator('#range-title')).toContainText('W');
  await page.locator('#show-vans-tab').click();
  await expect(page.locator('#vans-tab-panel')).toBeVisible();
  await expect(page.locator('.besa-standalone-sidebar a[data-standalone-page="vans"]')).toHaveAttribute('aria-current','page');
  await page.locator('#show-rota-tab').click();
  await expect(page.locator('#rota-tab-panel')).toBeVisible();
  await expect(page.locator('#besa-speed-button')).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('Payment Tracker draft edits survive failed secure load without backend migration',async({page})=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url+'/payment-tracker.html',{waitUntil:'domcontentloaded'});
  const cell=page.locator('[data-row="3"][data-col="4"]');
  await expect(cell).toBeVisible({timeout:15000});
  await cell.click();
  await page.keyboard.type('23');
  await expect(page.locator('#total-routes')).toHaveText('23');
  await page.getByRole('button',{name:'Load saved'}).click();
  await expect(page.locator('.besa-draft-message')).toContainText(/sign|connection|setup|administrator|load|installed|failed|unavailable/i,{timeout:20000});
  await expect(page.locator('#total-routes')).toHaveText('23');
  expect(errors).toEqual([]);
});
test('Navigation prefetch does not remove office sidebar on mobile',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(url+'/rota.html',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#sheet-body tr').first()).toBeVisible({timeout:20000});
  await expect(page.locator('.besa-standalone-sidebar nav')).toBeVisible();
  await page.locator('.besa-standalone-sidebar a[data-standalone-page="tracker"]').click();
  await expect(page).toHaveURL(/payment-tracker.html/);
  await expect(page.locator('.besa-standalone-sidebar nav')).toBeVisible();
  await expect(page.locator('#payment-grid')).toBeVisible();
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
