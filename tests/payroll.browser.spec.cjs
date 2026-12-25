const {test,expect}=require('@playwright/test');
const base=process.env.BESA_PLATFORM_URL||'http://127.0.0.1:4173/';
const head='Date,Delivery Associate,Route,Service Type,Shipments Delivered,Excluded?\n';
const day=n=>String(13+n)+'/12/2026';
const service=()=>head+Array.from({length:7},(_,i)=>day(i)+',Synthetic Cover,CX'+i+','+(i===1?'Ride Along':'Standard Parcel')+',100,No').join('\n')+'\n'+day(0)+',Synthetic Two,CX8,Standard Parcel,90,No\n'+day(1)+',Synthetic Two,CX9,Standard Parcel,90,No\n';
const entries='Driver,Type,Date,Amount,Hours,Reason,Evidence,Mentor\nSynthetic Two,Van damage balance,,250,,Rear panel dent,RPT-1,\nSynthetic New,Ridealong,14/12/2026,,,,,Synthetic Cover\n';
const file=(name,text)=>({name,mimeType:'text/csv',buffer:Buffer.from(text)});
async function open(page){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.addInitScript(()=>{window.besaClient={auth:{getSession:async()=>({data:{session:{access_token:'x',user:{id:'synthetic',email:'admin@example.test'}}},error:null})}};});
 await page.goto(base+'payroll.html');await page.locator('#pay-week').fill('2026-12-13');await page.locator('#pay-week').blur();return errors;
}
test('a week is calculated, explained and carried over',async({page})=>{
 const errors=await open(page);
 await page.locator('#pay-service').setInputFiles(file('service.csv',service()));
 await expect(page.locator('#pay-total')).toHaveText('£1,239.30');
 await page.locator('#pay-entries').setInputFiles(file('entries.csv',entries));
 await expect(page.locator('#pay-total')).toHaveText('£1,309.68');
 await page.getByRole('button',{name:'Synthetic Two'}).click();
 await expect(page.locator('#pay-statement')).toContainText('Rear panel dent');
 await expect(page.locator('#pay-statement')).toContainText('£203.38 still to pay');
 await expect(page.locator('#pay-statement')).toContainText('£228.78');
 await page.locator('#pay-close').click();
 const [carry]=await Promise.all([page.waitForEvent('download'),page.locator('#pay-carry').click()]);
 expect(require('node:fs').readFileSync(await carry.path(),'utf8')).toContain('"203.38"');
 const [sheet]=await Promise.all([page.waitForEvent('download'),page.locator('#pay-export').click()]);
 expect(require('node:fs').readFileSync(await sheet.path(),'utf8')).toContain('DRAFT - not for payment');
 expect(errors).toEqual([]);
});
test('the wrong week is refused and leaves nothing loaded',async({page})=>{
 await open(page);
 await page.locator('#pay-service').setInputFiles(file('old.csv',service().replaceAll('/12/2026','/11/2026')));
 await expect(page.locator('#pay-message')).toContainText('Wrong week');
 await expect(page.locator('#pay-results')).toBeHidden();
});
test('a partial week cannot be exported',async({page})=>{
 await open(page);
 await page.locator('#pay-service').setInputFiles(file('part.csv',head+'13/12/2026,Synthetic Two,CX1,Standard Parcel,10,No\n'));
 await expect(page.locator('#pay-verdict')).toContainText('to fix');await expect(page.locator('#pay-export')).toBeDisabled();
});
test('unknown headings can be matched by hand and a draft restores',async({page})=>{
 await open(page);
 await page.locator('#pay-service').setInputFiles(file('odd.csv',service().replace('Delivery Associate','Person')));
 await page.locator('#pay-map select').first().selectOption({label:'Person'});await page.getByRole('button',{name:'Use these columns'}).click();
 await expect(page.locator('#pay-total')).toHaveText('£1,239.30');
 await page.evaluate(()=>{const d=JSON.parse(JSON.stringify(window.besaDraftAPI.snapshot()));document.getElementById('pay-clear').click();window.besaDraftAPI.restore(d);});
 await expect(page.locator('#pay-total')).toHaveText('£1,239.30');
});
test('fits a phone without sideways page scrolling',async({page})=>{
 await page.setViewportSize({width:390,height:844});await open(page);
 await page.locator('#pay-service').setInputFiles(file('service.csv',service()));
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
