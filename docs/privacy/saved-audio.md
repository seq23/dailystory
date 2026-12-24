# Saved read-aloud audio and account deletion

A story page can say the child's name, so the audio of it is treated as the child's data.

## How audio is kept (bucket `tts-cache`, private)

| Path | What | Who can get it | When it goes |
|---|---|---|---|
| `users/<account id>/<hash>.mp3` | Audio made for that signed-in account | That account only, through the two voice functions | With the account |
| `audio/<hash>.mp3` | Written before audio was kept per account | Nothing reads or writes it any more | Waiting on the owner: see below |

Why one folder per account, and not "keep nothing with a name in it": telling whether a
page holds a name needs either a second model call on every page or a word list, and both
miss nicknames and spellings. A folder per account is one rule with no guessing, and a
replay is as fast as before. The cost: two families no longer share the audio of the same
words, and each account's first replay after the change makes the page again.

A save that lands while the account is being deleted is removed by the save itself (it
asks whether the account still exists after writing) and by a second sweep in
`delete-user-account`. An account is never reported deleted while its folder still lists
a file. Deletion goes through the Storage API: deleting rows of `storage.objects` by SQL
leaves the real file behind.

## Old files that cannot be linked

The file name is a hash of the text, voice and model. It does not say whose it is, so no
account deletion can find it.

- Counted read-only on 23 Dec 2026: **31 files** under `audio/`, 1.7 MB, written
  10 Apr to 3 Nov 2026. No other bucket exists.
- Count again: `node scripts/privacy/saved-audio-sweep.mjs` (reads
  `SUPABASE_URL` and `DAILYSTORY_SUPABASE_SERVICE_ROLE_KEY`). It also counts
  account folders whose account no longer exists.
- **Plan: remove all of them by 22 January 2027.** Nothing reads them, so removing them
  takes nothing away from anyone; a page is simply made again if it is asked for.
- **Removal is switched off** (`REMOVAL_ENABLED = false` in the script), and nothing runs
  the script on a schedule. Turning it on is the owner's yes. Then: a one-line pull request
  sets the switch, the owner-approved run is `... saved-audio-sweep.mjs --execute`, and a
  second count must answer `old: 0`.
- Until then the privacy page's promise of full erasure does not hold for these files.

## Other rows account deletion cannot reach

These tables are keyed by a reading session, not an account, so `delete-user-account`
cannot find one family's rows. Counted read-only on 23 Dec 2026:

| Table | Rows | Newest | Holds |
|---|---|---|---|
| `visual_details_cache` | 807 | 27 Jul 2026 | a character name and details of the pictures; the name can be the child's |
| `character_consistency_cache` | 4 | 27 Jul 2026 | character descriptions |
| `story_generation_failures` | 65 | 11 Nov 2026 | error type, message, page number and path; written to hold no personal data |

No code on main writes the two caches. Their rows are not changed here: removing them is
the owner's yes, like the old audio.

The reading browser also keeps the child's name in its own local storage. Account
deletion on the server does not clear it.

## Deploy order

No migration. `deploy-functions.yml` publishes all functions in name order, so
`delete-user-account` goes out before `elevenlabs-tts` and `elevenlabs-tts-smart`. Either
order is safe: before the voice functions change, an account has no folder and there is
nothing to remove; after, the deletion that knows about folders is already live.
