-- Adds tables only. Existing records are not rewritten.
-- Browsers have no direct table access. Everything goes through two entry points:
-- public.besa_office (administrators, two-step) and public.besa_portal (one driver, own records).
-- Money is whole pence. Tables stay in "public" so the existing daily backup includes them.
begin;
create table public.besa_company(
 id boolean primary key default true check(id),name text not null,address text not null,vat_number text not null default '',
 company_number text not null default '',email text not null default '',prefix text not null check(prefix ~ '^[A-Z]{2,6}$'),next_document bigint not null default 1,
 next_test bigint not null default 1,van_check_url text not null default 'https://checks.besalogistics.co.uk/' check(van_check_url='' or van_check_url ~ '^https://')
);
insert into public.besa_company(name,address,company_number,email,prefix)
values('BESA LOGISTICS LTD','203 Kilburn High Road, London, NW6 7HY','14938271','info@besalogistics.org','BLL');

create table public.besa_driver_accounts(
 driver_id uuid primary key references public.besa_drivers(id),user_id uuid not null unique references auth.users(id),
 created_at timestamptz not null default now(),disabled_at timestamptz
);
create table public.besa_driver_profiles(
 driver_id uuid primary key references public.besa_drivers(id),
 stage text not null default 'Invited' check(stage in('Invited','In progress','Awaiting approval','Active','Offboarded')),
 reference_no text unique,pay_name text,role text not null default 'Driver',work_type text not null default 'Self-employed',
 depot text not null default 'DME4',transporter_id text,exclude_from_capacity boolean not null default false,
 date_of_birth date,nationality text,whatsapp text,
 kin_name text,kin_relationship text,kin_phone text,kin_email text,kin_address text,
 training_location text,training_address text,training_at timestamptz,
 is_test boolean not null default false,admin_fee_exempt boolean not null default false,
 submitted_at timestamptz,approved_at timestamptz,approved_by uuid,offboarded_at timestamptz,offboard_reason text,
 updated_at timestamptz not null default now()
);
create unique index besa_driver_pay_name_idx on public.besa_driver_profiles(lower(pay_name));
create sequence public.besa_driver_reference_seq start 2001;
create table public.besa_driver_addresses(
 id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.besa_drivers(id),
 line1 text not null,line2 text not null default '',city text not null,postcode text not null,country text not null default 'United Kingdom',
 from_date date not null,to_date date,check(to_date is null or to_date>=from_date)
);
create index besa_driver_addresses_idx on public.besa_driver_addresses(driver_id,from_date desc);
-- National insurance, bank and tax details. Office screens show the last digits until unlocked.
create table public.besa_driver_finance(
 driver_id uuid primary key references public.besa_drivers(id),ni_number text,
 bank_holder text,bank_name text,sort_code text,account_number text,bank_approved_at timestamptz,bank_approved_by uuid,
 bank_pending jsonb,utr text,utr_status text not null default 'Not provided' check(utr_status in('Not provided','Provided','Verified')),
 vat_number text,vat_status text not null default 'Not registered' check(vat_status in('Not registered','Provided','Verified','Cancelled')),
 vat_checked_at timestamptz,updated_at timestamptz not null default now()
);
create table public.besa_driver_files(
 id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.besa_drivers(id),
 kind text not null check(kind in('passport-cover','passport-page','right-to-work','licence-front','licence-back','selfie','dvla-check','proof-of-address','toxicology','background','induction','deduction-evidence','incident','other')),
 name text not null check(length(name) between 1 and 140),path text not null unique,uploaded_by uuid not null,by_driver boolean not null,
 uploaded_at timestamptz not null default now()
);
create index besa_driver_files_idx on public.besa_driver_files(driver_id,uploaded_at desc);
create table public.besa_driver_checks(
 driver_id uuid not null references public.besa_drivers(id),kind text not null check(kind in('right-to-work','licence','background','toxicology','induction')),
 details jsonb not null default '{}'::jsonb check(jsonb_typeof(details)='object' and octet_length(details::text)<=8000),
 status text not null default 'Not started' check(status in('Not started','In review','Approved','Rejected')),
 method text,evidence_id uuid references public.besa_driver_files(id),expires_on date,no_expiry boolean not null default false,
 decided_by uuid,decided_at timestamptz,reason text,primary key(driver_id,kind)
);
create table public.besa_agreements(
 id uuid primary key default gen_random_uuid(),title text not null,version integer not null default 1,purpose text not null default 'general' check(purpose in('general','self-billing')),
 path text not null unique,sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),required boolean not null default true,
 published_at timestamptz,archived_at timestamptz,created_at timestamptz not null default now(),created_by uuid not null,unique(title,version)
);
create table public.besa_agreement_signatures(
 id uuid primary key default gen_random_uuid(),agreement_id uuid not null references public.besa_agreements(id),driver_id uuid not null references public.besa_drivers(id),
 signed_name text not null,sha256 text not null,vat_number text,signed_at timestamptz not null default now(),expires_on date,user_id uuid not null
);
create unique index besa_signature_once on public.besa_agreement_signatures(agreement_id,driver_id) where expires_on is null;
create index besa_signatures_driver_idx on public.besa_agreement_signatures(driver_id);
create sequence public.besa_deduction_seq start 1001;
create table public.besa_deductions(
 id uuid primary key default gen_random_uuid(),number bigint not null unique default nextval('public.besa_deduction_seq'),driver_id uuid not null references public.besa_drivers(id),
 type text not null check(type in('Van damage','Route deduction','Fine','Parking','Fuel','Loan repayment','Other')),
 amount integer not null check(amount between 1 and 10000000),weekly_max integer check(weekly_max>0),occurred_on date not null,comment text not null check(length(comment) between 10 and 1000),
 reference text not null default '',evidence_id uuid references public.besa_driver_files(id),start_week date not null check(extract(dow from start_week)=0),
 status text not null default 'Awaiting approval' check(status in('Awaiting approval','Approved','Rejected','Closed')),
 created_by uuid not null,created_at timestamptz not null default now(),decided_by uuid,decided_at timestamptz,closed_reason text
);
create index besa_deductions_driver_idx on public.besa_deductions(driver_id,status);
create table public.besa_invoices(
 id uuid primary key default gen_random_uuid(),number text unique,driver_id uuid not null references public.besa_drivers(id),
 week_start date not null check(extract(dow from week_start)=0),status text not null default 'Draft' check(status in('Draft','Approved','Published','Part paid','Paid','Void')),
 income integer not null check(income>=0),vat integer not null default 0 check(vat>=0),deducted integer not null default 0 check(deducted>=0),admin_fee integer not null default 0 check(admin_fee>=0),payable integer not null check(payable>=0),
 minimum integer not null default 0 check(minimum>=0),supplier jsonb,customer jsonb,created_by uuid not null,created_at timestamptz not null default now(),
 approved_by uuid,approved_at timestamptz,published_at timestamptz,first_viewed_at timestamptz,voided_at timestamptz,void_reason text,
 check(payable=income+vat-deducted-admin_fee)
);
create unique index besa_invoice_one_live on public.besa_invoices(driver_id,week_start) where status<>'Void';
create index besa_invoices_week_idx on public.besa_invoices(week_start,status);
create table public.besa_invoice_lines(
 id bigint generated always as identity primary key,invoice_id uuid not null references public.besa_invoices(id),position integer not null,
 kind text not null check(kind in('income','deduction')),description text not null check(length(description) between 1 and 300),
 quantity numeric(8,2) not null check(quantity>0),rate integer not null check(rate>=0),total integer not null check(total>=0),deduction_id uuid references public.besa_deductions(id),
 check((kind='deduction')=(deduction_id is not null)),unique(invoice_id,position)
);
create index besa_invoice_lines_deduction_idx on public.besa_invoice_lines(deduction_id);
create table public.besa_payments(
 id uuid primary key default gen_random_uuid(),invoice_id uuid not null references public.besa_invoices(id),amount integer not null check(amount>0),
 paid_on date not null,reference text not null default '',recorded_by uuid not null,recorded_at timestamptz not null default now()
);
create index besa_payments_invoice_idx on public.besa_payments(invoice_id);
create table public.besa_queries(
 id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.besa_drivers(id),invoice_id uuid references public.besa_invoices(id),deduction_id uuid references public.besa_deductions(id),
 message text not null check(length(message) between 5 and 1000),reply text,created_at timestamptz not null default now(),answered_at timestamptz,answered_by uuid,
 check(num_nonnulls(invoice_id,deduction_id)=1)
);
create index besa_queries_driver_idx on public.besa_queries(driver_id,created_at desc);
create table public.besa_driver_notes(
 id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.besa_drivers(id),body text not null check(length(body) between 1 and 2000),created_by uuid not null,created_at timestamptz not null default now()
);
create index besa_driver_notes_idx on public.besa_driver_notes(driver_id,created_at desc);
-- Who did what. Never holds bank, tax or identity numbers.
create table public.besa_driver_events(
 id bigint generated always as identity primary key,driver_id uuid references public.besa_drivers(id),actor uuid,event text not null,detail text not null default '',at timestamptz not null default now()
);
create index besa_driver_events_idx on public.besa_driver_events(driver_id,at desc);
-- Rates by date. A past rate is never edited, so an old week always calculates the same.
create table public.besa_rates(
 id bigint generated always as identity primary key,kind text not null check(kind in('day','ridealong','app-training','contract-hour','minimum-wage','admin-fee','damage-cap')),
 pence integer not null check(pence between 0 and 1000000),valid_from date not null,valid_to date check(valid_to is null or valid_to>=valid_from),created_by uuid,created_at timestamptz not null default now(),unique(kind,valid_from)
);
insert into public.besa_rates(kind,pence,valid_from,valid_to) values('day',13770,'2000-01-01',null),('day',14040,'2027-01-03',null),('ridealong',11700,'2000-01-01',null),('app-training',7500,'2000-01-01',null),
 ('contract-hour',1530,'2000-01-01','2027-01-02'),('minimum-wage',1271,'2026-04-01','2027-03-31'),('admin-fee',1500,'2000-01-01',null),('damage-cap',5000,'2000-01-01',null);
