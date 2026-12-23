-- Disposable PostgreSQL only. Roles already exist from the institutions bootstrap; this models
-- Supabase's permissive table defaults and the auth helpers the consent policies call.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create table public.child_profiles (id uuid primary key default gen_random_uuid(), parent_user_id uuid not null references auth.users on delete cascade);
grant select on public.child_profiles to anon, authenticated, service_role;
