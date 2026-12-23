-- After the migration: a signed-in account reads its own rows but never the token; the server
-- functions (service role) still read it.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
do $$
declare
  refused text;
begin
  if (select count(*) from (select id, child_profile_id, parent_email, consent_status, token_expires_at, verified_at, revoked_at, ip_address, user_agent, created_at, updated_at from public.parental_consents) own) <> 1 then
    raise exception 'the account lost its own consent row';
  end if;
  foreach refused in array array[
    'select consent_token from public.parental_consents',
    'select * from public.parental_consents',
    'select id from public.parental_consents where consent_token is not null'
  ] loop
    begin
      execute refused;
      raise exception 'TOKEN_READABLE: %', refused;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
reset role;

set role anon;
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.jwt.claim.role', 'anon', false);
do $$ begin
  begin
    perform consent_token from public.parental_consents;
    raise exception 'TOKEN_READABLE: anon';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);
do $$ begin
  if (select count(consent_token) from public.parental_consents) <> 2 then
    raise exception 'the server functions lost the token';
  end if;
end $$;
reset role;
