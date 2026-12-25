begin;
create table public.besa_invoice_notices(
 id bigint generated always as identity primary key,invoice_id uuid not null references public.besa_invoices(id),sent boolean not null,problem text not null default '',at timestamptz not null default now()
);
create index besa_invoice_notices_idx on public.besa_invoice_notices(invoice_id);
alter table public.besa_invoice_notices enable row level security;revoke all on public.besa_invoice_notices from public,anon,authenticated,service_role;

-- Turns a finished pay sheet into draft invoices, all or nothing. A deduction uses an open one from the register, or is added to it.
create function private.besa_pay_sheet(a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v jsonb;x jsonb;out jsonb:='[]';lines jsonb;d uuid;w date:=(a->>'week_start')::date;amt integer;found_id uuid;me uuid:=auth.uid();
begin
 if not private.besa_is_admin() then raise exception 'Administrator verification required' using errcode='42501';end if;perform private.besa_allow('Payroll');
 perform private.besa_need(w is not null and extract(dow from w)=0,'The week must start on a Sunday');perform private.besa_need(jsonb_array_length(a->'invoices') between 1 and 500,'There is nothing to create');
 for v in select value from jsonb_array_elements(a->'invoices') loop
  d:=(v->>'driver_id')::uuid;lines:=(select coalesce(jsonb_agg(jsonb_build_object('kind','income','description',q->>'description','quantity',(q->>'quantity')::numeric,'rate',(q->>'rate')::integer)),'[]') from jsonb_array_elements(v->'income')q);
  for x in select value from jsonb_array_elements(coalesce(v->'deductions','[]')) loop
   amt:=(x->>'amount')::integer;perform private.besa_need(amt>0 and x->>'type' in('Van damage','Route deduction'),'Check the deductions');
   select q.id into found_id from public.besa_deductions q where q.driver_id=d and q.type=x->>'type' and q.status='Approved' and q.start_week<=w and (q.weekly_max is null or q.weekly_max>=amt) and q.amount-private.besa_deduction_taken(q.id)>=amt
    and not exists(select 1 from jsonb_array_elements(lines)l where l->>'deduction_id'=q.id::text) order by q.start_week,q.number limit 1 for update;
   if found_id is null then
    insert into public.besa_deductions(driver_id,type,amount,occurred_on,comment,reference,start_week,status,created_by,decided_by,decided_at)
     values(d,x->>'type',amt,w,rpad(left(trim(coalesce(x->>'comment','')),900),10),'Pay sheet, week starting '||to_char(w,'DD/MM/YYYY'),w,'Approved',me,me,now()) returning id into found_id;
    perform private.besa_event(d,'Deduction added from the pay sheet',x->>'type');
   end if;
   lines:=lines||jsonb_build_object('kind','deduction','description',x->>'comment','quantity',1,'rate',amt,'deduction_id',found_id);
  end loop;
  out:=out||jsonb_build_object('driver_id',d,'minimum',(v->>'minimum')::integer,'lines',lines);
 end loop;
 return private.besa_office('invoices.create',jsonb_build_object('week_start',w,'invoices',out));
end $$;
create function public.besa_pay_sheet(p_args jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.besa_pay_sheet(p_args) $$;

create function private.besa_told(p_week date) returns jsonb language plpgsql security definer set search_path='' as $$ begin
 if not private.besa_is_admin() then raise exception 'Administrator verification required' using errcode='42501';end if;
 return (select coalesce(jsonb_object_agg(q.invoice_id,jsonb_build_object('sent',q.sent,'problem',q.problem,'at',q.at)),'{}') from (select distinct on(n.invoice_id) n.* from public.besa_invoice_notices n join public.besa_invoices i on i.id=n.invoice_id where i.week_start=p_week order by n.invoice_id,n.sent desc,n.at desc)q);end $$;
create function public.besa_told(p_week date) returns jsonb language sql security invoker set search_path='' as $$ select private.besa_told(p_week) $$;
revoke all on function private.besa_pay_sheet(jsonb),public.besa_pay_sheet(jsonb),private.besa_told(date),public.besa_told(date) from public,anon;
grant execute on function private.besa_pay_sheet(jsonb),public.besa_pay_sheet(jsonb),private.besa_told(date),public.besa_told(date) to authenticated;

-- For the email function only: who to tell, each with a private link that opens their pay page.
create function public.besa_notice_batch(p_ids uuid[],p_actor uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r record;out jsonb:='[]';token text;begin
 if cardinality(p_ids)>50 then raise exception 'Too many at once';end if;
 for r in select i.id,i.number,i.week_start,i.driver_id,lower(b.email) email,b.first_name,p.stage from public.besa_invoices i join public.besa_drivers b on b.id=i.driver_id join public.besa_driver_profiles p on p.driver_id=i.driver_id
  where i.id=any(p_ids) and i.status in('Published','Part paid','Paid') and coalesce(b.email,'')<>'' and not exists(select 1 from public.besa_invoice_notices n where n.invoice_id=i.id and n.sent) loop
  token:=null;
  if r.stage<>'Offboarded' then token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');update public.besa_driver_invites set revoked_at=now() where driver_id=r.driver_id and revoked_at is null;
   insert into public.besa_driver_invites(driver_id,token_hash,created_by) values(r.driver_id,encode(sha256(convert_to(token,'UTF8')),'hex'),p_actor);end if;
  out:=out||jsonb_build_object('id',r.id,'number',r.number,'week_start',r.week_start,'email',r.email,'first_name',r.first_name,'token',token);
 end loop;return out;end $$;
create function public.besa_notice_done(p_id uuid,p_sent boolean,p_problem text) returns void language sql security definer set search_path='' as $$ insert into public.besa_invoice_notices(invoice_id,sent,problem) values(p_id,p_sent,left(coalesce(p_problem,''),200)) $$;
revoke all on function public.besa_notice_batch(uuid[],uuid),public.besa_notice_done(uuid,boolean,text) from public,anon,authenticated;grant execute on function public.besa_notice_batch(uuid[],uuid),public.besa_notice_done(uuid,boolean,text) to service_role;
commit;
