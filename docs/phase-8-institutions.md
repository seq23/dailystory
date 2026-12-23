# Institutions workspace — October 2026 Phase 8

This is the new institutions phase, independent of the older `PHASE_8_IMPLEMENTATION_STATUS.md`. The workspace is at `/schools`, linked from the adult sidebar. It supports school or district-operated groups through a school tenancy boundary. There is no institutional billing, pricing or sales material in this change.

## What works

Teachers create classes assigned to themselves, add child profiles, and record dated reading sessions and level/quiz observations. School administrators assign existing adult accounts as teachers, create classes for those teachers, filter across teachers/classes, and delete institutional children with their dependent records. Teachers cannot promote themselves, view another teacher's class, overwrite evidence, or claim another class's child by guessing its roster ID. School administrators have access only within their school.

Student and class reports show completed story sessions, recorded minutes, School grade, Reads at, and correct/total quiz counts for vocabulary, spelling, definitions, context and inference. Histories retain observation dates, recording timestamps, the recording adult and source. Records carry their source and are always labelled: **Teacher recorded** (entered in /schools) or **From the app** (see below). Household profiles on other accounts are never linked or ingested, and there is no student sign-in. A repeated completed reading session counts as another session, not a distinct book. The school workspace itself never calls story-generation, payment or email services.

CSV import previews up to 1000 rows and commits them atomically. Headers are `external_id,display_name,school_grade,reading_grade`; the two grade columns are optional. Use aliases and school-scoped roster IDs. Invalid grades, malformed quoting, unknown columns and duplicate IDs reject the file. UTF-8 BOM, CRLF, embedded commas/newlines and escaped quotes work. Reimport preserves existing profiles and grades, adding only missing enrollments. Importing does not create auth accounts. No source CSV is uploaded or stored.

The database RPC independently rejects duplicate/blank identifiers and nonminimal rows, including requests that bypass preview. Identifiers and names are trimmed before matching or insertion. Unsaved reading and assessment forms clear when switching classes or children, so a previous child's scores cannot carry into the next child's entry.

Both remote adapters implement the same `RosterAdapter` contract as CSV. An authenticated school-admin-only edge endpoint previews provider students, and the same transactional import RPC saves them into the selected class. Provider IDs are namespaced. Credentials are server-only, school-scoped, and never returned to the browser. Missing credentials show **Not connected**; configuration alone is labelled **Configured (not yet verified)**. Pagination is bounded; provider errors never substitute made-up students or blank existing records. No integration account was created and no live roster was fetched during development.

## App reading in the class view

Added 31 Oct 2026 by migration `20261031210000_institution_app_reading.sql` (additive). A teacher or school admin links a child profile **on their own account** (for example a classroom profile) to a roster child they can already see, under *Link an app profile to a roster child*. The RPC `institution_link_app_profile` requires both: profile ownership and class access. One profile per roster child. Unlinking (`institution_unlink_app_profile`, the profile owner or school admin) stops future copies and keeps recorded history.

While linked, triggers on the family tables copy, for every class the child is enrolled in, with source `app`, `recorded_by` empty and an `app_ref` naming the family row:

- each ended reading session (`reading_sessions`): story title when known, minutes the reading page was open (capped at 180), completed or not, words read, dated the day it ended;
- each in-app quiz with per-skill answers (`quiz_attempts.details.skillAnswers`): correct/total per class-view skill. The app's eight skills map to the five in one place, `institution_private.app_skill` (mirrored by `APP_SKILL_MAP` in `src/lib/institutions/report.ts`, and a guard keeps them equal): sight-words → vocabulary; phonics, spelling → spelling; word-meaning → definitions; what-happened, sentence-sense → context; between-the-lines, big-picture → inference. A quiz without per-skill answers is not assessed, never zero;
- each change of the profile's Reads at: one dated level observation.