-- What each office user may do here. No row means Owner, so current administrators keep full access.
create table public.besa_staff_roles(user_id uuid primary key references auth.users(id),role text not null check(role in('Owner','Payroll','Onboarding','Operations')),set_by uuid not null,set_at timestamptz not null default now());
do $$ declare t text;begin
 foreach t in array array['besa_rates','besa_staff_roles','besa_company','besa_driver_accounts','besa_driver_profiles','besa_driver_addresses','besa_driver_finance','besa_driver_files','besa_driver_checks','besa_agreements','besa_agreement_signatures','besa_deductions','besa_invoices','besa_invoice_lines','besa_payments','besa_queries','besa_driver_notes','besa_driver_events'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end $$;
revoke all on sequence public.besa_driver_reference_seq,public.besa_deduction_seq from public,anon,authenticated;

-- Approved figures are frozen. Correct a mistake by voiding and issuing again.
create function private.besa_freeze_invoice() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='DELETE' then raise exception 'Invoices are never deleted' using errcode='42501';end if;
 if old.status<>'Draft' and (new.income,new.vat,new.deducted,new.admin_fee,new.payable,new.minimum,new.driver_id,new.week_start,new.number,new.supplier,new.customer) is distinct from (old.income,old.vat,old.deducted,old.admin_fee,old.payable,old.minimum,old.driver_id,old.week_start,old.number,old.supplier,old.customer)
 then raise exception 'Approved invoices cannot be changed' using errcode='42501';end if;
 return new;end $$;
create trigger besa_freeze_invoice before update or delete on public.besa_invoices for each row execute function private.besa_freeze_invoice();
create function private.besa_freeze_line() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op<>'INSERT' or (select status from public.besa_invoices where id=new.invoice_id)<>'Draft' then raise exception 'Invoice lines cannot be changed' using errcode='42501';end if;return new;end $$;
create trigger besa_freeze_line before insert or update or delete on public.besa_invoice_lines for each row execute function private.besa_freeze_line();
create function private.besa_append_only() returns trigger language plpgsql set search_path='' as $$ begin raise exception 'This record is permanent' using errcode='42501';end $$;
create trigger besa_signature_permanent before update or delete on public.besa_agreement_signatures for each row execute function private.besa_append_only();
create trigger besa_event_permanent before update or delete on public.besa_driver_events for each row execute function private.besa_append_only();
create trigger besa_payment_permanent before update or delete on public.besa_payments for each row execute function private.besa_append_only();

create function private.besa_my_driver() returns uuid language sql stable security definer set search_path='' as $$
 select a.driver_id from public.besa_driver_accounts a join public.besa_driver_profiles p using(driver_id)
 where a.user_id=(select auth.uid()) and a.disabled_at is null $$;
revoke all on function private.besa_my_driver() from public,anon;grant execute on function private.besa_my_driver() to authenticated;
create function private.besa_event(p_driver uuid,p_event text,p_detail text default '') returns void language sql set search_path='' as $$
 insert into public.besa_driver_events(driver_id,actor,event,detail) values(p_driver,auth.uid(),p_event,left(p_detail,500)) $$;
create function private.besa_need(ok boolean,message text) returns void language plpgsql set search_path='' as $$ begin if ok is not true then raise exception '%',message using errcode='P0001';end if;end $$;
create function private.besa_mask(v text) returns text language sql immutable set search_path='' as $$ select case when coalesce(v,'')='' then null else '•••• '||right(v,least(4,length(v)/2)) end $$;
create function private.besa_actor(p uuid) returns text language sql stable set search_path='' as $$ select case when p is null then 'System' when exists(select 1 from public.besa_driver_accounts where user_id=p) then 'Driver' else coalesce((select email from auth.users where id=p),'Office') end $$;
create function private.besa_deduction_taken(p uuid) returns integer language sql stable set search_path='' as $$
 select coalesce(sum(l.total),0)::integer from public.besa_invoice_lines l join public.besa_invoices i on i.id=l.invoice_id where l.deduction_id=p and i.status<>'Void' $$;

create function private.besa_rate(p_kind text,p_on date) returns integer language sql stable set search_path='' as $$
 select pence from public.besa_rates where kind=p_kind and valid_from<=p_on and (valid_to is null or valid_to>=p_on) order by valid_from desc limit 1 $$;
create function private.besa_role() returns text language sql stable security definer set search_path='' as $$ select coalesce((select role from public.besa_staff_roles where user_id=(select auth.uid())),'Owner') $$;
create function private.besa_allow(p_area text) returns void language plpgsql stable set search_path='' as $$ begin
 if private.besa_role() not in('Owner',p_area) then raise exception 'Your role does not allow this. Ask an owner.' using errcode='P0001';end if;end $$;

-- What a driver still has to do, and what the office still has to approve.
create function private.besa_progress(p uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare pr public.besa_driver_profiles;fi public.besa_driver_finance;d public.besa_drivers;steps jsonb:='[]';today date:=(now() at time zone 'Europe/London')::date;rtw public.besa_driver_checks;lic public.besa_driver_checks;missing integer;f text[];
begin
 select * into pr from public.besa_driver_profiles where driver_id=p;select * into fi from public.besa_driver_finance where driver_id=p;select * into d from public.besa_drivers where id=p;
 select * into rtw from public.besa_driver_checks where driver_id=p and kind='right-to-work';select * into lic from public.besa_driver_checks where driver_id=p and kind='licence';
 select coalesce(array_agg(distinct kind),'{}') into f from public.besa_driver_files where driver_id=p;
 select count(*) into missing from public.besa_agreements a where a.published_at is not null and a.archived_at is null and a.required and (a.purpose='general' or fi.vat_status in('Provided','Verified'))
  and not exists(select 1 from public.besa_agreement_signatures s where s.agreement_id=a.id and s.driver_id=p and (s.expires_on is null or s.expires_on>=today and s.vat_number=fi.vat_number));
 return jsonb_build_array(
  jsonb_build_object('key','details','label','Personal details','state',case when pr.date_of_birth is not null and coalesce(pr.nationality,'')<>'' and coalesce(pr.kin_name,'')<>'' and coalesce(pr.kin_phone,'')<>'' and coalesce(d.phone,'')<>'' and exists(select 1 from public.besa_driver_addresses where driver_id=p and to_date is null) then 'done' else 'todo' end),
  jsonb_build_object('key','right-to-work','label','Right to work','state',case when rtw.status='Approved' then case when rtw.expires_on<today then 'expired' else 'done' end when rtw.status='Rejected' then 'rejected' when rtw.status='In review' then 'review' else 'todo' end,'reason',rtw.reason,'expires_on',rtw.expires_on),
  jsonb_build_object('key','licence','label','Driving licence','state',case when lic.status='Approved' then case when lic.expires_on<today then 'expired' else 'done' end when lic.status='Rejected' then 'rejected' when lic.status='In review' then 'review' else 'todo' end,'reason',lic.reason,'expires_on',lic.expires_on),
  jsonb_build_object('key','bank','label','Bank details','state',case when fi.bank_pending is not null then 'review' when fi.bank_approved_at is not null then 'done' else 'todo' end),
  jsonb_build_object('key','tax','label','Tax details','state',case when coalesce(fi.ni_number,'')<>'' and (fi.vat_status in('Not registered','Verified','Cancelled')) then 'done' when coalesce(fi.ni_number,'')<>'' then 'review' else 'todo' end),
  jsonb_build_object('key','agreements','label','Agreements','state',case when missing=0 and exists(select 1 from public.besa_agreements where published_at is not null and archived_at is null and required) then 'done' else 'todo' end,'missing',missing));
end $$;
create function private.besa_invoice_json(p uuid) returns jsonb language sql stable set search_path='' as $$
 select to_jsonb(i)-'created_by'-'approved_by'||jsonb_build_object('test',coalesce((select is_test from public.besa_driver_profiles where driver_id=i.driver_id),false),'driver',concat_ws(' ',d.first_name,d.last_name),'lines',(select coalesce(jsonb_agg(jsonb_build_object('kind',l.kind,'description',l.description,'quantity',l.quantity,'rate',l.rate,'total',l.total,'deduction_id',l.deduction_id,
   'reference',x.reference,'deduction_number',x.number,'evidence_id',x.evidence_id,'remaining',case when x.id is null then null else greatest(0,x.amount-private.besa_deduction_taken(x.id)) end) order by l.position),'[]') from public.besa_invoice_lines l left join public.besa_deductions x on x.id=l.deduction_id where l.invoice_id=i.id),
  'payments',(select coalesce(jsonb_agg(jsonb_build_object('amount',amount,'paid_on',paid_on,'reference',reference) order by paid_on),'[]') from public.besa_payments where invoice_id=i.id),
  'paid',(select coalesce(sum(amount),0) from public.besa_payments where invoice_id=i.id),
  'queries',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'message',message,'reply',reply,'created_at',created_at,'answered_at',answered_at) order by created_at),'[]') from public.besa_queries where invoice_id=i.id))
 from public.besa_invoices i join public.besa_drivers d on d.id=i.driver_id where i.id=p $$;

