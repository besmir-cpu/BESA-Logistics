-- NOT APPLIED. Needs owner approval. Additive: no existing record is changed.
begin;
-- 1. Office access always needs the second sign-in step.
-- An administrator without an authenticator can still enrol at next sign-in.
update private.besa_security_settings set require_mfa=true where id;

-- 2. Who opened which candidate identity document, and when.
create table public.besa_document_access_log(
 id bigint generated always as identity primary key,
 document_id uuid not null references public.besa_candidate_documents(id) on delete restrict,
 driver_id uuid not null references public.besa_drivers(id) on delete restrict,
 viewed_by uuid not null references auth.users(id),
 viewed_at timestamptz not null default now()
);
create index besa_document_access_driver_idx on public.besa_document_access_log(driver_id,viewed_at desc);
create index besa_document_access_document_idx on public.besa_document_access_log(document_id);
create index besa_document_access_viewer_idx on public.besa_document_access_log(viewed_by);
alter table public.besa_document_access_log enable row level security;
revoke all on public.besa_document_access_log from public,anon,authenticated,service_role;
grant select on public.besa_document_access_log to authenticated;
-- The upload service can add entries but cannot edit or remove them.
grant select,insert on public.besa_document_access_log to service_role;
create policy besa_admin_document_log_read on public.besa_document_access_log
 for select to authenticated using((select private.besa_is_admin()));

-- 3. Weekly payroll drafts reuse the existing versioned, administrator-only store.
alter table public.besa_workspace_drafts drop constraint besa_workspace_drafts_workspace_check;
alter table public.besa_workspace_drafts add constraint besa_workspace_drafts_workspace_check
 check(workspace in ('rota','van-allocation','payment-tracker','work-summary','payroll'));
create or replace function private.besa_save_workspace_draft(
  p_workspace text,p_key text,p_payload jsonb,p_expected_version integer
) returns table(saved boolean,conflict boolean,current_version integer)
language plpgsql security definer set search_path=''
as $$
declare
  v_record public.besa_workspace_drafts%rowtype;
  v_auth uuid;
begin
  v_auth:=auth.uid();
  if v_auth is null or not (select private.besa_is_admin()) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_workspace is null or p_workspace not in ('rota','van-allocation','payment-tracker','work-summary','payroll')
     or p_key is null or length(p_key) not between 1 and 80
     or p_payload is null or jsonb_typeof(p_payload)<>'object'
     or octet_length(p_payload::text)>2000000
     or p_expected_version is null or p_expected_version<0
  then
    raise exception 'Invalid draft input' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace||':'||p_key,0));
  select * into v_record from public.besa_workspace_drafts
    where workspace=p_workspace and workspace_key=p_key for update;
  if found then
    if v_record.version<>p_expected_version then
      return query select false,true,v_record.version;return;
    end if;
    update public.besa_workspace_drafts d
      set payload=p_payload,version=v_record.version+1,updated_at=now(),updated_by=v_auth
      where d.id=v_record.id returning * into v_record;
  else
    if p_expected_version<>0 then
      return query select false,true,0;return;
    end if;
    insert into public.besa_workspace_drafts(workspace,workspace_key,payload,updated_by)
      values(p_workspace,p_key,p_payload,v_auth) returning * into v_record;
  end if;
  insert into public.besa_workspace_draft_history(draft_id,workspace,workspace_key,version,payload,changed_by)
    values(v_record.id,v_record.workspace,v_record.workspace_key,v_record.version,v_record.payload,v_auth);
  return query select true,false,v_record.version;
end;
$$;
revoke all on function private.besa_save_workspace_draft(text,text,jsonb,integer) from public,anon;
grant execute on function private.besa_save_workspace_draft(text,text,jsonb,integer) to authenticated,service_role;
commit;
