-- Incidents, safety training, announcements and devices. Adds tables only.
-- Same rules as the driver platform: no direct table access, two entry points.
begin;
create sequence public.besa_incident_seq start 1001;
create table public.besa_incidents(
 id uuid primary key default gen_random_uuid(),number bigint not null unique default nextval('public.besa_incident_seq'),driver_id uuid not null references public.besa_drivers(id),
 type text not null check(type in('Collision','Van damage','Injury','Theft','Dog attack','Near miss','Customer complaint','Property damage','Other')),
 occurred_at timestamptz not null,registration text not null default '' check(length(registration)<=12),location text not null check(length(location) between 3 and 200),description text not null check(length(description) between 10 and 2000),
 injured boolean not null default false,third_party text not null default '' check(length(third_party)<=500),police_reference text not null default '' check(length(police_reference)<=60),
 photos uuid[] not null default '{}',by_driver boolean not null,status text not null default 'New' check(status in('New','Under review','Closed')),outcome text,deduction_id uuid references public.besa_deductions(id),
 created_by uuid not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index besa_incidents_driver_idx on public.besa_incidents(driver_id,occurred_at desc);
create table public.besa_courses(
 id uuid primary key default gen_random_uuid(),title text not null check(length(title) between 3 and 120),body text not null check(length(body) between 20 and 20000),
 questions jsonb not null check(jsonb_typeof(questions)='array' and jsonb_array_length(questions) between 1 and 40),pass_mark integer not null default 80 check(pass_mark between 1 and 100),valid_months integer check(valid_months between 1 and 60),
 published_at timestamptz,archived_at timestamptz,created_by uuid not null,created_at timestamptz not null default now()
);
create table public.besa_course_results(
 id bigint generated always as identity primary key,course_id uuid not null references public.besa_courses(id),driver_id uuid not null references public.besa_drivers(id),
 score integer not null check(score between 0 and 100),passed boolean not null,answers jsonb not null,completed_at timestamptz not null default now(),expires_on date
);
create index besa_course_results_idx on public.besa_course_results(driver_id,course_id,completed_at desc);
create table public.besa_announcements(
 id uuid primary key default gen_random_uuid(),title text not null check(length(title) between 3 and 120),body text not null check(length(body) between 3 and 4000),must_confirm boolean not null default false,
 created_by uuid not null,published_at timestamptz not null default now(),archived_at timestamptz
);
create table public.besa_announcement_reads(announcement_id uuid not null references public.besa_announcements(id),driver_id uuid not null references public.besa_drivers(id),confirmed_at timestamptz not null default now(),primary key(announcement_id,driver_id));
create table public.besa_devices(
 id uuid primary key default gen_random_uuid(),tag text not null check(length(tag) between 2 and 40),kind text not null check(kind in('Phone','Fuel card','Power bank','Key','Uniform','Other')),serial text not null default '' check(length(serial)<=60),
 status text not null default 'Available' check(status in('Available','With driver','Repair','Lost','Retired')),driver_id uuid references public.besa_drivers(id),created_at timestamptz not null default now(),check((status='With driver')=(driver_id is not null))
);
create unique index besa_devices_tag_idx on public.besa_devices(lower(tag));
create table public.besa_device_events(
 id bigint generated always as identity primary key,device_id uuid not null references public.besa_devices(id),driver_id uuid references public.besa_drivers(id),status text not null,note text not null default '',by_user uuid not null,at timestamptz not null default now()
);
create index besa_device_events_idx on public.besa_device_events(device_id,at desc);
do $$ declare t text;begin
 foreach t in array array['besa_incidents','besa_courses','besa_course_results','besa_announcements','besa_announcement_reads','besa_devices','besa_device_events'] loop
  execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;end $$;
revoke all on sequence public.besa_incident_seq from public,anon,authenticated;
create trigger besa_course_result_permanent before update or delete on public.besa_course_results for each row execute function private.besa_append_only();
create trigger besa_device_event_permanent before update or delete on public.besa_device_events for each row execute function private.besa_append_only();
create trigger besa_announcement_read_permanent before update or delete on public.besa_announcement_reads for each row execute function private.besa_append_only();

create function private.besa_add_incident(d uuid,a jsonb,me uuid,driver boolean) returns bigint language plpgsql set search_path='' as $$ declare n bigint;p uuid[];begin
 select coalesce(array_agg(value::uuid),'{}') into p from jsonb_array_elements_text(coalesce(a->'photos','[]'));
 perform private.besa_need(cardinality(p)<=10,'Add up to 10 photos');
 perform private.besa_need((select count(*) from public.besa_driver_files where id=any(p) and driver_id=d and kind='incident')=cardinality(p),'A photo did not finish uploading');
 perform private.besa_need((a->>'occurred_at')::timestamp at time zone 'Europe/London' between now()-interval '2 years' and now()+interval '5 minutes','Check the date and time');
 perform private.besa_need(length(trim(coalesce(a->>'description','')))>=10,'Say what happened in a few words');perform private.besa_need(length(trim(coalesce(a->>'location','')))>=3,'Say where it happened');
 insert into public.besa_incidents(driver_id,type,occurred_at,registration,location,description,injured,third_party,police_reference,photos,by_driver,created_by)
  values(d,a->>'type',(a->>'occurred_at')::timestamp at time zone 'Europe/London',upper(replace(coalesce(a->>'registration',''),' ','')),trim(a->>'location'),trim(a->>'description'),coalesce((a->>'injured')::boolean,false),trim(coalesce(a->>'third_party','')),trim(coalesce(a->>'police_reference','')),p,driver,me) returning number into n;
 perform private.besa_event(d,'Incident INC'||n||' reported',a->>'type');return n;end $$;

create function private.besa_operations(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();today date:=(now() at time zone 'Europe/London')::date;r record;inc public.besa_incidents;v public.besa_devices;q jsonb;newid uuid;n bigint;txt text;
begin
 if not private.besa_is_admin() then raise exception 'Administrator verification required' using errcode='42501';end if;
 if p_action in('incident.add','incident.save','course.add','course.publish','course.archive','announcement.add','announcement.archive','device.add','device.set') then perform private.besa_allow('Operations');end if;
 case p_action
 when 'incidents' then
  return (select coalesce(jsonb_agg(to_jsonb(i)-'created_by'||jsonb_build_object('driver',concat_ws(' ',b.first_name,b.last_name),'deduction',de.number) order by i.status='Closed',i.occurred_at desc),'[]') from public.besa_incidents i join public.besa_drivers b on b.id=i.driver_id left join public.besa_deductions de on de.id=i.deduction_id where a->>'driver_id' is null or i.driver_id=(a->>'driver_id')::uuid);
 when 'incident.add' then
  perform private.besa_need(exists(select 1 from public.besa_drivers where id=(a->>'driver_id')::uuid),'Choose a driver');return jsonb_build_object('number',private.besa_add_incident((a->>'driver_id')::uuid,a,me,false));
 when 'incident.save' then
  select * into inc from public.besa_incidents where id=(a->>'id')::uuid for update;perform private.besa_need(found,'Incident not found');
  perform private.besa_need(a->>'status'<>'Closed' or length(trim(coalesce(a->>'outcome','')))>=3,'Write the outcome before closing');
  if nullif(a->>'deduction_id','') is not null then perform private.besa_need(exists(select 1 from public.besa_deductions where id=(a->>'deduction_id')::uuid and driver_id=inc.driver_id),'That deduction belongs to another driver');end if;
  update public.besa_incidents set status=coalesce(a->>'status',status),outcome=coalesce(nullif(trim(a->>'outcome'),''),outcome),deduction_id=coalesce(nullif(a->>'deduction_id','')::uuid,deduction_id),updated_at=now() where id=inc.id;
  perform private.besa_event(inc.driver_id,'Incident INC'||inc.number||' updated',coalesce(a->>'status',inc.status));return '{"ok":true}';
 when 'courses' then
  return (select coalesce(jsonb_agg(to_jsonb(c)-'created_by'||jsonb_build_object('passed',(select coalesce(jsonb_agg(jsonb_build_object('driver_id',z.driver_id,'score',z.score,'at',z.completed_at,'expires_on',z.expires_on)),'[]') from(select distinct on(driver_id) * from public.besa_course_results where course_id=c.id and passed order by driver_id,completed_at desc)z)) order by c.archived_at nulls first,c.title),'[]') from public.besa_courses c);
 when 'course.add' then
  for q in select value from jsonb_array_elements(a->'questions') loop
   perform private.besa_need(length(trim(coalesce(q->>'q','')))>2 and jsonb_typeof(q->'options')='array' and jsonb_array_length(q->'options') between 2 and 8 and (q->>'answer')::integer between 0 and jsonb_array_length(q->'options')-1,'Each question needs at least two answers and one marked correct');end loop;
  insert into public.besa_courses(title,body,questions,pass_mark,valid_months,created_by) values(trim(a->>'title'),trim(a->>'body'),a->'questions',(a->>'pass_mark')::integer,nullif(a->>'valid_months','')::integer,me) returning id into newid;perform private.besa_event(null,'Training added',a->>'title');return jsonb_build_object('id',newid);
 when 'course.publish' then update public.besa_courses set published_at=coalesce(published_at,now()) where id=(a->>'id')::uuid and archived_at is null returning title into txt;perform private.besa_need(txt is not null,'Training not found');perform private.besa_event(null,'Training published',txt);return '{"ok":true}';
 when 'course.archive' then update public.besa_courses set archived_at=now() where id=(a->>'id')::uuid and archived_at is null returning title into txt;perform private.besa_event(null,'Training archived',coalesce(txt,''));return '{"ok":true}';
 when 'announcements' then
  return (select coalesce(jsonb_agg(to_jsonb(q1)-'created_by'||jsonb_build_object('confirmed',(select count(*) from public.besa_announcement_reads where announcement_id=q1.id),'waiting',(select coalesce(jsonb_agg(concat_ws(' ',b.first_name,b.last_name) order by b.first_name),'[]') from public.besa_driver_profiles p join public.besa_drivers b on b.id=p.driver_id where p.stage='Active' and not exists(select 1 from public.besa_announcement_reads w where w.announcement_id=q1.id and w.driver_id=p.driver_id))) order by q1.archived_at nulls first,q1.published_at desc),'[]') from public.besa_announcements q1);
 when 'announcement.add' then insert into public.besa_announcements(title,body,must_confirm,created_by) values(trim(a->>'title'),trim(a->>'body'),coalesce((a->>'must_confirm')::boolean,false),me);perform private.besa_event(null,'Announcement published',a->>'title');return '{"ok":true}';
 when 'announcement.archive' then update public.besa_announcements set archived_at=now() where id=(a->>'id')::uuid and archived_at is null;return '{"ok":true}';
 when 'devices' then
  return (select coalesce(jsonb_agg(to_jsonb(g)||jsonb_build_object('driver',nullif(concat_ws(' ',b.first_name,b.last_name),''),'history',(select coalesce(jsonb_agg(jsonb_build_object('at',e.at,'status',e.status,'note',e.note,'driver',nullif(concat_ws(' ',w.first_name,w.last_name),''),'by',private.besa_actor(e.by_user)) order by e.id desc),'[]') from public.besa_device_events e left join public.besa_drivers w on w.id=e.driver_id where e.device_id=g.id)) order by g.status='Retired',g.kind,g.tag),'[]') from public.besa_devices g left join public.besa_drivers b on b.id=g.driver_id);
 when 'device.add' then
  perform private.besa_need(not exists(select 1 from public.besa_devices where lower(tag)=lower(trim(a->>'tag'))),'That label is already used');
  insert into public.besa_devices(tag,kind,serial) values(trim(a->>'tag'),a->>'kind',trim(coalesce(a->>'serial',''))) returning id into newid;insert into public.besa_device_events(device_id,status,note,by_user) values(newid,'Available','Added',me);return jsonb_build_object('id',newid);
 when 'device.set' then
  select * into v from public.besa_devices where id=(a->>'id')::uuid for update;perform private.besa_need(found,'Item not found');newid:=nullif(a->>'driver_id','')::uuid;
  perform private.besa_need((a->>'status'='With driver')=(newid is not null),'Choose the driver it is going to');if newid is not null then perform private.besa_need(v.driver_id is null,'Take it back from the current driver first');perform private.besa_need(exists(select 1 from public.besa_drivers where id=newid),'Driver not found');end if;
  update public.besa_devices set status=a->>'status',driver_id=newid where id=v.id;insert into public.besa_device_events(device_id,driver_id,status,note,by_user) values(v.id,coalesce(newid,v.driver_id),a->>'status',left(coalesce(a->>'note',''),300),me);
  perform private.besa_event(coalesce(newid,v.driver_id),v.kind||' '||v.tag||': '||(a->>'status'));return '{"ok":true}';
 else raise exception 'Unknown request' using errcode='22023';end case;
end $$;

create function private.besa_driver_operations(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d uuid:=private.besa_my_driver();me uuid:=auth.uid();today date:=(now() at time zone 'Europe/London')::date;c public.besa_courses;good integer;total integer;pct integer;exp date;
begin
 if d is null then raise exception 'This sign-in is not linked to a driver' using errcode='42501';end if;
 perform private.besa_need((select stage from public.besa_driver_profiles where driver_id=d)<>'Offboarded','Your account is closed. You can still view your past documents.');
 case p_action
 when 'home' then
  return jsonb_build_object('van_check_url',(select van_check_url from public.besa_company),
   'announcements',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'title',q.title,'body',q.body,'must_confirm',q.must_confirm,'published_at',q.published_at,'confirmed_at',w.confirmed_at) order by w.confirmed_at is not null,q.published_at desc),'[]') from public.besa_announcements q left join public.besa_announcement_reads w on w.announcement_id=q.id and w.driver_id=d where q.archived_at is null),
   'courses',(select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'title',q.title,'passed_at',z.completed_at,'score',z.score,'expires_on',z.expires_on) order by z.id is not null,q.title),'[]') from public.besa_courses q left join lateral(select * from public.besa_course_results where course_id=q.id and driver_id=d and passed and (expires_on is null or expires_on>=today) order by completed_at desc limit 1)z on true where q.published_at is not null and q.archived_at is null),
   'devices',(select coalesce(jsonb_agg(jsonb_build_object('tag',tag,'kind',kind) order by kind,tag),'[]') from public.besa_devices where driver_id=d),
   'incidents',(select coalesce(jsonb_agg(jsonb_build_object('number',number,'type',type,'occurred_at',occurred_at,'status',status) order by occurred_at desc),'[]') from public.besa_incidents where driver_id=d and by_driver));
 when 'incident.add' then
  perform private.besa_need((select count(*) from public.besa_incidents where driver_id=d and by_driver and created_at>now()-interval '1 day')<10,'You have sent many reports today. Ring the office');return jsonb_build_object('number',private.besa_add_incident(d,a,me,true));
 when 'photo' then return (select jsonb_build_object('id',id) from public.besa_driver_files where driver_id=d and by_driver and path=a->>'path');
 when 'announcement.confirm' then
  perform private.besa_need(exists(select 1 from public.besa_announcements where id=(a->>'id')::uuid and archived_at is null),'This message has been removed');insert into public.besa_announcement_reads(announcement_id,driver_id) values((a->>'id')::uuid,d) on conflict do nothing;return '{"ok":true}';
 when 'course' then
  -- The correct answers never leave the database.
  select * into c from public.besa_courses where id=(a->>'id')::uuid and published_at is not null and archived_at is null;perform private.besa_need(found,'Training not found');
  return jsonb_build_object('id',c.id,'title',c.title,'body',c.body,'pass_mark',c.pass_mark,'questions',(select jsonb_agg(jsonb_build_object('q',value->>'q','options',value->'options') order by ordinality) from jsonb_array_elements(c.questions) with ordinality));
 when 'course.submit' then
  select * into c from public.besa_courses where id=(a->>'id')::uuid and published_at is not null and archived_at is null;perform private.besa_need(found,'Training not found');
  perform private.besa_need((select count(*) from public.besa_course_results where driver_id=d and course_id=c.id and completed_at>now()-interval '1 day')<5,'You have used today''s 5 tries. Read it again and come back tomorrow');
  total:=jsonb_array_length(c.questions);perform private.besa_need(jsonb_typeof(a->'answers')='array' and jsonb_array_length(a->'answers')=total and not a->'answers' @> 'null','Answer every question');
  select count(*) into good from jsonb_array_elements(c.questions) with ordinality q(value,n) where (q.value->>'answer')=(a->'answers'->>(q.n::integer-1));pct:=floor(100.0*good/total);
  exp:=case when c.valid_months is not null then (today+make_interval(months=>c.valid_months))::date end;
  insert into public.besa_course_results(course_id,driver_id,score,passed,answers,expires_on) values(c.id,d,pct,pct>=c.pass_mark,a->'answers',exp);perform private.besa_event(d,'Training '||case when pct>=c.pass_mark then 'passed' else 'not passed' end,c.title||' '||pct||'%');
  return jsonb_build_object('score',pct,'passed',pct>=c.pass_mark,'pass_mark',c.pass_mark);
 else raise exception 'Unknown request' using errcode='22023';end case;
end $$;
revoke all on function private.besa_add_incident(uuid,jsonb,uuid,boolean) from public,anon,authenticated;
revoke all on function private.besa_operations(text,jsonb),private.besa_driver_operations(text,jsonb) from public,anon;grant execute on function private.besa_operations(text,jsonb),private.besa_driver_operations(text,jsonb) to authenticated;
create function public.besa_operations(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_operations(p_action,p_args) $$;
create function public.besa_driver_operations(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_driver_operations(p_action,p_args) $$;
revoke all on function public.besa_operations(text,jsonb),public.besa_driver_operations(text,jsonb) from public,anon;grant execute on function public.besa_operations(text,jsonb),public.besa_driver_operations(text,jsonb) to authenticated;
commit;
