begin;
-- Part 1: the driver sends details and checks, and the office approves them.
-- Part 2: the driver signs the agreements, and the office confirms the driver is onboarded.
alter table public.besa_driver_profiles drop constraint besa_driver_profiles_stage_check;
alter table public.besa_driver_profiles add constraint besa_driver_profiles_stage_check check(stage in('Invited','In progress','Awaiting approval','Signing','Active','Offboarded'));
do $m$ declare r record;s text;begin
 for r in select * from (values
  ('private.besa_portal(text,jsonb)',$q$ and not (q->>'key'='agreements' and (q->>'missing')::integer=0)$q$,$q$ and q->>'key'<>'agreements'$q$),
  ('private.besa_portal(text,jsonb)',$q$ perform private.besa_need(a->>'sha256'=g.sha256$q$,$q$ perform private.besa_need(prof.stage in('Signing','Active'),'BESA needs to approve your details before you can sign');perform private.besa_need(a->>'sha256'=g.sha256$q$),
  ('private.besa_office(text,jsonb)',$q$ when 'driver.activate' then$q$,$q$ when 'driver.approve' then
  select string_agg(s->>'label',', ') into txt from jsonb_array_elements(private.besa_progress(d))s where s->>'key'<>'agreements' and (s->>'state' in('todo','rejected','expired') or s->>'key' in('right-to-work','licence') and s->>'state'<>'done');
  perform private.besa_need(txt is null,'Approve or finish these first: '||coalesce(txt,''));
  perform private.besa_need(exists(select 1 from public.besa_agreements where published_at is not null and archived_at is null and required),'Publish your agreements first, so the driver has something to sign');
  update public.besa_driver_profiles set stage='Signing',updated_at=now() where driver_id=d and stage='Awaiting approval';perform private.besa_need(found,'This driver has not sent their details yet, or is already approved');
  perform private.besa_event(d,'Details approved. Documents ready to sign');return '{"ok":true}';
 when 'driver.activate' then
  perform private.besa_need((select stage from public.besa_driver_profiles where driver_id=d) in('Signing','Offboarded'),'Approve the driver’s details first, then they sign');$q$)
 )v(fn,was,becomes) loop
  s:=pg_get_functiondef(r.fn::regprocedure);if (length(s)-length(replace(s,r.was,'')))/length(r.was)<>1 then raise exception '% is not the expected version',r.fn;end if;execute replace(s,r.was,r.becomes);
 end loop;
end $m$;
commit;