create function private.besa_invoice_problems(p uuid) returns text[] language plpgsql stable set search_path='' as $$
declare i public.besa_invoices;f public.besa_driver_finance;out text[]:='{}';today date:=(now() at time zone 'Europe/London')::date;begin
 select * into i from public.besa_invoices where id=p;select * into f from public.besa_driver_finance where driver_id=i.driver_id;
 if f.bank_approved_at is null then out:=out||'No approved bank details'::text;end if;
 if f.bank_pending is not null then out:=out||'A bank detail change is waiting for approval'::text;end if;
 if not exists(select 1 from public.besa_driver_addresses where driver_id=i.driver_id and to_date is null) then out:=out||'No current address'::text;end if;
 if i.vat>0 and f.vat_status is distinct from 'Verified' then out:=out||'VAT number is not verified'::text;end if;
 if i.vat=0 and f.vat_status='Verified' and i.income>0 then out:=out||'Driver is VAT registered but this has no VAT. Void it and create it again'::text;end if;
 if i.vat>0 and not exists(select 1 from public.besa_agreement_signatures s join public.besa_agreements a on a.id=s.agreement_id where s.driver_id=i.driver_id and a.purpose='self-billing' and s.vat_number=f.vat_number and s.expires_on>=today)
  then out:=out||'No current self-billing agreement for this VAT number'::text;end if;
 if (select vat_number from public.besa_company)='' and i.vat>0 then out:=out||'Add the BESA VAT number in Settings'::text;end if;
 return out;end $$;

