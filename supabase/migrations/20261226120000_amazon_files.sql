-- Amazon's weekly invoice and van payments are read from their files, damage prices can be changed,
-- and van photos are removed after 30 days unless they are proof for a damage report.
begin;
alter table public.besa_week_income add column detail jsonb check(detail is null or length(detail::text)<=40000);
alter table public.besa_van_checks drop constraint besa_van_checks_photos_check,add constraint besa_van_checks_photos_check check(jsonb_typeof(photos)='array' and jsonb_array_length(photos)<=12);
alter table public.besa_van_costs alter column lease_month drop not null;
create function private.besa_check_photos_only() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='UPDATE' and new.photos='[]'::jsonb and to_jsonb(new)-'photos'=to_jsonb(old)-'photos' and old.day<(now() at time zone 'Europe/London')::date-30 then return new;end if;raise exception 'This record is permanent' using errcode='42501';end $$;
revoke all on function private.besa_check_photos_only() from public,anon,authenticated;
drop trigger besa_van_check_permanent on public.besa_van_checks;
create trigger besa_van_check_permanent before update or delete on public.besa_van_checks for each row execute function private.besa_check_photos_only();
create table public.besa_van_payments(id uuid primary key default gen_random_uuid(),month date not null check(extract(day from month)=1),vin text not null default '' check(length(vin)<=30),reg text not null default '' check(length(reg)<=15),vehicle_id uuid references public.besa_vehicles(id),pence integer not null,rate integer,note text not null default '',invoice text not null default '',added_by uuid not null,added_at timestamptz not null default now(),check(vin<>'' or reg<>''),unique(month,vin,reg,pence,note,invoice));
alter table public.besa_van_payments enable row level security;revoke all on public.besa_van_payments from public,anon,authenticated;
alter table public.besa_week_income alter column routes drop not null,alter column routes drop default,alter column ridealongs drop not null,alter column ridealongs drop default;
alter table public.besa_shifts add column arrived_at timestamptz,add column late boolean not null default false,add column allowed text check(length(allowed)<=300),add column had_vehicle_id uuid references public.besa_vehicles(id);
alter table public.besa_rota_days add column c1_time time,add column c2_time time,add column note text not null default '' check(length(note)<=300);
alter table public.besa_company add column phone text not null default '' check(length(phone)<=30),add column report_place text not null default '' check(length(report_place)<=120),add column c1_time time,add column c2_time time;
alter table public.besa_driver_profiles add column changes_seen_at timestamptz not null default now();
alter table public.besa_van_jobs add column stage text not null default 'Reported' check(stage in('Reported','Booked in','At the garage','Waiting for approval','Waiting for parts','Ready to collect'));
alter table public.besa_announcements add column audience uuid[],add column audience_name text not null default '' check(length(audience_name)<=80);
-- Who had a van on a day it was taken off them.
create table public.besa_van_use(vehicle_id uuid not null references public.besa_vehicles(id),day date not null,driver_id uuid not null references public.besa_drivers(id),why text not null,at timestamptz not null default now(),primary key(vehicle_id,day,driver_id));
create table public.besa_coaching(id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.besa_drivers(id),topic text not null check(length(topic) between 2 and 80),body text not null check(length(body) between 5 and 2000),created_by uuid not null,created_at timestamptz not null default now(),seen_at timestamptz);
create index besa_coaching_idx on public.besa_coaching(driver_id,created_at desc);
do $t$ declare t text;begin foreach t in array array['besa_van_use','besa_coaching'] loop execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);end loop;end $t$;
-- Why this driver must not do this shift. A trainee ridealong is allowed before onboarding is finished.
create function private.besa_stop(p uuid,p_day date,p_code text) returns text language sql stable set search_path='' as $$
 select case when private.besa_works(p_code) then nullif(array_to_string(array(select x from unnest(string_to_array(private.besa_driver_block(p,p_day),', '))x where p_code<>'RT' or x not like 'Onboarding%'),', '),'') end $$;
-- Only an owner can let someone work anyway, and the reason is kept.
create function private.besa_allow_stop(d uuid,p_day date,p_why text,p_reason text) returns void language plpgsql set search_path='' as $$ begin
 perform private.besa_need(private.besa_role()='Owner','Only an owner can allow this. '||p_why||'.');perform private.besa_need(length(trim(coalesce(p_reason,'')))>=5,'Needs a reason: '||p_why);
 update public.besa_shifts set allowed=left(trim(p_reason),300) where driver_id=d and day=p_day;perform private.besa_log_shift(d,p_day,'Allowed to work ('||p_why||'): '||trim(p_reason));perform private.besa_event(d,'Allowed to work with a problem on file',to_char(p_day,'DD Mon YYYY')||', '||p_why||': '||trim(p_reason));end $$;
drop function private.besa_set_shift(uuid,date,text);
create function private.besa_set_shift(d uuid,p_day date,p_code text,p_reason text default null) returns void language plpgsql set search_path='' as $$ declare o public.besa_shifts;stop text;begin
 perform private.besa_need(p_day between date '2024-01-01' and current_date+400,'Check the date');
 select * into o from public.besa_shifts where driver_id=d and day=p_day for update;
 if coalesce(p_code,'')='' then
  if o.driver_id is null then return;end if;delete from public.besa_shifts where driver_id=d and day=p_day;perform private.besa_log_shift(d,p_day,o.code||' removed');return;end if;
 if o.code=p_code then return;end if;
 if p_day>=(now() at time zone 'Europe/London')::date then stop:=private.besa_stop(d,p_day,p_code);end if;
 if stop is not null then perform private.besa_need(private.besa_role()='Owner','Only an owner can allow this. '||stop||'.');perform private.besa_need(length(trim(coalesce(p_reason,'')))>=5,'Needs a reason: '||stop);end if;
 insert into public.besa_shifts(driver_id,day,code,updated_by) values(d,p_day,p_code,auth.uid())
 on conflict(driver_id,day) do update set code=excluded.code,reply=null,replied_at=null,outcome=null,arrived_at=null,late=false,allowed=null,vehicle_id=case when private.besa_needs_van(excluded.code) then public.besa_shifts.vehicle_id end,updated_by=excluded.updated_by,updated_at=now();
 perform private.besa_log_shift(d,p_day,coalesce(o.code||' to ','')||p_code);if stop is not null then perform private.besa_allow_stop(d,p_day,stop,p_reason);end if;end $$;
