-- The daily running of the business: rota, vans, repairs, van checks, damage,
-- pay from days worked and weekly money. Adds tables; changes no existing row.
-- Same rules as before: no direct table access, one office and one driver entry point.
begin;
alter table public.besa_driver_profiles add column existing boolean not null default false,add column lead_pay integer not null default 0 check(lead_pay between 0 and 20000),add column auto_only boolean not null default false;
alter table public.besa_vehicles add column insured boolean;
create table public.besa_shifts(
 driver_id uuid not null references public.besa_drivers(id),day date not null,code text not null check(code in('C1','C2','EW','RA','RT','OFFICE','SWEEPER','BRISTOL','GARAGE','SB','H','R')),
 vehicle_id uuid references public.besa_vehicles(id),note text not null default '' check(length(note)<=200),reply text check(reply in('Accepted','Declined')),replied_at timestamptz,
 outcome text check(outcome in('Worked','No show','Cancelled')),updated_by uuid not null,updated_at timestamptz not null default now(),primary key(driver_id,day)
);
create unique index besa_shift_van_once on public.besa_shifts(day,vehicle_id) where vehicle_id is not null;
create index besa_shifts_day_idx on public.besa_shifts(day);
create table public.besa_shift_log(id bigint generated always as identity primary key,driver_id uuid not null references public.besa_drivers(id),day date not null,change text not null,by_user uuid,at timestamptz not null default now());
create index besa_shift_log_idx on public.besa_shift_log(driver_id,day,id desc);
create table public.besa_rota_days(day date primary key,target_c1 integer not null default 0 check(target_c1 between 0 and 500),target_c2 integer not null default 0 check(target_c2 between 0 and 500),published_at timestamptz,published_by uuid);
create table public.besa_unavailable(id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.besa_drivers(id),from_day date not null,to_day date not null,note text not null default '' check(length(note)<=200),by_driver boolean not null,created_at timestamptz not null default now(),cancelled_at timestamptz,check(to_day between from_day and from_day+60));
create index besa_unavailable_idx on public.besa_unavailable(driver_id,from_day);
create table public.besa_van_jobs(
 id uuid primary key default gen_random_uuid(),vehicle_id uuid not null references public.besa_vehicles(id),reason text not null check(length(reason) between 3 and 300),garage text not null default '' check(length(garage)<=120),
 opened_on date not null,due_on date,closed_on date,cost integer check(cost between 0 and 5000000),note text not null default '' check(length(note)<=500),opened_by uuid not null,created_at timestamptz not null default now()
);
create unique index besa_van_job_open on public.besa_van_jobs(vehicle_id) where closed_on is null;
create table public.besa_van_costs(vehicle_id uuid primary key references public.besa_vehicles(id),provider text not null default '' check(length(provider)<=80),lease_month integer not null default 0 check(lease_month between 0 and 1000000),amazon_month integer not null default 0 check(amazon_month between 0 and 1000000),updated_at timestamptz not null default now());
create table public.besa_van_checks(
 id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.besa_drivers(id),vehicle_id uuid not null references public.besa_vehicles(id),day date not null,
 mileage integer check(mileage between 0 and 9999999),note text not null default '' check(length(note)<=500),photos jsonb not null check(jsonb_typeof(photos)='array' and jsonb_array_length(photos) between 1 and 12),created_at timestamptz not null default now()
);
create index besa_van_checks_idx on public.besa_van_checks(vehicle_id,day desc);
create sequence public.besa_damage_seq start 1001;
create table public.besa_damage(
 id uuid primary key default gen_random_uuid(),number bigint not null unique default nextval('public.besa_damage_seq'),vehicle_id uuid not null references public.besa_vehicles(id),found_on date not null,driver_id uuid references public.besa_drivers(id),shift_day date,
 part text not null check(length(part) between 2 and 60),area text not null check(length(area) between 2 and 60),description text not null check(length(description) between 3 and 1000),photos jsonb not null default '[]' check(jsonb_typeof(photos)='array' and jsonb_array_length(photos)<=8),
 status text not null default 'To review' check(status in('To review','Charge','No charge')),price integer check(price between 1 and 1000000),reason text,deduction_id uuid references public.besa_deductions(id),reported_by uuid not null,created_at timestamptz not null default now(),decided_by uuid,decided_at timestamptz
);
create index besa_damage_idx on public.besa_damage(vehicle_id,found_on desc);
create table public.besa_damage_prices(part text primary key check(length(part) between 2 and 60),pence integer not null check(pence between 1 and 1000000),always_new boolean not null default false,position integer not null default 50);
insert into public.besa_damage_prices(part,pence,always_new,position) values('Panel dent, deep scratch or cut',25000,false,1),('Full mirror',8000,true,2),('Big mirror glass',1200,true,3),('Mirror cover',3500,true,4),('Blind spot mirror',700,true,5),('Indicator cover',700,true,6),('Rear brake light',4500,true,7),('Top rear light',2000,true,8),('Headlight',12000,false,9),('Fog light',2000,false,10),('Wheel arch or plastic trim',3000,false,11),('Bumper corner',7000,false,12),('Number plate',2500,false,13);
create table public.besa_pay_items(
 id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.besa_drivers(id),day date not null,kind text not null check(kind in('Extra pay','Performance pay','App training','Paid by the hour')),
 pence integer not null default 0 check(pence between 0 and 1000000),hours numeric(4,2) check(hours>0 and hours<=24),note text not null default '' check(length(note)<=300),created_by uuid not null,created_at timestamptz not null default now(),removed_at timestamptz,
 check(case kind when 'Paid by the hour' then hours is not null when 'App training' then true else pence>0 end)
);
create index besa_pay_items_idx on public.besa_pay_items(day);
create table public.besa_week_income(week_start date primary key check(extract(dow from week_start)=0),amazon integer not null check(amazon between 0 and 100000000),routes integer not null default 0 check(routes between 0 and 5000),ridealongs integer not null default 0 check(ridealongs between 0 and 1000),note text not null default '' check(length(note)<=500),saved_by uuid not null,saved_at timestamptz not null default now());
do $$ declare t text;begin
 foreach t in array array['besa_shifts','besa_shift_log','besa_rota_days','besa_unavailable','besa_van_jobs','besa_van_costs','besa_van_checks','besa_damage','besa_damage_prices','besa_pay_items','besa_week_income'] loop
  execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);end loop;end $$;
