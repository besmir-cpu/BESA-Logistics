import {ENTRY_TYPES,cleanName,isDate} from './engine.mjs';
export function parseTable(text){
 text=String(text??'').replace(/^\uFEFF/,'');
 const sep=text.split(/\r?\n/,1)[0].includes('\t')?'\t':',';
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}
  else if(c==='"'&&cell==='')quoted=true;
  else if(c===sep){row.push(cell);cell='';}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}
  else cell+=c;
 }
 if(quoted)throw Error('The file has an unfinished quoted cell.');
 if(cell||row.length){row.push(cell);rows.push(row);}
 return rows.filter(r=>r.some(v=>String(v).trim()));
}
export function cellText(value){
 if(value==null)return '';
 if(value instanceof Date)return value.toISOString().slice(0,10);
 if(typeof value==='object'){
  if('result' in value)return cellText(value.result);
  if('text' in value)return cellText(value.text);
  if(Array.isArray(value.richText))return value.richText.map(x=>x.text).join('');
  return '';
 }
 return String(value).trim();
}
export function readDate(value){
 if(typeof value==='number'||/^\d{5}(\.\d+)?$/.test(cellText(value))){const n=Math.trunc(Number(cellText(value)));return n>40000&&n<60000?new Date(Date.UTC(1899,11,30)+n*86400000).toISOString().slice(0,10):'';}
 const text=cellText(value);let m=/^(\d{4})-(\d{2})-(\d{2})/.exec(text);
 if(m)return isDate(m[0])?m[0]:'';
 m=/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(text);
 if(!m)return '';
 const iso=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');return isDate(iso)?iso:'';
}
export function readPence(value){
 const text=cellText(value).replace(/[£,\s]/g,'');
 if(!text)return 0;
 if(!/^\d+(\.\d+)?$/.test(text))return NaN;
 const pence=Number(text)*100,whole=Math.round(pence);
 return Math.abs(pence-whole)<1e-6?whole:NaN; // never round a part-penny silently
}
export const SERVICE_COLUMNS={
 driver:/^(delivery associate|driver|da|associate)( name)?$/i,date:/^(service )?date$/i,
 delivered:/^(shipments|packages|parcels) delivered$|^delivered( packages| shipments)?$/i,
 excluded:/^excluded\??$/i,route:/^route( code| id)?$/i,service:/^service type$/i
};
export const REQUIRED=['driver','date','delivered','excluded','service'];
export function detectColumns(rows){
 let best={header:0,columns:{},score:-1};
 rows.slice(0,30).forEach((row,header)=>{
  const names=(row||[]).map(cellText),columns={};
  for(const [key,pattern] of Object.entries(SERVICE_COLUMNS)){const i=names.findIndex(n=>pattern.test(n));if(i>=0)columns[key]=i;}
  const score=Object.keys(columns).length;if(score>best.score)best={header,columns,score};
 });
 return best;
}
export function readServiceDetails(rows,{header,columns}=detectColumns(rows)){
 const missing=REQUIRED.filter(k=>!Number.isInteger(columns[k]));
 if(missing.length)throw Error('Choose the column for: '+missing.join(', ')+'.');
 const days=[],warnings=[],stats={rows:0,excluded:0,noDeliveries:0};
 for(let i=header+1;i<rows.length;i++){
  const row=rows[i]||[],get=k=>Number.isInteger(columns[k])?row[columns[k]]:'';
  if(!row.some(v=>cellText(v)))continue;
  const driver=cleanName(cellText(get('driver')));
  if(/^(grand )?total$/i.test(driver))continue;
  stats.rows++;
  const excluded=cellText(get('excluded')).toLowerCase();
  if(['yes','y','true','1'].includes(excluded)){stats.excluded++;continue;}
  if(!['','no','n','false','0'].includes(excluded)){warnings.push('Row '+(i+1)+': the excluded value was not recognised.');continue;}
  const count=Number(cellText(get('delivered')).replace(/,/g,'')||0);
  if(!Number.isFinite(count)||count<0){warnings.push('Row '+(i+1)+': the delivered count is not a number.');continue;}
  if(!count){stats.noDeliveries++;continue;}
  const date=readDate(get('date'));
  if(!driver||!date){warnings.push('Row '+(i+1)+': '+(driver?'the date':'the driver name')+' is missing or not valid.');continue;}
  days.push({driver,date,routes:[cellText(get('route'))].filter(Boolean),rideAlong:/ride[\s-]?along/i.test(cellText(get('service')))});
 }
 if(!days.length)throw Error('No worked routes were found in this file.');
 return {days,warnings,stats};
}
export const ENTRY_HEADINGS=['Driver','Type','Date','Amount','Hours','Reason','Evidence','Mentor'];
const TYPES=new Map(Object.entries(ENTRY_TYPES).flatMap(([k,v])=>[[k,k],[v.toLowerCase(),k]]));
export function readEntries(rows){
 const names=(rows[0]||[]).map(v=>cellText(v).toLowerCase()),at=Object.fromEntries(ENTRY_HEADINGS.map(h=>[h,names.indexOf(h.toLowerCase())]));
 for(const h of ['Driver','Type'])if(at[h]<0)throw Error('The entries need a "'+h+'" heading. Download the blank template for the layout.');
 return rows.slice(1).filter(r=>r.some(v=>cellText(v))).map((row,i)=>{
  const get=h=>at[h]<0?'':row[at[h]],type=TYPES.get(cellText(get('Type')).toLowerCase());
  const where='Entry row '+(i+2)+': ',amount=readPence(get('Amount')),dateText=cellText(get('Date')),date=readDate(get('Date'));
  if(!type)throw Error(where+'the type is not one of: '+Object.values(ENTRY_TYPES).join(', ')+'.');
  if(Number.isNaN(amount))throw Error(where+'the amount is not valid.');
  if(dateText&&!date)throw Error(where+'the date is not valid. Use DD/MM/YYYY.');
  const hoursText=cellText(get('Hours'));
  return {driver:cleanName(cellText(get('Driver'))),type,date,amount,hours:hoursText?Number(hoursText):0,
   reason:cleanName(cellText(get('Reason'))),evidence:cleanName(cellText(get('Evidence'))),mentor:cleanName(cellText(get('Mentor')))};
 });
}
export function toCsv(rows){
 return '\uFEFF'+rows.map(r=>r.map(v=>{let t=String(v??'');if(typeof v!=='number'&&/^\s*[=+@-]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"';}).join(',')).join('\r\n');
}
