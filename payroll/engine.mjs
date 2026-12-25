// BESA weekly pay calculation. All money is whole pence. No network, no storage,
// no payment: this only turns worked days and approved entries into a draft.
export const RULES={
 dayRate:[['2000-01-01',13770],['2027-01-03',14040]],
 // National Minimum Wage, 21 and over. Unknown periods stop the calculation.
 minimumWage:[{from:'2026-04-01',to:'2027-03-31',pence:1271}],
 contractHour:1530,contractHourConfirmedTo:'2027-01-02',
 routeHours:9,ridealong:11700,appTraining:7500,damageWeeklyCap:5000
};
// Turns the dated rates kept in the database into the rules for one week.
export function rulesFrom(rates,week){
 const of=kind=>rates.filter(r=>r.kind===kind).sort((a,b)=>a.valid_from<b.valid_from?-1:1);
 const at=kind=>{const r=of(kind).filter(x=>x.valid_from<=week&&(!x.valid_to||x.valid_to>=week)).at(-1);return r;};
 const need=(kind,name)=>{const r=at(kind);if(!r)throw Error('No '+name+' is set for this week. Add it in Driver Records, Settings.');return r;};
 const hour=at('contract-hour');
 return {...RULES,dayRate:of('day').map(r=>[r.valid_from,r.pence]),
  minimumWage:of('minimum-wage').map(r=>({from:r.valid_from,to:r.valid_to||'9999-12-31',pence:r.pence})),
  contractHour:hour?.pence??RULES.contractHour,contractHourConfirmedTo:hour?hour.valid_to||'9999-12-31':'2000-01-01',
  ridealong:need('ridealong','ridealong rate').pence,appTraining:need('app-training','app training rate').pence,damageWeeklyCap:need('damage-cap','weekly damage limit').pence};
}
export const ENTRY_TYPES={
 'office-day':'Office day','ridealong':'Ridealong','app-training':'App training','lead':'Lead pay per route day',
 'hourly':'Hourly day (hours)','extra':'Extra pay','performance':'Performance pay','deduction':'Route deduction','damage':'Van damage balance'
};
const DAY=86400000;
const utc=day=>Date.parse(day+'T00:00:00Z');
export const isDate=day=>/^\d{4}-\d{2}-\d{2}$/.test(day||'')&&!Number.isNaN(utc(day))&&new Date(utc(day)).toISOString().slice(0,10)===day;
export const weekDays=start=>Array.from({length:7},(_,i)=>new Date(utc(start)+i*DAY).toISOString().slice(0,10));
export const sundayOf=day=>new Date(utc(day)-new Date(utc(day)).getUTCDay()*DAY).toISOString().slice(0,10);
export const cleanName=name=>String(name??'').normalize('NFC').replace(/\s+/g,' ').trim();
export const nameKey=name=>cleanName(name).toLocaleLowerCase('en-GB');
export const pounds=pence=>(pence<0?'-':'')+'£'+(Math.abs(pence)/100).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
export function dayRate(date,rules=RULES){return rules.dayRate.filter(([from])=>from<=date).at(-1)[1];}
export function minimumWage(date,rules=RULES){
 const found=rules.minimumWage.find(r=>date>=r.from&&date<=r.to);
 if(!found)throw Error('No minimum wage rate is set for '+date+'. Add the official rate before calculating this week.');
 return found.pence;
}
// days: [{driver,date,routes:[],rideAlong:boolean}] one or more rows per day.
// entries: [{driver,type,date,amount,hours,reason,evidence,mentor}] amounts in pence.
export function calculateWeek({weekStart,days,entries=[],ridealongRate,rules=RULES}){
 if(!isDate(weekStart)||sundayOf(weekStart)!==weekStart)throw Error('The pay week must start on a Sunday.');
 if(!Array.isArray(days)||!Array.isArray(entries))throw Error('Worked days and entries are required.');
 const raRate=ridealongRate??rules.ridealong;
 if(!Number.isSafeInteger(raRate)||raRate<0)throw Error('Check the ridealong rate.');
 const week=weekDays(weekStart),inWeek=new Set(week),issues=[],drivers=new Map(),carry=[],held=[];
 const issue=(level,text,driver='')=>issues.push({level,driver,text});
 const wages=week.map(d=>minimumWage(d,rules)); // checks the whole week up front
 const person=name=>{
  const key=nameKey(name);
  if(!key)throw Error('A row has no driver name.');
  if(!drivers.has(key))drivers.set(key,{driver:cleanName(name),routeDays:new Map(),office:new Set(),ridealongs:new Set(),hourly:new Map(),
   training:0,lead:0,other:0,performance:0,deductions:[],damages:[],items:[]});
  return drivers.get(key);
 };
 const outside=new Set();
 for(const row of days){
  if(!inWeek.has(row.date)){outside.add(row.date||'no date');continue;}
  const p=person(row.driver),current=p.routeDays.get(row.date)||new Set();
  for(const route of row.routes||[])if(route)current.add(route);
  p.routeDays.set(row.date,current);
 }
 if(outside.size)issue('stop','Worked days fall outside this week: '+[...outside].sort().join(', ')+'. Check you loaded the right file.');
 const present=new Set(days.filter(d=>inWeek.has(d.date)).map(d=>d.date));
 const missing=week.filter(d=>!present.has(d));
 if(missing.length)issue('stop','No worked routes found for: '+missing.join(', ')+'. Check the file covers the full week.');
 const mentorDays=new Set(days.filter(d=>d.rideAlong).map(d=>nameKey(d.driver)+'|'+d.date));
 const usedMentors=new Set();
 const seen=new Set();
 entries.forEach((e,index)=>{
  const label='Entry '+(index+1)+': ',who=cleanName(e.driver);
  const bad=text=>issue('stop',label+text,who);
  if(!who)return bad('no driver name.');
  if(!Object.hasOwn(ENTRY_TYPES,e.type))return bad('unknown type.');
  if(e.date&&!isDate(e.date))return bad('the date is not valid.');
  const needsDay=['office-day','ridealong','hourly'].includes(e.type);
  if(needsDay&&!inWeek.has(e.date))return bad('needs a date inside this week.');
  const needsAmount=['lead','extra','performance','deduction','damage'].includes(e.type);
  const amount=e.amount??0;
  if(!Number.isSafeInteger(amount)||amount<0||(needsAmount&&amount===0))return bad('needs an amount above zero.');
  if(['extra','deduction','damage'].includes(e.type)&&!cleanName(e.reason))return bad('needs a reason the driver can read.');
  if(e.type==='damage'&&!cleanName(e.evidence))return bad('needs the damage report or claim reference.');
  const id=[nameKey(who),e.type,e.date,e.amount,e.hours,cleanName(e.reason),cleanName(e.evidence),e.deductionId].join('|');
  if(seen.has(id))return bad('is an exact duplicate, so it was not applied twice.');
  seen.add(id);
  const p=person(who);
  if(e.type==='office-day'){
   if(p.routeDays.has(e.date)||p.office.has(e.date))return bad('already has a paid day on '+e.date+'.');
   p.office.add(e.date);if(amount){p.other+=amount;p.items.push({kind:'pay',text:'Office day top-up '+e.date,pence:amount});}
  }else if(e.type==='ridealong'){
   if(p.ridealongs.has(e.date))return bad('already has a ridealong on '+e.date+'.');
   const mentor=nameKey(e.mentor),mark=mentor+'|'+e.date;
   if(!mentor||!mentorDays.has(mark)||usedMentors.has(mark)){
    const why=!mentor?'no mentor given':usedMentors.has(mark)?'that mentor day already covers another trainee':'Amazon does not show the mentor on a ridealong that day';
    held.push({driver:who,date:e.date,mentor:cleanName(e.mentor),pence:raRate,why});
    return issue('check','Ridealong on '+e.date+' held, '+pounds(raRate)+' not paid: '+why+'.',who);
   }
   usedMentors.add(mark);p.ridealongs.add(e.date);
  }else if(e.type==='app-training'){
   if(p.training)return bad('app training is paid once per starter.');
   p.training=rules.appTraining;
  }else if(e.type==='lead'){
   if(p.lead)return bad('already has a lead rate.');p.lead=amount;
  }else if(e.type==='hourly'){
   if(!(Number.isFinite(e.hours)&&e.hours>0&&e.hours<=24))return bad('needs hours between 0 and 24.');
   if(p.hourly.has(e.date))return bad('already has hours on '+e.date+'.');
   p.hourly.set(e.date,e.hours);
  }else if(e.type==='extra'){p.other+=amount;p.items.push({kind:'pay',text:cleanName(e.reason),pence:amount});}
  else if(e.type==='performance'){p.performance+=amount;}
  else if(e.type==='deduction')p.deductions.push({...e,amount});
  else p.damages.push({...e,amount});
 });
 const lines=[...drivers.values()].sort((a,b)=>a.driver.localeCompare(b.driver,'en-GB',{sensitivity:'base'})).map(p=>{
  for(const date of p.hourly.keys()){p.routeDays.delete(date);
   if(p.office.has(date))issue('stop','Has both an office day and hourly pay on '+date+'.',p.driver);}
  for(const date of p.ridealongs)if(p.routeDays.has(date)||p.office.has(date)||p.hourly.has(date))
   issue('check','Is paid for a ridealong and other work on '+date+'. Confirm both happened.',p.driver);
  const items=[],full=[...p.routeDays.keys(),...p.office].sort();
  const byRate=new Map();for(const d of full)byRate.set(dayRate(d,rules),(byRate.get(dayRate(d,rules))||0)+1);
  let basic=0;for(const [rate,n] of byRate){basic+=rate*n;items.push({kind:'pay',text:n+' day'+(n===1?'':'s')+' at '+pounds(rate),pence:rate*n,quantity:n,rate});}
  const ridealong=p.ridealongs.size*raRate;if(ridealong)items.push({kind:'pay',text:p.ridealongs.size+' ridealong'+(p.ridealongs.size===1?'':'s')+' at '+pounds(raRate),pence:ridealong,quantity:p.ridealongs.size,rate:raRate});
  if(p.training)items.push({kind:'pay',text:'App training',pence:p.training});
  const lead=p.lead*p.routeDays.size;if(lead)items.push({kind:'pay',text:'Lead pay, '+p.routeDays.size+' day'+(p.routeDays.size===1?'':'s'),pence:lead,quantity:p.routeDays.size,rate:p.lead});
  if(p.performance)items.push({kind:'pay',text:'Performance pay',pence:p.performance});
  let hourly=0,hours=0;
  for(const [date,h] of [...p.hourly].sort()){
   if(date>rules.contractHourConfirmedTo)issue('stop','No hourly rate is set for '+date+'.',p.driver);
   const value=Math.round(h*rules.contractHour);hourly+=value;hours+=h;items.push({kind:'pay',text:h+' hours on '+date+' at '+pounds(rules.contractHour),pence:value,quantity:h,rate:rules.contractHour});
  }
  items.push(...p.items);
  const other=p.other+hourly,gross=basic+ridealong+p.training+lead+p.performance+other;
  // Every full day and ridealong counts as 9 hours. App training has no recorded
  // hours, so its pay is never used to cover a deduction.
  let floor=p.training;
  for(const d of [...full,...p.ridealongs])floor+=rules.routeHours*wages[week.indexOf(d)];
  for(const [d,h] of p.hourly)floor+=Math.ceil(h*wages[week.indexOf(d)]);
  let room=Math.max(0,gross-floor);
  if(gross>0&&gross<floor)issue('stop','Pay of '+pounds(gross)+' is under the minimum wage of '+pounds(floor)+' before deductions.',p.driver);
  let otherDeduction=0,damage=0;
  for(const d of p.deductions){
   const take=Math.min(room,d.amount,d.weeklyMax||Infinity);room-=take;otherDeduction+=take;
   if(take)items.push({kind:'deduction',text:cleanName(d.reason),evidence:cleanName(d.evidence),date:d.date||'',pence:-take,deductionId:d.deductionId});
   if(take<d.amount)carry.push({driver:p.driver,type:'deduction',date:d.date||'',amount:d.amount-take,reason:cleanName(d.reason),evidence:cleanName(d.evidence)});
  }
  p.damages.forEach((d,i)=>{
   const take=i===0?Math.min(room,d.amount,d.weeklyMax||rules.damageWeeklyCap,rules.damageWeeklyCap):0;room-=take;damage+=take;
   if(take)items.push({kind:'deduction',text:cleanName(d.reason),evidence:cleanName(d.evidence),date:d.date||'',pence:-take,balance:d.amount-take,deductionId:d.deductionId});
   if(take<d.amount)carry.push({driver:p.driver,type:'damage',date:d.date||'',amount:d.amount-take,reason:cleanName(d.reason),evidence:cleanName(d.evidence)});
  });
  if(!gross&&(p.damages.length||p.deductions.length))issue('check','Owes '+pounds([...p.damages,...p.deductions].reduce((n,d)=>n+d.amount,0))+' but has no pay this week.',p.driver);
  const net=gross-otherDeduction-damage;
  return {driver:p.driver,routes:full.length,ridealongs:p.ridealongs.size,ridealong,training:p.training,lead,performance:p.performance,other,otherDeduction,damage,gross,floor,net,hours,items,deductionsDue:[...p.deductions,...p.damages].reduce((n,d)=>n+d.amount,0)};
 }).filter(l=>l.gross>0||l.deductionsDue>0);
 for(const mark of mentorDays)if(!usedMentors.has(mark)){
  const [key,date]=mark.split('|');issue('check','Amazon shows a ridealong on '+date+' but no trainee is being paid for it.',drivers.get(key)?.driver||key);
 }
 const paid=lines.filter(l=>l.gross>0),sum=k=>lines.reduce((n,l)=>n+l[k],0);
 return {weekStart,lines,issues,carry,held,ready:!issues.some(i=>i.level==='stop'),
  totals:{drivers:paid.length,routes:sum('routes'),ridealongs:sum('ridealongs'),gross:sum('gross'),otherDeduction:sum('otherDeduction'),damage:sum('damage'),net:sum('net')}};
}

// Turns a finished week into payment documents. Everything here is checked again
// by the database, which works out its own totals.
export function toDocuments(result,drivers){
 if(!result.ready)throw Error('Fix the problems listed for this week first.');
 const byName=new Map(drivers.filter(d=>d.pay_name).map(d=>[nameKey(d.pay_name),d])),unmatched=[],loose=[],documents=[];
 for(const l of result.lines){
  if(!l.gross)continue;
  const d=byName.get(nameKey(l.driver));
  if(!d){unmatched.push(l.driver);continue;}
  if(l.items.some(i=>i.kind==='deduction'&&!i.deductionId)){loose.push(l.driver);continue;}
  documents.push({driver_id:d.id,minimum:Math.min(l.floor,l.gross),lines:l.items.map(i=>i.kind==='deduction'?
   {kind:'deduction',description:i.text+(i.evidence?' ('+i.evidence+')':''),quantity:1,rate:-i.pence,deduction_id:i.deductionId}:
   {kind:'income',description:i.text,quantity:i.quantity||1,rate:i.rate??i.pence})});
 }
 return {documents,unmatched,loose};
}