revoke all on sequence public.besa_damage_seq from public,anon,authenticated;
create trigger besa_shift_log_permanent before update or delete on public.besa_shift_log for each row execute function private.besa_append_only();
create trigger besa_van_check_permanent before update or delete on public.besa_van_checks for each row execute function private.besa_append_only();

-- Photos taken by the office before the driver is known sit under vans/. A driver can
-- open one only when it is the evidence for their own approved deduction.
create function private.besa_my_evidence(p_path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.besa_driver_files f join public.besa_deductions d on d.evidence_id=f.id where f.path=p_path and f.driver_id=private.besa_my_driver() and d.driver_id=f.driver_id and d.status in('Approved','Closed')) $$;
revoke all on function private.besa_my_evidence(text) from public,anon;grant execute on function private.besa_my_evidence(text) to authenticated;
create policy besa_office_van_photo on storage.objects for insert to authenticated with check(bucket_id='besa-driver-private-evidence' and (storage.foldername(name))[1]='vans' and (select private.besa_is_admin()));
create policy besa_driver_van_evidence on storage.objects for select to authenticated using(bucket_id='besa-driver-private-evidence' and (storage.foldername(name))[1]='vans' and private.besa_my_evidence(name));

create function private.besa_works(p text) returns boolean language sql immutable set search_path='' as $$ select p in('C1','C2','EW','RA','RT','OFFICE','SWEEPER','BRISTOL','GARAGE') $$;
create function private.besa_needs_van(p text) returns boolean language sql immutable set search_path='' as $$ select p in('C1','C2','EW','RA','SWEEPER','BRISTOL') $$;
create function private.besa_name(p uuid) returns text language sql stable set search_path='' as $$ select nullif(concat_ws(' ',first_name,last_name),'') from public.besa_drivers where id=p $$;
-- Why a van cannot go out. Null means it can.
create function private.besa_van_block(p uuid,p_day date) returns text language sql stable set search_path='' as $$
 select case when j.id is not null then 'Off the road: '||j.reason when v.status<>'Active' then v.status when v.insured is false then 'Not insured' when v.mot_due<p_day then 'MOT has ended' end
 from public.besa_vehicles v left join public.besa_van_jobs j on j.vehicle_id=v.id and j.closed_on is null where v.id=p $$;
-- Why a driver should not be on the road. Null means nothing is wrong.
create function private.besa_driver_block(p uuid,p_day date) returns text language sql stable set search_path='' as $$
 select string_agg(t,', ') from(
  select case c.kind when 'licence' then 'Licence' else 'Right to work' end||case when c.status='Rejected' then ' rejected' else ' ended' end t from public.besa_driver_checks c where c.driver_id=p and c.kind in('licence','right-to-work') and (c.status='Rejected' or c.expires_on<p_day)
  union all select 'Onboarding not finished' from public.besa_driver_profiles where driver_id=p and stage in('Invited','In progress','Awaiting approval','Signing') and not existing
  union all select 'Onboarding not started' where not exists(select 1 from public.besa_driver_profiles where driver_id=p))q $$;
create function private.besa_log_shift(d uuid,p_day date,p_change text) returns void language sql set search_path='' as $$ insert into public.besa_shift_log(driver_id,day,change,by_user) values(d,p_day,left(p_change,300),auth.uid()) $$;
create function private.besa_set_shift(d uuid,p_day date,p_code text) returns void language plpgsql set search_path='' as $$ declare o public.besa_shifts;begin
 perform private.besa_need(p_day between date '2024-01-01' and current_date+400,'Check the date');
 select * into o from public.besa_shifts where driver_id=d and day=p_day for update;
 if coalesce(p_code,'')='' then
  if o.driver_id is null then return;end if;delete from public.besa_shifts where driver_id=d and day=p_day;perform private.besa_log_shift(d,p_day,o.code||' removed');return;end if;
 if o.code=p_code then return;end if;
 insert into public.besa_shifts(driver_id,day,code,updated_by) values(d,p_day,p_code,auth.uid())
 on conflict(driver_id,day) do update set code=excluded.code,reply=null,replied_at=null,outcome=null,vehicle_id=case when private.besa_needs_van(excluded.code) then public.besa_shifts.vehicle_id end,updated_by=excluded.updated_by,updated_at=now();
 perform private.besa_log_shift(d,p_day,coalesce(o.code||' to ','')||p_code);end $$;

