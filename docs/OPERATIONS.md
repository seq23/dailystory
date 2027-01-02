# Operations notes

Settled facts about how Time2Read runs, moved here from assistant memory on 31 Oct 2026. The long
guide is [`OPERATIONS_GUIDE.md`](OPERATIONS_GUIDE.md).

## Email
- Every address at time-2-read.com forwards to the owner's side-accounts Gmail: a catch-all in
  Cloudflare Email Routing, so any name works, `privacy@` and `hello@` included (owner decision,
  1 Jan 2027). The old Google Workspace mailbox is deleted; no one can sign in to or send from it.
- **DNS is at Cloudflare** since 1 Jan 2027; the domain is still registered and renewed at
  Squarespace. Add or change records at Cloudflare. Site records stay "DNS only" (proxy off).
- App mail is still sent through Resend (see Sender below).
- `privacy@time-2-read.com` on heygetonmylevel's privacy and terms pages is correct; leave it.

## Analytics
- No Cloudflare Web Analytics for time-2-read.com (owner decision, 9 Oct 2026). Search Console is the
  measurement (see CLAUDE.md "Search Console is the truth"); do not add or propose another tracker.

## Parent lifecycle emails
Five emails to the account holder, approved by Sequoia on 1 Nov 2026 (copy word for word in
`supabase/functions/_shared/lifecycleEmail/templates.ts`):

| Email | When | Sent by |
|---|---|---|
| Welcome | A Stripe trial starts | `stripe-webhook` at once; the hourly sweep catches a miss |
| Trial ending | 12–48 h before the trial ends, unless a cancel is scheduled | hourly sweep |
| 3 free stories used | A free account's 3rd finished story (within 3 days) | hourly sweep |
| Come back | 14–21 days after a subscription ends | hourly sweep |
| Annual renewal | 15–45 days before a yearly plan renews, unless a cancel is scheduled | hourly sweep |

- **Never sent to** a school account or anyone linked to a school child (`institution_ai_lane`,
  fail closed), a test account (flag, reserved domain, `+test`, Stripe test mode), or twice for the
  same event (`lifecycle_email_log`; annual renewals are keyed by renewal date). Unsubscribing stops
  the other four emails; the annual-renewal notice is required and still goes out.
- **Yearly plan labels:** the Stripe webhook stores `annual`, while sign-in sync stores
  `Annual Premium`. Lifecycle selection, renewal eligibility, and trial-ending plan copy accept both;
  do not narrow these checks back to one spelling.
- **Sweep:** `.github/workflows/lifecycle-emails.yml`, hourly at :23, calls the `lifecycle-emails`
  function with the `LIFECYCLE_CRON_SECRET` header.
- **Kill switch:** `gh workflow run lifecycle-emails.yml -R seq23/dailystory -f action=pause`
  (`-f action=resume` to restart; `-f action=status` to read it). Stored in
  `lifecycle_email_settings`; the webhook's welcome honours it too.
- **Unsubscribe:** `/unsubscribe?t=<token>` (one click) and the `List-Unsubscribe` one-click header,
  both setting `lifecycle_email_prefs.opted_out_at` through the `lifecycle-unsubscribe` function.
- **Secrets:** `LIFECYCLE_MAILING_ADDRESS` (the CAN-SPAM postal address, copied from Boss OS's outreach
  setting; never committed) and `LIFECYCLE_CRON_SECRET` are GitHub repo secrets, copied to the
  project by `sync-edge-secrets.yml`. A missing address is a named stop: nothing is sent.
- **Sender:** `Time-2-Read <hello@time-2-read.com>`, Reply-To `privacy@time-2-read.com`. Resend refuses
  it until time-2-read.com is verified in the app's Resend team; the sweep reports that as the
  named stop `SENDER_DOMAIN_UNVERIFIED` and retries every hour.
