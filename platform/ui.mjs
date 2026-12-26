// Small shared helpers. Text always goes in as text, never as HTML.
export function h(tag,props={},...children){
 const n=document.createElement(tag);
 for(const [k,v] of Object.entries(props||{})){
  if(v==null||v===false)continue;
  if(k.startsWith('on'))n.addEventListener(k.slice(2),v);else if(k==='class')n.className=v;else if(k in n&&k!=='list'&&k!=='form')n[k]=v;else n.setAttribute(k,v===true?'':v);
 }
 n.append(...children.flat(Infinity).filter(c=>c!=null&&c!==false));return n;
}
export const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more);
export const pounds=p=>(p<0?'-':'')+'£'+(Math.abs(p||0)/100).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
export const day=v=>v?new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:v.length>10?'Europe/London':'UTC'}).format(new Date(v.length>10?v:v+'T00:00:00Z')):'—';
export const time=v=>v?new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/London'}).format(new Date(v)):'—';
export const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
export const ukToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London'}).format(new Date());
export const sunday=d=>addDays(d,-new Date(d+'T00:00:00Z').getUTCDay());
// Amazon's week number. Weeks start on Sunday; the number is the ISO week of the Monday in it, so 53 is followed by 1.
export const weekNo=s=>{const thu=new Date(Date.parse(s+'T00:00:00Z')+4*86400000),jan=Date.UTC(thu.getUTCFullYear(),0,1);return 1+Math.floor((thu.getTime()-jan)/604800000);};
export const week=s=>'Week '+weekNo(s)+' · '+day(s)+' to '+day(addDays(s,6));
export const toPence=v=>{const t=String(v).replace(/[£,\s]/g,'');if(!/^\d+(\.\d{1,2})?$/.test(t))throw Error('Enter an amount such as 45.00');return Math.round(Number(t)*100);};
export const FILES={'passport-cover':'Passport cover','passport-page':'Passport photo page','right-to-work':'Right to work document','licence-front':'Licence front','licence-back':'Licence back','selfie':'Selfie','dvla-check':'DVLA check result','proof-of-address':'Proof of address','proof-of-ni':'Proof of National Insurance number','courier-insurance':'Courier insurance','toxicology':'Toxicology result','background':'Background check','induction':'Induction record','deduction-evidence':'Deduction evidence','incident':'Incident photo','other':'Other document'};
export const pill=(text,tone='grey')=>h('span',{class:'p-pill '+tone},text);
export const sha256=async blob=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join('');
let count=0;
// fields: [{name,label,type,value,options,required,hint}]
export function field(f){
 const id='f'+(++count);let input;
 if(f.type==='select')input=h('select',{id,name:f.name,required:f.required},(f.options||[]).map(o=>{const [v,t]=Array.isArray(o)?o:[o,o];return h('option',{value:v,selected:String(v)===String(f.value??'')},t);}));
 else if(f.type==='textarea')input=h('textarea',{id,name:f.name,required:f.required,rows:3,maxLength:f.max||1000,value:f.value||''});
 else if(f.type==='checkbox')return h('label',{class:'p-check'},h('input',{type:'checkbox',name:f.name,checked:Boolean(f.value),required:f.required}),h('span',{},f.label));
 else input=h('input',{id,name:f.name,type:f.type||'text',required:f.required,value:f.type==='file'?null:f.value??'',accept:f.accept,inputMode:f.inputMode||'',autocomplete:f.autocomplete||'off',maxLength:['file','date','datetime-local'].includes(f.type)?null:f.max||200});
 return h('label',{class:'p-field'+(f.wide||f.type==='textarea'?' wide':''),for:id},h('span',{},f.label+(f.required?' *':'')),input,f.hint&&h('small',{},f.hint));
}
export function readForm(form){const out={};for(const c of form.elements){if(!c.name)continue;out[c.name]=c.type==='checkbox'?c.checked:c.type==='file'?c.files[0]:c.value.trim();}return out;}
export function formBox(fields,button,submit){
 const status=h('p',{class:'p-status',role:'status','aria-live':'polite'}),go=h('button',{class:'p-primary',type:'submit'},button);
 return h('form',{class:'p-form',oninput:()=>{if(status.className.includes('error')){status.className='p-status';status.textContent='';}},onsubmit:async e=>{e.preventDefault();const form=e.currentTarget;if(go.disabled)return;go.disabled=true;status.className='p-status';status.textContent='Saving…';
  try{const done=await submit(readForm(form));status.textContent=typeof done==='string'?done:'Saved.';}catch(x){status.className='p-status error';status.textContent=x.message;}finally{go.disabled=false;}}},h('div',{class:'p-fields'},fields.map(field)),status,h('div',{class:'p-actions'},go));
}
export function ask(title,fields,button,submit,note){
 const box=h('dialog',{class:'p-dialog','aria-label':title});
 const form=formBox(fields,button,async v=>{await submit(v);box.close();});
 form.querySelector('.p-actions').append(h('button',{type:'button',class:'p-plain',onclick:()=>box.close()},'Cancel'));
 box.append(h('h2',{},title),note?h('p',{class:'p-note'},note):'',form);box.addEventListener('close',()=>box.remove());document.body.append(box);box.showModal();
}
// Some steps need a reason before the database accepts them. Asks for it and tries again.
export async function withReason(task,title='Why?'){
 try{return await task('');}catch(e){const m=/^Needs a reason: (.+)$/.exec(e.message);if(!m)throw e;
  return new Promise((done,stop)=>{let ok=false;ask(title,[{name:'reason',label:'Reason',type:'textarea',required:true,max:300}],'Save with this reason',async v=>{const r=await task(v.reason);ok=true;done(r);},m[1].replace(/^./,c=>c.toUpperCase())+'. Your reason is kept on record.');document.body.lastElementChild.addEventListener('close',()=>{if(!ok)stop(Error('Nothing was changed.'));});});}
}
export async function copyText(text,button){try{await navigator.clipboard.writeText(text);if(button){const was=button.textContent;button.textContent='Copied';setTimeout(()=>{button.textContent=was;},2000);}return true;}catch{return false;}}
// Prints one plain list and nothing else on the page.
export function printList(title,sub,heads,rows){
 document.querySelector('.print-list')?.remove();const box=h('section',{class:'print-list'},h('h1',{},title),h('p',{},sub),h('table',{},h('thead',{},h('tr',{},heads.map(t=>h('th',{},t)))),h('tbody',{},rows.map(r=>h('tr',{},r.map(c=>h('td',{},c)))))));document.body.append(box);
 document.body.classList.add('list-printing');addEventListener('afterprint',()=>{document.body.classList.remove('list-printing');box.remove();},{once:true});print();
}
// Phone photos are resized in the browser so they stay under the upload limit.
export async function prepare(file,widest=2400,quality=.88){
 if(!file)throw Error('Choose a file');
 if(file.type==='application/pdf'||widest===2400&&file.size<1500000&&['image/jpeg','image/png','image/webp'].includes(file.type)){if(file.size>8388608)throw Error('Files can be up to 8 MB');return file;}
 if(!file.type.startsWith('image/'))throw Error('Use a photo or a PDF');
 let image;try{image=await createImageBitmap(file,{imageOrientation:'from-image'});}catch{throw Error('This photo type cannot be read. Take a screenshot of it, or use JPG');}
 const scale=Math.min(1,widest/Math.max(image.width,image.height)),canvas=h('canvas',{width:Math.round(image.width*scale),height:Math.round(image.height*scale)});
 canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);const blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',quality));if(!blob)throw Error('This photo could not be read');
 return new File([blob],file.name.replace(/\.\w+$/,'')+'.jpg',{type:'image/jpeg'});
}
// Reads the PDFs inside a ZIP, so a whole set can be added from a phone in one go.
export async function unzipPdfs(file){
 const b=new Uint8Array(await file.arrayBuffer()),v=new DataView(b.buffer),out=[];let e=b.length-22;while(e>=0&&v.getUint32(e,true)!==0x06054b50)e--;if(e<0)throw Error('This ZIP file could not be read');
 let at=v.getUint32(e+16,true);
 for(let n=v.getUint16(e+10,true);n>0;n--){
  const method=v.getUint16(at+10,true),size=v.getUint32(at+20,true),long=v.getUint16(at+28,true),name=new TextDecoder().decode(b.subarray(at+46,at+46+long)),head=v.getUint32(at+42,true),start=head+30+v.getUint16(head+26,true)+v.getUint16(head+28,true);
  at+=46+long+v.getUint16(at+30,true)+v.getUint16(at+32,true);if(!/\.pdf$/i.test(name)||/(^|\/)(__MACOSX|\.)/.test(name))continue;
  const raw=new Blob([b.subarray(start,start+size)]),data=method===8?await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob():raw;out.push(new File([data],name.split('/').pop(),{type:'application/pdf'}));
 }
 if(!out.length)throw Error('There are no PDFs in this ZIP');return out;
}
const EXT={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
export async function upload(client,bucket,folder,file){
 const path=(folder?folder+'/':'')+crypto.randomUUID()+'.'+(EXT[file.type]||'bin');
 const {error}=await client.storage.from(bucket).upload(path,file,{contentType:file.type,upsert:false,cacheControl:'0'});if(error)throw Error('The upload failed. Check your signal and try again.');return path;
}
export async function openFile(client,bucket,path){
 const tab=window.open('','_blank');if(tab)tab.opener=null;
 const {data,error}=await client.storage.from(bucket).createSignedUrl(path,60);if(error||!data?.signedUrl){tab?.close();throw Error('The file could not be opened');}
 if(tab)tab.location.replace(data.signedUrl);else window.location.assign(data.signedUrl);
}
export async function call(client,name,action,args={}){
 const {data,error}=await client.rpc(name,{p_action:action,p_args:args});
 if(error)throw Error(error.code==='42501'?'You need to sign in again to do that.':error.code==='P0001'?error.message:['PGRST202','42883'].includes(error.code)?'This part of the system has not been switched on yet.':'That did not work. Check the details and try again.');
 return data;
}