create function private.besa_office(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();d uuid;v jsonb;r record;x record;inv public.besa_invoices;ded public.besa_deductions;fin public.besa_driver_finance;prof public.besa_driver_profiles;today date:=(now() at time zone 'Europe/London')::date;
 n integer;pos integer;tot integer;inc integer;dedt integer;vat integer;fee integer;left_amt integer;txt text;problems text[];newid uuid;results jsonb:='[]';
begin
 if not private.besa_is_admin() then raise exception 'Administrator verification required' using errcode='42501';end if;
 if a ? 'driver_id' then d:=(a->>'driver_id')::uuid;perform private.besa_need(exists(select 1 from public.besa_drivers where id=d),'Driver not found');end if;
 if p_action in('company.save','rate.add','staff','staff.role') then perform private.besa_allow('Owner');
 elsif p_action like 'invoice%' or p_action in('bank.decide','vat.decide','driver.unlock','deduction.decide','deduction.close') then perform private.besa_allow('Payroll');
 elsif p_action in('driver.start','driver.test','driver.save','check.decide','driver.activate','driver.offboard') or p_action like 'agreement.%' then perform private.besa_allow('Onboarding');end if;
 case p_action
 when 'me' then return jsonb_build_object('role',private.besa_role());
 when 'staff' then return (select coalesce(jsonb_agg(jsonb_build_object('user_id',q.user_id,'email',q.email,'role',coalesce(z.role,'Owner'),'me',q.user_id=me) order by q.email),'[]') from public.besa_admins q left join public.besa_staff_roles z on z.user_id=q.user_id);
 when 'staff.role' then
  perform pg_advisory_xact_lock(hashtextextended('besa-roles',0));perform private.besa_need(exists(select 1 from public.besa_admins where user_id=(a->>'user_id')::uuid),'Not an office user');
  insert into public.besa_staff_roles(user_id,role,set_by) values((a->>'user_id')::uuid,a->>'role',me) on conflict(user_id) do update set role=excluded.role,set_by=me,set_at=now();
  perform private.besa_need(exists(select 1 from public.besa_admins q left join public.besa_staff_roles z on z.user_id=q.user_id where coalesce(z.role,'Owner')='Owner'),'There must be at least one owner');
  perform private.besa_event(null,'Role changed',(select email from public.besa_admins where user_id=(a->>'user_id')::uuid)||' to '||(a->>'role'));return '{"ok":true}';
 when 'rates' then return (select jsonb_agg(jsonb_build_object('kind',kind,'pence',pence,'valid_from',valid_from,'valid_to',valid_to) order by kind,valid_from) from public.besa_rates);
 when 'rate.add' then
  perform private.besa_need((a->>'valid_from')::date>today,'A new rate must start in the future, so past weeks never change');
  insert into public.besa_rates(kind,pence,valid_from,valid_to,created_by) values(a->>'kind',(a->>'pence')::integer,(a->>'valid_from')::date,nullif(a->>'valid_to','')::date,me) on conflict(kind,valid_from) do update set pence=excluded.pence,valid_to=excluded.valid_to,created_by=me,created_at=now();
  perform private.besa_event(null,'Rate added',(a->>'kind')||' from '||(a->>'valid_from'));return '{"ok":true}';
 when 'driver.test' then
  txt:=lower(trim(coalesce(a->>'email','')));perform private.besa_need(txt ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$','Give an email address you can open');
  perform private.besa_need(not exists(select 1 from public.besa_drivers where lower(email)=txt),'A driver already uses that email');
  insert into public.besa_drivers(first_name,last_name,email,status) values('Test',left(trim(coalesce(nullif(a->>'name',''),'Driver')),60),txt,'Onboarding') returning id into newid;
  insert into public.besa_driver_profiles(driver_id,is_test,reference_no,pay_name) select newid,true,'TEST'||nextval('public.besa_driver_reference_seq'),concat_ws(' ',b.first_name,b.last_name) from public.besa_drivers b where b.id=newid;
  insert into public.besa_driver_finance(driver_id) values(newid);perform private.besa_event(newid,'Test driver created');return jsonb_build_object('id',newid);
 when 'dashboard' then
  return jsonb_build_object('stages',(select coalesce(jsonb_object_agg(stage,c),'{}') from(select stage,count(*)c from public.besa_driver_profiles group by stage)s),
   'expiring',(select coalesce(jsonb_agg(jsonb_build_object('driver_id',c.driver_id,'name',concat_ws(' ',b.first_name,b.last_name),'kind',c.kind,'expires_on',c.expires_on) order by c.expires_on),'[]') from public.besa_driver_checks c join public.besa_drivers b on b.id=c.driver_id join public.besa_driver_profiles p on p.driver_id=c.driver_id where c.status='Approved' and c.expires_on<=today+60 and p.stage='Active'),
   'bank_review',(select count(*) from public.besa_driver_finance where bank_pending is not null),'queries',(select count(*) from public.besa_queries where answered_at is null),
   'deductions_waiting',(select count(*) from public.besa_deductions where status='Awaiting approval'));
 when 'drivers' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',concat_ws(' ',b.first_name,b.last_name),'email',b.email,'phone',b.phone,'status',b.status,'stage',p.stage,'reference_no',p.reference_no,'pay_name',p.pay_name,'test',coalesce(p.is_test,false),'depot',p.depot,'role',p.role,'vat',f.vat_status='Verified','has_login',ac.user_id is not null and ac.disabled_at is null,'progress',case when p.driver_id is null then null else private.besa_progress(b.id) end) order by b.first_name,b.last_name),'[]')
   from public.besa_drivers b left join public.besa_driver_profiles p on p.driver_id=b.id left join public.besa_driver_finance f on f.driver_id=b.id left join public.besa_driver_accounts ac on ac.driver_id=b.id where b.status<>'Archived');
 when 'driver.start' then
  insert into public.besa_driver_profiles(driver_id,reference_no,pay_name) select b.id,(select prefix from public.besa_company)||nextval('public.besa_driver_reference_seq'),concat_ws(' ',b.first_name,b.last_name) from public.besa_drivers b where b.id=d on conflict do nothing;
  insert into public.besa_driver_finance(driver_id) values(d) on conflict do nothing;perform private.besa_event(d,'Onboarding started');return '{"ok":true}';
 when 'driver' then
  select * into prof from public.besa_driver_profiles where driver_id=d;select * into fin from public.besa_driver_finance where driver_id=d;
  return jsonb_build_object('person',(select to_jsonb(b)-'notes'-'licence_number' from public.besa_drivers b where id=d),'profile',to_jsonb(prof),'progress',private.besa_progress(d),
   'has_login',exists(select 1 from public.besa_driver_accounts where driver_id=d and disabled_at is null),
   'addresses',(select coalesce(jsonb_agg(to_jsonb(q) order by q.from_date desc),'[]') from public.besa_driver_addresses q where driver_id=d),
   'finance',jsonb_build_object('ni',private.besa_mask(fin.ni_number),'bank_holder',fin.bank_holder,'bank_name',fin.bank_name,'sort_code',private.besa_mask(fin.sort_code),'account_number',private.besa_mask(fin.account_number),'bank_approved_at',fin.bank_approved_at,'bank_pending',fin.bank_pending is not null,'utr',private.besa_mask(fin.utr),'utr_status',fin.utr_status,'vat_number',fin.vat_number,'vat_status',fin.vat_status,'vat_checked_at',fin.vat_checked_at),
   'checks',(select coalesce(jsonb_object_agg(c.kind,to_jsonb(c)-'decided_by'||jsonb_build_object('decided_by',private.besa_actor(c.decided_by))),'{}') from public.besa_driver_checks c where driver_id=d),
   'files',(select coalesce(jsonb_agg(to_jsonb(q)-'uploaded_by' order by q.uploaded_at desc),'[]') from public.besa_driver_files q where driver_id=d),
   'agreements',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'title',g.title,'version',g.version,'path',g.path,'required',g.required,'purpose',g.purpose,'signed_at',s.signed_at,'signed_name',s.signed_name,'expires_on',s.expires_on) order by g.title,g.version),'[]') from public.besa_agreements g left join lateral(select * from public.besa_agreement_signatures where agreement_id=g.id and driver_id=d order by signed_at desc limit 1)s on true where g.published_at is not null and (g.archived_at is null or s.id is not null)),
   'deductions',(select coalesce(jsonb_agg(to_jsonb(q)-'created_by'-'decided_by'||jsonb_build_object('taken',private.besa_deduction_taken(q.id)) order by q.created_at desc),'[]') from public.besa_deductions q where driver_id=d),
   'invoices',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'number',q.number,'week_start',q.week_start,'status',q.status,'payable',q.payable) order by q.week_start desc),'[]') from public.besa_invoices q where driver_id=d),
   'notes',(select coalesce(jsonb_agg(jsonb_build_object('body',q.body,'at',q.created_at,'by',private.besa_actor(q.created_by)) order by q.created_at desc),'[]') from public.besa_driver_notes q where driver_id=d),
   'events',(select coalesce(jsonb_agg(q.j),'[]') from(select jsonb_build_object('event',event,'detail',detail,'at',at,'by',private.besa_actor(actor)) j from public.besa_driver_events where driver_id=d order by at desc,id desc limit 60)q));
 when 'driver.save' then
  v:=a->'fields';
  update public.besa_driver_profiles set pay_name=coalesce(nullif(trim(v->>'pay_name'),''),pay_name),role=coalesce(nullif(v->>'role',''),role),work_type=coalesce(nullif(v->>'work_type',''),work_type),depot=coalesce(nullif(v->>'depot',''),depot),
   transporter_id=case when v?'transporter_id' then nullif(v->>'transporter_id','') else transporter_id end,exclude_from_capacity=coalesce((v->>'exclude_from_capacity')::boolean,exclude_from_capacity),admin_fee_exempt=coalesce((v->>'admin_fee_exempt')::boolean,admin_fee_exempt),
   training_location=case when v?'training_location' then v->>'training_location' else training_location end,training_address=case when v?'training_address' then v->>'training_address' else training_address end,
   training_at=case when v?'training_at' then nullif(v->>'training_at','')::timestamp at time zone 'Europe/London' else training_at end,updated_at=now() where driver_id=d;
  perform private.besa_need(found,'Start onboarding for this driver first');perform private.besa_event(d,'Operational details updated');return '{"ok":true}';
 when 'driver.unlock' then
  -- Every look at full details is recorded.
  select * into fin from public.besa_driver_finance where driver_id=d;perform private.besa_event(d,'Bank and tax details viewed');
  return jsonb_build_object('ni',fin.ni_number,'sort_code',fin.sort_code,'account_number',fin.account_number,'utr',fin.utr,'pending',fin.bank_pending);
 when 'bank.decide' then
  select * into fin from public.besa_driver_finance where driver_id=d for update;perform private.besa_need(fin.bank_pending is not null,'There is no bank change to review');
  if (a->>'approve')::boolean then
   perform private.besa_need((a->>'confirmed')::boolean,'Confirm the details with the driver by phone first');
   update public.besa_driver_finance set bank_holder=bank_pending->>'holder',bank_name=bank_pending->>'bank',sort_code=bank_pending->>'sort_code',account_number=bank_pending->>'account_number',bank_pending=null,bank_approved_at=now(),bank_approved_by=me,updated_at=now() where driver_id=d;
   perform private.besa_event(d,'Bank details approved','Confirmed with the driver');
  else update public.besa_driver_finance set bank_pending=null,updated_at=now() where driver_id=d;perform private.besa_event(d,'Bank details rejected',coalesce(a->>'reason',''));end if;return '{"ok":true}';
 when 'vat.decide' then
  perform private.besa_need(a->>'status' in('Verified','Cancelled','Not registered'),'Choose a VAT status');
  select * into fin from public.besa_driver_finance where driver_id=d;perform private.besa_need(a->>'status'<>'Verified' or coalesce(fin.vat_number,'')<>'','The driver has not given a VAT number');
  update public.besa_driver_finance set vat_status=a->>'status',vat_checked_at=now(),updated_at=now() where driver_id=d;perform private.besa_event(d,'VAT status set to '||(a->>'status'));return '{"ok":true}';
 when 'check.decide' then
  perform private.besa_need(a->>'kind' in('right-to-work','licence','background','toxicology','induction'),'Unknown check');
  if (a->>'approve')::boolean then
   perform private.besa_need(coalesce(a->>'method','')<>'','Say how the check was done');
   perform private.besa_need(exists(select 1 from public.besa_driver_files where id=(a->>'evidence_id')::uuid and driver_id=d),'Attach the evidence of the check');
   perform private.besa_need((nullif(a->>'expires_on','') is not null)<>coalesce((a->>'no_expiry')::boolean,false),'Give an expiry date, or confirm there is none');
   perform private.besa_need(nullif(a->>'expires_on','') is null or (a->>'expires_on')::date>=today,'The expiry date has already passed');
   if a->>'kind'='right-to-work' then perform private.besa_need(a->>'method' in('Original document seen in person','Digital identity provider','Home Office online check'),'Choose an accepted right to work method');end if;
  else perform private.besa_need(length(trim(coalesce(a->>'reason','')))>=5,'Tell the driver why');end if;
  insert into public.besa_driver_checks(driver_id,kind,status,method,evidence_id,expires_on,no_expiry,decided_by,decided_at,reason)
   values(d,a->>'kind',case when (a->>'approve')::boolean then 'Approved' else 'Rejected' end,a->>'method',(nullif(a->>'evidence_id',''))::uuid,nullif(a->>'expires_on','')::date,coalesce((a->>'no_expiry')::boolean,false),me,now(),nullif(a->>'reason',''))
   on conflict(driver_id,kind) do update set status=excluded.status,method=excluded.method,evidence_id=excluded.evidence_id,expires_on=excluded.expires_on,no_expiry=excluded.no_expiry,decided_by=me,decided_at=now(),reason=excluded.reason;
  if (a->>'approve')::boolean and a->>'kind'='right-to-work' then update public.besa_drivers set right_to_work_expiry=nullif(a->>'expires_on','')::date where id=d;end if;
  if (a->>'approve')::boolean and a->>'kind'='licence' then update public.besa_drivers set licence_expiry=nullif(a->>'expires_on','')::date where id=d;end if;
  perform private.besa_event(d,initcap(replace(a->>'kind','-',' '))||case when (a->>'approve')::boolean then ' approved' else ' rejected' end,coalesce(a->>'method',a->>'reason',''));return '{"ok":true}';
 when 'driver.activate' then
  select string_agg(s->>'label',', ') into txt from jsonb_array_elements(private.besa_progress(d))s where s->>'state'<>'done';
  perform private.besa_need(txt is null,'Not ready. Still to finish: '||coalesce(txt,''));
  update public.besa_driver_profiles set stage='Active',approved_at=now(),approved_by=me,offboarded_at=null,offboard_reason=null where driver_id=d;update public.besa_drivers set status='Active' where id=d;perform private.besa_event(d,'Driver activated');return '{"ok":true}';
 when 'driver.offboard' then
  perform private.besa_need(length(trim(coalesce(a->>'reason','')))>=3,'Give a reason');
  update public.besa_driver_profiles set stage='Offboarded',offboarded_at=now(),offboard_reason=a->>'reason' where driver_id=d;update public.besa_drivers set status='Inactive' where id=d;perform private.besa_event(d,'Driver offboarded',a->>'reason');return '{"ok":true}';
 when 'note.add' then insert into public.besa_driver_notes(driver_id,body,created_by) values(d,trim(a->>'body'),me);return '{"ok":true}';
 when 'file.add' then
  perform private.besa_need((a->>'path') like d::text||'/%' and exists(select 1 from storage.objects where bucket_id='besa-driver-private-evidence' and name=a->>'path'),'The upload did not finish');
  insert into public.besa_driver_files(driver_id,kind,name,path,uploaded_by,by_driver) values(d,a->>'kind',left(a->>'name',140),a->>'path',me,false) returning id into newid;perform private.besa_event(d,'File added',a->>'kind');return jsonb_build_object('id',newid);
 when 'file.open' then
  select * into r from public.besa_driver_files where id=(a->>'id')::uuid;perform private.besa_need(found,'File not found');if r.kind not in('deduction-evidence','incident') then perform private.besa_allow('Onboarding');end if;perform private.besa_event(r.driver_id,'File opened',r.kind);return jsonb_build_object('path',r.path,'name',r.name);
 when 'agreements' then
  return (select coalesce(jsonb_agg(to_jsonb(g)-'created_by'||jsonb_build_object('signed',(select count(distinct driver_id) from public.besa_agreement_signatures where agreement_id=g.id)) order by g.title,g.version desc),'[]') from public.besa_agreements g);
 when 'agreement.add' then
  perform private.besa_need(length(trim(coalesce(a->>'title','')))>2,'Give the agreement a title');perform private.besa_need(exists(select 1 from storage.objects where bucket_id='besa-agreements' and name=a->>'path'),'The upload did not finish');
  select coalesce(max(version),0)+1 into n from public.besa_agreements where lower(title)=lower(trim(a->>'title'));
  insert into public.besa_agreements(title,version,purpose,path,sha256,required,created_by) values(trim(a->>'title'),n,coalesce(a->>'purpose','general'),a->>'path',a->>'sha256',coalesce((a->>'required')::boolean,true),me) returning id into newid;perform private.besa_event(null,'Agreement added',trim(a->>'title')||' v'||n);return jsonb_build_object('id',newid);
 when 'agreement.publish' then
  select * into r from public.besa_agreements where id=(a->>'id')::uuid and archived_at is null for update;perform private.besa_need(found,'Agreement not found');
  update public.besa_agreements set archived_at=now() where lower(title)=lower(r.title) and id<>r.id and archived_at is null and published_at is not null;
  update public.besa_agreements set published_at=coalesce(published_at,now()) where id=r.id;perform private.besa_event(null,'Agreement published',r.title||' v'||r.version);return '{"ok":true}';
 when 'agreement.archive' then update public.besa_agreements set archived_at=now() where id=(a->>'id')::uuid and archived_at is null returning title into txt;perform private.besa_event(null,'Agreement archived',coalesce(txt,''));return '{"ok":true}';
 when 'deductions' then
  return (select coalesce(jsonb_agg(to_jsonb(q)-'created_by'-'decided_by'||jsonb_build_object('driver',concat_ws(' ',b.first_name,b.last_name),'pay_name',p.pay_name,'taken',private.besa_deduction_taken(q.id)) order by q.created_at desc),'[]') from public.besa_deductions q join public.besa_drivers b on b.id=q.driver_id left join public.besa_driver_profiles p on p.driver_id=q.driver_id where not coalesce((a->>'open')::boolean,false) or q.status='Approved');
 when 'deduction.add' then
  perform private.besa_need((a->>'occurred_on')::date<=today,'The date is in the future');
  if nullif(a->>'evidence_id','') is not null then perform private.besa_need(exists(select 1 from public.besa_driver_files where id=(a->>'evidence_id')::uuid and driver_id=d),'That evidence belongs to another driver');end if;
  insert into public.besa_deductions(driver_id,type,amount,weekly_max,occurred_on,comment,reference,evidence_id,start_week,created_by) values(d,a->>'type',(a->>'amount')::integer,nullif(a->>'weekly_max','')::integer,(a->>'occurred_on')::date,trim(a->>'comment'),trim(coalesce(a->>'reference','')),nullif(a->>'evidence_id','')::uuid,(a->>'start_week')::date,me) returning id,number into r;
  perform private.besa_event(d,'Deduction DE'||r.number||' created',a->>'type');return jsonb_build_object('id',r.id,'number',r.number);
 when 'deduction.decide' then
  select * into ded from public.besa_deductions where id=(a->>'id')::uuid for update;perform private.besa_need(ded.status='Awaiting approval','This deduction has already been decided');
  if (a->>'approve')::boolean then perform private.besa_need(ded.evidence_id is not null or ded.reference<>'','Add a photo or a report reference first');end if;
  update public.besa_deductions set status=case when (a->>'approve')::boolean then 'Approved' else 'Rejected' end,decided_by=me,decided_at=now() where id=ded.id;perform private.besa_event(ded.driver_id,'Deduction DE'||ded.number||case when (a->>'approve')::boolean then ' approved' else ' rejected' end);return '{"ok":true}';
 when 'deduction.close' then
  perform private.besa_need(length(trim(coalesce(a->>'reason','')))>=3,'Give a reason');update public.besa_deductions set status='Closed',closed_reason=a->>'reason' where id=(a->>'id')::uuid and status='Approved' returning * into ded;perform private.besa_need(found,'Only an approved deduction can be closed');perform private.besa_event(ded.driver_id,'Deduction DE'||ded.number||' closed',a->>'reason');return '{"ok":true}';
 when 'invoices' then
  return (select coalesce(jsonb_agg(private.besa_invoice_json(q.id)-'lines'||jsonb_build_object('problems',case when q.status in('Draft','Approved') then to_jsonb(private.besa_invoice_problems(q.id)) else '[]'::jsonb end) order by b.first_name,b.last_name,q.created_at),'[]') from public.besa_invoices q join public.besa_drivers b on b.id=q.driver_id where q.week_start=(a->>'week_start')::date);
 when 'invoice' then return private.besa_invoice_json((a->>'id')::uuid)||jsonb_build_object('problems',to_jsonb(private.besa_invoice_problems((a->>'id')::uuid)));
 when 'invoices.create' then
  -- All or nothing. Totals are worked out here, never taken from the browser.
  perform private.besa_need(jsonb_array_length(a->'invoices') between 1 and 1000,'There is nothing to create');
  perform pg_advisory_xact_lock(hashtextextended('besa-invoices',0));
  for v in select value from jsonb_array_elements(a->'invoices') loop
   d:=(v->>'driver_id')::uuid;select concat_ws(' ',first_name,last_name) into txt from public.besa_drivers where id=d;perform private.besa_need(found,'Driver not found');
   perform private.besa_need(not exists(select 1 from public.besa_invoices where driver_id=d and week_start=(a->>'week_start')::date and status<>'Void'),txt||' already has a document for this week');
   inc:=0;dedt:=0;pos:=0;select * into fin from public.besa_driver_finance where driver_id=d;
   for r in select * from jsonb_to_recordset(v->'lines') as l(kind text,description text,quantity numeric,rate integer,deduction_id uuid) loop
    tot:=round(r.quantity*r.rate);perform private.besa_need(r.quantity>0 and r.rate>=0,txt||': check the line amounts');if r.kind='income' then inc:=inc+tot;else dedt:=dedt+tot;end if;
   end loop;
   perform private.besa_need(inc>0,txt||' has no income');perform private.besa_need(inc-dedt>=least(inc,greatest(0,(v->>'minimum')::integer)),txt||': deductions would take pay under the minimum wage');
   vat:=case when fin.vat_status='Verified' then round(inc*0.20) else 0 end;
   -- The fee is added here, never sent by the browser, and cannot take pay below zero.
   fee:=case when (select admin_fee_exempt from public.besa_driver_profiles where driver_id=d) then 0 else least(inc-dedt,coalesce(private.besa_rate('admin-fee',(a->>'week_start')::date),0)) end;
   insert into public.besa_invoices(driver_id,week_start,income,vat,deducted,admin_fee,payable,minimum,created_by) values(d,(a->>'week_start')::date,inc,vat,dedt,fee,inc+vat-dedt-fee,(v->>'minimum')::integer,me) returning id into newid;
   for r in select * from jsonb_to_recordset(v->'lines') as l(kind text,description text,quantity numeric,rate integer,deduction_id uuid) loop
    pos:=pos+1;tot:=round(r.quantity*r.rate);
    if r.kind='deduction' then
     select * into ded from public.besa_deductions where id=r.deduction_id and driver_id=d for update;
     perform private.besa_need(found and ded.status='Approved',txt||': '||r.description||' is not an approved deduction');perform private.besa_need(ded.start_week<=(a->>'week_start')::date,txt||': DE'||ded.number||' starts in a later week');
     perform private.besa_need(tot<=ded.amount-private.besa_deduction_taken(ded.id),txt||': DE'||ded.number||' has less than that left to pay');
     perform private.besa_need(ded.weekly_max is null or tot<=ded.weekly_max,txt||': DE'||ded.number||' is over its weekly limit');
    end if;
    insert into public.besa_invoice_lines(invoice_id,position,kind,description,quantity,rate,total,deduction_id) values(newid,pos,r.kind,left(r.description,300),r.quantity,r.rate,tot,case when r.kind='deduction' then r.deduction_id end);
   end loop;results:=results||to_jsonb(newid);
  end loop;perform private.besa_event(null,'Drafts created',jsonb_array_length(results)||' for week '||(a->>'week_start'));return jsonb_build_object('created',jsonb_array_length(results));
 when 'invoices.approve' then
  for r in select i.*,concat_ws(' ',b.first_name,b.last_name) nm,b.first_name,b.last_name from public.besa_invoices i join public.besa_drivers b on b.id=i.driver_id where i.id in(select value::uuid from jsonb_array_elements_text(a->'ids')) order by b.first_name,b.last_name for update of i loop
   perform private.besa_need(r.status='Draft',r.nm||' is not a draft');problems:=private.besa_invoice_problems(r.id);perform private.besa_need(cardinality(problems)=0,r.nm||': '||array_to_string(problems,'; '));
   if (select is_test from public.besa_driver_profiles where driver_id=r.driver_id) then update public.besa_company set next_test=next_test+1 where id returning next_test-1 as next_document_1,'TEST' as prefix,name,address,vat_number,company_number into x;
   else update public.besa_company set next_document=next_document+1 where id returning next_document-1 as next_document_1,prefix,name,address,vat_number,company_number into x;end if;
   select f.vat_number into txt from public.besa_driver_finance f where f.driver_id=r.driver_id;
   update public.besa_invoices set status='Approved',number=x.prefix||'-'||lpad(x.next_document_1::text,6,'0'),approved_by=me,approved_at=now(),customer=jsonb_build_object('name',x.name,'address',x.address,'vat_number',x.vat_number,'company_number',x.company_number),
    supplier=jsonb_build_object('name',r.nm,'reference',(select reference_no from public.besa_driver_profiles where driver_id=r.driver_id),'vat_number',case when r.vat>0 then txt end,'address',(select concat_ws(', ',line1,nullif(line2,''),city,postcode,country) from public.besa_driver_addresses where driver_id=r.driver_id and to_date is null order by from_date desc limit 1)) where id=r.id;
   perform private.besa_event(r.driver_id,'Payment document approved');
  end loop;return '{"ok":true}';
 when 'invoices.publish' then
  for r in update public.besa_invoices set status='Published',published_at=now() where id in(select value::uuid from jsonb_array_elements_text(a->'ids')) and status='Approved' returning driver_id,number loop perform private.besa_event(r.driver_id,'Published to driver',r.number);results:=results||to_jsonb(r.number);end loop;
  perform private.besa_need(jsonb_array_length(results)>0,'Approve them before publishing');return jsonb_build_object('published',jsonb_array_length(results));
 when 'invoice.void' then
  select * into inv from public.besa_invoices where id=(a->>'id')::uuid for update;perform private.besa_need(inv.status in('Draft','Approved','Published'),'A paid document cannot be voided');perform private.besa_need(length(trim(coalesce(a->>'reason','')))>=3,'Give a reason');
  update public.besa_invoices set status='Void',voided_at=now(),void_reason=a->>'reason' where id=inv.id;perform private.besa_event(inv.driver_id,'Payment document voided',concat_ws(': ',inv.number,a->>'reason'));return '{"ok":true}';
 when 'invoices.bankfile' then
  -- The export is recorded. It does not move money.
  for r in select i.id,i.number,i.payable,i.driver_id,concat_ws(' ',b.first_name,b.last_name) nm,f.* from public.besa_invoices i join public.besa_drivers b on b.id=i.driver_id join public.besa_driver_finance f on f.driver_id=i.driver_id where i.week_start=(a->>'week_start')::date and i.status='Published' and i.payable>0 and not exists(select 1 from public.besa_driver_profiles where driver_id=i.driver_id and is_test) order by i.number loop
   perform private.besa_need(r.bank_approved_at is not null and r.bank_pending is null,r.nm||': bank details need approval');results:=results||jsonb_build_object('name',r.bank_holder,'sort_code',r.sort_code,'account_number',r.account_number,'amount',r.payable,'reference',r.number);perform private.besa_event(r.driver_id,'Included in bank file',r.number);
  end loop;perform private.besa_need(jsonb_array_length(results)>0,'There is nothing published and unpaid for this week. Test drivers are always left out of the bank file');return results;
 when 'invoices.paid' then
  for inv in select * from public.besa_invoices where id in(select value::uuid from jsonb_array_elements_text(a->'ids')) for update loop
   perform private.besa_need(inv.status in('Published','Part paid'),coalesce(inv.number,'A draft')||' is not ready to be marked paid');perform private.besa_need((a->>'paid_on')::date<=today,'The payment date is in the future');
   select inv.payable-coalesce(sum(amount),0) into left_amt from public.besa_payments where invoice_id=inv.id;n:=coalesce(nullif(a->>'amount','')::integer,left_amt);perform private.besa_need(left_amt=0 or n between 1 and left_amt,'That is more than the balance');
   if n>0 then insert into public.besa_payments(invoice_id,amount,paid_on,reference,recorded_by) values(inv.id,n,(a->>'paid_on')::date,coalesce(a->>'reference',''),me);end if;
   update public.besa_invoices set status=case when n=left_amt then 'Paid' else 'Part paid' end where id=inv.id;perform private.besa_event(inv.driver_id,'Payment recorded',inv.number);
  end loop;return '{"ok":true}';
 when 'queries' then return (select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'driver_id',q.driver_id,'driver',concat_ws(' ',b.first_name,b.last_name),'invoice_id',q.invoice_id,'number',i.number,'deduction',de.number,'message',q.message,'reply',q.reply,'created_at',q.created_at,'answered_at',q.answered_at) order by q.answered_at nulls first,q.created_at),'[]') from public.besa_queries q join public.besa_drivers b on b.id=q.driver_id left join public.besa_invoices i on i.id=q.invoice_id left join public.besa_deductions de on de.id=q.deduction_id);
 when 'query.reply' then perform private.besa_need(length(trim(coalesce(a->>'reply','')))>=2,'Write a reply');update public.besa_queries set reply=trim(a->>'reply'),answered_at=now(),answered_by=me where id=(a->>'id')::uuid returning driver_id into d;perform private.besa_need(found,'Question not found');perform private.besa_event(d,'Question answered');return '{"ok":true}';
 when 'company' then return (select to_jsonb(c)-'id'-'next_document'-'next_test' from public.besa_company c);
 when 'company.save' then update public.besa_company set name=trim(a->>'name'),address=trim(a->>'address'),vat_number=upper(replace(coalesce(a->>'vat_number',''),' ','')),company_number=trim(coalesce(a->>'company_number','')),email=trim(coalesce(a->>'email','')),van_check_url=trim(coalesce(a->>'van_check_url',van_check_url)) where id;perform private.besa_event(null,'Company details updated');return '{"ok":true}';
 else raise exception 'Unknown request' using errcode='22023';end case;