create function private.besa_dsp(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();today date:=(now() at time zone 'Europe/London')::date;d uuid:=nullif(a->>'driver_id','')::uuid;v uuid:=nullif(a->>'vehicle_id','')::uuid;dd date:=nullif(a->>'day','')::date;f date:=nullif(a->>'from','')::date;t date:=nullif(a->>'to','')::date;w date:=nullif(a->>'week_start','')::date;
 s public.besa_shifts;j public.besa_van_jobs;g public.besa_damage;ve public.besa_vehicles;r record;txt text;n integer:=0;newid uuid;file uuid;ded bigint;out jsonb:='[]';
begin
 if not private.besa_is_admin() then raise exception 'Administrator verification required' using errcode='42501';end if;
 if p_action in('shift.set','shift.many','targets','rota.publish','van.set','van.many','vans.fill','outcome.set','unavailable.add','unavailable.cancel','van.insured','job.open','job.close','damage.add') then perform private.besa_allow('Operations');
 elsif p_action in('pay','payitem.add','payitem.remove','money','money.save','costs','cost.save','damage.decide','price.save') then perform private.besa_allow('Payroll');
 elsif p_action='drivers.import' then perform private.besa_allow('Onboarding');end if;
 case p_action
 when 'rota' then
  perform private.besa_need(t between f and f+62,'Choose up to nine weeks');
  return jsonb_build_object(
   'drivers',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',concat_ws(' ',b.first_name,b.last_name),'test',coalesce(p.is_test,false),'stage',p.stage,'existing',coalesce(p.existing,false),'block',private.besa_driver_block(b.id,greatest(f,today)),'auto',coalesce(p.auto_only,false)) order by b.first_name,b.last_name),'[]') from public.besa_drivers b left join public.besa_driver_profiles p on p.driver_id=b.id where b.status not in('Archived','Inactive') and coalesce(p.stage,'')<>'Offboarded' or exists(select 1 from public.besa_shifts q where q.driver_id=b.id and q.day between f and t)),
   'shifts',(select coalesce(jsonb_agg(jsonb_build_object('d',q.driver_id,'day',q.day,'code',q.code,'v',q.vehicle_id,'reply',q.reply,'outcome',q.outcome,'note',q.note)),'[]') from public.besa_shifts q where q.day between f and t),
   'days',(select coalesce(jsonb_agg(jsonb_build_object('day',q.day,'c1',q.target_c1,'c2',q.target_c2,'published',q.published_at is not null) order by q.day),'[]') from public.besa_rota_days q where q.day between f and t),
   'unavailable',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'d',q.driver_id,'from',q.from_day,'to',q.to_day,'note',q.note)),'[]') from public.besa_unavailable q where q.cancelled_at is null and q.from_day<=t and q.to_day>=f),
   'vans',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'reg',q.registration,'block',private.besa_van_block(q.id,greatest(f,today))) order by q.registration),'[]') from public.besa_vehicles q where q.status in('Active','In maintenance')));
 when 'shift.set' then
  perform private.besa_need(exists(select 1 from public.besa_drivers where id=d),'Driver not found');perform private.besa_set_shift(d,dd,a->>'code');return '{"ok":true}';
 when 'shift.many' then
  perform private.besa_need(jsonb_array_length(a->'items') between 1 and 20000,'There is nothing to save');
  for r in select * from jsonb_to_recordset(a->'items') as q(d uuid,day date,code text) loop perform private.besa_set_shift(r.d,r.day,r.code);n:=n+1;end loop;return jsonb_build_object('saved',n);
 when 'targets' then
  for r in select * from jsonb_to_recordset(a->'items') as q(day date,c1 integer,c2 integer) loop
   insert into public.besa_rota_days(day,target_c1,target_c2) values(r.day,coalesce(r.c1,0),coalesce(r.c2,0)) on conflict(day) do update set target_c1=excluded.target_c1,target_c2=excluded.target_c2;end loop;return '{"ok":true}';
 when 'rota.publish' then
  perform private.besa_need(extract(dow from w)=0,'Weeks start on a Sunday');perform private.besa_need(exists(select 1 from public.besa_shifts where day between w and w+6),'There are no shifts in that week yet');
  insert into public.besa_rota_days(day,published_at,published_by) select x::date,now(),me from generate_series(w,w+6,interval '1 day')x on conflict(day) do update set published_at=now(),published_by=me;
  perform private.besa_event(null,'Rota published','Week starting '||to_char(w,'DD Mon YYYY'));return '{"ok":true}';
 when 'van.set' then
  select * into s from public.besa_shifts where driver_id=d and day=dd for update;perform private.besa_need(found and private.besa_needs_van(s.code),'This driver is not on a van shift that day');
  if v is not null then
   txt:=private.besa_van_block(v,dd);perform private.besa_need(txt is null,'That van cannot go out. '||coalesce(txt,''));
   select private.besa_name(driver_id) into txt from public.besa_shifts where day=dd and vehicle_id=v and driver_id<>d;perform private.besa_need(txt is null,'That van is already with '||coalesce(txt,''));end if;
  update public.besa_shifts set vehicle_id=v,updated_by=me,updated_at=now() where driver_id=d and day=dd;select registration into txt from public.besa_vehicles where id=v;perform private.besa_log_shift(d,dd,'Van '||coalesce(txt,'removed'));return '{"ok":true}';
 when 'van.many' then
  -- From a pasted sheet. History may include vans that are off the road today, so only clashes are refused.
  perform private.besa_need(jsonb_array_length(a->'items') between 1 and 20000,'There is nothing to save');
  for r in select * from jsonb_to_recordset(a->'items') as q(d uuid,day date,v uuid) loop
   update public.besa_shifts z set vehicle_id=r.v,updated_by=me,updated_at=now() where z.driver_id=r.d and z.day=r.day and private.besa_needs_van(z.code) and z.vehicle_id is distinct from r.v and not exists(select 1 from public.besa_shifts y where y.day=r.day and y.vehicle_id=r.v and y.driver_id<>r.d);if found then n:=n+1;end if;end loop;
  perform private.besa_event(null,'Van allocation loaded from a sheet',n||' days');return jsonb_build_object('saved',n);
 when 'vans.fill' then
  -- Each driver keeps the van they last had, then the vans left over are shared out.
  perform private.besa_need(dd>=today,'That day has passed');
  for r in select q.driver_id,(select z.vehicle_id from public.besa_shifts z where z.driver_id=q.driver_id and z.day<dd and z.day>=dd-30 and z.vehicle_id is not null and private.besa_van_block(z.vehicle_id,dd) is null order by z.day desc limit 1) usual from public.besa_shifts q where q.day=dd and q.vehicle_id is null and private.besa_needs_van(q.code) order by 2 nulls last,q.code,q.driver_id loop
   v:=r.usual;if v is null or exists(select 1 from public.besa_shifts where day=dd and vehicle_id=v) then
    select x.id into v from public.besa_vehicles x where x.status='Active' and private.besa_van_block(x.id,dd) is null and not exists(select 1 from public.besa_shifts z where z.day=dd and z.vehicle_id=x.id)
     and not exists(select 1 from public.besa_shifts q where q.day=dd and q.vehicle_id is null and q.driver_id<>r.driver_id and private.besa_needs_van(q.code) and (select z.vehicle_id from public.besa_shifts z where z.driver_id=q.driver_id and z.day<dd and z.day>=dd-30 and z.vehicle_id is not null order by z.day desc limit 1)=x.id) order by x.registration limit 1;end if;
   if v is null then select x.id into v from public.besa_vehicles x where x.status='Active' and private.besa_van_block(x.id,dd) is null and not exists(select 1 from public.besa_shifts z where z.day=dd and z.vehicle_id=x.id) order by x.registration limit 1;end if;
   exit when v is null;update public.besa_shifts set vehicle_id=v,updated_by=me,updated_at=now() where driver_id=r.driver_id and day=dd;select registration into txt from public.besa_vehicles where id=v;perform private.besa_log_shift(r.driver_id,dd,'Van '||txt);n:=n+1;end loop;
  return jsonb_build_object('filled',n,'short',(select count(*) from public.besa_shifts where day=dd and vehicle_id is null and private.besa_needs_van(code)));
 when 'outcome.set' then
  perform private.besa_need(dd<=today,'That day has not happened yet');update public.besa_shifts set outcome=nullif(a->>'outcome',''),updated_by=me,updated_at=now() where driver_id=d and day=dd and private.besa_works(code);perform private.besa_need(found,'No shift that day');
  perform private.besa_log_shift(d,dd,coalesce(nullif(a->>'outcome',''),'Outcome cleared'));return '{"ok":true}';
 when 'shift.log' then return (select coalesce(jsonb_agg(jsonb_build_object('at',q.at,'change',q.change,'by',private.besa_actor(q.by_user)) order by q.id desc),'[]') from public.besa_shift_log q where q.driver_id=d and q.day=dd);
 when 'unavailable.add' then
  perform private.besa_need(exists(select 1 from public.besa_drivers where id=d),'Choose a driver');perform private.besa_need(t between f and f+60,'Check the dates');insert into public.besa_unavailable(driver_id,from_day,to_day,note,by_driver) values(d,f,t,trim(coalesce(a->>'note','')),false);return '{"ok":true}';
 when 'unavailable.cancel' then update public.besa_unavailable set cancelled_at=now() where id=(a->>'id')::uuid;return '{"ok":true}';
 when 'today' then
  return jsonb_build_object('target',(select jsonb_build_object('c1',target_c1,'c2',target_c2,'published',published_at is not null) from public.besa_rota_days where day=dd),
   'shifts',(select coalesce(jsonb_agg(jsonb_build_object('d',q.driver_id,'name',private.besa_name(q.driver_id),'phone',b.phone,'test',coalesce(p.is_test,false),'code',q.code,'v',q.vehicle_id,'reg',x.registration,'van_block',case when q.vehicle_id is not null then private.besa_van_block(q.vehicle_id,dd) end,'block',private.besa_driver_block(q.driver_id,dd),'reply',q.reply,'outcome',q.outcome,'checked',exists(select 1 from public.besa_van_checks c where c.driver_id=q.driver_id and c.day=dd),
     'away',exists(select 1 from public.besa_unavailable u where u.driver_id=q.driver_id and u.cancelled_at is null and dd between u.from_day and u.to_day)) order by q.code,b.first_name),'[]') from public.besa_shifts q join public.besa_drivers b on b.id=q.driver_id left join public.besa_driver_profiles p on p.driver_id=q.driver_id left join public.besa_vehicles x on x.id=q.vehicle_id where q.day=dd and q.code not in('R','H')),
   'free',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'reg',x.registration) order by x.registration),'[]') from public.besa_vehicles x where x.status='Active' and private.besa_van_block(x.id,dd) is null and not exists(select 1 from public.besa_shifts z where z.day=dd and z.vehicle_id=x.id)),
   'blocked',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'reg',x.registration,'why',private.besa_van_block(x.id,dd)) order by x.registration),'[]') from public.besa_vehicles x where x.status in('Active','In maintenance') and private.besa_van_block(x.id,dd) is not null));
 when 'fleet' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'reg',x.registration,'status',x.status,'insured',x.insured,'block',private.besa_van_block(x.id,today),'job',(select to_jsonb(q)-'opened_by' from public.besa_van_jobs q where q.vehicle_id=x.id and q.closed_on is null),'spent',(select coalesce(sum(cost),0) from public.besa_van_jobs q where q.vehicle_id=x.id and q.opened_on>today-365),
    'driver',(select private.besa_name(q.driver_id) from public.besa_shifts q where q.vehicle_id=x.id and q.day=today),'last_check',(select max(c.day) from public.besa_van_checks c where c.vehicle_id=x.id),'damage',(select count(*) from public.besa_damage q where q.vehicle_id=x.id and q.status='To review')) order by x.registration),'[]') from public.besa_vehicles x where x.status not in('Archived','Personal','Off hire'));
 when 'van' then
  select * into ve from public.besa_vehicles where id=v;perform private.besa_need(found,'Van not found');
  return jsonb_build_object('van',jsonb_build_object('id',ve.id,'reg',ve.registration,'status',ve.status,'insured',ve.insured,'block',private.besa_van_block(v,today),'mot_due',ve.mot_due,'service_due',ve.service_due,'tax_due',ve.tax_due,'insurance_due',ve.insurance_due,'mileage',ve.current_mileage,'ownership',ve.ownership),
   'jobs',(select coalesce(jsonb_agg(to_jsonb(q)-'opened_by' order by q.opened_on desc),'[]') from public.besa_van_jobs q where q.vehicle_id=v),
   'days',(select coalesce(jsonb_agg(jsonb_build_object('day',q.day,'d',q.driver_id,'name',private.besa_name(q.driver_id),'code',q.code) order by q.day desc),'[]') from public.besa_shifts q where q.vehicle_id=v and q.day between today-60 and today+14),
   'checks',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'day',q.day,'at',q.created_at,'name',private.besa_name(q.driver_id),'mileage',q.mileage,'note',q.note,'photos',q.photos) order by q.created_at desc),'[]') from (select * from public.besa_van_checks where vehicle_id=v order by created_at desc limit 60)q),
   'damage',(select coalesce(jsonb_agg(to_jsonb(q)-'reported_by'-'decided_by'||jsonb_build_object('driver',private.besa_name(q.driver_id)) order by q.found_on desc),'[]') from public.besa_damage q where q.vehicle_id=v));
 when 'van.insured' then update public.besa_vehicles set insured=(a->>'insured')::boolean where id=v;return '{"ok":true}';
 when 'job.open' then
  perform private.besa_need(length(trim(coalesce(a->>'reason','')))>=3,'Say what is wrong');perform private.besa_need(not exists(select 1 from public.besa_van_jobs where vehicle_id=v and closed_on is null),'This van is already off the road');
  insert into public.besa_van_jobs(vehicle_id,reason,garage,opened_on,due_on,opened_by) values(v,trim(a->>'reason'),trim(coalesce(a->>'garage','')),today,nullif(a->>'due_on','')::date,me);update public.besa_vehicles set status='In maintenance' where id=v and status='Active' returning registration into txt;
  for r in select driver_id,day from public.besa_shifts where vehicle_id=v and day>=today loop perform private.besa_log_shift(r.driver_id,r.day,'Van '||coalesce(txt,'')||' taken off the road');n:=n+1;end loop;
  update public.besa_shifts set vehicle_id=null,updated_by=me,updated_at=now() where vehicle_id=v and day>=today;return jsonb_build_object('released',n);
 when 'job.close' then
  update public.besa_van_jobs set closed_on=today,cost=nullif(a->>'cost','')::integer,note=trim(coalesce(a->>'note','')) where id=(a->>'id')::uuid and closed_on is null returning * into j;perform private.besa_need(found,'This job is already closed');
  update public.besa_vehicles set status='Active' where id=j.vehicle_id and status='In maintenance';return '{"ok":true}';
 when 'prices' then return (select coalesce(jsonb_agg(to_jsonb(q) order by q.position,q.part),'[]') from public.besa_damage_prices q);
 when 'price.save' then insert into public.besa_damage_prices(part,pence,always_new) values(trim(a->>'part'),(a->>'pence')::integer,coalesce((a->>'always_new')::boolean,false)) on conflict(part) do update set pence=excluded.pence,always_new=excluded.always_new;return '{"ok":true}';
 when 'damage' then
  return (select coalesce(jsonb_agg(to_jsonb(q)-'reported_by'-'decided_by'||jsonb_build_object('reg',x.registration,'driver',private.besa_name(q.driver_id),'by',private.besa_actor(q.reported_by),'deduction',(select jsonb_build_object('number',z.number,'amount',z.amount,'taken',private.besa_deduction_taken(z.id),'status',z.status) from public.besa_deductions z where z.id=q.deduction_id),
    'price_list',(select pence from public.besa_damage_prices where part=q.part),'always_new',coalesce((select always_new from public.besa_damage_prices where part=q.part),false),'claims',(select count(*) from public.besa_damage z where z.driver_id=q.driver_id and z.status='Charge' and z.found_on>today-90),'checked',exists(select 1 from public.besa_van_checks c where c.vehicle_id=q.vehicle_id and c.day=q.shift_day),
    'before',(select coalesce(jsonb_agg(jsonb_build_object('number',z.number,'found_on',z.found_on,'part',z.part,'area',z.area,'status',z.status,'photos',z.photos,'driver',private.besa_name(z.driver_id)) order by z.found_on desc),'[]') from public.besa_damage z where z.vehicle_id=q.vehicle_id and z.id<>q.id and (z.found_on,z.number)<(q.found_on,q.number) and z.found_on>q.found_on-120)) order by q.status<>'To review',q.found_on desc,q.number desc),'[]') from (select * from public.besa_damage where v is null or vehicle_id=v order by status<>'To review',found_on desc limit 300)q join public.besa_vehicles x on x.id=q.vehicle_id);
 when 'damage.add' then
  perform private.besa_need(exists(select 1 from public.besa_vehicles where id=v),'Choose a van');dd:=coalesce(dd,today);perform private.besa_need(dd between today-120 and today,'Check the date');
  for r in select value->>'path' path from jsonb_array_elements(coalesce(a->'photos','[]')) loop perform private.besa_need(r.path like 'vans/'||v::text||'/%' and exists(select 1 from storage.objects where bucket_id='besa-driver-private-evidence' and name=r.path),'A photo did not finish uploading');end loop;
  -- Reported in the morning, so it belongs to whoever had the van last before that day.
  select * into s from public.besa_shifts where vehicle_id=v and day<dd and day>=dd-14 and coalesce(outcome,'Worked')='Worked' order by day desc limit 1;
  insert into public.besa_damage(vehicle_id,found_on,driver_id,shift_day,part,area,description,photos,reported_by) values(v,dd,s.driver_id,s.day,trim(a->>'part'),trim(a->>'area'),trim(a->>'description'),coalesce(a->'photos','[]'),me) returning * into g;
  return jsonb_build_object('number',g.number,'driver',private.besa_name(g.driver_id),'shift_day',g.shift_day);
 when 'damage.driver' then
  perform private.besa_allow('Payroll');update public.besa_damage set driver_id=d,shift_day=dd where id=(a->>'id')::uuid and status='To review';perform private.besa_need(found,'This report is already decided');return '{"ok":true}';
 when 'damage.decide' then
  select * into g from public.besa_damage where id=(a->>'id')::uuid for update;perform private.besa_need(found and g.status='To review','This report is already decided');
  if a->>'status'='Charge' then
   perform private.besa_need(g.driver_id is not null,'Choose the driver first');perform private.besa_need((a->>'price')::integer>0,'Give a price');perform private.besa_need(length(trim(coalesce(a->>'comment','')))>=10,'Write what the driver will read');select registration into txt from public.besa_vehicles where id=g.vehicle_id;
   if jsonb_array_length(g.photos)>0 then insert into public.besa_driver_files(driver_id,kind,name,path,uploaded_by,by_driver) values(g.driver_id,'deduction-evidence','Damage DR'||g.number||'.jpg',g.photos->0->>'path',me,false) returning id into file;end if;
   insert into public.besa_deductions(driver_id,type,amount,weekly_max,occurred_on,comment,reference,evidence_id,start_week,status,created_by,decided_by,decided_at) values(g.driver_id,'Van damage',(a->>'price')::integer,nullif(a->>'weekly','')::integer,coalesce(g.shift_day,g.found_on),trim(a->>'comment'),'DR'||g.number||' '||txt,file,(a->>'start_week')::date,'Approved',me,me,now()) returning id,number into newid,ded;
   perform private.besa_event(g.driver_id,'Van damage charged','DR'||g.number||', DE'||ded);
  else perform private.besa_need(a->>'status'='No charge' and length(trim(coalesce(a->>'reason','')))>=3,'Say why it is not charged');end if;
  update public.besa_damage set status=a->>'status',price=case when a->>'status'='Charge' then (a->>'price')::integer end,reason=nullif(trim(coalesce(a->>'reason','')),''),deduction_id=newid,decided_by=me,decided_at=now() where id=g.id;return jsonb_build_object('deduction',ded);
 when 'checks' then
  return (select coalesce(jsonb_agg(jsonb_build_object('d',q.driver_id,'name',private.besa_name(q.driver_id),'v',q.vehicle_id,'reg',x.registration,'check',(select jsonb_build_object('at',c.created_at,'mileage',c.mileage,'note',c.note,'photos',c.photos) from public.besa_van_checks c where c.driver_id=q.driver_id and c.vehicle_id=q.vehicle_id and c.day=q.day order by c.created_at desc limit 1)) order by x.registration),'[]') from public.besa_shifts q join public.besa_vehicles x on x.id=q.vehicle_id where q.day=dd);
 when 'pay' then
  perform private.besa_need(extract(dow from w)=0,'Weeks start on a Sunday');
  return jsonb_build_object('shifts',(select coalesce(jsonb_agg(jsonb_build_object('d',q.driver_id,'day',q.day,'code',q.code,'outcome',q.outcome) order by q.day),'[]') from public.besa_shifts q where q.day between w and w+6 and private.besa_works(q.code)),
   'items',(select coalesce(jsonb_agg(to_jsonb(q)-'created_by'||jsonb_build_object('driver',private.besa_name(q.driver_id)) order by q.day,q.created_at),'[]') from public.besa_pay_items q where q.day between w and w+6 and q.removed_at is null),
   'leads',(select coalesce(jsonb_object_agg(driver_id,lead_pay),'{}') from public.besa_driver_profiles where lead_pay>0),
   'drivers',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',concat_ws(' ',b.first_name,b.last_name),'pay_name',p.pay_name,'test',p.is_test,'invoice',(select status from public.besa_invoices i where i.driver_id=b.id and i.week_start=w and i.status<>'Void')) order by b.first_name),'[]') from public.besa_drivers b join public.besa_driver_profiles p on p.driver_id=b.id));
 when 'payitem.add' then
  perform private.besa_need(exists(select 1 from public.besa_driver_profiles where driver_id=d),'Choose a driver');perform private.besa_need(a->>'kind'='App training' or a->>'kind'='Paid by the hour' or length(trim(coalesce(a->>'note','')))>=3,'Say what it is for');
  perform private.besa_need(a->>'kind'<>'App training' or not exists(select 1 from public.besa_pay_items where driver_id=d and kind='App training' and removed_at is null),'App training has already been paid to this driver');
  insert into public.besa_pay_items(driver_id,day,kind,pence,hours,note,created_by) values(d,dd,a->>'kind',coalesce(nullif(a->>'pence','')::integer,0),nullif(a->>'hours','')::numeric,trim(coalesce(a->>'note','')),me);perform private.besa_event(d,'Pay item added',a->>'kind');return '{"ok":true}';
 when 'payitem.remove' then update public.besa_pay_items set removed_at=now() where id=(a->>'id')::uuid and removed_at is null returning driver_id into d;perform private.besa_event(d,'Pay item removed');return '{"ok":true}';
 when 'driver.get' then return (select jsonb_build_object('lead_pay',lead_pay,'auto_only',auto_only,'existing',existing) from public.besa_driver_profiles where driver_id=d);
 when 'driver.set' then
  if a ? 'lead_pay' then perform private.besa_allow('Payroll');update public.besa_driver_profiles set lead_pay=(a->>'lead_pay')::integer where driver_id=d and lead_pay<>(a->>'lead_pay')::integer;if found then perform private.besa_event(d,'Lead pay changed',to_char((a->>'lead_pay')::integer/100.0,'FM999990.00'));end if;end if;
  if a ? 'auto_only' then update public.besa_driver_profiles set auto_only=(a->>'auto_only')::boolean where driver_id=d;end if;return '{"ok":true}';
 when 'money' then
  return (select coalesce(jsonb_agg(jsonb_build_object('week_start',x,'amazon',m.amazon,'routes',m.routes,'ridealongs',m.ridealongs,'note',m.note,'pay',(select coalesce(sum(i.income),0) from public.besa_invoices i join public.besa_driver_profiles p on p.driver_id=i.driver_id where i.week_start=x and i.status<>'Void' and not p.is_test),'taken',(select coalesce(sum(i.deducted),0) from public.besa_invoices i join public.besa_driver_profiles p on p.driver_id=i.driver_id where i.week_start=x and i.status<>'Void' and not p.is_test),
     'days',(select count(*) from public.besa_shifts q where q.day between x and x+6 and q.code in('C1','C2','EW','RA') and coalesce(q.outcome,'Worked')='Worked'),'trainees',(select count(*) from public.besa_shifts q where q.day between x and x+6 and q.code='RT' and coalesce(q.outcome,'Worked')='Worked'),'repairs',(select coalesce(sum(cost),0) from public.besa_van_jobs where closed_on between x and x+6)) order by x desc),'[]')
   from (select (today-extract(dow from today)::integer-7*q)::date x from generate_series(0,11)q)weeks left join public.besa_week_income m on m.week_start=x);
 when 'money.save' then insert into public.besa_week_income(week_start,amazon,routes,ridealongs,note,saved_by) values(w,(a->>'amazon')::integer,coalesce(nullif(a->>'routes','')::integer,0),coalesce(nullif(a->>'ridealongs','')::integer,0),trim(coalesce(a->>'note','')),me) on conflict(week_start) do update set amazon=excluded.amazon,routes=excluded.routes,ridealongs=excluded.ridealongs,note=excluded.note,saved_by=me,saved_at=now();return '{"ok":true}';
 when 'costs' then return (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'reg',x.registration,'status',x.status,'ownership',x.ownership,'provider',c.provider,'lease',c.lease_month,'amazon',c.amazon_month) order by x.registration),'[]') from public.besa_vehicles x left join public.besa_van_costs c on c.vehicle_id=x.id where x.status not in('Archived','Personal'));
 when 'cost.save' then insert into public.besa_van_costs(vehicle_id,provider,lease_month,amazon_month) values(v,trim(coalesce(a->>'provider','')),(a->>'lease')::integer,(a->>'amazon')::integer) on conflict(vehicle_id) do update set provider=excluded.provider,lease_month=excluded.lease_month,amazon_month=excluded.amazon_month,updated_at=now();return '{"ok":true}';
 when 'drivers.import' then
  -- Current drivers. They can go on the rota straight away and confirm their details later.
  perform private.besa_need(jsonb_array_length(a->'rows') between 1 and 500,'There is nothing to add');
  for r in select * from jsonb_to_recordset(a->'rows') as q(first_name text,last_name text,email text,phone text,transporter_id text,auto boolean) loop
   r.email:=nullif(lower(trim(coalesce(r.email,''))),'');txt:=null;
   if length(trim(coalesce(r.first_name,'')))=0 then txt:='No name';elsif r.email is not null and r.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then txt:='Email is not valid';
   elsif exists(select 1 from public.besa_drivers b where b.status<>'Archived' and (lower(b.email)=r.email or lower(concat_ws(' ',b.first_name,b.last_name))=lower(concat_ws(' ',trim(r.first_name),nullif(trim(r.last_name),''))))) then txt:='Already in the system';end if;
   if txt is null then
    insert into public.besa_drivers(first_name,last_name,email,phone,status) values(trim(r.first_name),nullif(trim(coalesce(r.last_name,'')),''),r.email,nullif(trim(coalesce(r.phone,'')),''),'Active') returning id into newid;
    insert into public.besa_driver_profiles(driver_id,reference_no,pay_name,transporter_id,auto_only,existing) values(newid,(select prefix from public.besa_company)||nextval('public.besa_driver_reference_seq'),private.besa_name(newid),nullif(trim(coalesce(r.transporter_id,'')),''),coalesce(r.auto,false),true);
    insert into public.besa_driver_finance(driver_id) values(newid);perform private.besa_event(newid,'Current driver added');n:=n+1;
   else out:=out||jsonb_build_object('name',concat_ws(' ',r.first_name,r.last_name),'why',txt);end if;end loop;
  return jsonb_build_object('added',n,'skipped',out);
 else raise exception 'Unknown request' using errcode='22023';end case;
