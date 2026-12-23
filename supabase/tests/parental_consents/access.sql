-- A signed-in account and a signed-out visitor are refused every column, their own row included;
-- the server functions (service role) still read the token and can record a parent's yes.

-- The grants themselves, for both roles. A query alone is not enough: a signed-out read is also
-- refused by the row policy's own lookup on child_profiles, which would hide a grant on this table.
do $$
declare
  reader text;
  col name;
  checked int := 0;
begin
  foreach reader in array array['anon', 'authenticated'] loop
    for col in select attname from pg_attribute
      where attrelid = 'public.parental_consents'::regclass and attnum > 0 and not attisdropped loop
      if has_column_privilege(reader, 'public.parental_consents', col, 'SELECT') then
        raise exception 'CONSENT_READABLE: % may read %', reader, col;
      end if;
      checked := checked + 1;
    end loop;
  end loop;
  if checked < 24 then raise exception 'only % grants checked', checked; end if;
end $$;

-- And the real query, as the account that owns one of the rows.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
do $$
declare
  col name;
  checked int := 0;
begin
  for col in select attname from pg_attribute
    where attrelid = 'public.parental_consents'::regclass and attnum > 0 and not attisdropped loop
    begin
      execute format('select %I from public.parental_consents', col);
      raise exception 'CONSENT_READABLE: the account read %', col;
    exception when insufficient_privilege then null;
    end;
    checked := checked + 1;
  end loop;
  if checked < 12 then raise exception 'only % columns checked', checked; end if;
end $$;
reset role;

set role service_role;
select set_config('request.jwt.claim.role', 'service_role', false);
begin;
do $$
declare
  recorded int;
begin
  if (select count(consent_token) from public.parental_consents) <> 2 then
    raise exception 'the server functions lost the token';
  end if;
  update public.parental_consents set consent_status = 'verified', verified_at = now()
    where consent_token is not null and consent_status = 'pending' and revoked_at is null;
  get diagnostics recorded = row_count;
  if recorded <> 2 then raise exception 'the server functions cannot record a yes: % rows', recorded; end if;
end $$;
rollback;
reset role;