end $$;

create function private.besa_portal(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d uuid:=private.besa_my_driver();me uuid:=auth.uid();today date:=(now() at time zone 'Europe/London')::date;fin public.besa_driver_finance;prof public.besa_driver_profiles;g public.besa_agreements;i public.besa_invoices;r record;txt text;s text;ac text;
begin
 if d is null then raise exception 'This sign-in is not linked to a driver' using errcode='42501';end if;
 select * into prof from public.besa_driver_profiles where driver_id=d;select * into fin from public.besa_driver_finance where driver_id=d;
 if prof.stage='Offboarded' and p_action not in('home','invoice','invoice.query','file.open','agreement.open') then raise exception 'Your account is closed. You can still view your past documents.' using errcode='P0001';end if;
 case p_action
 when 'home' then
  return jsonb_build_object('driver_id',d,'person',(select jsonb_build_object('first_name',first_name,'last_name',last_name,'email',email,'phone',phone) from public.besa_drivers where id=d),
   'profile',to_jsonb(prof)-'approved_by'-'pay_name'-'offboard_reason','progress',private.besa_progress(d),
   'address',(select to_jsonb(q)-'driver_id' from public.besa_driver_addresses q where driver_id=d and to_date is null order by from_date desc limit 1),
   'finance',jsonb_build_object('ni',private.besa_mask(fin.ni_number),'bank_holder',fin.bank_holder,'account_number',private.besa_mask(fin.account_number),'bank_pending',fin.bank_pending is not null,'utr',private.besa_mask(fin.utr),'vat_number',fin.vat_number,'vat_status',fin.vat_status),
   'checks',(select coalesce(jsonb_object_agg(kind,jsonb_build_object('details',details,'status',status,'reason',reason,'expires_on',expires_on)),'{}') from public.besa_driver_checks where driver_id=d and kind in('right-to-work','licence')),
   'files',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'name',name,'uploaded_at',uploaded_at) order by uploaded_at desc),'[]') from public.besa_driver_files where driver_id=d and by_driver),
   'agreements',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'title',q.title,'version',q.version,'purpose',q.purpose,'required',q.required,'sha256',q.sha256,'signed_at',z.signed_at,'expires_on',z.expires_on) order by z.signed_at is not null,q.title),'[]') from public.besa_agreements q left join lateral(select * from public.besa_agreement_signatures where agreement_id=q.id and driver_id=d and (expires_on is null or expires_on>=today and vat_number=fin.vat_number) order by signed_at desc limit 1)z on true where q.published_at is not null and (z.id is not null or q.archived_at is null and (q.purpose='general' or fin.vat_status in('Provided','Verified')))),
   'invoices',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'number',q.number,'week_start',q.week_start,'status',q.status,'payable',q.payable,'vat',q.vat) order by q.week_start desc),'[]') from public.besa_invoices q where driver_id=d and published_at is not null),
   'deductions',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'number',q.number,'type',q.type,'amount',q.amount,'occurred_on',q.occurred_on,'comment',q.comment,'reference',q.reference,'evidence_id',q.evidence_id,'status',q.status,'taken',private.besa_deduction_taken(q.id),
     'queries',(select coalesce(jsonb_agg(jsonb_build_object('message',w.message,'reply',w.reply) order by w.created_at),'[]') from public.besa_queries w where w.deduction_id=q.id)) order by q.created_at desc),'[]') from public.besa_deductions q where driver_id=d and status in('Approved','Closed')));
 when 'details.save' then
  perform private.besa_need((a->>'date_of_birth')::date between date '1920-01-01' and (today-interval '18 years')::date,'Check your date of birth');
  foreach txt in array array['nationality','phone','line1','city','postcode','kin_name','kin_relationship','kin_phone'] loop perform private.besa_need(length(trim(coalesce(a->>txt,''))) between 2 and 160,'Fill in every required box');end loop;
  update public.besa_drivers set phone=trim(a->>'phone') where id=d;
  update public.besa_driver_profiles set date_of_birth=(a->>'date_of_birth')::date,nationality=trim(a->>'nationality'),whatsapp=trim(coalesce(nullif(a->>'whatsapp',''),a->>'phone')),kin_name=trim(a->>'kin_name'),kin_relationship=trim(a->>'kin_relationship'),kin_phone=trim(a->>'kin_phone'),kin_email=left(trim(coalesce(a->>'kin_email','')),160),kin_address=left(trim(coalesce(a->>'kin_address','')),300),stage=case when stage='Invited' then 'In progress' else stage end,updated_at=now() where driver_id=d;
  select * into r from public.besa_driver_addresses where driver_id=d and to_date is null order by from_date desc limit 1;
  if not found then insert into public.besa_driver_addresses(driver_id,line1,line2,city,postcode,country,from_date) values(d,trim(a->>'line1'),left(trim(coalesce(a->>'line2','')),160),trim(a->>'city'),upper(trim(a->>'postcode')),left(coalesce(nullif(trim(a->>'country'),''),'United Kingdom'),80),today);
  elsif (r.line1,r.line2,r.city,r.postcode) is distinct from (trim(a->>'line1'),trim(coalesce(a->>'line2','')),trim(a->>'city'),upper(trim(a->>'postcode'))) then
   update public.besa_driver_addresses set to_date=today where id=r.id;insert into public.besa_driver_addresses(driver_id,line1,line2,city,postcode,country,from_date) values(d,trim(a->>'line1'),left(trim(coalesce(a->>'line2','')),160),trim(a->>'city'),upper(trim(a->>'postcode')),left(coalesce(nullif(trim(a->>'country'),''),'United Kingdom'),80),today);end if;
  perform private.besa_event(d,'Personal details updated');return '{"ok":true}';
 when 'file.add' then
  perform private.besa_need(a->>'kind' in('passport-cover','passport-page','right-to-work','licence-front','licence-back','selfie','proof-of-address','incident','other'),'Choose a document type');
  perform private.besa_need((a->>'path') like d::text||'/%' and exists(select 1 from storage.objects where bucket_id='besa-driver-private-evidence' and name=a->>'path'),'The upload did not finish');
  perform private.besa_need((select count(*) from public.besa_driver_files where driver_id=d and by_driver)<60,'Too many files. Contact the office');
  insert into public.besa_driver_files(driver_id,kind,name,path,uploaded_by,by_driver) values(d,a->>'kind',left(a->>'name',140),a->>'path',me,true);perform private.besa_event(d,'File uploaded',a->>'kind');return '{"ok":true}';
 when 'file.open' then
  select path into txt from public.besa_driver_files f where f.id=(a->>'id')::uuid and f.driver_id=d and (f.by_driver or f.kind='deduction-evidence' and exists(select 1 from public.besa_deductions where evidence_id=f.id and status in('Approved','Closed')));perform private.besa_need(txt is not null,'File not found');return jsonb_build_object('path',txt);
 when 'check.submit' then
  if a->>'kind'='right-to-work' then
   perform private.besa_need(a->'details'->>'type' in('British or Irish passport','Share code','Other document'),'Choose your document type');
   perform private.besa_need(case a->'details'->>'type' when 'Share code' then upper(replace(coalesce(a->'details'->>'share_code',''),' ','')) ~ '^W[A-Z0-9]{8}$' else exists(select 1 from public.besa_driver_files where driver_id=d and kind in('passport-page','right-to-work')) end,'Add your share code, or a photo of your document');
  elsif a->>'kind'='licence' then
   perform private.besa_need(length(trim(coalesce(a->'details'->>'number','')))>=5 and nullif(a->'details'->>'expires_on','') is not null and a->'details'->>'type' in('UK Manual','UK Automatic','Non-UK Manual','Non-UK Automatic'),'Fill in your licence details');
   perform private.besa_need((select count(distinct kind) from public.besa_driver_files where driver_id=d and kind in('licence-front','licence-back','selfie'))=3,'Add the front, the back and a selfie');
  else raise exception 'Unknown check' using errcode='22023';end if;
  insert into public.besa_driver_checks(driver_id,kind,details,status) values(d,a->>'kind',a->'details','In review') on conflict(driver_id,kind) do update set details=excluded.details,status='In review',reason=null;perform private.besa_event(d,initcap(replace(a->>'kind','-',' '))||' sent for review');return '{"ok":true}';
 when 'bank.save' then
  s:=regexp_replace(coalesce(a->>'sort_code',''),'\D','','g');ac:=regexp_replace(coalesce(a->>'account_number',''),'\D','','g');
  perform private.besa_need(length(trim(coalesce(a->>'holder','')))>=3 and length(trim(coalesce(a->>'bank','')))>=2,'Fill in the account name and bank');perform private.besa_need(length(s)=6,'The sort code needs 6 digits');perform private.besa_need(length(ac)=8,'The account number needs 8 digits');
  update public.besa_driver_finance set bank_pending=jsonb_build_object('holder',left(trim(a->>'holder'),100),'bank',left(trim(a->>'bank'),100),'sort_code',s,'account_number',ac,'requested_at',now()),updated_at=now() where driver_id=d;perform private.besa_event(d,'Bank details sent for approval');return '{"ok":true}';
 when 'tax.save' then
  txt:=upper(regexp_replace(coalesce(a->>'ni',''),'\s','','g'));if txt<>'' then perform private.besa_need(txt ~ '^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z][0-9]{6}[A-D]$','Check your National Insurance number');end if;perform private.besa_need(txt<>'' or coalesce(fin.ni_number,'')<>'','Add your National Insurance number');
  s:=regexp_replace(coalesce(a->>'utr',''),'\D','','g');perform private.besa_need(s='' or length(s)=10,'A UTR has 10 digits');ac:=regexp_replace(upper(coalesce(a->>'vat_number','')),'[^0-9]','','g');perform private.besa_need(ac='' or length(ac) in(9,12),'A VAT number has 9 digits');
  update public.besa_driver_finance set ni_number=coalesce(nullif(txt,''),ni_number),utr=coalesce(nullif(s,''),utr),utr_status=case when s<>'' and s is distinct from utr then 'Provided' else utr_status end,vat_status=case when ac='' then case when vat_status='Verified' then 'Cancelled' when vat_status='Provided' then 'Not registered' else vat_status end when ac is distinct from vat_number or vat_status in('Cancelled','Not registered') then 'Provided' else vat_status end,vat_number=nullif(ac,''),updated_at=now() where driver_id=d;
  perform private.besa_event(d,'Tax details updated');return '{"ok":true}';
 when 'agreement.open' then select q.* into g from public.besa_agreements q where q.id=(a->>'id')::uuid and q.published_at is not null;perform private.besa_need(found,'Agreement not found');return jsonb_build_object('path',g.path,'sha256',g.sha256,'title',g.title);
 when 'agreement.sign' then
  select q.* into g from public.besa_agreements q where q.id=(a->>'id')::uuid and q.published_at is not null and q.archived_at is null;perform private.besa_need(found,'This agreement has been replaced. Refresh the page');
  perform private.besa_need(a->>'sha256'=g.sha256 and (a->>'agreed')::boolean,'Open and read the document first');select concat_ws(' ',first_name,last_name) into txt from public.besa_drivers where id=d;
  perform private.besa_need(lower(regexp_replace(trim(coalesce(a->>'name','')),'\s+',' ','g'))=lower(regexp_replace(trim(txt),'\s+',' ','g')),'Type your full name exactly: '||txt);
  perform private.besa_need(not exists(select 1 from public.besa_agreement_signatures where agreement_id=g.id and driver_id=d and (expires_on is null or expires_on>=today and vat_number=fin.vat_number)),'You have already signed this');
  if g.purpose='self-billing' then perform private.besa_need(coalesce(fin.vat_number,'')<>'','Add your VAT number first');end if;
  insert into public.besa_agreement_signatures(agreement_id,driver_id,signed_name,sha256,vat_number,expires_on,user_id) values(g.id,d,trim(a->>'name'),g.sha256,case when g.purpose='self-billing' then fin.vat_number end,case when g.purpose='self-billing' then (today+interval '12 months')::date end,me);perform private.besa_event(d,'Agreement signed',g.title||' v'||g.version);return '{"ok":true}';
 when 'submit' then
  select string_agg(q->>'label',', ') into txt from jsonb_array_elements(private.besa_progress(d))q where q->>'state' in('todo','rejected','expired');perform private.besa_need(txt is null,'Still to finish: '||coalesce(txt,''));
  update public.besa_driver_profiles set stage='Awaiting approval',submitted_at=now() where driver_id=d and stage in('Invited','In progress');perform private.besa_event(d,'Application submitted');return '{"ok":true}';
 when 'invoice' then
  select * into i from public.besa_invoices where id=(a->>'id')::uuid and driver_id=d and published_at is not null;perform private.besa_need(found,'Document not found');
  if i.first_viewed_at is null then update public.besa_invoices set first_viewed_at=now() where id=i.id;end if;return private.besa_invoice_json(i.id)-'minimum'-'created_at'-'approved_at';
 when 'invoice.query' then perform private.besa_need(exists(select 1 from public.besa_invoices where id=(a->>'id')::uuid and driver_id=d and published_at is not null),'Document not found');perform private.besa_need((select count(*) from public.besa_queries where driver_id=d and answered_at is null)<10,'Please wait for a reply to your earlier questions');
  insert into public.besa_queries(driver_id,invoice_id,message) values(d,(a->>'id')::uuid,trim(a->>'message'));perform private.besa_event(d,'Question asked');return '{"ok":true}';
 when 'deduction.query' then perform private.besa_need(exists(select 1 from public.besa_deductions where id=(a->>'id')::uuid and driver_id=d and status in('Approved','Closed')),'Deduction not found');perform private.besa_need((select count(*) from public.besa_queries where driver_id=d and answered_at is null)<10,'Please wait for a reply to your earlier questions');
  insert into public.besa_queries(driver_id,deduction_id,message) values(d,(a->>'id')::uuid,trim(a->>'message'));perform private.besa_event(d,'Question asked');return '{"ok":true}';
 else raise exception 'Unknown request' using errcode='22023';end case;
