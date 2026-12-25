import {h,pounds,day,addDays,weekNo} from './ui.mjs';
// One layout for the office and the driver. HMRC: self-billed VAT invoices are only
// for VAT-registered suppliers, so everyone else gets a payment statement.
export function paymentDocument(i,{evidence}={}){
 const isVat=i.vat>0,s=i.supplier||{name:i.driver},c=i.customer||{name:'BESA Logistics Ltd'},income=i.lines.filter(l=>l.kind==='income'),taken=i.lines.filter(l=>l.kind==='deduction');
 const row=(l,cut)=>h('tr',{},h('td',{},l.description,cut&&h('small',{},['DE'+l.deduction_number,l.remaining>0?pounds(l.remaining)+' left to pay':'Now fully paid'].join(' · ')),cut&&l.evidence_id&&evidence?h('button',{type:'button',class:'p-link doc-noprint',onclick:()=>evidence(l.evidence_id)},'See photo'):''),h('td',{},Number(l.quantity)),h('td',{},pounds(l.rate)),h('td',{},(cut?'-':'')+pounds(l.total)));
 const table=(title,lines,cut)=>h('table',{},h('thead',{},h('tr',{},h('th',{},title),h('th',{},'Qty'),h('th',{},'Rate'),h('th',{},'Total'))),h('tbody',{},lines.map(l=>row(l,cut))));
 const sum=(a,b,strong)=>h('div',{class:strong?'strong':''},h('span',{},a),h('span',{},b));
 return h('article',{class:'doc'},i.test&&h('p',{class:'doc-void'},'TEST. Not a real payment'),
  h('header',{},h('div',{},h('p',{class:'doc-kind'},isVat?'VAT invoice · SELF-BILLING':'Payment statement'),h('h2',{},i.number||'Draft')),h('div',{class:'doc-right'},h('p',{},'Issued '+(i.approved_at||i.published_at?day(i.published_at||i.approved_at):'not yet')),h('p',{},'Week '+weekNo(i.week_start)+': '+day(i.week_start)+' to '+day(addDays(i.week_start,6))))),
  h('div',{class:'doc-parties'},h('div',{},h('small',{},'Driver'),h('strong',{},s.name),s.address&&h('p',{},s.address),s.reference&&h('p',{},'Ref '+s.reference),isVat&&s.vat_number&&h('p',{},'VAT GB'+s.vat_number)),h('div',{},h('small',{},'Paid by'),h('strong',{},c.name),c.address&&h('p',{},c.address),isVat&&c.vat_number&&h('p',{},'VAT '+c.vat_number))),
  table('Earnings',income,false),taken.length?table('Deductions',taken,true):'',
  h('div',{class:'doc-sum'},sum('Earnings',pounds(i.income)),isVat&&sum('VAT at 20%',pounds(i.vat)),i.deducted>0&&sum('Deductions','-'+pounds(i.deducted)),i.admin_fee>0&&sum('Admin fee','-'+pounds(i.admin_fee)),sum('Total to you',pounds(i.payable),true),i.paid>0&&sum('Paid',pounds(i.paid)),i.paid>0&&i.paid<i.payable&&sum('Still to pay',pounds(i.payable-i.paid))),
  isVat?h('p',{class:'doc-foot'},'The VAT shown is your output tax due to HMRC.'):h('p',{class:'doc-foot'},'This is a record of payment for self-employed work. It is not a VAT invoice. You are responsible for your own tax and National Insurance.'),
  i.status==='Void'?h('p',{class:'doc-void'},'VOID'+(i.void_reason?': '+i.void_reason:'')):'');
}
export function printDocument(){document.body.classList.add('doc-printing');window.addEventListener('afterprint',()=>document.body.classList.remove('doc-printing'),{once:true});window.print();}