end $$;

create function private.besa_driver_dsp(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d uuid:=private.besa_my_driver();today date:=(now() at time zone 'Europe/London')::date;dd date:=nullif(a->>'day','')::date;f date:=nullif(a->>'from','')::date;t date:=nullif(a->>'to','')::date;v uuid:=nullif(a->>'vehicle_id','')::uuid;s public.besa_shifts;r record;
begin
 if d is null then raise exception 'This sign-in is not linked to a driver' using errcode='42501';end if;
 perform private.besa_need((select stage from public.besa_driver_profiles where driver_id=d)<>'Offboarded','Your account is closed. You can still view your past documents.');
 case p_action
 when 'home' then
  return jsonb_build_object('today',today,
   'shifts',(select coalesce(jsonb_agg(jsonb_build_object('day',q.day,'code',q.code,'reg',case when q.day<=today+1 then x.registration end,'v',case when q.day=today then q.vehicle_id end,'reply',q.reply,'note',q.note) order by q.day),'[]') from public.besa_shifts q join public.besa_rota_days o on o.day=q.day and o.published_at is not null left join public.besa_vehicles x on x.id=q.vehicle_id where q.driver_id=d and q.day between today-7 and today+42),
   'unavailable',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'from',from_day,'to',to_day,'note',note) order by from_day),'[]') from public.besa_unavailable where driver_id=d and cancelled_at is null and to_day>=today),
   'checked',(select max(created_at) from public.besa_van_checks where driver_id=d and day=today));
 when 'shift.reply' then
  perform private.besa_need(a->>'reply' in('Accepted','Declined'),'Choose yes or no');perform private.besa_need(dd>=today,'That day has passed');
  update public.besa_shifts q set reply=a->>'reply',replied_at=now() from public.besa_rota_days o where o.day=q.day and o.published_at is not null and q.driver_id=d and q.day=dd and private.besa_works(q.code) or o.day=q.day and o.published_at is not null and q.driver_id=d and q.day=dd and q.code='SB';
  perform private.besa_need(found,'That shift has changed. Refresh the page');perform private.besa_log_shift(d,dd,'Driver: '||(a->>'reply'));return '{"ok":true}';
 when 'week.accept' then
  update public.besa_shifts q set reply='Accepted',replied_at=now() from public.besa_rota_days o where o.day=q.day and o.published_at is not null and q.driver_id=d and q.day between greatest(f,today) and f+6 and q.reply is null and q.code not in('R','H');return '{"ok":true}';
 when 'unavailable.add' then
  perform private.besa_need(f>=today and t between f and f+60,'Check the dates');perform private.besa_need((select count(*) from public.besa_unavailable where driver_id=d and cancelled_at is null and to_day>=today)<20,'Ring the office to add more');insert into public.besa_unavailable(driver_id,from_day,to_day,note,by_driver) values(d,f,t,trim(left(coalesce(a->>'note',''),200)),true);perform private.besa_event(d,'Days not available',to_char(f,'DD Mon')||' to '||to_char(t,'DD Mon'));return '{"ok":true}';
 when 'unavailable.cancel' then update public.besa_unavailable set cancelled_at=now() where id=(a->>'id')::uuid and driver_id=d and cancelled_at is null;perform private.besa_need(found,'Already removed');return '{"ok":true}';
 when 'vans' then return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'reg',registration) order by registration),'[]') from public.besa_vehicles where status in('Active','In maintenance'));
 when 'check.add' then
  perform private.besa_need(exists(select 1 from public.besa_vehicles where id=v and status in('Active','In maintenance')),'Choose the van');perform private.besa_need((select count(*) from public.besa_van_checks where driver_id=d and created_at>now()-interval '1 day')<6,'You have sent several checks today. Ring the office');
  perform private.besa_need(jsonb_typeof(a->'photos')='array' and jsonb_array_length(a->'photos') between 4 and 12,'Add a photo of every side');
  for r in select value->>'path' path from jsonb_array_elements(a->'photos') loop perform private.besa_need(r.path like d::text||'/driver/%' and exists(select 1 from storage.objects where bucket_id='besa-driver-private-evidence' and name=r.path),'A photo did not finish uploading');end loop;
  insert into public.besa_van_checks(driver_id,vehicle_id,day,mileage,note,photos) values(d,v,today,nullif(a->>'mileage','')::integer,trim(left(coalesce(a->>'note',''),500)),(select jsonb_agg(jsonb_build_object('side',left(value->>'side',30),'path',value->>'path')) from jsonb_array_elements(a->'photos')));
  update public.besa_vehicles set current_mileage=(a->>'mileage')::integer where id=v and nullif(a->>'mileage','') is not null and (current_mileage is null or (a->>'mileage')::integer between current_mileage and current_mileage+3000);perform private.besa_event(d,'Van check sent');return '{"ok":true}';
 else raise exception 'Unknown request' using errcode='22023';end case;