-- Changes made after a day was published that the driver has not seen yet. Latest one for each day.
create function private.besa_unseen_changes(p uuid) returns table(driver_id uuid,day date,change text,at timestamptz) language sql stable set search_path='' as $$
 select distinct on(l.driver_id,l.day) l.driver_id,l.day,l.change,l.at from public.besa_shift_log l join public.besa_rota_days o on o.day=l.day and o.published_at is not null and l.at>o.published_at join public.besa_driver_profiles p1 on p1.driver_id=l.driver_id
 where (p is null or l.driver_id=p) and l.day>=(now() at time zone 'Europe/London')::date and l.at>p1.changes_seen_at and p1.stage<>'Offboarded' and l.change ~ '^(C1|C2|EW|RA|RT|OFFICE|SWEEPER|BRISTOL|GARAGE|SB|H|R)( to | removed|$)' order by l.driver_id,l.day,l.id desc $$;
revoke all on function private.besa_stop(uuid,date,text),private.besa_allow_stop(uuid,date,text,text),private.besa_set_shift(uuid,date,text,text),private.besa_unseen_changes(uuid) from public,anon,authenticated;
-- The office function, changed piece by piece from the text it has now.
do $m$ declare r record;s text:=pg_get_functiondef('private.besa_dsp(text,jsonb)'::regprocedure);begin
 for r in select * from (values
  ($q$ if p_action in('shift.set','shift.many','targets','rota.publish','van.set','van.many','vans.fill','outcome.set','unavailable.add','unavailable.cancel','van.insured','job.open','job.close','damage.add') then perform private.besa_allow('Operations');
 elsif p_action in('pay','payitem.add','payitem.remove','money','money.save','costs','cost.save','damage.decide','price.save') then perform private.besa_allow('Payroll');
$q$,$q$ if p_action in('shift.set','shift.many','targets','rota.publish','day.save','shift.allow','coach.add','job.save','van.set','van.many','vans.fill','outcome.set','unavailable.add','unavailable.cancel','van.insured','job.open','job.close','damage.add') then perform private.besa_allow('Operations');
 elsif p_action in('pay','payitem.add','payitem.remove','money','money.save','costs','cost.save','damage.decide','price.save','price.remove','vancosts','vanpay.save','vanpay.link') then perform private.besa_allow('Payroll');
$q$),
  ($q$   'shifts',(select coalesce(jsonb_agg(jsonb_build_object('d',q.driver_id,'day',q.day,'code',q.code,'v',q.vehicle_id,'reply',q.reply,'outcome',q.outcome,'note',q.note)),'[]') from public.besa_shifts q where q.day between f and t),
   'days',(select coalesce(jsonb_agg(jsonb_build_object('day',q.day,'c1',q.target_c1,'c2',q.target_c2,'published',q.published_at is not null) order by q.day),'[]') from public.besa_rota_days q where q.day between f and t),
$q$,$q$   'shifts',(select coalesce(jsonb_agg(jsonb_build_object('d',q.driver_id,'day',q.day,'code',q.code,'v',q.vehicle_id,'reply',q.reply,'outcome',q.outcome,'note',q.note,'late',q.late)),'[]') from public.besa_shifts q where q.day between f and t),'around',(select coalesce(jsonb_agg(jsonb_build_object('d',q.driver_id,'day',q.day)),'[]') from public.besa_shifts q where (q.day between f-7 and f-1 or q.day between t+1 and t+7) and private.besa_works(q.code) and coalesce(q.outcome,'Worked')='Worked'),
   'days',(select coalesce(jsonb_agg(jsonb_build_object('day',q.day,'c1',q.target_c1,'c2',q.target_c2,'published',q.published_at is not null,'note',q.note) order by q.day),'[]') from public.besa_rota_days q where q.day between f and t),
   'unseen',(select coalesce(jsonb_agg(jsonb_build_object('d',z.driver_id,'name',private.besa_name(z.driver_id),'phone',(select phone from public.besa_drivers where id=z.driver_id),'day',z.day) order by z.day),'[]') from private.besa_unseen_changes(null) z where z.day between f and t),
$q$),
  ($q$  perform private.besa_need(exists(select 1 from public.besa_drivers where id=d),'Driver not found');perform private.besa_set_shift(d,dd,a->>'code');return '{"ok":true}';
$q$,$q$  perform private.besa_need(exists(select 1 from public.besa_drivers where id=d),'Driver not found');if a ? 'note' then update public.besa_shifts set note=left(trim(coalesce(a->>'note','')),200),updated_by=me,updated_at=now() where driver_id=d and day=dd;perform private.besa_need(found,'Give the driver a shift first');return '{"ok":true}';end if;
  perform private.besa_set_shift(d,dd,a->>'code',a->>'reason');return '{"ok":true}';
$q$),
  ($q$  for r in select * from jsonb_to_recordset(a->'items') as q(d uuid,day date,code text) loop perform private.besa_set_shift(r.d,r.day,r.code);n:=n+1;end loop;return jsonb_build_object('saved',n);
$q$,$q$  for r in select * from jsonb_to_recordset(a->'items') as q(d uuid,day date,code text) loop
   -- People who must not work are left out here and named, so nobody is rostered by accident.
   if r.day>=today and private.besa_stop(r.d,r.day,r.code) is not null and not exists(select 1 from public.besa_shifts z where z.driver_id=r.d and z.day=r.day and z.code=r.code) then out:=out||to_jsonb(private.besa_name(r.d));continue;end if;
   perform private.besa_set_shift(r.d,r.day,r.code);n:=n+1;end loop;return jsonb_build_object('saved',n,'left_out',(select coalesce(jsonb_agg(distinct value),'[]') from jsonb_array_elements(out)));
$q$),
  ($q$   insert into public.besa_rota_days(day,target_c1,target_c2) values(r.day,coalesce(r.c1,0),coalesce(r.c2,0)) on conflict(day) do update set target_c1=excluded.target_c1,target_c2=excluded.target_c2;end loop;return '{"ok":true}';
$q$,$q$   insert into public.besa_rota_days(day,target_c1,target_c2) values(r.day,coalesce(r.c1,0),coalesce(r.c2,0)) on conflict(day) do update set target_c1=excluded.target_c1,target_c2=excluded.target_c2;end loop;return '{"ok":true}';
 when 'day.save' then
  for r in select value::date d1 from jsonb_array_elements_text(a->'days') loop
   insert into public.besa_rota_days(day,c1_time,c2_time,note) values(r.d1,nullif(a->>'c1_time','')::time,nullif(a->>'c2_time','')::time,left(trim(coalesce(a->>'note','')),300)) on conflict(day) do update set c1_time=excluded.c1_time,c2_time=excluded.c2_time,note=excluded.note;end loop;return '{"ok":true}';
$q$),
  ($q$  perform private.besa_event(null,'Rota published','Week starting '||to_char(w,'DD Mon YYYY'));return '{"ok":true}';
$q$,$q$  perform private.besa_event(null,'Rota published','Week starting '||to_char(w,'DD Mon YYYY')||case when coalesce(a->>'reason','')<>'' then '. Warnings accepted: '||left(a->>'reason',300) else '' end);return '{"ok":true}';
$q$),
  ($q$ when 'van.set' then
$q$,$q$ when 'van.set' then
  -- With swap, the two drivers change vans in one step. A past day can be put right, with a reason.
$q$),
  ($q$  select * into s from public.besa_shifts where driver_id=d and day=dd for update;perform private.besa_need(found and private.besa_needs_van(s.code),'This driver is not on a van shift that day');
$q$,$q$  select * into s from public.besa_shifts where driver_id=d and day=dd for update;perform private.besa_need(found and private.besa_needs_van(s.code),'This driver is not on a van shift that day');
  perform private.besa_need(dd>=today-21,'That day is too long ago to change');perform private.besa_need(dd>=today or length(trim(coalesce(a->>'reason','')))>=3,'Needs a reason: that day has passed');
$q$),
  ($q$   txt:=private.besa_van_block(v,dd);perform private.besa_need(txt is null,'That van cannot go out. '||coalesce(txt,''));
   select private.besa_name(driver_id) into txt from public.besa_shifts where day=dd and vehicle_id=v and driver_id<>d;perform private.besa_need(txt is null,'That van is already with '||coalesce(txt,''));end if;
  update public.besa_shifts set vehicle_id=v,updated_by=me,updated_at=now() where driver_id=d and day=dd;select registration into txt from public.besa_vehicles where id=v;perform private.besa_log_shift(d,dd,'Van '||coalesce(txt,'removed'));return '{"ok":true}';
$q$,$q$   if dd>=today then txt:=private.besa_van_block(v,dd);perform private.besa_need(txt is null,'That van cannot go out. '||coalesce(txt,''));
    txt:=private.besa_stop(d,dd,s.code);if txt is not null and s.allowed is null then perform private.besa_allow_stop(d,dd,txt,a->>'reason');end if;end if;
   select driver_id into newid from public.besa_shifts where day=dd and vehicle_id=v and driver_id<>d for update;
   if newid is not null then
    perform private.besa_need(coalesce((a->>'swap')::boolean,false),'That van is already with '||private.besa_name(newid));
    update public.besa_shifts set vehicle_id=null where driver_id=newid and day=dd;end if;end if;
  update public.besa_shifts set vehicle_id=v,updated_by=me,updated_at=now() where driver_id=d and day=dd;select registration into txt from public.besa_vehicles where id=v;perform private.besa_log_shift(d,dd,'Van '||coalesce(txt,'removed')||case when dd<today then ' (corrected: '||trim(a->>'reason')||')' else '' end);
  if newid is not null then
   if s.vehicle_id is not null and (dd<today or private.besa_van_block(s.vehicle_id,dd) is null) then update public.besa_shifts set vehicle_id=s.vehicle_id,updated_by=me,updated_at=now() where driver_id=newid and day=dd;select registration into txt from public.besa_vehicles where id=s.vehicle_id;perform private.besa_log_shift(newid,dd,'Van '||txt||' (swapped)');else perform private.besa_log_shift(newid,dd,'Van removed (given to another driver)');end if;end if;
  return '{"ok":true}';
$q$),
  ($q$  for r in select q.driver_id,(select z.vehicle_id from public.besa_shifts z where z.driver_id=q.driver_id and z.day<dd and z.day>=dd-30 and z.vehicle_id is not null and private.besa_van_block(z.vehicle_id,dd) is null order by z.day desc limit 1) usual from public.besa_shifts q where q.day=dd and q.vehicle_id is null and private.besa_needs_van(q.code) order by 2 nulls last,q.code,q.driver_id loop
$q$,$q$  -- Vans that can no longer go out are taken back first, and drivers who must not work are left out.
  for r in select q.driver_id,x.registration from public.besa_shifts q join public.besa_vehicles x on x.id=q.vehicle_id where q.day=dd and private.besa_van_block(q.vehicle_id,dd) is not null loop update public.besa_shifts set vehicle_id=null,updated_by=me,updated_at=now() where driver_id=r.driver_id and day=dd;perform private.besa_log_shift(r.driver_id,dd,'Van '||r.registration||' taken back, it cannot go out');end loop;
  for r in select q.driver_id,(select z.vehicle_id from public.besa_shifts z where z.driver_id=q.driver_id and z.day<dd and z.day>=dd-30 and z.vehicle_id is not null and private.besa_van_block(z.vehicle_id,dd) is null order by z.day desc limit 1) usual from public.besa_shifts q where q.day=dd and q.vehicle_id is null and private.besa_needs_van(q.code) and coalesce(q.outcome,'Worked')='Worked' and (q.allowed is not null or private.besa_stop(q.driver_id,dd,q.code) is null) and coalesce(q.reply,'')<>'Declined' and (q.reply='Accepted' or not exists(select 1 from public.besa_unavailable u where u.driver_id=q.driver_id and u.cancelled_at is null and dd between u.from_day and u.to_day)) order by 2 nulls last,q.code,q.driver_id loop
$q$),
  ($q$  return jsonb_build_object('filled',n,'short',(select count(*) from public.besa_shifts where day=dd and vehicle_id is null and private.besa_needs_van(code)));
$q$,$q$  return jsonb_build_object('filled',n,'short',(select count(*) from public.besa_shifts where day=dd and vehicle_id is null and private.besa_needs_van(code) and coalesce(outcome,'Worked')='Worked'));
$q$),
  ($q$  perform private.besa_need(dd<=today,'That day has not happened yet');update public.besa_shifts set outcome=nullif(a->>'outcome',''),updated_by=me,updated_at=now() where driver_id=d and day=dd and private.besa_works(code);perform private.besa_need(found,'No shift that day');
  perform private.besa_log_shift(d,dd,coalesce(nullif(a->>'outcome',''),'Outcome cleared'));return '{"ok":true}';
$q$,$q$  -- Here and Late mean the driver has arrived. A no-show or a cancellation gives the van back.
  txt:=coalesce(a->>'outcome','');perform private.besa_need(txt in('','Here','Late','Worked','No show','Cancelled'),'Choose what happened');perform private.besa_need(dd<=today or txt in('','Cancelled'),'That day has not happened yet');
  update public.besa_shifts set outcome=case when txt in('No show','Cancelled','Worked') then txt end,arrived_at=case when txt in('Here','Late') then now() end,late=txt='Late',had_vehicle_id=case when txt in('No show','Cancelled') then coalesce(vehicle_id,had_vehicle_id) end,vehicle_id=case when txt in('No show','Cancelled') then null when vehicle_id is null and had_vehicle_id is not null and private.besa_van_block(had_vehicle_id,dd) is null and not exists(select 1 from public.besa_shifts z where z.day=dd and z.vehicle_id=public.besa_shifts.had_vehicle_id) then had_vehicle_id else vehicle_id end,updated_by=me,updated_at=now() where driver_id=d and day=dd and (private.besa_works(code) or code='SB');perform private.besa_need(found,'No shift that day');
  perform private.besa_log_shift(d,dd,case txt when '' then 'Attendance cleared' when 'Here' then 'Arrived' when 'Late' then 'Arrived late' else txt end);if txt in('No show','Cancelled','Late') then perform private.besa_event(d,txt,to_char(dd,'DD Mon YYYY'));end if;return '{"ok":true}';
$q$),
  ($q$  return jsonb_build_object('target',(select jsonb_build_object('c1',target_c1,'c2',target_c2,'published',published_at is not null) from public.besa_rota_days where day=dd),
   'shifts',(select coalesce(jsonb_agg(jsonb_build_object('d',q.driver_id,'name',private.besa_name(q.driver_id),'phone',b.phone,'test',coalesce(p.is_test,false),'code',q.code,'v',q.vehicle_id,'reg',x.registration,'van_block',case when q.vehicle_id is not null then private.besa_van_block(q.vehicle_id,dd) end,'block',private.besa_driver_block(q.driver_id,dd),'reply',q.reply,'outcome',q.outcome,'checked',exists(select 1 from public.besa_van_checks c where c.driver_id=q.driver_id and c.day=dd),
$q$,$q$  return jsonb_build_object('target',(select jsonb_build_object('c1',target_c1,'c2',target_c2,'published',published_at is not null,'note',note,'c1_own',to_char(c1_time,'HH24:MI'),'c2_own',to_char(c2_time,'HH24:MI')) from public.besa_rota_days where day=dd),'times',(select jsonb_build_object('c1',to_char(coalesce(q.c1_time,c.c1_time),'HH24:MI'),'c2',to_char(coalesce(q.c2_time,c.c2_time),'HH24:MI'),'place',c.report_place) from public.besa_company c left join public.besa_rota_days q on q.day=dd),
   'shifts',(select coalesce(jsonb_agg(jsonb_build_object('d',q.driver_id,'name',private.besa_name(q.driver_id),'phone',b.phone,'test',coalesce(p.is_test,false),'code',q.code,'v',q.vehicle_id,'reg',x.registration,'van_block',case when q.vehicle_id is not null then private.besa_van_block(q.vehicle_id,dd) end,'block',private.besa_driver_block(q.driver_id,dd),'stop',private.besa_stop(q.driver_id,dd,q.code),'allowed',q.allowed,'reply',q.reply,'outcome',q.outcome,'arrived',to_char(q.arrived_at at time zone 'Europe/London','HH24:MI'),'late',q.late,'note',q.note,'checked',exists(select 1 from public.besa_van_checks c where c.driver_id=q.driver_id and c.day=dd),
$q$),
  ($q$code',q.code) order by q.day desc),'[]') from public.besa_shifts q where q.vehicle_id=v and$q$,$q$why',q.why) order by q.day desc),'[]') from (select day,driver_id,'' why from public.besa_shifts where vehicle_id=v union select day,driver_id,why from public.besa_van_use where vehicle_id=v)q where$q$),
  ($q$  insert into public.besa_van_jobs(vehicle_id,reason,garage,opened_on,due_on,opened_by) values(v,trim(a->>'reason'),trim(coalesce(a->>'garage','')),today,nullif(a->>'due_on','')::date,me);update public.besa_vehicles set status='In maintenance' where id=v and status='Active' returning registration into txt;
$q$,$q$  insert into public.besa_van_jobs(vehicle_id,reason,garage,opened_on,due_on,opened_by) values(v,trim(a->>'reason'),trim(coalesce(a->>'garage','')),today,nullif(a->>'due_on','')::date,me);update public.besa_vehicles set status='In maintenance' where id=v and status='Active' returning registration into txt;
  -- Whoever had it today stays on record, so damage found tomorrow goes to the right person.
  insert into public.besa_van_use(vehicle_id,day,driver_id,why) select v,today,driver_id,'Came off the road that day' from public.besa_shifts where vehicle_id=v and day=today and coalesce(outcome,'Worked')='Worked' on conflict do nothing;
  select driver_id into newid from public.besa_shifts where vehicle_id=v and day=today;
$q$),
  ($q$  update public.besa_shifts set vehicle_id=null,updated_by=me,updated_at=now() where vehicle_id=v and day>=today;return jsonb_build_object('released',n);
$q$,$q$  update public.besa_shifts set vehicle_id=null,updated_by=me,updated_at=now() where vehicle_id=v and day>=today;return jsonb_build_object('released',n,'driver_id',newid,'driver',private.besa_name(newid));
 when 'job.save' then
  update public.besa_van_jobs set stage=a->>'stage',reason=trim(a->>'reason'),garage=trim(coalesce(a->>'garage','')),due_on=nullif(a->>'due_on','')::date,note=trim(coalesce(a->>'note','')) where id=(a->>'id')::uuid and closed_on is null;perform private.besa_need(found,'This job is already closed');return '{"ok":true}';
$q$),
  ($q$ when 'price.save' then insert into public.besa_damage_prices(part,pence,always_new) values(trim(a->>'part'),(a->>'pence')::integer,coalesce((a->>'always_new')::boolean,false)) on conflict(part) do update set pence=excluded.pence,always_new=excluded.always_new;return '{"ok":true}';
$q$,$q$ when 'price.save' then perform private.besa_need((a->>'pence')::integer>0,'Enter more than £0');insert into public.besa_damage_prices(part,pence,always_new) values(trim(a->>'part'),(a->>'pence')::integer,coalesce((a->>'always_new')::boolean,false)) on conflict(part) do update set pence=excluded.pence,always_new=excluded.always_new;return '{"ok":true}';
 when 'price.remove' then delete from public.besa_damage_prices where part=a->>'part';return '{"ok":true}';
$q$),
  ($q$  select * into s from public.besa_shifts where vehicle_id=v and day<dd and day>=dd-14 and coalesce(outcome,'Worked')='Worked' order by day desc limit 1;
  insert into public.besa_damage(vehicle_id,found_on,driver_id,shift_day,part,area,description,photos,reported_by) values(v,dd,s.driver_id,s.day,trim(a->>'part'),trim(a->>'area'),trim(a->>'description'),coalesce(a->'photos','[]'),me) returning * into g;
$q$,$q$  select q.driver_id,q.day into r from (select driver_id,day from public.besa_shifts where vehicle_id=v and coalesce(outcome,'Worked')='Worked' union select driver_id,day from public.besa_van_use where vehicle_id=v)q where q.day<dd and q.day>=dd-14 order by q.day desc limit 1;
  insert into public.besa_damage(vehicle_id,found_on,driver_id,shift_day,part,area,description,photos,reported_by) values(v,dd,r.driver_id,r.day,trim(a->>'part'),trim(a->>'area'),trim(a->>'description'),coalesce(a->'photos','[]'),me) returning * into g;
$q$),
  ($q$   perform private.besa_need(g.driver_id is not null,'Choose the driver first');perform private.besa_need((a->>'price')::integer>0,'Give a price');perform private.besa_need(length(trim(coalesce(a->>'comment','')))>=10,'Write what the driver will read');select registration into txt from public.besa_vehicles where id=g.vehicle_id;
$q$,$q$   perform private.besa_need(g.driver_id is not null,'Choose the driver first');perform private.besa_need((a->>'price')::integer>0,'Give a price');perform private.besa_need(length(trim(coalesce(a->>'comment','')))>=10,'Write what the driver will read');
   n:=(select pence from public.besa_damage_prices where part=g.part);perform private.besa_need(n is null or (a->>'price')::integer<=n or length(trim(coalesce(a->>'over_reason','')))>=3,'That is more than the price list. Say why');
   n:=private.besa_rate('damage-cap',today);perform private.besa_need(n is null or nullif(a->>'weekly','') is null or (a->>'weekly')::integer<=n,'The most that can be taken each week is £'||(n/100));
   select registration into txt from public.besa_vehicles where id=g.vehicle_id;
$q$),
  ($q$   perform private.besa_event(g.driver_id,'Van damage charged','DR'||g.number||', DE'||ded);
$q$,$q$   perform private.besa_event(g.driver_id,'Van damage charged','DR'||g.number||', DE'||ded||case when coalesce(a->>'over_reason','')<>'' then '. Over the price list: '||(a->>'over_reason') else '' end);
$q$),
  ($q$m.note,'$q$,$q$m.note,'detail',m.detail,'daily',(select coalesce(jsonb_object_agg(z.day,jsonb_build_object('routes',z.routes,'trainees',z.trainees)),'{}') from (select q.day,count(*) filter(where q.code in('C1','C2','EW','RA')) routes,count(*) filter(where q.code='RT') trainees from public.besa_shifts q where q.day between x and x+6 and q.code in('C1','C2','EW','RA','RT') and coalesce(q.outcome,'Worked')='Worked' group by q.day)z),'$q$),
  ($q$   from (select (today-extract(dow from today)::integer-7*q)::date x from generate_series(0,11)q)weeks left join public.besa_week_income m on m.week_start=x);
 when 'money.save' then insert into public.besa_week_income(week_start,amazon,routes,ridealongs,note,saved_by) values(w,(a->>'amazon')::integer,coalesce(nullif(a->>'routes','')::integer,0),coalesce(nullif(a->>'ridealongs','')::integer,0),trim(coalesce(a->>'note','')),me) on conflict(week_start) do update set amazon=excluded.amazon,routes=excluded.routes,ridealongs=excluded.ridealongs,note=excluded.note,saved_by=me,saved_at=now();return '{"ok":true}';
$q$,$q$   from (select (today-extract(dow from today)::integer-7*q)::date x from generate_series(0,11)q union select week_start from public.besa_week_income)weeks left join public.besa_week_income m on m.week_start=x);
 when 'money.save' then insert into public.besa_week_income(week_start,amazon,routes,ridealongs,note,detail,saved_by) values(w,(a->>'amazon')::integer,nullif(a->>'routes','')::integer,nullif(a->>'ridealongs','')::integer,trim(coalesce(a->>'note','')),case when jsonb_typeof(a->'detail')='object' then a->'detail' end,me) on conflict(week_start) do update set detail=excluded.detail,amazon=excluded.amazon,routes=excluded.routes,ridealongs=excluded.ridealongs,note=excluded.note,saved_by=me,saved_at=now();return '{"ok":true}';
$q$),
  ($q$ when 'costs' then return (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'reg',x.registration,'status',x.status,'ownership',x.ownership,'provider',c.provider,'lease',c.lease_month,'amazon',c.amazon_month) order by x.registration),'[]') from public.besa_vehicles x left join public.besa_van_costs c on c.vehicle_id=x.id where x.status not in('Archived','Personal'));
$q$,$q$ when 'costs' then return (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'reg',x.registration,'status',x.status,'ownership',x.ownership,'provider',c.provider,'lease',c.lease_month,'amazon',c.amazon_month) order by x.registration),'[]') from public.besa_vehicles x left join public.besa_van_costs c on c.vehicle_id=x.id where x.status not in('Archived','Personal'));
 when 'vancosts' then
  dd:=coalesce(dd,(select max(month) from public.besa_van_payments),date_trunc('month',today)::date);dd:=date_trunc('month',dd)::date;
  return jsonb_build_object('month',dd,'months',(select coalesce(jsonb_agg(q.month order by q.month desc),'[]') from (select distinct month from public.besa_van_payments)q),
   'vans',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'reg',x.registration,'vin',x.vin,'status',x.status,'ownership',x.ownership,'provider',c.provider,'lease',c.lease_month,'amazon',c.amazon_month,'paid',(select sum(q.pence) from public.besa_van_payments q where q.vehicle_id=x.id and q.month=dd)) order by x.registration),'[]') from public.besa_vehicles x left join public.besa_van_costs c on c.vehicle_id=x.id where x.status not in('Archived','Personal')),
   'unknown',(select coalesce(jsonb_agg(jsonb_build_object('vin',q.vin,'reg',q.reg,'pence',q.pence,'note',q.note) order by q.reg,q.vin),'[]') from (select vin,reg,sum(pence) pence,max(note) note from public.besa_van_payments where month=dd and vehicle_id is null group by vin,reg)q));
 when 'vanpay.save' then
  perform private.besa_need(jsonb_array_length(a->'rows') between 1 and 1000,'There is nothing to save');
  for r in select * from jsonb_to_recordset(a->'rows') as q(month date,vin text,reg text,pence integer,rate integer,note text,invoice text) loop
   perform private.besa_need(extract(day from r.month)=1,'Check the month');
   select id into v from public.besa_vehicles where (r.vin<>'' and upper(vin)=r.vin) or (r.reg<>'' and upper(replace(registration,' ',''))=r.reg) order by (r.vin<>'' and upper(vin)=r.vin) desc limit 1;
   if v is not null and r.vin<>'' then update public.besa_vehicles set vin=r.vin where id=v and coalesce(trim(vin),'')='';end if;
   insert into public.besa_van_payments(month,vin,reg,vehicle_id,pence,rate,note,invoice,added_by) values(r.month,coalesce(r.vin,''),coalesce(r.reg,''),v,r.pence,r.rate,left(coalesce(r.note,''),200),left(coalesce(r.invoice,''),60),me) on conflict do nothing;if found then n:=n+1;end if;
   if v is not null and r.rate between 0 and 1000000 then insert into public.besa_van_costs(vehicle_id,lease_month,amazon_month) values(v,null,r.rate) on conflict(vehicle_id) do update set amazon_month=excluded.amazon_month,updated_at=now();end if;end loop;
  perform private.besa_event(null,'Amazon van payments loaded',n||' payments');return jsonb_build_object('added',n,'already',jsonb_array_length(a->'rows')-n);
 when 'vanpay.link' then
  perform private.besa_need(length(coalesce(a->>'vin',''))>5,'This payment has no VIN');perform private.besa_need(exists(select 1 from public.besa_vehicles where id=v),'Choose a van');
  update public.besa_vehicles set vin=a->>'vin' where id=v;update public.besa_van_payments set vehicle_id=v where vin=a->>'vin';
  insert into public.besa_van_costs(vehicle_id,lease_month,amazon_month) select v,null,rate from public.besa_van_payments where vin=a->>'vin' and rate between 0 and 1000000 order by month desc limit 1 on conflict(vehicle_id) do update set amazon_month=excluded.amazon_month,updated_at=now();return '{"ok":true}';
 when 'checks.old' then
  -- Photos older than 30 days go, unless they are proof for a damage report.
  return (select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'paths',(select jsonb_agg(value->>'path') from jsonb_array_elements(q.photos)))),'[]') from (select c.id,c.photos from public.besa_van_checks c where c.day<today-30 and jsonb_array_length(c.photos)>0 and not exists(select 1 from public.besa_damage z where z.vehicle_id=c.vehicle_id and z.status<>'No charge' and c.day between coalesce(z.shift_day,z.found_on)-7 and z.found_on+7) order by c.day limit 40)q);
 when 'checks.cleared' then
  update public.besa_van_checks c set photos='[]' where c.id in(select value::uuid from jsonb_array_elements_text(a->'ids')) and c.day<today-30;return '{"ok":true}';
