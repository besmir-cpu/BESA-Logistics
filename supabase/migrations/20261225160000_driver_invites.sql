-- One private link per driver, and the full registration form. Adds one table.
-- The older candidate form stops issuing links; nothing it stored is changed.
begin;
create table public.besa_driver_invites(
 id uuid primary key default gen_random_uuid(),driver_id uuid not null references public.besa_drivers(id),token_hash text not null unique,
 created_by uuid not null,created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '7 days',used_at timestamptz,revoked_at timestamptz
);
create index besa_driver_invites_idx on public.besa_driver_invites(driver_id,created_at desc);
alter table public.besa_driver_invites enable row level security;revoke all on public.besa_driver_invites from public,anon,authenticated,service_role;
revoke insert on public.besa_candidate_invites from service_role;

create function private.besa_driver_invite(p_driver uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.besa_drivers;token text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');ends timestamptz;
begin
 if not private.besa_is_admin() then raise exception 'Administrator verification required' using errcode='42501';end if;perform private.besa_allow('Onboarding');
 select * into b from public.besa_drivers where id=p_driver;perform private.besa_need(found,'Driver not found');perform private.besa_need(coalesce(b.email,'')<>'','Add an email address for this driver first');
 perform private.besa_need(exists(select 1 from public.besa_driver_profiles where driver_id=p_driver and stage<>'Offboarded'),'Start onboarding for this driver first');
 update public.besa_driver_invites set revoked_at=now() where driver_id=p_driver and revoked_at is null;
 insert into public.besa_driver_invites(driver_id,token_hash,created_by) values(p_driver,encode(sha256(convert_to(token,'UTF8')),'hex'),auth.uid()) returning expires_at into ends;
 perform private.besa_event(p_driver,'Invite link created');return jsonb_build_object('token',token,'first_name',b.first_name,'phone',b.phone,'expires_at',ends);
end $$;
create function public.besa_driver_invite(p_driver uuid) returns jsonb language sql security invoker set search_path='' as $$ select private.besa_driver_invite(p_driver) $$;
revoke all on function private.besa_driver_invite(uuid),public.besa_driver_invite(uuid) from public,anon;grant execute on function private.besa_driver_invite(uuid),public.besa_driver_invite(uuid) to authenticated;
-- Works once. A ten minute retry covers a lost signal while it is being opened.
create function public.besa_redeem_invite(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$ declare r record;begin
 update public.besa_driver_invites i set used_at=coalesce(i.used_at,now()) from public.besa_drivers b,public.besa_driver_profiles p
  where i.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex') and i.revoked_at is null and i.expires_at>now() and (i.used_at is null or i.used_at>now()-interval '10 minutes')
   and b.id=i.driver_id and p.driver_id=i.driver_id and p.stage<>'Offboarded' and b.status<>'Archived' returning i.driver_id,lower(b.email) email into r;
 if not found then return null;end if;
 insert into public.besa_driver_events(driver_id,event) values(r.driver_id,'Invite link opened');return jsonb_build_object('driver_id',r.driver_id,'email',r.email);end $$;
revoke all on function public.besa_redeem_invite(text) from public,anon,authenticated;grant execute on function public.besa_redeem_invite(text) to service_role;

create function private.besa_driver_form(p_action text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d uuid:=private.besa_my_driver();prof public.besa_driver_profiles;b public.besa_drivers;r record;today date:=(now() at time zone 'Europe/London')::date;k text;moved date;early boolean;until date;
begin
 if d is null then raise exception 'This sign-in is not linked to a driver' using errcode='42501';end if;
 select * into prof from public.besa_driver_profiles where driver_id=d;select * into b from public.besa_drivers where id=d;perform private.besa_need(prof.stage<>'Offboarded','Your account is closed.');early:=prof.stage in('Invited','In progress');
 case p_action
 when 'personal' then
  foreach k in array array['first_name','last_name','nationality','phone','line1','city','postcode'] loop perform private.besa_need(length(trim(coalesce(a->>k,''))) between 1 and 160,'Fill in every required box');end loop;
  perform private.besa_need((a->>'date_of_birth')::date between date '1920-01-01' and (today-interval '18 years')::date,'Check your date of birth. You must be 18 or over');
  moved:=coalesce(nullif(a->>'moved_in','')::date,today);perform private.besa_need(moved between (a->>'date_of_birth')::date and today,'Check the date you moved in');
  if (trim(a->>'first_name'),trim(a->>'last_name')) is distinct from (b.first_name,b.last_name) then
   perform private.besa_need(early and not exists(select 1 from public.besa_agreement_signatures where driver_id=d),'Your name is locked. Ask the office to change it');perform private.besa_event(d,'Name changed by driver','Was '||concat_ws(' ',b.first_name,b.last_name));end if;
  update public.besa_drivers set first_name=trim(a->>'first_name'),last_name=trim(a->>'last_name'),phone=trim(a->>'phone') where id=d;
  update public.besa_driver_profiles set date_of_birth=(a->>'date_of_birth')::date,nationality=trim(a->>'nationality'),whatsapp=trim(coalesce(nullif(a->>'whatsapp',''),a->>'phone')),stage=case when stage='Invited' then 'In progress' else stage end,updated_at=now() where driver_id=d;
  if early then
   -- Still registering, so the driver may correct the whole history.
   delete from public.besa_driver_addresses where driver_id=d;until:=moved;
   insert into public.besa_driver_addresses(driver_id,line1,line2,city,postcode,country,from_date) values(d,trim(a->>'line1'),left(trim(coalesce(a->>'line2','')),160),trim(a->>'city'),upper(trim(a->>'postcode')),left(coalesce(nullif(trim(a->>'country'),''),'United Kingdom'),80),moved);
   perform private.besa_need(jsonb_array_length(coalesce(a->'previous','[]'))<=6,'Add up to 6 earlier addresses');
   for r in select * from jsonb_to_recordset(coalesce(a->'previous','[]')) as q(line1 text,city text,postcode text,country text,from_date date) order by from_date desc loop
    perform private.besa_need(length(trim(coalesce(r.line1,'')))>1 and length(trim(coalesce(r.city,'')))>1 and r.from_date is not null and r.from_date<=until,'Check your earlier addresses and dates');
    insert into public.besa_driver_addresses(driver_id,line1,city,postcode,country,from_date,to_date) values(d,left(trim(r.line1),160),left(trim(r.city),160),upper(left(trim(coalesce(r.postcode,'')),20)),left(coalesce(nullif(trim(r.country),''),'United Kingdom'),80),r.from_date,until);until:=r.from_date;end loop;
  else
   select * into r from public.besa_driver_addresses where driver_id=d and to_date is null order by from_date desc limit 1;
   if not found or (r.line1,r.line2,r.city,r.postcode) is distinct from (trim(a->>'line1'),trim(coalesce(a->>'line2','')),trim(a->>'city'),upper(trim(a->>'postcode'))) then
    if found then moved:=greatest(moved,r.from_date);update public.besa_driver_addresses set to_date=moved where id=r.id;end if;
    insert into public.besa_driver_addresses(driver_id,line1,line2,city,postcode,country,from_date) values(d,trim(a->>'line1'),left(trim(coalesce(a->>'line2','')),160),trim(a->>'city'),upper(trim(a->>'postcode')),left(coalesce(nullif(trim(a->>'country'),''),'United Kingdom'),80),moved);end if;
  end if;perform private.besa_event(d,'Personal details updated');return '{"ok":true}';
 when 'kin' then
  foreach k in array array['kin_name','kin_relationship','kin_phone'] loop perform private.besa_need(length(trim(coalesce(a->>k,''))) between 2 and 160,'Fill in every required box');end loop;
  update public.besa_driver_profiles set kin_name=trim(a->>'kin_name'),kin_relationship=trim(a->>'kin_relationship'),kin_phone=trim(a->>'kin_phone'),kin_email=left(trim(coalesce(a->>'kin_email','')),160),kin_address=left(trim(coalesce(a->>'kin_address','')),300),updated_at=now() where driver_id=d;
  perform private.besa_event(d,'Next of kin updated');return '{"ok":true}';
 when 'addresses' then return (select coalesce(jsonb_agg(to_jsonb(q)-'driver_id' order by from_date desc),'[]') from public.besa_driver_addresses q where driver_id=d);
 else raise exception 'Unknown request' using errcode='22023';end case;
end $$;
create function public.besa_driver_form(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.besa_driver_form(p_action,p_args) $$;
revoke all on function private.besa_driver_form(text,jsonb),public.besa_driver_form(text,jsonb) from public,anon;grant execute on function private.besa_driver_form(text,jsonb),public.besa_driver_form(text,jsonb) to authenticated;

-- Two small changes to the portal: drivers may add their DVLA summary, and can send
-- the form before the office has published any agreements. Activation still needs them.
do $m$ declare s text:=pg_get_functiondef('private.besa_portal(text,jsonb)'::regprocedure);
 a1 text:=$q$'proof-of-address','incident','other'),'Choose$q$;b1 text:=$q$'proof-of-address','incident','dvla-check','other'),'Choose$q$;
 a2 text:=$q$q where q->>'state' in('todo','rejected','expired');$q$;b2 text:=$q$q where q->>'state' in('todo','rejected','expired') and not (q->>'key'='agreements' and (q->>'missing')::integer=0);$q$;
begin
 if (length(s)-length(replace(s,a1,'')))/length(a1)<>1 or (length(s)-length(replace(s,a2,'')))/length(a2)<>1 then raise exception 'The portal function is not the expected version';end if;
 execute replace(replace(s,a1,b1),a2,b2);
end $m$;
commit;