end $$;
revoke all on function private.besa_works(text),private.besa_needs_van(text),private.besa_name(uuid),private.besa_van_block(uuid,date),private.besa_driver_block(uuid,date),private.besa_log_shift(uuid,date,text),private.besa_set_shift(uuid,date,text) from public,anon,authenticated;
revoke all on function private.besa_dsp(text,jsonb),private.besa_driver_dsp(text,jsonb) from public,anon;grant execute on function private.besa_dsp(text,jsonb),private.besa_driver_dsp(text,jsonb) to authenticated;
create function public.besa_dsp(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_dsp(p_action,p_args) $$;
create function public.besa_driver_dsp(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_driver_dsp(p_action,p_args) $$;
revoke all on function public.besa_dsp(text,jsonb),public.besa_driver_dsp(text,jsonb) from public,anon;grant execute on function public.besa_dsp(text,jsonb),public.besa_driver_dsp(text,jsonb) to authenticated;

-- Current drivers have already been vetted, so they skip the application questions.
do $m$ declare r record;s text;begin
 for r in select * from (values
  ('private.besa_progress(uuid)',$q$'state',case when q.background is not null and q.work is not null$q$,$q$'state',case when pr.existing or q.background is not null and q.work is not null$q$),
  ('private.besa_office(text,jsonb)',$q$'name',concat_ws(' ',b.first_name,b.last_name),'email',b.email,'phone',b.phone,'status',b.status,'stage',p.stage$q$,$q$'name',concat_ws(' ',b.first_name,b.last_name),'email',b.email,'phone',b.phone,'status',b.status,'existing',coalesce(p.existing,false),'stage',p.stage$q$)
 )v(fn,was,becomes) loop
  s:=pg_get_functiondef(r.fn::regprocedure);if (length(s)-length(replace(s,r.was,'')))/length(r.was)<>1 then raise exception '% is not the expected version',r.fn;end if;execute replace(s,r.was,r.becomes);
 end loop;end $m$;
commit;
