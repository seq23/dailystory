# Saved read-aloud audio and account deletion

A story page can say the child's name, so the audio of it is treated as the child's data.

## How audio is kept (bucket `tts-cache`, private)

| Path | What | Who can get it | When it goes |
|---|---|---|---|
| `users/<account id>/<hash>.mp3` | Audio made for that signed-in account | That account only, through the two voice functions | With the account, and when a child is removed |
| `audio/<hash>.mp3` | Written before audio was kept per account | Nothing reads or writes it any more | Removed 23 Dec 2026: see below |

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

## Removing one child

The app removes a child through `delete-child`, which removes the account's saved audio
and then the profile row. Audio is kept per account, not per child, so all of it goes: a
brother's or sister's pages are made again the next time they are replayed. If the audio
cannot be removed, the child is kept and the parent is asked to try again. A second sweep
catches a read-aloud saved while the child was being removed.

A child removed before this shipped left their audio in the account folder. Nothing can
say which file was theirs; the folder is cleared the next time a child or the account is
removed. A browser still running the older app removes the profile row only, until it
loads the published version.

## Old files that could not be linked (removed)

The file name is a hash of the text, voice and model. It does not say whose it is, so no
account deletion could find the files written before audio was kept per account.

- On the owner's yes, **31 files** under `audio/` were removed on 23 Dec 2026 (19:10 US
  Central), after the per-account functions were deployed. The count afterwards was **0**.
- Count again: `node scripts/privacy/saved-audio-sweep.mjs` (reads
  `SUPABASE_URL` and `DAILYSTORY_SUPABASE_SERVICE_ROLE_KEY`). It also counts
  account folders whose account no longer exists.
- The script's own removal stays switched off (`REMOVAL_ENABLED = false`), and nothing
  runs it on a schedule. Turning it on is the owner's yes.

## Other rows account deletion cannot reach

These tables are keyed by a reading session, not an account, so `delete-user-account`
cannot find one family's rows.

| Table | Rows before | Now | Holds |
|---|---|---|---|
| `visual_details_cache` | 807 | removed 23 Dec 2026, 0 counted after | a character name and details of the pictures; the name could be the child's |
| `character_consistency_cache` | 4 | removed 23 Dec 2026, 0 counted after | character descriptions |
| `story_generation_failures` | 65 (counted read-only, 23 Dec 2026) | not touched | error type, message, page number and path; written to hold no personal data |

The two caches were removed on the owner's yes, like the old audio. No code on main writes
them.

The reading browser also keeps the child's name in its own local storage. Account
deletion on the server does not clear it.

## Deploy order

No migration. `deploy-functions.yml` publishes all functions in name order, so
`delete-user-account` goes out before `elevenlabs-tts` and `elevenlabs-tts-smart`. Either
order is safe: before the voice functions change, an account has no folder and there is
nothing to remove; after, the deletion that knows about folders is already live.
