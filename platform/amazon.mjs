// Reads the two files Amazon sends: the weekly self-billed invoice (PDF) and the van payments (Excel).
// Everything is read in the browser. Only the totals are saved.
const latin=new TextDecoder('windows-1252'),MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
async function inflate(bytes){return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());}
const plain=s=>s.replace(/\\([0-7]{1,3}|[\s\S])/g,(_,c)=>/^[0-7]/.test(c)?latin.decode(new Uint8Array([parseInt(c,8)&255])):({n:'\n',r:'',t:' ',b:'',f:''}[c]??c));
// The words of a PDF, in the order they were written.
export async function pdfWords(bytes){
 const raw=Array.from({length:Math.ceil(bytes.length/32768)},(_,i)=>String.fromCharCode(...bytes.subarray(i*32768,(i+1)*32768))).join('');
 if(!raw.startsWith('%PDF'))throw Error('Choose the PDF invoice you downloaded from Amazon');
 const words=[],find=/stream\r?\n/g;let m;
 while((m=find.exec(raw))){
  if(raw.slice(m.index-3,m.index)==='end')continue;
  const head=raw.slice(raw.lastIndexOf('obj',m.index),m.index),size=/\/Length\s+(\d+)(\s+\d+\s+R)?/.exec(head);if(!size||!/FlateDecode/.test(head)||/\/Type\s*\/(ObjStm|XRef)|\/Subtype/.test(head))continue;
  const length=size[2]?Number(new RegExp('(?:^|\\s)'+size[1]+' 0 obj\\s+(\\d+)').exec(raw)?.[1]):Number(size[1]);if(!length)continue;
  let text;try{text=latin.decode(await inflate(bytes.subarray(m.index+m[0].length,m.index+m[0].length+length)));}catch{continue;}
  for(const t of text.matchAll(/\[((?:\((?:\\[\s\S]|[^\\()])*\)|[^\]()])*)\]\s*TJ|(\((?:\\[\s\S]|[^\\()])*\))\s*Tj/g)){const s=[...(t[1]??t[2]).matchAll(/\(((?:\\[\s\S]|[^\\()])*)\)/g)].map(x=>plain(x[1])).join('').trim();if(s)words.push(s);}
 }
 return words;
}
const us=s=>{const m=/(\d{2})\/(\d{2})\/(\d{4})/.exec(s);return m?m[3]+'-'+m[1]+'-'+m[2]:'';},money=s=>{const m=/^(-|\()?\s*(-)?£(-)?([\d,]+\.\d{2})\)?$/.exec(s.replace(/\s/g,''));return m?Math.round(Number(m[4].replace(/,/g,''))*100)*(m[1]||m[2]||m[3]?-1:1):null;},amount=s=>/^-?[\d,]+(\.\d+)?$/.test(s)?Number(s.replace(/,/g,'')):null;
export const lineKind=t=>/cancel/i.test(t)?'cancelled':/ride\s*-?along/i.test(t)?'ridealong':/training/i.test(t)?'training':/block of|route/i.test(t)?'route':/per shipment|per piece|branding|pickup/i.test(t)?'parcels':'other';
export function readAmazonInvoice(words){
 const all=words.join(' '),number=/INV-[A-Z0-9]+-\d+/.exec(all)?.[0],span=/deliveries made during week\s*(\d+):?\s*(\d{2}\/\d{2}\/\d{4})\s*to\s*(\d{2}\/\d{2}\/\d{4})/i.exec(all);
 if(!number||!span)throw Error('This does not look like Amazon’s weekly invoice. Use the PDF from the DSP portal, not a scan or a photo.');
 const start=words.findIndex(w=>/^Unit rate$/i.test(w)),end=words.findIndex((w,i)=>i>start&&/^Subtotal$/i.test(w)),lines=[],days=[];
 let title=[];for(let i=start+4;i<end;i++){const rate=money(words[i]),qty=rate==null?null:amount(words[i+1]||''),sum=rate==null?null:money(words[i+3]||'');if(rate!=null&&qty!=null&&sum!=null){lines.push({title:title.join(' '),rate,qty,pence:sum});title=[];i+=3;}else title.push(words[i]);}
 // A long name can wrap onto the row after its price, so any words left over belong to the line before.
 for(const l of lines){const m=/^(Hours?(?: \d+ Minutes)?)\s+(.*)$/.exec(l.title);if(m){const p=lines[lines.indexOf(l)-1];if(p)p.title+=' '+m[1];l.title=m[2];}}
 if(title.length&&lines.length)lines.at(-1).title+=' '+title.join(' ');
 const total=k=>{const i=words.findIndex((w,n)=>n>=end&&new RegExp('^'+k+'$','i').test(w));return i<0?null:money(words[i+1]||'');},subtotal=total('Subtotal'),vat=total('VAT Total');
 for(let i=end;i<words.length;i++){if(!/^\d{2}\/\d{2}\/\d{4}$/.test(words[i]))continue;const day=us(words[i]),name=[];let n=i+1;while(n<words.length&&money(words[n])==null&&!/^\d{2}\/\d{2}\/\d{4}$/.test(words[n]))name.push(words[n++]);const qty=amount(words[n+1]||'');if(money(words[n]||'')==null||qty==null)continue;const kind=lineKind(name.join(' '));if(kind!=='parcels')days.push({day,kind,qty});i=n+2;}
 if(subtotal==null||!lines.length)throw Error('The totals on this invoice could not be read');
 const added=lines.reduce((n,l)=>n+l.pence,0),count=k=>lines.filter(l=>lineKind(l.title)===k).reduce((n,l)=>n+l.qty,0),worth=k=>lines.filter(l=>lineKind(l.title)===k).reduce((n,l)=>n+l.pence,0),byDay={};
 for(const d of days){const x=byDay[d.day]||={};x[d.kind]=(x[d.kind]||0)+d.qty;}
 return {number,week:Number(span[1]),start:us(span[2]),end:us(span[3]),subtotal,vat,routes:count('route')+count('ridealong'),ridealongs:count('ridealong'),training:count('training'),cancelled:count('cancelled'),worth:{routes:worth('route'),ridealongs:worth('ridealong'),training:worth('training'),parcels:worth('parcels'),cancelled:worth('cancelled'),other:worth('other')},lines,days:byDay,adds:Math.abs(added-subtotal)<=1};
}
const text=v=>v==null?'':v instanceof Date?v.toISOString().slice(0,10):typeof v==='object'?String(v.text??v.result??''):String(v).trim(),dateOf=v=>{const t=text(v),m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);return m?m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0'):/^\d{4}-\d{2}-\d{2}/.test(t)?t.slice(0,10):'';};
// Rows of Amazon's van payment sheet. Each payment is put in the month it pays for.
export function readVanPayments(rows,today){
 const top=rows.findIndex(r=>r.some(c=>/^VIN$/i.test(text(c)))&&r.some(c=>/^Amount$/i.test(text(c))));if(top<0)throw Error('This is not Amazon’s van payment file. Use the Excel file attached to their “Payment Details” email.');
 const at=re=>rows[top].findIndex(c=>re.test(text(c))),col={comment:at(/^comment$/i),reg:at(/registration/i),vin:at(/^vin$/i),from:at(/start date/i),to:at(/end date/i),rate:at(/^rate$/i),po:at(/^po number$/i),amount:at(/^amount$/i)},out=[];
 for(const r of rows.slice(top+1)){
  const vin=text(r[col.vin]).toUpperCase(),reg=text(r[col.reg]).toUpperCase().replace(/\s/g,''),pence=Math.round(Number(text(r[col.amount]).replace(/[£,]/g,''))*100);if(!vin&&!reg||!Number.isFinite(pence)||!pence)continue;
  const comment=text(r[col.comment]),from=dateOf(r[col.from]),to=dateOf(r[col.to]),named=/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b(?:\s+(\d{4}))?/i.exec(comment);let month;
  if(from&&to&&from.slice(0,7)===to.slice(0,7))month=from.slice(0,7);
  else if(named){const n=MONTHS.indexOf(named[1].toLowerCase())+1;let y=Number(named[2]||today.slice(0,4));if(!named[2]&&n>Number(today.slice(5,7))+1)y--;month=y+'-'+String(n).padStart(2,'0');}
  else month=(from||today).slice(0,7);
  const rate=Math.round(Number(text(r[col.rate]).replace(/[£,]/g,''))*100)||null;out.push({month:month+'-01',vin,reg,pence,rate,note:comment.slice(0,200),invoice:text(r[col.po]).slice(0,60)});
 }
 if(!out.length)throw Error('There are no van payments in this file');return out;
}