Nothing read before the link is copied, so no baseline is invented. Rows are written only when the reading account owns the linked profile (a row naming someone else's profile is ignored). Browsers cannot write `source` or `app_ref`. A failure in the school copy is logged as a database warning and never loses the family's own record. Pages are not recorded by the app, so none are reported.

Reports keep the two sources apart and never add them together: class totals, quiz tables and growth are shown for teacher-recorded data, then separately *From the app*. App level growth compares the first and latest Reads-at settings the app recorded; it is a reading-difficulty setting, not an assessment, and the roster grade never stands in for it. The same observational rules apply: dated endpoints, two observations needed, question-weighted quiz totals, no causal or efficacy claim.

## School AI privacy lane

Any account that is an institution member or owns a linked profile, and any request naming a linked profile, is on the **school lane** (`public.institution_ai_lane`, service role only; `supabase/functions/_shared/privacyLane.ts`). The edge functions for story pages, quizzes, word definitions, translation and spelling resolve the lane from the verified account before calling the router; a signed-in account that cannot be confirmed is treated as school. In `storyTextProvider.ts` every lane, school and family, uses the same two text routes in order (her ruling 5 Dec 2026, `TEXT_CHAIN`): Workers AI called directly, then, only when Workers AI fails or gives an unusable answer, OpenAI's paid API called directly with `store:false` (OpenAI does not train on API data and keeps it up to 30 days for abuse monitoring; no zero data retention). `assertSchoolSafeRequest()` checks every request before it is sent: one of those two routes, called directly, names masked. OpenRouter and every other host are refused. If both routes fail, the caller's backup content is used. Pictures are off for school accounts (Runware keeps images 7 days without its enterprise Zero Data Retention). The reasons per provider are recorded in `config/product_inference.json` under `text_chain.school_lane`; the guard is `src/test/guards/school-privacy-lane.test.ts`. Family text takes the same two routes; the lane still decides pictures. A teacher's own household profiles are also on the school lane, which is the stricter side.

## Voice helper and the child's first name

Owner ruling, 23 Dec 2026, verbatim: "i dont wnat he name held back for voice service". Just before it: "u need to figure out a root solution to keep the app 's original charm first name of child and also build for schools".

What the code does:

- `elevenlabs-agent-signed-url` answers `first_name_ok: true` only when `institution_ai_lane` reads the account as family. School accounts get `false`; a guest, or an account whose lane cannot be read, gets no session.
- On `first_name_ok`, the browser sends ElevenLabs the first word of the saved name as the `child_first_name` variable (one word of letters, at most 24; anything else is sent as "there"), and tool replies may carry the story title with the whole saved name cut to that word. No other part of the saved name is put in a title or word reply. A name written without spaces (for example in Chinese) is one word, so it goes whole.
- On every other account the session carries `child_first_name: "there"` and no reply carries the name or the title (`src/lib/voiceHelperText.ts`).
- The live ElevenLabs agent's prompt and opening line are kept at ElevenLabs, not in this repo. They must use `{{child_first_name}}` for the helper to greet by name, and are changed only after this code is published.
- Not designed here: the school voice.

Family privacy pages and the consent email must say this before it ships; their wording is the owner's to approve.

## Connections and authority

Rostering is CSV upload (the default) or ClassLink. Clever was removed 22 Nov 2026: no paid rostering (owner ruling, time-2-read brain). ClassLink's partner terms are not yet confirmed in writing; until a first school connects, CSV stays the default route. ClassLink has two halves:

- **The app's developer token**, one for all schools, as an edge-function secret synced by `sync-edge-secrets.yml`: `CLASSLINK_ONEROSTER_TOKEN` (the OneRoster bearer from the ClassLink Partner Portal).
- **Each school's link**, IDs only, in the `INSTITUTION_ROSTER_CONNECTIONS` secret: a JSON object keyed by our school UUID, e.g. `{"<school uuid>": {"classlink": {"applicationId": "…", "schoolIds": ["…"]}}}`. Only an operator sets it. The tenant token reaches every school of the tenant, so `schoolIds` (ClassLink's own sourcedIds for this school) is required: every class is checked against it before a single child is read, and a class from another school is refused. A school with no entry, no `schoolIds` or no app token shows "Not connected"; a malformed secret reads as not connected for every school.

Never put any of these in a `VITE_*` variable, source file, browser setting or GitHub issue.

ClassLink uses its OneRoster OAuth2 Proxy with the vendor bearer and the tenant's application ID: `GET https://oneroster-proxy.apis.classlink.com/{appId}/ims/oneroster/v1p1/schools/{id}/classes`, `/classes/{id}` and `/classes/{id}/students`, with limit/offset pagination (at most 11 pages) and deleted users dropped ([connection guidance](https://help.classlink.com/articles/Knowledge/pp-access-rs-data), [interactive reference](https://oneroster-proxy.apis.classlink.com/docs/)). The tenants that approved the app, with their application IDs, are listed by the proxy's `/applications` call with the Partner Portal API key. This is not a generic OneRoster client-credentials client or LaunchPad SSO.

Minimum data: a ClassLink child is stored as first name and last initial, with ClassLink's sourcedId and grade; emails and other fields are never read into the row. Grades: TK and preschool read as PreK; a grade Time2Read does not offer (11, 12, ungraded, other) is stored as "not recorded", so one child never blocks a class (the same rule applies to CSV).

Limits and failures: each school admin may make 30 ClassLink calls (list classes, preview a class) an hour, counted in `public.paid_call_hit` under `roster:<user id>`; over that is a 429. A ClassLink outage, revoked app or unreadable reply answers 502 with `status: "not_connected"`; a rate-counter outage answers 503 with `status: "unknown"`, before ClassLink is called. Neither ever returns rows.