- **Billing links** in the trial-ending email open My Account (`/?billing=keep|yearly|cancel`);
  `customer-portal` takes `{flow: "yearly"}` (switch on the same product, no proration) or
  `{flow: "cancel"}` (Stripe's cancel page).
- **Local test:** the local copy honours `LIFECYCLE_RESEND_BASE` (a capture endpoint) and
  `LIFECYCLE_LOCAL_RECIPIENT` (the only address it will send to); the hosted project ignores both.

## Who can make the site send email
- Every edge function that sends email or spends paid quota checks its caller first; the
  table is in [`supabase/functions/README.md`](../supabase/functions/README.md#caller-checks).
- **Ops reports:** `.github/workflows/ops-reports.yml` runs `traffic-alert` (monthly) and
  `cost-report` (quarterly) with the `OPS_CRON_SECRET` header. The cost report goes to the
  address in the `COST_REPORT_EMAIL` secret (never committed). Both secrets are GitHub repo
  secrets copied to the project by `sync-edge-secrets.yml`. Run one now:
  `gh workflow run ops-reports.yml -R seq23/dailystory -f report=cost-report`.

## Parent incident notice
Privacy.tsx promises "Personal information incidents are logged and parents are notified".
`notify-data-breach` keeps that promise. Owner only (an `ADMIN_USER_IDS` account token or the
service key); anyone else gets 401/403 before the body is read.

- **Who gets it:** the parents of the affected children (`childIds`) and any named accounts
  (`accountIds`), looked up in the database. The address is the account's own sign-in email,
  never a field the request or the account can rewrite. One email per parent, naming only that
  parent's affected children.
- **Dry run first (the default):** returns the counts (`parents`, `recipients`, `noAddress`) and
  the rendered email with a placeholder name. Nothing is sent or logged.
- **Send:** `"mode": "send"`. The incident is logged in `data_breach_log` first (two-year COPPA
  record) and the text is stored as a numbered version in `incident_notice_versions`; each
  parent is claimed in `incident_notices` (per incident, version and parent) before sending.
  At most 40 sends per run: a `202` with `remaining` means run it again.
- **Retries never send twice.** A send the mailer refused (4xx) is `failed`: nothing went out,
  and the next run retries it under a fresh mailer key. A send with no answer (timeout, 5xx, a
  run that died mid-send) is `unsure`: the next run retries it under the same key, so the
  mailer drops a copy that did go out, but only within 23 hours of that key's first use (the
  mailer forgets keys after 24). Past that it is held (`409`, `held`) and never sent by
  itself: look up `incident-<incidentId>` in the Resend log and, for any that did not go out,
  run again with `"resendUnsure": true`.
- **An edited notice is a new version.** Changing the text under the same `incidentId` is
  refused (`409 NEW_VERSION_NOT_CONFIRMED`, nothing sent) until you send it with
  `"newVersion": true`. Parents who had an earlier version get it as "An update to our privacy
  notice"; the record of who got the earlier one is kept. An older text is refused
  (`409 OLDER_VERSION`). The dry run shows the version number, how many get it as an update,
  and the update email. Severity alone is not a new version.
- **Done:** the incident moves to `parents_notified` (and `users_notified_at` is set once) only
  when every affected parent has the latest version. A parent with no address on file keeps it
  `notifying_parents` until reached another way.
- **Stops:** zero reachable parents is `422 NO_RECIPIENTS`; no `RESEND_API_KEY` is a `503`; a
  database read or the incident log failing is a `503` with nothing sent.
  Until time-2-read.com is verified in Resend, every send records `failed` and can be re-run
  once the domain is verified.

```bash
# from a shell where FN_TOKEN holds an admin's access token (never paste it into a file)
curl -sS -X POST "https://<project>.supabase.co/functions/v1/notify-data-breach" \
  -H "Authorization: Bearer $FN_TOKEN" -H "Content-Type: application/json" -d @incident.json
```

`incident.json`: `incidentId` (lowercase, e.g. `2026-11-story-history`), `whenItHappened`,
`whatHappened`, `dataInvolved` (list), `whatWeAreDoing`, optional `whatYouCanDo` and `severity`,
`childIds` and/or `accountIds`, `mode`, and only when needed `newVersion` / `resendUnsure`
(`true`, nothing else).

## Schedule
- Every scheduled job, in Central time, is listed in `docs/SCHEDULE.md` (rebalanced 1 Nov 2026).

## Story pictures

Her words, 22 Dec 2026, kept true by every change here, a safety fix included:

> "the whole point of t2r is the child sees themselves in thep ic and their first name is in the story!!!"

- The story page the child reads keeps their first name.
- The picture's main character is the child. The character sheet, the seed and the family's
  background details come from our own settings and are never filtered. A page that shows no
  person at all (a night sky, an empty garden) gets a picture with nobody in it.
- Everyone else on a page has one fixed look (hair, skin, clothes), drawn by
  `_shared/storyCast.ts` from the story and the session's seed, and the prompt states how many
  people are in the picture. No name of anyone is sent to the drawing model.
- A page gets a picture when the scene writer answers. The one-sentence scene is checked against the word list in
  `supabase/functions/_shared/sceneWords.ts`; the writer is asked twice. Only if both answers
  fail is the scene built from what the page names (the action, an animal, a thing, the place),
  with nothing about how anyone feels. A listed word that is also somebody's name (for example
  "rose" or "star") can only leave in lower case, as the word.
