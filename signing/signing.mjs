// Shows an agreement on the page and makes the signed copy. Loaded only when a document is opened.
const el=(tag,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;return n;};
let font;
export function signatureFont(){
 return font??=(async()=>{const faces=[['great-vibes-latin-ext-400-normal.woff2','U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF'],['great-vibes-latin-400-normal.woff2','U+0000-00FF,U+2019']].map(([f,unicodeRange])=>new FontFace('BESA Signature','url(/signing/'+f+')',{unicodeRange}));for(const f of faces){document.fonts.add(f);await f.load();}})().catch(()=>{font=undefined;});
}
// Pages are drawn only as they come into view, so long documents stay light on a phone.
export async function showPdf(bytes,box){
 const pdf=await import('/signing/pdf.min.mjs');pdf.GlobalWorkerOptions.workerSrc='/signing/pdf.worker.min.mjs';
 const file=await pdf.getDocument({data:bytes.slice(0),isEvalSupported:false}).promise,first=(await file.getPage(1)).getViewport({scale:1});box.replaceChildren();
 const see=new IntersectionObserver(async list=>{for(const e of list){if(!e.isIntersecting)continue;see.unobserve(e.target);const slot=e.target;try{const page=await file.getPage(Number(slot.dataset.page)),one=page.getViewport({scale:1}),view=page.getViewport({scale:Math.min(2,window.devicePixelRatio||1)*Math.max(320,slot.clientWidth)/one.width}),c=el('canvas');slot.style.aspectRatio=one.width+'/'+one.height;c.width=view.width;c.height=view.height;c.setAttribute('role','img');c.setAttribute('aria-label',(await page.getTextContent()).items.map(i=>i.str).join(' ').slice(0,20000)||'Page '+slot.dataset.page);await page.render({canvas:c,canvasContext:c.getContext('2d'),viewport:view}).promise;slot.replaceChildren(c);}catch{slot.textContent='Page '+slot.dataset.page+' could not be shown. Use Open as PDF.';}}},{rootMargin:'900px'});
 for(let n=1;n<=file.numPages;n++){const slot=el('div','pdf-page');slot.dataset.page=n;slot.style.aspectRatio=first.width+'/'+first.height;box.append(slot);see.observe(slot);}
 return file.numPages;
}
// The published document, unchanged, with one signature page added at the end.
export async function signedCopy(bytes,{title,version,name,at,reference,fingerprint}){
 await signatureFont();const {PDFDocument}=await import('/signing/pdf-lib.mjs'),file=await PDFDocument.load(bytes,{updateMetadata:false}),c=el('canvas');c.width=1240;c.height=1754;const x=c.getContext('2d');
 x.fillStyle='#fff';x.fillRect(0,0,1240,1754);const write=(t,y,f,colour='#192443')=>{x.font=f;x.fillStyle=colour;x.fillText(t,130,y,980);},sans='Arial, Helvetica, sans-serif';
 write('Signature page',220,'bold 54px '+sans);write(title+', version '+version,290,'32px '+sans,'#55637d');
 write('I have read this document and I agree to it.',420,'32px '+sans);
 write(name,600,'110px "BESA Signature", cursive');x.fillStyle='#192443';x.fillRect(130,640,980,3);
 let y=720;for(const [k,v] of [['Name',name],['Signed',new Intl.DateTimeFormat('en-GB',{dateStyle:'full',timeStyle:'long',timeZone:'Europe/London'}).format(new Date(at))],['Driver reference',reference||'—'],['Signed with','BESA Logistics driver portal, from the driver’s own sign-in'],['For','BESA Logistics Ltd']]){write(k,y,'26px '+sans,'#55637d');write(v,y+40,'bold 32px '+sans);y+=120;}
 if(fingerprint){write('Document fingerprint (SHA-256)',y+20,'22px '+sans,'#55637d');write(fingerprint,y+54,'22px monospace','#55637d');}
 const page=file.addPage([595.28,841.89]);page.drawImage(await file.embedPng(c.toDataURL('image/png')),{x:0,y:0,width:595.28,height:841.89});return new Blob([await file.save()],{type:'application/pdf'});
}
// Opens the tab first, because phones block tabs opened after a wait.
export async function openSigned(load){
 const tab=window.open('','_blank');if(tab)tab.opener=null;
 try{const {bytes,details}=await load(),url=URL.createObjectURL(await signedCopy(bytes,details));if(tab)tab.location.replace(url);else{const a=el('a');a.href=url;a.download=details.title+' - signed.pdf';a.click();}}catch(e){tab?.close();throw e;}
}
