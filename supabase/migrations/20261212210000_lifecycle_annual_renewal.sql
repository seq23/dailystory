-- The yearly renewal reminder (risk R-SUB-03; California B&P 17602(b): a notice 15 to 45 days
-- before an auto-renewal of a year or longer). It repeats each year, so the sent log gains a
-- period key: '' for the four once-ever emails (every existing row), the renewal date for
-- annual_renewal. Existing rows keep their meaning; nothing is deleted.
alter table public.lifecycle_email_log add column if not exists period_key text not null default '';

alter table public.lifecycle_email_log drop constraint if exists lifecycle_email_log_email_kind_check;
alter table public.lifecycle_email_log add constraint lifecycle_email_log_email_kind_check
  check (email_kind in ('welcome', 'trial_ending', 'free_stories_used', 'come_back', 'annual_renewal'));

alter table public.lifecycle_email_log drop constraint if exists lifecycle_email_log_pkey;
alter table public.lifecycle_email_log add constraint lifecycle_email_log_pkey primary key (user_id, email_kind, period_key);