$q$),
  ($q$ when 'cost.save' then insert into public.besa_van_costs(vehicle_id,provider,lease_month,amazon_month) values(v,trim(coalesce(a->>'provider','')),(a->>'lease')::integer,(a->>'amazon')::integer) on conflict(vehicle_id) do update set provider=excluded.provider,lease_month=excluded.lease_month,amazon_month=excluded.amazon_month,updated_at=now();return '{"ok":true}';
$q$,$q$ when 'cost.save' then insert into public.besa_van_costs(vehicle_id,provider,lease_month,amazon_month) values(v,trim(coalesce(a->>'provider','')),(a->>'lease')::integer,(a->>'amazon')::integer) on conflict(vehicle_id) do update set provider=excluded.provider,lease_month=excluded.lease_month,amazon_month=excluded.amazon_month,updated_at=now();return '{"ok":true}';
 when 'shift.allow' then
  select * into s from public.besa_shifts where driver_id=d and day=dd;perform private.besa_need(found,'No shift that day');txt:=private.besa_stop(d,dd,s.code);perform private.besa_need(txt is not null,'Nothing is stopping this driver now');perform private.besa_allow_stop(d,dd,txt,a->>'reason');return '{"ok":true}';
 when 'attendance' then
  -- The last 13 weeks for one driver.
  return jsonb_build_object('weeks',(select coalesce(jsonb_agg(jsonb_build_object('week_start',w1,'days',n1) order by w1),'[]') from (select z.day-extract(dow from z.day)::integer w1,count(*) filter(where private.besa_works(z.code) and coalesce(z.outcome,'Worked')='Worked') n1 from public.besa_shifts z where z.driver_id=d and z.day between today-91 and today group by 1)q),
   'worked',(select count(*) from public.besa_shifts z where z.driver_id=d and z.day between today-91 and today and private.besa_works(z.code) and coalesce(z.outcome,'Worked')='Worked'),
   'late',(select count(*) from public.besa_shifts z where z.driver_id=d and z.day between today-91 and today and z.late),
   'missed',(select coalesce(jsonb_agg(jsonb_build_object('day',z.day,'outcome',z.outcome) order by z.day desc),'[]') from public.besa_shifts z where z.driver_id=d and z.day between today-91 and today and z.outcome in('No show','Cancelled')),
   'declined',(select count(*) from public.besa_shifts z where z.driver_id=d and z.day between today-91 and today+30 and z.reply='Declined'),
   'next',(select coalesce(jsonb_agg(jsonb_build_object('day',z.day,'code',z.code) order by z.day),'[]') from public.besa_shifts z where z.driver_id=d and z.day between today and today+14 and z.code not in('R','H')),
   'vans',(select coalesce(jsonb_agg(jsonb_build_object('day',z.day,'reg',x.registration,'v',x.id) order by z.day desc),'[]') from (select day,vehicle_id from public.besa_shifts where driver_id=d and vehicle_id is not null and day between today-91 and today union select day,vehicle_id from public.besa_van_use where driver_id=d and day>=today-91)z join public.besa_vehicles x on x.id=z.vehicle_id));
 when 'attendance.all' then
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.name),'[]') from (select private.besa_name(z.driver_id) name,count(*) filter(where private.besa_works(z.code) and coalesce(z.outcome,'Worked')='Worked') worked,count(*) filter(where z.late) late,count(*) filter(where z.outcome='No show') no_show,count(*) filter(where z.outcome='Cancelled') cancelled,count(*) filter(where z.reply='Declined') declined from public.besa_shifts z where z.day between f and least(t,today) group by z.driver_id)q);
 when 'rota.export' then
  perform private.besa_need(t between f and f+92,'Choose up to three months');
  return (select coalesce(jsonb_agg(jsonb_build_object('day',z.day,'driver',private.besa_name(z.driver_id),'code',z.code,'van',x.registration,'reply',z.reply,'outcome',z.outcome,'late',z.late,'arrived',to_char(z.arrived_at at time zone 'Europe/London','HH24:MI')) order by z.day,z.code),'[]') from public.besa_shifts z left join public.besa_vehicles x on x.id=z.vehicle_id where z.day between f and t);
 when 'repairs' then
  return (select coalesce(jsonb_agg(jsonb_build_object('reg',x.registration,'reason',z.reason,'stage',case when z.closed_on is null then z.stage else 'Finished' end,'garage',z.garage,'from',z.opened_on,'to',z.closed_on,'days',coalesce(z.closed_on,today)-z.opened_on,'cost',z.cost,'note',z.note) order by z.opened_on desc),'[]') from public.besa_van_jobs z join public.besa_vehicles x on x.id=z.vehicle_id);
 when 'leaving' then
  -- What still has to be sorted out before a driver leaves.
  return jsonb_build_object('shifts',(select coalesce(jsonb_agg(z.day order by z.day),'[]') from public.besa_shifts z where z.driver_id=d and z.day>today and z.code not in('R','H')),'today',exists(select 1 from public.besa_shifts z where z.driver_id=d and z.day=today and private.besa_works(z.code) and coalesce(z.outcome,'Worked')='Worked'),
   'items',(select coalesce(jsonb_agg(z.tag order by z.tag),'[]') from public.besa_devices z where z.driver_id=d),'unpaid',(select coalesce(sum(i.payable-coalesce((select sum(p.amount) from public.besa_payments p where p.invoice_id=i.id),0)),0) from public.besa_invoices i where i.driver_id=d and i.status not in('Void','Paid')),
   'owes',(select coalesce(sum(z.amount-private.besa_deduction_taken(z.id)),0) from public.besa_deductions z where z.driver_id=d and z.status in('Approved','Awaiting approval')));
 when 'clashes' then
  return (select coalesce(jsonb_agg(jsonb_build_object('d',z.driver_id,'name',private.besa_name(z.driver_id),'day',z.day,'code',z.code,'note',u.note) order by z.day),'[]') from public.besa_shifts z join public.besa_unavailable u on u.driver_id=z.driver_id and u.cancelled_at is null and z.day between u.from_day and u.to_day where z.day between today and today+60 and z.code not in('R','H') and coalesce(z.outcome,'Worked')='Worked');
 when 'activity' then
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.at desc),'[]') from (select * from (
    select z.at,z.event||case when z.detail<>'' then ': '||z.detail else '' end what,private.besa_name(z.driver_id) who,private.besa_actor(z.actor) by_who,case when z.driver_id is null then 'Office' else 'Driver' end kind from public.besa_driver_events z
    union all select z.at,z.change||', '||to_char(z.day,'Dy DD Mon'),private.besa_name(z.driver_id),private.besa_actor(z.by_user),'Rota' from public.besa_shift_log z where z.at>now()-interval '14 days'
    union all select z.created_at,'Off the road: '||z.reason,x.registration,private.besa_actor(z.opened_by),'Van' from public.besa_van_jobs z join public.besa_vehicles x on x.id=z.vehicle_id
   )z order by z.at desc limit 400)q);
 when 'plan' then
  -- Thirteen weeks of routes against the drivers you have.
  return jsonb_build_object('drivers',(select count(*) from public.besa_driver_profiles p join public.besa_drivers b on b.id=p.driver_id where (p.stage='Active' or p.existing and p.stage<>'Offboarded') and not p.is_test and not p.exclude_from_capacity),'starting',(select count(*) from public.besa_driver_profiles p where p.stage in('Invited','In progress','Awaiting approval','Signing') and not p.is_test and not p.existing),
   'weeks',(select jsonb_agg(jsonb_build_object('week_start',w1,'routes',(select coalesce(sum(target_c1+target_c2),0) from public.besa_rota_days where day between w1 and w1+6),'busiest',(select coalesce(max(target_c1+target_c2),0) from public.besa_rota_days where day between w1 and w1+6),'rostered',(select count(*) from public.besa_shifts z where z.day between w1 and w1+6 and z.code in('C1','C2','EW','RA') and coalesce(z.outcome,'Worked')='Worked')) order by w1) from (select (today-extract(dow from today)::integer+7*q)::date w1 from generate_series(0,12)q)k));
 when 'coach.list' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',z.id,'driver_id',z.driver_id,'driver',private.besa_name(z.driver_id),'topic',z.topic,'body',z.body,'at',z.created_at,'by',private.besa_actor(z.created_by),'seen_at',z.seen_at) order by z.created_at desc),'[]') from (select * from public.besa_coaching where d is null or driver_id=d order by created_at desc limit 200)z);
 when 'coach.add' then
  insert into public.besa_coaching(driver_id,topic,body,created_by) values(d,trim(a->>'topic'),trim(a->>'body'),me);perform private.besa_event(d,'Coaching note added',a->>'topic');return '{"ok":true}';
 when 'work.get' then return (select jsonb_build_object('phone',phone,'place',report_place,'c1',to_char(c1_time,'HH24:MI'),'c2',to_char(c2_time,'HH24:MI')) from public.besa_company);
 when 'transporters' then return (select coalesce(jsonb_object_agg(upper(transporter_id),driver_id),'{}') from public.besa_driver_profiles where coalesce(transporter_id,'')<>'');
 when 'work.save' then
  perform private.besa_allow('Operations');perform private.besa_need(coalesce(trim(a->>'phone'),'')='' or regexp_replace(a->>'phone','[ ()-]','','g') ~ '^(\+\d{9,15}|0\d{9,10})$','Check the office phone. Use a full number such as 01622 123456');update public.besa_company set phone=trim(coalesce(a->>'phone','')),report_place=trim(coalesce(a->>'place','')),c1_time=nullif(a->>'c1','')::time,c2_time=nullif(a->>'c2','')::time where id;perform private.besa_event(null,'Start times and contact updated');return '{"ok":true}';
