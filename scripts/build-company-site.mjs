import {cpSync,readFileSync,writeFileSync,mkdirSync,existsSync,rmSync,readdirSync,statSync} from 'node:fs';
import {resolve,sep,extname} from 'node:path';
// Publish an explicit allowlist. Source, migrations, tests and recovery files
// never enter the website package. Rebuilds remove obsolete public assets.
const source=resolve('company-site'), output=resolve('dist/company-site');
if(!output.startsWith(resolve('dist')+sep))throw Error('Invalid website output directory');
rmSync(output,{recursive:true,force:true});
mkdirSync(output,{recursive:true});
for(const name of ['styles.css','home.css','recruitment.css','recruitment.js','site.js','site-config.js','favicon.svg','images'])cpSync(`${source}/${name}`,`${output}/${name}`,{recursive:true});
for(const name of ['_headers','_redirects','robots.txt','sitemap.xml'])cpSync(`${source}/hosting/${name}`,`${output}/${name}`);
function buildPublicPage(path,route){
 const html=readFileSync(`${source}/${path}`,'utf8')
 .replace(/\s*<meta name="robots" content="noindex,nofollow">/,'')
 .replace(/\s*<div class="preview-banner"[\s\S]*?<\/div>/,'')
 .replace('Independent company website preview','UK final-mile delivery')
 .replace(/<div class="contact-placeholder" id="contact-placeholder"(?: hidden)?>[\s\S]*?<\/div>/,readFileSync(`${source}/hosting/contact-form.html`,'utf8'))
 .replace('</head>','  <link rel="canonical" href="https://besalogistics.co.uk'+route+'">\n  <meta property="og:url" content="https://besalogistics.co.uk'+route+'">\n</head>');
 const destination=resolve(output,path);mkdirSync(resolve(destination,'..'),{recursive:true});writeFileSync(destination,html);
}
for(const [path,route] of [['index.html','/'],['drivers/index.html','/drivers/'],['privacy/index.html','/privacy/']])buildPublicPage(path,route);
mkdirSync(`${output}/drivers/thanks`,{recursive:true});writeFileSync(`${output}/drivers/thanks/index.html`,readFileSync(`${source}/drivers/thanks/index.html`,'utf8').replace('Independent company website preview','UK final-mile delivery'));
// The page a visitor gets for a wrong address keeps the normal menu and ways to apply.
const shell=readFileSync(`${output}/privacy/index.html`,'utf8').replaceAll('"../','"/').replaceAll('"./','"/').replace(/\s*<link rel="canonical"[^>]*>|\s*<meta property="og:url"[^>]*>/g,'').replace(/<meta name="description"[^>]*>/,'<meta name="robots" content="noindex">');
const plainPage=(title,message)=>shell.replace(/<title>[\s\S]*?<\/title>/,`<title>${title} | BESA Logistics</title>`).replace(/<main[\s\S]*<\/main>/,`<main id="main" class="section"><div class="container"><h1>${title}</h1><p>${message}</p><div class="hero-actions"><a class="button button-primary" href="/drivers/#apply">Apply to drive</a> <a class="text-link" href="/">Go to the homepage</a></div></div></main>`);
for(const [name,title,message] of [['thanks','Thank you','Your message has been sent. The BESA team will reply soon.'],['404','Page not found','That page does not exist or has moved.']]){
 writeFileSync(`${output}/${name}.html`,plainPage(title,message));
}
const office=resolve(output,'office'),onboarding=resolve(output,'onboarding');
mkdirSync(office,{recursive:true});mkdirSync(onboarding,{recursive:true});
for(const name of ['index.html','app.js','config.js','styles.css','besa-theme.css','rota.html','payments.html','payment-tracker.html','payroll.html','records.html','recruitment.html'])cpSync(name,resolve(office,name));
function copyAssets(folder){
  for(const item of readdirSync(folder)){
    const path=resolve(folder,item);
    if(statSync(path).isDirectory()){copyAssets(folder+'/'+item);continue;}
    if(!['.js','.mjs','.css','.svg','.woff2'].includes(extname(item))||/\.test\.|\.spec\./.test(item))continue;
    const destination=resolve(office,folder,item);mkdirSync(resolve(destination,'..'),{recursive:true});cpSync(path,destination);
  }
}
for(const folder of ['operations','rota','payments','payroll','platform'])copyAssets(folder);
mkdirSync(resolve(office,'driver'),{recursive:true});cpSync('driver/portal.css',resolve(office,'driver/portal.css'));
mkdirSync(resolve(office,'vendor'),{recursive:true});
cpSync('node_modules/@supabase/supabase-js/dist/umd/supabase.js',resolve(office,'vendor/supabase.js'));
cpSync('vendor/exceljs.min.js',resolve(office,'vendor/exceljs.min.js'));
cpSync('vendor/LICENSES.txt',resolve(office,'vendor/LICENSES.txt'));
// The first registration form lived here. Its links have all expired; drivers now register in the portal.
writeFileSync(resolve(onboarding,'index.html'),plainPage('This form has moved','Please ask your BESA contact for a new registration link.'));
const portal=resolve(output,'portal');mkdirSync(portal,{recursive:true});
for(const name of ['index.html','portal.js','setup.js','work.js','portal.css'])cpSync('portal/'+name,resolve(portal,name));
for(const name of ['ui.mjs','document.mjs','document.css'])cpSync('platform/'+name,resolve(portal,name));
cpSync('node_modules/@supabase/supabase-js/dist/umd/supabase.js',resolve(portal,'supabase.js'));
// Document viewer and signature page, shared by the office and the driver portal.
const signing=resolve(output,'signing');mkdirSync(signing,{recursive:true});
for(const [from,to] of [['signing/signing.mjs','signing.mjs'],['node_modules/pdfjs-dist/legacy/build/pdf.min.mjs','pdf.min.mjs'],['node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs','pdf.worker.min.mjs'],['node_modules/pdf-lib/dist/pdf-lib.esm.min.js','pdf-lib.mjs'],['node_modules/@fontsource/great-vibes/files/great-vibes-latin-400-normal.woff2','great-vibes-latin-400-normal.woff2'],['node_modules/@fontsource/great-vibes/files/great-vibes-latin-ext-400-normal.woff2','great-vibes-latin-ext-400-normal.woff2']])cpSync(from,resolve(signing,to));
writeFileSync(resolve(signing,'LICENSES.txt'),['pdfjs-dist/LICENSE','pdf-lib/LICENSE.md','@fontsource/great-vibes/LICENSE'].map(f=>f+'\n\n'+readFileSync('node_modules/'+f,'utf8')).join('\n\n---\n\n'));
for (const heroImage of ['besa-prime-van-front.jpg', 'besa-prime-van-front-768.jpg']) {
  if (!existsSync(`${output}/images/${heroImage}`)) throw Error(`Missing homepage hero image: ${heroImage}`);
}
console.log(`Production website built at ${output}; company, office and onboarding served directly by Netlify.`);
// The practice copy: the same office and driver pages, with a small database of made-up people inside the browser.
const practice=resolve(output,'practice'),pglite='node_modules/@electric-sql/pglite/dist';mkdirSync(resolve(practice,'db'),{recursive:true});
for(const name of ['index.html','practice.mjs','practice.css','server.mjs','seed.mjs','inside.js'])cpSync('practice/'+name,resolve(practice,name));
for(const name of readdirSync(pglite))if(/^(pglite\.(wasm|data)|initdb\.wasm|index\.js|chunk-[A-Z0-9]+\.js)$/.test(name))cpSync(pglite+'/'+name,resolve(practice,'db',name));
cpSync('node_modules/@electric-sql/pglite/LICENSE',resolve(practice,'db/LICENSE'));
for(const folder of ['office','portal']){cpSync(resolve(output,folder),resolve(practice,folder),{recursive:true});for(const name of readdirSync(resolve(practice,folder)))if(name.endsWith('.html')){const file=resolve(practice,folder,name);writeFileSync(file,readFileSync(file,'utf8').replace('<head>','<head><script src="/practice/inside.js"></script>'));}}
const steps=readFileSync('tests/database/prepare.sh','utf8').match(/migrations\/\{([^}]+)\}/)[1].split(',');
writeFileSync(resolve(practice,'platform.sql'),[readFileSync('tests/database/stub.sql','utf8'),...steps.flatMap(s=>readdirSync('supabase/migrations').filter(f=>f.startsWith(s)).map(f=>readFileSync('supabase/migrations/'+f,'utf8')))].join('\n'));