end $$;
do $$ declare f text;begin foreach f in array array['besa_office(text,jsonb)','besa_portal(text,jsonb)'] loop
 execute 'revoke all on function private.'||f||' from public,anon';execute 'grant execute on function private.'||f||' to authenticated';end loop;end $$;
create function public.besa_office(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_office(p_action,p_args) $$;
create function public.besa_portal(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_portal(p_action,p_args) $$;
revoke all on function public.besa_office(text,jsonb),public.besa_portal(text,jsonb) from public,anon;grant execute on function public.besa_office(text,jsonb),public.besa_portal(text,jsonb) to authenticated;
revoke all on function private.besa_rate(text,date),private.besa_role(),private.besa_allow(text),private.besa_event(uuid,text,text),private.besa_need(boolean,text),private.besa_mask(text),private.besa_actor(uuid),private.besa_deduction_taken(uuid),private.besa_progress(uuid),private.besa_invoice_json(uuid),private.besa_invoice_problems(uuid),private.besa_freeze_invoice(),private.besa_freeze_line(),private.besa_append_only() from public,anon,authenticated;
-- Only the reviewed account function may link a sign-in to a driver.
create function public.besa_link_driver_account(p_driver uuid,p_user uuid) returns void language plpgsql security invoker set search_path='' as $$ begin
 if exists(select 1 from public.besa_admins where user_id=p_user) then raise exception 'Office accounts cannot be driver accounts';end if;
 insert into public.besa_driver_accounts(driver_id,user_id) values(p_driver,p_user) on conflict(driver_id) do update set disabled_at=null where public.besa_driver_accounts.user_id=excluded.user_id;
 if not found then raise exception 'This driver is linked to a different sign-in';end if;end $$;
revoke all on function public.besa_link_driver_account(uuid,uuid) from public,anon,authenticated;grant execute on function public.besa_link_driver_account(uuid,uuid) to service_role;
create function public.besa_user_by_email(p_email text) returns uuid language sql stable security definer set search_path='' as $$ select id from auth.users where lower(email)=lower(p_email) $$;
revoke all on function public.besa_user_by_email(text) from public,anon,authenticated;grant execute on function public.besa_user_by_email(text) to service_role;
grant select,insert,update on public.besa_driver_accounts to service_role;grant select on public.besa_admins to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('besa-agreements','besa-agreements',false,20971520,array['application/pdf']);
create policy besa_agreements_office_read on storage.objects for select to authenticated using(bucket_id='besa-agreements' and (select private.besa_is_admin()));
create policy besa_agreements_office_add on storage.objects for insert to authenticated with check(bucket_id='besa-agreements' and (select private.besa_is_admin()));
create function private.besa_published_path(p text) returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.besa_agreements where path=p and published_at is not null) $$;
revoke all on function private.besa_published_path(text) from public,anon;grant execute on function private.besa_published_path(text) to authenticated;
create policy besa_agreements_driver_read on storage.objects for select to authenticated using(bucket_id='besa-agreements' and (select private.besa_my_driver()) is not null and private.besa_published_path(name));
create policy besa_driver_own_upload on storage.objects for insert to authenticated with check(bucket_id='besa-driver-private-evidence' and (storage.foldername(name))[1]=(select private.besa_my_driver())::text and (storage.foldername(name))[2]='driver');
create policy besa_driver_own_read on storage.objects for select to authenticated using(bucket_id='besa-driver-private-evidence' and (storage.foldername(name))[1]=(select private.besa_my_driver())::text and exists(select 1 where (storage.foldername(name))[2] in('driver','evidence')));
commit;
