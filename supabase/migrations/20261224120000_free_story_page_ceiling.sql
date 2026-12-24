-- A safety ceiling on written story pages (24 Dec 2026). Additive only; safe to reapply.
-- Code: supabase/functions/_shared/freeStoryAllowance.ts.
-- Guard: src/test/edge/story-pages.test.ts.

create table if not exists public.free_story_pages (
  user_id uuid not null references auth.users (id) on delete cascade,
  story_key text not null,
  pages integer not null default 0 check (pages >= 0),
  primary key (user_id, story_key)
);

alter table public.free_story_pages enable row level security;
-- No policies: only the service role (edge functions) reads or writes it.
revoke all on public.free_story_pages from anon, authenticated;

-- Take one page, or answer false when the story or the account is at its ceiling.
-- One account at a time, so two requests sent together cannot both take the last page.
create or replace function public.free_story_page_take(p_user uuid, p_story text, p_story_max integer, p_total_max integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('free_story_pages:' || p_user::text, 0));
  if (select coalesce(sum(pages), 0) from public.free_story_pages where user_id = p_user) >= p_total_max
     or coalesce((select pages from public.free_story_pages where user_id = p_user and story_key = p_story), 0) >= p_story_max then
    return false;
  end if;
  insert into public.free_story_pages as f (user_id, story_key, pages)
  values (p_user, p_story, 1)
  on conflict (user_id, story_key) do update set pages = f.pages + 1;
  return true;
end;
$$;

-- A call that wrote no page hands its page back.
create or replace function public.free_story_page_give_back(p_user uuid, p_story text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.free_story_pages set pages = pages - 1
  where user_id = p_user and story_key = p_story and pages > 0;
$$;

revoke all on function public.free_story_page_take(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.free_story_page_take(uuid, text, integer, integer) to service_role;
revoke all on function public.free_story_page_give_back(uuid, text) from public, anon, authenticated;
grant execute on function public.free_story_page_give_back(uuid, text) to service_role;
