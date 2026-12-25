-- Pay items, performance, driver help and one-step driver invite. Adds tables only.
begin;
create table public.besa_rate_cards(
 id uuid primary key default gen_random_uuid(),name text not null check(length(name) between 2 and 80),rate_kind text check(rate_kind in('day','ridealong','app-training')),
 pence integer check(pence between 1 and 1000000),hours numeric(5,2) not null default 0 check(hours between 0 and 24),archived_at timestamptz,check((rate_kind is null)<>(pence is null))
);
create unique index besa_rate_cards_name_idx on public.besa_rate_cards(lower(name)) where archived_at is null;
insert into public.besa_rate_cards(name,rate_kind,pence,hours) values('Standard route','day',null,9),('Office day','day',null,9),('Ridealong','ridealong',null,9),('App training','app-training',null,0);
create table public.besa_performance(
 id bigint generated always as identity primary key,driver_id uuid not null references public.besa_drivers(id),week_start date not null check(extract(dow from week_start)=0),
 scores jsonb not null check(jsonb_typeof(scores)='object' and octet_length(scores::text)<=6000),added_by uuid not null,added_at timestamptz not null default now(),unique(driver_id,week_start)
);
create table public.besa_faqs(id uuid primary key default gen_random_uuid(),question text not null check(length(question) between 5 and 200),answer text not null check(length(answer) between 2 and 4000),position integer not null default 100,archived_at timestamptz);
insert into public.besa_faqs(question,answer,position) values
 ('When will I see my pay?','Your payment shows under Pay once the office publishes it. It says Paid after the bank payment has been sent.',10),
 ('I think my pay is wrong. What do I do?','Open the payment and press Ask about this. The office replies in the same place.',20),
 ('Why was money taken from my pay?','Open Pay and look under Deductions. Each one shows the reason, the photo and what is left to pay.',30),
 ('How do I change my bank details?','Open My details, then Bank details. The office will ring you to confirm before the change is used.',40),
 ('What do I do after an accident?','Make sure everyone is safe and ring 999 if anyone is hurt. Ring the office, then press Report an incident and add photos.',50);
do $$ declare t text;begin foreach t in array array['besa_rate_cards','besa_performance','besa_faqs'] loop
 execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);end loop;end $$;

