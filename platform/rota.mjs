// Rota rules and sheet reading. No network and no page code, so it can be tested on its own.
import {calculateWeek,nameKey,weekDays} from '../payroll/engine.mjs';
import {readDate,parseTable} from '../payroll/import.mjs';
export const CODES={C1:['C1','Cycle 1','c1'],C2:['C2','Cycle 2','c2'],EW:['EW','EW','ew'],RA:['RA','Ridealong mentor','ra'],RT:['RT','Ridealong trainee','ra'],SB:['SB','Standby','sb'],H:['H','Holiday','h'],R:['R','Rest','r'],OFFICE:['Office','Office','o'],SWEEPER:['Sweep','Sweeper','o'],BRISTOL:['Bristol','Bristol','o'],GARAGE:['Garage','Garage','o']};
export const WORK=['C1','C2','EW','RA','RT','OFFICE','SWEEPER','BRISTOL','GARAGE'],VAN=['C1','C2','EW','RA','SWEEPER','BRISTOL'],CYCLE1=['C1','RA','EW'];
export const works=c=>WORK.includes(c),needsVan=c=>VAN.includes(c);
// A no-show or a cancellation is not in, so it never counts.
export const isIn=s=>!['No show','Cancelled'].includes(s.outcome);
export function dayCount(all){const shifts=all.filter(isIn),n=f=>shifts.filter(f).length;return {c1:n(s=>CYCLE1.includes(s.code)),c2:n(s=>s.code==='C2'),sb:n(s=>s.code==='SB'),noVan:n(s=>needsVan(s.code)&&!s.v),no:n(s=>s.reply==='Declined'),here:n(s=>s.arrived)};}
// The longest run of working days in a row that touches these days. Six is the most anyone should do.
export const MOST_DAYS=6;
export function longestRun(worked,days){const has=new Set(worked),next=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);let best=0;for(const d of days){if(!has.has(d))continue;let n=1;for(let x=next(d,-1);has.has(x)&&n<31;x=next(x,-1))n++;for(let x=next(d,1);has.has(x)&&n<31;x=next(x,1))n++;best=Math.max(best,n);}return best;}
// What the office writes in the Google Sheet, in all its spellings.
const ALIAS={C1:'C1','1C':'C1',C2:'C2','2C':'C2',EW:'EW',RA:'RA',RIDEALONG:'RA',SB:'SB',STANDBY:'SB',H:'H',HOLIDAY:'H',R:'R',RR:'R',REST:'R',OFF:'R',OFFICE:'OFFICE',SWEEPER:'SWEEPER',BRISTOL:'BRISTOL',GARAGE:'GARAGE',RT:'RT'};
export const readCode=v=>ALIAS[String(v||'').toUpperCase().replace(/[\s.]/g,'')]||'';
export const plainName=v=>nameKey(String(v||'').replace(/\([^)]*\)/g,' ').replace(/[^\p{L}\p{N}' -]/gu,' '));
const distance=(a,b)=>{const row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let left=i,diag=row[0];row[0]=i;for(let j=1;j<=b.length;j++){const up=row[j];left=row[j]=Math.min(up+1,left+1,diag+(a[i-1]===b[j-1]?0:1));diag=up;}}return row[b.length];};
// Exact names first, then one close spelling. Two possible people is never guessed.
export function matchName(name,drivers){
 const key=plainName(name);if(!key)return null;const all=drivers.map(d=>({d,keys:[plainName(d.name),plainName(d.pay_name)].filter(Boolean)}));
 const exact=all.filter(x=>x.keys.includes(key));if(exact.length===1)return exact[0].d;if(exact.length)return null;
 const close=all.filter(x=>x.keys.some(k=>distance(k,key)<=(key.length>9?2:1)));if(close.length===1)return close[0].d;
 const [first,...rest]=key.split(' '),last=rest.at(-1)||'',part=all.filter(x=>x.keys.some(k=>{const w=k.split(' ');return w[0]===first&&last&&(w.at(-1).startsWith(last)||w.includes(last));}));return !close.length&&part.length===1?part[0].d:null;
}
const headerRow=rows=>{let best=[-1,0];rows.slice(0,40).forEach((r,i)=>{const n=r.filter(readDate).length;if(n>best[1])best=[i,n];});if(best[1]<1)throw Error('No dates were found. Copy from the top of the sheet, so the row with the dates is included.');return best[0];};
// Copied cells from the ROTA tab.
export function readRotaSheet(text,from='0000-00-00'){
 const rows=parseTable(text),at=headerRow(rows),dates=rows[at].map(readDate),first=dates.findIndex(Boolean),nameCol=first-1;if(nameCol<0)throw Error('Include the column with the driver names.');
 const people=[],odd=[],targets=new Map();
 for(const r of rows.slice(0,at)){const label=String(r[nameCol]||'').trim().toLowerCase(),key={'target c1':'c1','target c2':'c2'}[label];if(key)dates.forEach((d,i)=>{const n=Number(r[i]);if(d&&d>=from&&r[i]!==''&&Number.isInteger(n)&&n>=0)targets.set(d,{day:d,c1:0,c2:0,...targets.get(d),[key]:n});});}
 for(const r of rows.slice(at+1)){
  const name=String(r[nameCol]||'').trim();if(!name)continue;const shifts=[];
  dates.forEach((d,i)=>{if(!d||d<from)return;const raw=String(r[i]||'').trim();if(!raw)return;const code=readCode(raw);if(code)shifts.push({day:d,code});else odd.push({name,day:d,text:raw});});
  people.push({name,auto:/^auto/i.test(String(r[nameCol-1]||''))||/\(\s*aut|\(auro/i.test(name),shifts});
 }
 if(!people.length)throw Error('No driver rows were found under the dates.');return {people,odd,targets:[...targets.values()],dates:dates.filter(d=>d&&d>=from)};
}
export const readVanSheet=(text,from='0000-00-00')=>{
 const rows=parseTable(text),at=headerRow(rows),dates=rows[at].map(readDate),out=[];
 for(const r of rows.slice(at+1)){const reg=String(r[0]||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(!/^[A-Z]{2}\d{2}[A-Z]{3}$/.test(reg))continue;dates.forEach((d,i)=>{const name=String(r[i]||'').trim();if(d&&d>=from&&name)out.push({reg,day:d,name});});}
 if(!out.length)throw Error('No vans with drivers were found. Copy from the Van column and the row with the dates.');return out;
};
// A pasted list of current drivers, with or without headings.
export function readDriverList(text){
 const rows=parseTable(text),names=rows[0].map(v=>String(v).trim().toLowerCase()),find=re=>names.findIndex(n=>re.test(n));
 let c={first:find(/^first/),last:find(/^(last|sur)/),name:find(/^(full |driver |delivery associate |associate )?name|^delivery associate$|^driver$/),email:find(/e-?mail/),phone:find(/phone|mobile|contact/),id:find(/transporter/)},body=rows.slice(1);
 if(c.first<0&&c.name<0){body=rows;const pick=re=>rows[0].findIndex(v=>re.test(String(v).trim()));c={first:-1,last:-1,name:0,email:pick(/@/),phone:pick(/^[+0(][\d\s()-]{8,}$/),id:-1};}
 const get=(r,k)=>c[k]<0?'':String(r[c[k]]||'').trim();
 return body.map(r=>{let first=get(r,'first'),last=get(r,'last');const whole=c.first<0||!last?[first,last].filter(Boolean).join(' ')||get(r,'name'):'';if(whole){const w=whole.replace(/\([^)]*\)/g,' ').trim().split(/\s+/);first=w[0]||'';last=w.slice(1).join(' ');}
  let phone=get(r,'phone');if(/^7\d{9}$/.test(phone))phone='0'+phone;return {first_name:first,last_name:last,email:get(r,'email'),phone,transporter_id:get(r,'id'),auto:false};}).filter(r=>r.first_name);
}
// Turns the week's rota into pay, using the same tested calculation as the Amazon file.
export function payWeek({week,data,deductions=[],rules,amazon=null,today='9999-12-31'}){
 const name=new Map(data.drivers.map(d=>[d.id,d.name])),worked=data.shifts.filter(s=>s.day<=today&&(!s.outcome||s.outcome==='Worked')),days=[],entries=[],special=[];
 const amazonMentor=amazon&&new Set(amazon.days.filter(d=>d.rideAlong).map(d=>nameKey(d.driver)+'|'+d.date)),payKey=new Map(data.drivers.map(d=>[d.id,nameKey(d.pay_name||d.name)]));
 for(const s of worked){if(s.code==='RT')continue;days.push({driver:s.d,date:s.day,routes:[s.code],rideAlong:s.code==='RA'&&(!amazonMentor||amazonMentor.has(payKey.get(s.d)+'|'+s.day))});if(['OFFICE','SWEEPER','BRISTOL','GARAGE'].includes(s.code))special.push({driver:name.get(s.d),day:s.day,code:s.code});}
 const mentors=new Map();for(const d of days)if(d.rideAlong)mentors.set(d.date,[...(mentors.get(d.date)||[]),d.driver]);
 for(const s of worked)if(s.code==='RT')entries.push({driver:s.d,type:'ridealong',date:s.day,mentor:mentors.get(s.day)?.shift()||''});
 for(const i of data.items){const base={driver:i.driver_id,date:i.day,reason:i.note,evidence:'',amount:i.pence};
  entries.push(i.kind==='Extra pay'?{...base,type:'extra',evidence:i.id}:i.kind==='Performance pay'?{...base,type:'performance',evidence:i.id}:i.kind==='App training'?{...base,type:'app-training'}:{...base,type:'hourly',hours:Number(i.hours),amount:0});}
 const onRoute=new Set(days.map(d=>d.driver));for(const [id,pence] of Object.entries(data.leads))if(onRoute.has(id))entries.push({driver:id,type:'lead',amount:pence});
 for(const d of deductions){const left=d.amount-d.taken;if(left>0&&d.start_week<=week)entries.push({driver:d.driver_id,type:d.type==='Van damage'?'damage':'deduction',date:d.occurred_on,amount:left,reason:d.type+': '+d.comment,evidence:d.reference||'Photo on file',deductionId:d.id,weeklyMax:d.weekly_max||0});}
 const result=calculateWeek({weekStart:week,days,entries,rules}),say=t=>t.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g,id=>name.get(id)||'a driver').replace('no mentor given','no mentor is on the rota or in the Amazon file that day');
 result.issues=result.issues.filter(i=>!/^No worked routes/.test(i.text)).map(i=>({...i,driver:name.get(i.driver)||i.driver,text:say(i.text)}));const covered=new Set(days.map(d=>d.date)),gaps=weekDays(week).filter(d=>d<=today&&!covered.has(d));
 return {...result,ready:!result.issues.some(i=>i.level==='stop'),special,gaps,name:id=>name.get(id)||id};
}
export function payDocuments(result){return result.lines.filter(l=>l.gross).map(l=>({driver_id:l.driver,minimum:Math.min(l.floor,l.gross),lines:l.items.map(i=>i.kind==='deduction'?{kind:'deduction',description:(i.text+(i.evidence?' ('+i.evidence+')':'')).slice(0,300),quantity:1,rate:-i.pence,deduction_id:i.deductionId}:{kind:'income',description:i.text.slice(0,300),quantity:i.quantity||1,rate:i.rate??i.pence})}));}
// Days that are on one side only. Amazon is the record of routes; the rota is ours.
export function compareAmazon({week,data,amazon,today='9999-12-31'}){
 const inWeek=new Set(weekDays(week)),outside=[...new Set(amazon.days.map(d=>d.date).filter(d=>!inWeek.has(d)))];if(outside.length)return {wrongWeek:outside.sort(),onlyRota:[],onlyAmazon:[],unknown:[]};
 const people=data.drivers,seen=new Map(),unknown=new Set(),amazonDays=new Set();
 for(const r of amazon.days){if(!seen.has(r.driver))seen.set(r.driver,matchName(r.driver,people));const d=seen.get(r.driver);if(d)amazonDays.add(d.id+'|'+r.date);else unknown.add(r.driver);}
 const rota=new Set(data.shifts.filter(s=>s.day<=today&&needsVan(s.code)&&(!s.outcome||s.outcome==='Worked')).map(s=>s.d+'|'+s.day)),list=(a,b)=>[...a].filter(k=>!b.has(k)).map(k=>{const [id,date]=k.split('|');return {id,name:people.find(p=>p.id===id)?.name||'',day:date};}).sort((x,y)=>x.day<y.day?-1:x.day>y.day?1:x.name.localeCompare(y.name));
 return {wrongWeek:[],onlyRota:list(rota,amazonDays),onlyAmazon:list(amazonDays,rota),unknown:[...unknown]};
}