The school admin presses **Find classes**, picks the class, previews the children and imports them through the same additive import RPC as CSV (existing profiles unchanged, missing enrollments added; nothing is deleted). Provider errors leave the function as fixed messages only, never a provider body, and nothing logs roster content. Guards: `src/test/guards/institution-roster.test.ts`, `src/test/guards/institution-import-ui.test.tsx`.

Before provisioning a real school, the owner must establish school authority, notices, consent basis and the applicable agreement. There is no self-service school/admin creation or automated school consent verification. An authorized operator creates `institution_schools` and a `school_admin` membership for an **existing** adult account; application clients cannot write either. The school admin can then assign teacher accounts in the UI. UUIDs, names and credentials of real institutions belong outside this public repository. Membership revocation and class reassignment currently require an authorized operator; teachers cannot do either.

## Growth methodology

Growth is observational, not proof of causation or a standardized assessment. Imported/current profile grades never manufacture a historical baseline. A student's first and last nonblank recorded reading-level assessments establish dated endpoints. Grade-step change uses the existing ordered grade list (PreK, K, 1–10); it is not a reading-age score. A single observation shows its date/level but no change. Blank later assessments do not erase earlier readings. Declines and explicit zero quiz scores remain visible.

Each skill compares its own first and latest recorded correct/total result and displays both dates. Change is in percentage points and needs two separate assessments. Class quiz percentages divide summed correct answers by summed question counts, not an average of percentages. Class mean level change includes only the same children with at least two recorded levels and displays paired/total coverage. Reports read every page of accessible rows rather than silently stopping at the Data API cap. No statistical significance, efficacy claim or invented test score is provided.

## Schema, validation and release

Migration `20261031050519_institutions.sql` creates eight new tables, an unexposed authorization-helper schema, RLS, indexes and narrowly authorized RPCs. It does not rewrite any family table, policy or existing row. Direct browser table grants are minimal. Privileged RPCs verify `auth.uid()` against stored membership, use a locked empty search path, and revoke anonymous/public execution. They do not trust user metadata. Composite foreign keys prevent cross-school enrollment and orphan reading/assessment writes.

`bash scripts/test-institutions-db.sh` uses a network-isolated disposable PostgreSQL 17 container pinned by image digest, installs this migration, and exercises real allow/deny queries, transaction rollback, reimport and cascading child deletion. Its bootstrap models Supabase's application roles and legacy permissive table grants; application assertions run after `SET ROLE authenticated`, without administrator or RLS-bypass privileges. It never reads production credentials. Regression tests also cover report math, CSV parsing, provider protocol/pagination, cross-school connection isolation and endpoint authorization. The CI fast gate runs these guards and the local database checks. See `docs/privacy/` for the data inventory, implementation-based legal readiness summary and NDPA exhibit worksheet.

Deployment is separate from code merge. **No production schema or database writes were performed for this change.** An authorized operator must apply the additive migration, provision an institution, configure any existing roster connections and deploy the edge function. The frontend requires Lovable Publish. The existing `.github/workflows/apply-migrations.yml` automatically applies new migrations on a merge to main. Consequently, `land`/merge must remain blocked under this job’s no-production-database-writes instruction; do not merge this PR as a way to bypass that restriction. Until those steps are verified, real-school acceptance and production rollout remain unproven. Local browser visual verification was unavailable in this session. The active Hallmark runner produced a source evidence pack outside the repo; it is evidence for review, not an external approval or a claim of complete production readiness. Claude Design was not exposed in the active tools; this workspace reuses existing components and design tokens.

## Recorded development validation

The finishing review rebased this branch on `origin/main` and ran one combined fast command under the repository's CI Node 20 runtime: both TypeScript projects, all **583 guard/component tests**, the disposable PostgreSQL suite, the production build, 36-page prerender validation and whitespace checks. All passed. No existing test was skipped, deleted or weakened. The SQL suite reapplies the migration and compares populated institutional data before/after.

New regression tests failed against the WIP for unsaved observations surviving class/child switches and duplicate roster IDs silently merging children; they pass with the fixes. The admin component test verifies reading totals and question-weighted skill results across teacher filters. The SQL checks additionally deny cross-class reading/assessment writes and cross-school imports/membership assignments. The previous CI failure was a rate-limited pull from public ECR; the suite now uses the official pinned PostgreSQL image and waits for its final TCP listener rather than racing initdb's temporary server. Development logs and the Hallmark source evidence pack remain outside the public source tree. Browser connection was attempted but unavailable; no visual acceptance or live-provider connectivity is claimed.

The local database harness boots as the image administrator and explicitly assumes the application role for RLS assertions. A restricted-login regression is reproducible with `INSTITUTIONS_TEST_DB_USER=postgres bash scripts/test-institutions-db.sh` (expected permission-denied failure); the default administrator login runs the same access assertions.
