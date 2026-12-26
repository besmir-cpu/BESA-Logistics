-- Minimal stand-in for Supabase so migrations can be tested on a blank Postgres.
create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;
grant usage on schema public,auth,storage to anon,authenticated,service_role;
create table auth.users(id uuid primary key,email text);create table auth.identities(id uuid,user_id uuid);
create table auth.mfa_factors(id uuid default gen_random_uuid(),user_id uuid,status text);
create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid,bucket_id text,name text);alter table storage.objects enable row level security;
create function storage.foldername(text) returns text[] language sql as $$select string_to_array($1,'/')$$;
create table public.besa_admins(email text primary key);alter table public.besa_admins enable row level security;
create table public.besa_drivers(id uuid primary key default gen_random_uuid(),first_name text,last_name text,email text,phone text,status text default 'Onboarding',notes text,licence_number text,licence_expiry date,right_to_work_expiry date,start_date date,vehicle_id uuid,contract text);
create table public.besa_vehicles(id uuid primary key default gen_random_uuid(),registration text unique,ownership text,vin text,status text not null default 'Active' check(status in('Active','In maintenance','Off hire','SORN','Personal','Archived')),mot_due date,tax_due date,insurance_due date,service_due date,service_due_mileage integer,current_mileage integer,notes text,tracker_snapshot jsonb,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create table public.drivers(id uuid);create table public.documents(id uuid);create table public.signatures(id uuid);
create function public.besa_is_admin() returns boolean language sql as $$select false$$;
create function public.besa_log_change() returns trigger language plpgsql as $$begin return new;end$$;
insert into auth.users values('11111111-1111-4111-8111-111111111111','admin@example.test'),('22222222-2222-4222-8222-222222222222','other@example.test');
insert into public.besa_admins values('admin@example.test');
insert into public.besa_drivers(id,first_name) values('33333333-3333-4333-8333-333333333333','Synthetic');
-- Live, signed-in users hold table grants on besa_drivers and row rules decide what they see.
alter table public.besa_drivers enable row level security;grant select on public.besa_drivers to authenticated;
create policy stub_admin on public.besa_drivers for select to authenticated using((auth.jwt()->>'sub')='11111111-1111-4111-8111-111111111111');
