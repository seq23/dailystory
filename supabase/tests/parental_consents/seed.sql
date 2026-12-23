insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2');
insert into public.child_profiles (id, parent_user_id) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a2');
insert into public.parental_consents (child_profile_id, parent_email) values
  ('00000000-0000-0000-0000-0000000000c1', 'parent-one@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'parent-two@example.test');
-- Control, before the June lockdown: the account reaches its own row, so a later refusal comes from
-- the lockdown and not from a broken role or row policy in this fixture.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
do $$ begin
  if (select count(consent_token) from public.parental_consents) <> 1 then raise exception 'fixture: the account cannot read its own row'; end if;
end $$;
reset role;
