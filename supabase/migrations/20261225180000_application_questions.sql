begin;
-- The extra questions the older application form asked. Convictions sit in their own column and are shown to the office only on request.
create table public.besa_driver_applications(
 driver_id uuid primary key references public.besa_drivers(id),background jsonb,work jsonb,
 has_convictions boolean,convictions text not null default '' check(length(convictions)<=1500),declarations jsonb,declared_name text,declared_at timestamptz,updated_at timestamptz not null default now(),
 check(background is null or octet_length(background::text)<=4000),check(work is null or octet_length(work::text)<=4000)
);
alter table public.besa_driver_applications enable row level security;revoke all on public.besa_driver_applications from public,anon,authenticated,service_role;
alter table public.besa_driver_files drop constraint besa_driver_files_kind_check;
alter table public.besa_driver_files add constraint besa_driver_files_kind_check check(kind in('passport-cover','passport-page','right-to-work','licence-front','licence-back','selfie','dvla-check','proof-of-address','proof-of-ni','courier-insurance','toxicology','background','induction','deduction-evidence','incident','other'));

create function private.besa_driver_application(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d uuid:=private.besa_my_driver();stage text;b public.besa_drivers;x public.besa_driver_applications;k text;today date:=(now() at time zone 'Europe/London')::date;
begin
 if d is null then raise exception 'This sign-in is not linked to a driver' using errcode='42501';end if;
 select p.stage into stage from public.besa_driver_profiles p where p.driver_id=d;perform private.besa_need(stage<>'Offboarded','Your account is closed.');select * into b from public.besa_drivers where id=d;
 if p_action='get' then select * into x from public.besa_driver_applications where driver_id=d;return coalesce(to_jsonb(x)-'driver_id','{}'::jsonb);end if;
 perform private.besa_need(p_action in('background','work','declare'),'Unknown request');insert into public.besa_driver_applications(driver_id) values(d) on conflict do nothing;
 if p_action='background' then
  foreach k in array array['title','birth_city','birth_country','mother_first_name','mother_last_name'] loop perform private.besa_need(length(trim(coalesce(a->>k,''))) between 1 and 160,'Fill in every required box');end loop;
  if a->>'birth_country'<>'United Kingdom' then perform private.besa_need((nullif(a->>'uk_entry_on','')::date between date '1920-01-01' and today) is true,'Add the date you came to live in the UK');end if;
  perform private.besa_need(exists(select 1 from public.besa_driver_files where driver_id=d and kind='proof-of-address'),'Still to add: Proof of address');
  update public.besa_driver_applications set background=jsonb_build_object('title',a->>'title','birth_city',trim(a->>'birth_city'),'birth_country',a->>'birth_country','uk_entry_on',case when a->>'birth_country'<>'United Kingdom' then a->>'uk_entry_on' end,'mother_first_name',trim(a->>'mother_first_name'),'mother_last_name',trim(a->>'mother_last_name')),updated_at=now() where driver_id=d;
  perform private.besa_event(d,'Background details updated');
 elsif p_action='work' then
  perform private.besa_need(a->>'experience' in('Yes','No') and a->>'own_van' in('Yes','No'),'Fill in every required box');perform private.besa_need(nullif(a->>'start_on','')::date is not null,'Add the date you can start');
  if a->>'experience'='Yes' then perform private.besa_need(length(trim(coalesce(a->>'company','')))>1 and length(trim(coalesce(a->>'how_long','')))>0,'Tell us who you delivered for and for how long');end if;
  if a->>'own_van'='Yes' then perform private.besa_need(length(trim(coalesce(a->>'van_model','')))>1 and a->>'van_insurance' in('Yes','No'),'Tell us about your van and its insurance');
   perform private.besa_need(a->>'van_insurance'='No' or exists(select 1 from public.besa_driver_files where driver_id=d and kind='courier-insurance'),'Still to add: Courier insurance');
  else perform private.besa_need(a->>'hire_van' in('Yes','No'),'Tell us if you want to hire a van');end if;
  update public.besa_driver_applications set work=(select jsonb_object_agg(q.key,left(trim(q.value),160)) from jsonb_each_text(a)q where q.key in('experience','start_on','own_van','recommended_by') or a->>'experience'='Yes' and q.key in('company','how_long') or a->>'own_van'='Yes' and q.key in('van_model','van_insurance') or a->>'own_van'='No' and q.key='hire_van'),updated_at=now() where driver_id=d;
  perform private.besa_event(d,'Experience and van details updated');
 else
  perform private.besa_need(a->>'has_convictions' in('Yes','No'),'Answer the question about convictions');
  perform private.besa_need(a->>'has_convictions'='No' or length(trim(coalesce(a->>'convictions','')))>4,'Give the details of your unspent convictions');
  foreach k in array array['fit','eyesight','sober','tell_us','checks'] loop perform private.besa_need((a->>k)::boolean is true,'Tick every statement, or ring BESA if you cannot');end loop;
  perform private.besa_need(lower(regexp_replace(trim(coalesce(a->>'name','')),'\s+',' ','g'))=lower(regexp_replace(trim(concat_ws(' ',b.first_name,b.last_name)),'\s+',' ','g')),'Type your name exactly as it is in your details: '||concat_ws(' ',b.first_name,b.last_name));
  update public.besa_driver_applications set has_convictions=a->>'has_convictions'='Yes',convictions=case when a->>'has_convictions'='Yes' then left(trim(a->>'convictions'),1500) else '' end,
   declarations='{"fit":true,"eyesight":true,"sober":true,"tell_us":true,"checks":true}',declared_name=trim(a->>'name'),declared_at=now(),updated_at=now() where driver_id=d;
  perform private.besa_event(d,'Declarations signed');
 end if;return '{"ok":true}';
end $$;
create function public.besa_driver_application(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_driver_application(p_action,p_args) $$;

-- The office sees whether there is an answer to read. Opening it needs the owner or onboarding role and is recorded.
create function private.besa_office_application(p_driver uuid,p_open boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare x public.besa_driver_applications;begin
 if not private.besa_is_admin() then raise exception 'Administrator verification required' using errcode='42501';end if;
 select * into x from public.besa_driver_applications where driver_id=p_driver;if not found then return '{}';end if;
 if p_open then perform private.besa_allow('Onboarding');perform private.besa_event(p_driver,'Convictions answer viewed');return jsonb_build_object('has_convictions',x.has_convictions,'convictions',x.convictions);end if;
 return jsonb_build_object('background',x.background,'work',x.work,'declared_name',x.declared_name,'declared_at',x.declared_at);
end $$;
create function public.besa_office_application(p_driver uuid,p_open boolean default false) returns jsonb language sql security invoker set search_path='' as $$ select private.besa_office_application(p_driver,p_open) $$;
revoke all on function private.besa_driver_application(text,jsonb),public.besa_driver_application(text,jsonb),private.besa_office_application(uuid,boolean),public.besa_office_application(uuid,boolean) from public,anon;
grant execute on function private.besa_driver_application(text,jsonb),public.besa_driver_application(text,jsonb),private.besa_office_application(uuid,boolean),public.besa_office_application(uuid,boolean) to authenticated;

do $m$ declare r record;s text;begin
 for r in select * from (values
  ('private.besa_portal(text,jsonb)',$q$'proof-of-address','incident','dvla-check','other'),'Choose$q$,$q$'proof-of-address','proof-of-ni','courier-insurance','incident','dvla-check','other'),'Choose$q$),
  ('private.besa_driver_form(text,jsonb)',$q$<=6,'Add up to 6 earlier$q$,$q$<=12,'Add up to 12 earlier$q$),
  ('private.besa_progress(uuid)',$q$'missing',missing));$q$,$q$'missing',missing),
  (select jsonb_build_object('key','application','label','Background and declarations','background',q.background is not null,'work',q.work is not null,'declared',q.declared_at is not null,'state',case when q.background is not null and q.work is not null and q.declared_at is not null and f @> array['proof-of-address','proof-of-ni'] then 'done' else 'todo' end) from (select 1)one left join public.besa_driver_applications q on q.driver_id=p));$q$)
 )v(fn,was,becomes) loop
  s:=pg_get_functiondef(r.fn::regprocedure);if (length(s)-length(replace(s,r.was,'')))/length(r.was)<>1 then raise exception '% is not the expected version',r.fn;end if;execute replace(s,r.was,r.becomes);
 end loop;
end $m$;
commit;