- The word list is generated: `node scripts/generate_scene_words.mjs <folder>` (the sources and
  their licences are named at the top of the script): everyday words from SCOWL, minus first
  names and adult words, plus everyday things that are also names. Change the script, not the list.
- The scene writer runs on Cloudflare Workers AI only (since 23 Dec 2026). If it fails, there is no
  picture (the app shows its own drawing) and no other company is asked. No new name
  stand-ins (her ruling, 22 Nov 2026): only the reader's own name is swapped, as before.
- Pictures are made only when the key is present and `STORY_PICTURES` is exactly `on`; anything
  else is off and nothing is sent to any model. Switch with
  `gh workflow run sync-edge-secrets.yml -R seq23/dailystory -f story_pictures=off` (or `on`),
  which records `STORY_PICTURES` on the project. The daily check reports `off` when pictures are
  off, and is red when the switch says `on` and the key is missing.
- Pictures are on, and the site says so: stories come with pictures, Premium saves them with the
  story, school accounts and accounts linked to a class have none yet. The guard
  `src/test/guards/story-picture-wording.test.ts` refuses "no pictures" claims about family
  stories in all eight languages, "a picture on every page", and any line saying a free reader
  keeps pictures. CI cannot read the secret, so switching pictures off again means changing that
  wording and the guard in the same change.
- The daily check reports how often the fixed scene was used. It is red only when more than half
  of the newest pictures (ten or more) used it: normal use is under 1 in 10, so half means the
  writer is failing, not chance.

### Saved pictures (paid plans)

- Saving a story copies its pictures from the drawing service into the private storage bucket
  `story-pictures` (`supabase/functions/story-pictures`, `_shared/savedPictures.ts`). Path:
  `<account id>/<story id>-<page>-<fingerprint of that page's words>`. The server decides the
  plan and that the story is the caller's; a picture whose page words changed is not shown.
- Reopening a saved story shows the stored pictures with links that expire. Nothing is drawn
  or paid for again; only a page with no stored picture is drawn, and then kept.
- Deleting the story or the account deletes its pictures. The data export lists them. If they
  cannot be deleted or read, the delete or export says so instead of claiming success.
- The bucket is made by migration `20261224180000_saved_story_pictures.sql`. Until it is applied
  a save keeps the words and says the pictures were not kept.

## Usage limits and free stories

- **When the usage counter is unavailable**, paid requests are refused with a "try again" answer. Reading aloud keeps a small allowance so a child mid-story is not cut off (`OUTAGE_ALLOWANCE` in `supabase/functions/_shared/paidCallGuard.ts`). Signed-in admins of admin-only functions are not held up.
- **Free stories** are counted by the server in the account's `app_metadata`. A story asked for again is not counted twice, up to `FREE_STORY_TRIES` times. A free account is refused when the count cannot be read or recorded, and has a daily cap (`FREE_ACCOUNT_CALLS_PER_DAY`). An account that pays, or whose plan cannot be read, is not turned away.