$q$)
 )v(was,becomes) loop
  if (length(s)-length(replace(s,r.was,'')))/length(r.was)<>1 then raise exception 'besa_dsp is not the expected version: %',left(r.was,80);end if;s:=replace(s,r.was,r.becomes);
 end loop;execute s;end $m$;
-- Small changes to the other functions, applied to the exact text they have now.
do $m$ declare r record;s text;begin
 for r in select * from (values
  ('private.besa_office(text,jsonb)',$q$perform private.besa_event(d,'Driver offboarded',a->>'reason');return$q$,$q$insert into public.besa_shift_log(driver_id,day,change,by_user) select driver_id,day,code||' removed',me from public.besa_shifts where driver_id=d and day>today;delete from public.besa_shifts where driver_id=d and day>today;perform private.besa_event(d,'Driver offboarded',a->>'reason');return$q$),
  ('private.besa_office(text,jsonb)',$q$i.status='Published' and i.payable>0 and not exists$q$,$q$i.status='Published' and i.payable>0 and (a->'ids' is null or i.id in(select value::uuid from jsonb_array_elements_text(a->'ids'))) and not exists$q$),
  ('private.besa_operations(text,jsonb)',$q$where p.stage='Active' and not exists(select 1 from public.besa_announcement_reads w$q$,$q$where p.stage='Active' and (q1.audience is null or p.driver_id=any(q1.audience)) and not exists(select 1 from public.besa_announcement_reads w$q$),
  ('private.besa_operations(text,jsonb)',$q$insert into public.besa_announcements(title,body,must_confirm,created_by) values(trim(a->>'title'),trim(a->>'body'),coalesce((a->>'must_confirm')::boolean,false),me);$q$,$q$insert into public.besa_announcements(title,body,must_confirm,created_by,audience,audience_name) values(trim(a->>'title'),trim(a->>'body'),coalesce((a->>'must_confirm')::boolean,false),me,case when jsonb_typeof(a->'to')='array' then array(select value::uuid from jsonb_array_elements_text(a->'to')) end,left(coalesce(a->>'to_name',''),80));$q$),
  ('private.besa_operations(text,jsonb)',$q$to_jsonb(q1)-'created_by'||$q$,$q$to_jsonb(q1)-'created_by'-'audience'||$q$),
  ('private.besa_driver_operations(text,jsonb)',$q$w.driver_id=d where q.archived_at is null)$q$,$q$w.driver_id=d where q.archived_at is null and (q.audience is null or d=any(q.audience)))$q$),
  ('private.besa_driver_dsp(text,jsonb)',$q$'code',q.code,'reg',case when q.day<=today+1 then x.registration end,'v',case when q.day=today then q.vehicle_id end,'reply',q.reply,'note',q.note)$q$,$q$'code',q.code,'reg',case when q.day<=today+1 then x.registration end,'v',case when q.day=today then q.vehicle_id end,'reply',q.reply,'note',q.note,'stop',q.allowed is null and private.besa_stop(d,q.day,q.code) is not null,'allowed',q.allowed is not null,'day_note',o.note,'time',to_char(case when q.code in('C1','RA','RT','EW') then coalesce(o.c1_time,c.c1_time) when q.code='C2' then coalesce(o.c2_time,c.c2_time) end,'HH24:MI'))$q$),
  ('private.besa_driver_dsp(text,jsonb)',$q$left join public.besa_vehicles x on x.id=q.vehicle_id where q.driver_id=d and q.day between today-7 and today+42),$q$,$q$cross join public.besa_company c left join public.besa_vehicles x on x.id=q.vehicle_id where q.driver_id=d and q.day between today-7 and today+42),
   'phone',(select phone from public.besa_company),'place',(select report_place from public.besa_company),'changes',(select coalesce(jsonb_agg(jsonb_build_object('day',z.day,'code',(select code from public.besa_shifts where driver_id=d and day=z.day)) order by z.day),'[]') from private.besa_unseen_changes(d) z),
   'coaching',(select coalesce(jsonb_agg(jsonb_build_object('id',z.id,'topic',z.topic,'body',z.body,'at',z.created_at,'seen_at',z.seen_at) order by z.created_at desc),'[]') from public.besa_coaching z where z.driver_id=d),$q$),
  ('private.besa_driver_dsp(text,jsonb)',$q$ when 'shift.reply' then$q$,$q$ when 'changes.seen' then update public.besa_driver_profiles set changes_seen_at=now() where driver_id=d;return '{"ok":true}';
 when 'coach.seen' then update public.besa_coaching set seen_at=now() where id=(a->>'id')::uuid and driver_id=d and seen_at is null;return '{"ok":true}';
 when 'shift.reply' then$q$),
  ('private.besa_driver_dsp(text,jsonb)',$q$to_char(f,'DD Mon')||' to '||to_char(t,'DD Mon'));return '{"ok":true}';$q$,$q$to_char(f,'DD Mon')||' to '||to_char(t,'DD Mon'));return jsonb_build_object('ok',true,'booked',(select count(*) from public.besa_shifts q join public.besa_rota_days o on o.day=q.day and o.published_at is not null where q.driver_id=d and q.day between f and t and q.code not in('R','H')));$q$)
 )v(fn,was,becomes) loop
  s:=pg_get_functiondef(r.fn::regprocedure);if (length(s)-length(replace(s,r.was,'')))/length(r.was)<>1 then raise exception '% is not the expected version: %',r.fn,left(r.was,60);end if;execute replace(s,r.was,r.becomes);
 end loop;end $m$;
commit;