create function private.besa_extras(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();newid uuid;txt text;r record;n integer:=0;
begin
 if not private.besa_is_admin() then raise exception 'Administrator verification required' using errcode='42501';end if;
 if p_action='driver.add' then perform private.besa_allow('Onboarding');elsif p_action in('card.save','card.archive') then perform private.besa_allow('Owner');elsif p_action in('performance.import','faq.save','faq.archive') then perform private.besa_allow('Operations');end if;
 case p_action
 when 'driver.add' then
  txt:=lower(trim(coalesce(a->>'email','')));perform private.besa_need(txt ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$','Give a valid email address');perform private.besa_need(length(trim(coalesce(a->>'first_name','')))>0 and length(trim(coalesce(a->>'last_name','')))>0,'Give the first and last name');
  perform private.besa_need(not exists(select 1 from public.besa_drivers where lower(email)=txt),'A driver already uses that email');
  insert into public.besa_drivers(first_name,last_name,email,phone,status) values(trim(a->>'first_name'),trim(a->>'last_name'),txt,nullif(trim(coalesce(a->>'phone','')),''),'Onboarding') returning id into newid;
  txt:=trim(a->>'first_name')||' '||trim(a->>'last_name');if exists(select 1 from public.besa_driver_profiles where lower(pay_name)=lower(txt)) then txt:=null;end if;
  insert into public.besa_driver_profiles(driver_id,reference_no,pay_name,role,depot,training_location,training_address,training_at)
   values(newid,(select prefix from public.besa_company)||nextval('public.besa_driver_reference_seq'),txt,coalesce(nullif(trim(a->>'role'),''),'Driver'),coalesce(nullif(trim(a->>'depot'),''),'DME4'),nullif(trim(a->>'training_location'),''),nullif(trim(a->>'training_address'),''),nullif(a->>'training_at','')::timestamp at time zone 'Europe/London');
  insert into public.besa_driver_finance(driver_id) values(newid);perform private.besa_event(newid,'Driver added');return jsonb_build_object('id',newid);
 when 'summary' then
  return (select jsonb_build_object('no_bank',count(*) filter(where f.bank_approved_at is null),'no_utr',count(*) filter(where coalesce(f.utr,'')=''),'vat',count(*) filter(where f.vat_status='Verified'),'vat_waiting',count(*) filter(where f.vat_status='Provided'),'no_login',count(*) filter(where q.user_id is null or q.disabled_at is not null))
   from public.besa_driver_profiles p left join public.besa_driver_finance f on f.driver_id=p.driver_id left join public.besa_driver_accounts q on q.driver_id=p.driver_id where p.stage='Active' and not p.is_test);
 when 'cards' then return (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'rate_kind',c.rate_kind,'hours',c.hours,'fixed',c.pence,'pence',coalesce(c.pence,private.besa_rate(c.rate_kind,coalesce(nullif(a->>'on','')::date,(now() at time zone 'Europe/London')::date)))) order by c.rate_kind nulls last,c.name),'[]') from public.besa_rate_cards c where c.archived_at is null);
 when 'card.save' then
  perform private.besa_need(not exists(select 1 from public.besa_rate_cards where lower(name)=lower(trim(a->>'name')) and archived_at is null),'A pay item already has that name');
  insert into public.besa_rate_cards(name,pence,hours) values(trim(a->>'name'),(a->>'pence')::integer,coalesce(nullif(a->>'hours','')::numeric,0));perform private.besa_event(null,'Pay item added',a->>'name');return '{"ok":true}';
 when 'card.archive' then update public.besa_rate_cards set archived_at=now() where id=(a->>'id')::uuid and archived_at is null and rate_kind is null returning name into txt;perform private.besa_need(txt is not null,'This pay item cannot be removed');perform private.besa_event(null,'Pay item removed',txt);return '{"ok":true}';
 when 'performance' then return (select coalesce(jsonb_agg(jsonb_build_object('driver_id',p.driver_id,'driver',concat_ws(' ',b.first_name,b.last_name),'week_start',p.week_start,'scores',p.scores) order by p.week_start desc,b.first_name),'[]') from public.besa_performance p join public.besa_drivers b on b.id=p.driver_id where case when a->>'driver_id' is not null then p.driver_id=(a->>'driver_id')::uuid else p.week_start=(a->>'week_start')::date end);
 when 'performance.import' then
  perform private.besa_need(jsonb_array_length(a->'rows') between 1 and 1000,'There are no rows to save');
  for r in select value from jsonb_array_elements(a->'rows') loop
   insert into public.besa_performance(driver_id,week_start,scores,added_by) values((r.value->>'driver_id')::uuid,(a->>'week_start')::date,r.value->'scores',me) on conflict(driver_id,week_start) do update set scores=excluded.scores,added_by=me,added_at=now();n:=n+1;end loop;
  perform private.besa_event(null,'Performance loaded',n||' drivers for week '||(a->>'week_start'));return jsonb_build_object('saved',n);
 when 'faqs' then return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'question',question,'answer',answer) order by position,question),'[]') from public.besa_faqs where archived_at is null);
 when 'faq.save' then
  if nullif(a->>'id','') is null then insert into public.besa_faqs(question,answer) values(trim(a->>'question'),trim(a->>'answer'));
  else update public.besa_faqs set question=trim(a->>'question'),answer=trim(a->>'answer') where id=(a->>'id')::uuid;end if;return '{"ok":true}';
 when 'faq.archive' then update public.besa_faqs set archived_at=now() where id=(a->>'id')::uuid;return '{"ok":true}';
 else raise exception 'Unknown request' using errcode='22023';end case;
end $$;
create function private.besa_driver_extras(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d uuid:=private.besa_my_driver();
begin
 if d is null then raise exception 'This sign-in is not linked to a driver' using errcode='42501';end if;
 if p_action='home' then return jsonb_build_object('faqs',(select coalesce(jsonb_agg(jsonb_build_object('question',question,'answer',answer) order by position,question),'[]') from public.besa_faqs where archived_at is null),
  'performance',(select coalesce(jsonb_agg(q.j),'[]') from(select jsonb_build_object('week_start',week_start,'scores',scores) j from public.besa_performance where driver_id=d order by week_start desc limit 12)q));end if;
 raise exception 'Unknown request' using errcode='22023';
end $$;
revoke all on function private.besa_extras(text,jsonb),private.besa_driver_extras(text,jsonb) from public,anon;grant execute on function private.besa_extras(text,jsonb),private.besa_driver_extras(text,jsonb) to authenticated;
create function public.besa_extras(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_extras(p_action,p_args) $$;
create function public.besa_driver_extras(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_driver_extras(p_action,p_args) $$;
revoke all on function public.besa_extras(text,jsonb),public.besa_driver_extras(text,jsonb) from public,anon;grant execute on function public.besa_extras(text,jsonb),public.besa_driver_extras(text,jsonb) to authenticated;
commit;
