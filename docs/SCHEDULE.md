# Schedule

Every scheduled GitHub Actions job in this repo. Times are Central (America/Chicago): each
`schedule:` entry carries `timezone: America/Chicago`, which GitHub Actions honours, so the clock
change in March and November no longer moves a job. Rebalanced 1 Nov 2026 (owner-approved weekly
schedule); see the notes below for what moved.

| Job | Workflow | When | Cron |
|---|---|---|---|
| entity backlink watch | `entity-backlink-watch.yml` | Thu 07:20 CT | `20 7 * * 4` |
| Discount live check | `discount-live-check.yml` | every day 05:50 CT, and after each Edge Functions deploy | `50 5 * * *` |
| Lifecycle emails | `lifecycle-emails.yml` | `23 * * * *` (UTC; repeating, no fixed hour) | `23 * * * *` |
| Monitor Runware Generate Image | `monitor-runware-generate.yml` | every day 01:00 CT | `0 1 * * *` |
| Ops report: traffic alert | `ops-reports.yml` | 1st of the month 04:00 CT | `0 4 1 * *` |
| Ops report: quarterly cost | `ops-reports.yml` | 1st of Jan, Apr, Jul, Oct 04:20 CT | `20 4 1 1,4,7,10 *` |
| Prerender live check | `prerender-live-check.yml` | `17 */4 * * *` (UTC; repeating, no fixed hour) | `17 */4 * * *` |
| Search Console Daily | `search-console-daily.yml` | every day 01:40 CT | `40 1 * * *` |
| Supabase keep-alive | `supabase-keep-alive.yml` | every day 00:41 CT | `41 0 * * *` |

## Weekly windows

- **Saturday 04:00–08:00 CT is the weekly-upkeep window for every Spry Labs side business**
  (owner ruling, 1 Nov 2026): weekly maintenance, refresh and metrics jobs run there, staggered
  at least 15 minutes apart, never two in the same slot. Publishing, link checks and
  self-healing are not upkeep and keep their own days.

## Changed on 4 Dec 2026
- The live TEST discount-code redemption moved out of `deploy-functions.yml` into its own
  `discount-live-check.yml`: it runs after each Edge Functions deploy and every day at 05:50 CT. Inside the
  deploy it ran only on a person's push to main (bot commits start no workflow), so it ran once.

## Changed on 23 Nov 2026
- The traffic alert and the quarterly cost report moved from Supabase pg_cron (which called them
  with the public anon key) to `ops-reports.yml`, which sends the `OPS_CRON_SECRET` header.
- Monitor AI Visual, Monitor Template AB and Monitor Template CD were removed: they watched
  functions whose source was deleted in July 2026 and which the deploy now removes from the project.

## Moved on 1 Nov 2026
- Entity backlink watch: Monday → Thursday 07:20 CT.
- TTS usage report: no longer scheduled (owner, 1 Nov 2026: nobody read the weekly numbers). It runs
  after each Edge Functions deploy and on dispatch, and fails with a named reason when ElevenLabs
  credits fall under 20% of the plan or a child fell back to the browser voice in the last 7 days
  (docs/PRICING.md, scripts/tts-usage-alert.mjs).
