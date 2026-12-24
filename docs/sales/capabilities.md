# Capability evidence and claim boundaries

Reviewed 2026-11-08 against `main` at `41cb361ee63b52ae3b7c8eeb68b2cad3064d4af5`; voice commands, school roster and the Kindle companion rechecked 2026-11-22.
Audience: ages 3-15, Pre-K-10th grade. Stories are English only; the UI has 8 languages.
The code wins over older docs: every line below was checked in the source on main.
"Premium" means a paid subscription, a trial, or a Premium access code.

## Live today

- Every child reads at their own level: each profile has a School grade (for topics) and a Reads at level (for how hard the words are), from Pre-K to 10th grade.
- Make it easier or Make it harder with one tap, one grade at a time, on any story page.
- Stories step up on their own for Premium readers at 6th-10th grade: after a strong session (enough pages at a steady reading pace) the next level opens automatically.
- Parents set guardrails: lock the reading level or set a lowest level a child can drop to (Premium).
- Stories are personalized: the child's name, look, favorite things, hobbies and a special request shape every story.
- The reader picks what happens next from 3 choices at the end of a page (Premium).
- Stories keep going page after page, with an ending the reader shapes (Premium); free accounts get 3 complete stories.
- Stories come with pictures drawn from the words on the page, on every family plan. Premium saves them with the story. School accounts and accounts linked to a class have no pictures yet.
- Stories can be read aloud: a natural premium voice on Premium, the device's own voice on the free plan (once per page).
- Tap an underlined word to hear it, see what it means, break it into syllables or translate it (capitalised words are not underlined; at harder reading levels only longer or rarer words are).
- Voice commands on the story page: the child taps the microphone and says “next page”, “go back”, “read to me” or “stop”, in any of the 8 app languages. Signed-in accounts only. One short clip per tap (up to 7 seconds), the same page limits as the buttons, and a clip with no speech in it is not sent (where the browser can measure sound). The clip goes to Cloudflare Workers AI for speech-to-text, for every account, is not sent to OpenAI, and is not stored by Time2Read.
- A read-aloud coach listens as the child reads a sentence and gives feedback (5 sentences a day free, unlimited on Premium).
- Parents and teachers add their own vocabulary lists and the stories weave every word in: up to 10 words for any story on every plan, highlighted as the child reads, and a saved list for each child that goes into every story on Premium.
- Grade-level quizzes after reading check 8 skills, from sight words and phonics to the big picture, plus vocabulary mini-games (Premium).
- A parent dashboard shows reading habit, comprehension by skill, vocabulary and game results for each child.
- Readers earn points, badges and progress towers as they read (kept for the session on the free plan).
- One adult account can hold up to 40 child profiles.
- Schools get their own reading workspace: teachers run their classes, school administrators see every class in their school, and records stay inside that school.
- Teachers import a class roster from a spreadsheet (CSV); every child imports, whatever the grade: TK is read as Pre-K, and 11th, 12th and ungraded children are kept with the grade not recorded (stories go up to 10th grade). They record reading sessions and dated level and quiz checks, and see class and student growth reports.
- A classroom reading profile can be linked to a roster child, so its in-app reading and quiz results show in the class view, kept apart from teacher records.
- School accounts run on a stricter privacy lane: they have no pictures yet. On every account, story pages and quizzes go to Cloudflare Workers AI, which does not train on or keep the text, with the reader's first name swapped for a stand-in; only when Workers AI fails or gives an unusable answer do they go to OpenAI's paid API, which does not train on it and keeps it up to 30 days to check for abuse. To describe a story picture (never on school accounts), Workers AI receives the story page's text with the reader's name replaced by a stand-in; other names on the page are sent as written; if it fails, no picture is made and that text is not sent to OpenAI. The finished description, with no names, goes to Runware, which draws the picture. Other names a child types, and text sent for spelling, translation or word meanings, go as written. To read a story or a tapped word aloud, every account uses Cloudflare's voice service (Workers AI), which receives the text with the reader's first name; Cloudflare states it does not keep it after answering or use it to train AI models. ElevenLabs is never called to read aloud, and the talking voice helper is switched off.
- Partner access codes: a code can lengthen the free trial (HOMESCHOOL15 gives 15 days) or switch on Premium with no card.
- Simple family plans: 3 free stories with no card, then Premium at $12.99/month or $99/year with a 7-day free trial.
- The app screens come in 8 languages: English, Arabic, Spanish, Chinese, Hindi, Portuguese, French and Urdu. Stories are in English.
- Parents give consent by email for under-13 accounts, and can download or delete their data from the account page.

## Claim matrix

| Capability | Evidence on main | Permitted description | Limit |
| --- | --- | --- | --- |
| Reading level | [grades.ts](../../supabase/functions/_shared/grades.ts), [child form](../../src/components/children/ChildForm.tsx), [reading-levels.md](../reading-levels.md) | School grade and Reads at, Pre-K-10th | All plans |
| Easier / harder | [readingLadder.ts](../../src/lib/readingLadder.ts), [story page](../../src/components/CleanStoryDisplay.tsx) | One grade per tap, Pre-K-10th | All plans; a parent lock stops it on Premium |
| Automatic step-up | [expertDifficultyManager.ts](../../src/services/expertDifficultyManager.ts) | After a completed session of at least 6 pages at 120+ words a minute, or 10 pages at 80+, the reader moves up one grade | Premium only, and only at Reads at 6th-10th. Pre-K-5th levels change only by the buttons, the parent, or the profile |
| Parent guardrails | [parent dashboard](../../src/components/ParentDashboard.tsx) | Lock difficulty; lowest allowed level | Enforced for Premium readers |
| Personalization | [personalization step](../../src/components/forms/steps/FormStep3Personalization.tsx) | Name, appearance, favorites, hobbies, special request, practice words | All plans |
| Pick 1 of 3 | [StoryChoices.tsx](../../src/components/story/StoryChoices.tsx), [storyChoices.ts](../../supabase/functions/_shared/storyChoices.ts) | "What happens next? Pick one!" with 3 choices | Premium only |
| Continuing stories | [story page](../../src/components/CleanStoryDisplay.tsx), [allowances](../../src/lib/freeStoryAllowance.ts) | New pages on demand; reader-shaped ending | Premium only; free is 3 stories and a 20-minute session |
| Illustrations | [image function](../../supabase/functions/runware-generate-image/index.ts), [feature lists](../../src/constants/featureLists.ts) | Story pictures on family accounts | Premium saves them with the story; none for school or class-linked accounts yet |
| Narration | [narration routing](../../src/services/narrationRouter.ts), [voice configuration](../../src/config/ttsConfig.ts), [PRICING.md](../PRICING.md) | Premium voice on Premium; device voice on free | Free: once per page. No guaranteed premium-voice capacity; device voice is the fallback |
| Word help | [word help](../../src/components/UnifiedInteractiveWord.tsx), [dictionary function](../../supabase/functions/word-dictionary) | Hear, meaning, syllables, translate | All plans |
| Voice commands | [StoryVoiceCommands.tsx](../../src/components/story/StoryVoiceCommands.tsx), [command words](../../src/lib/voice/storyVoiceCommands.ts), [voice-to-text](../../supabase/functions/voice-to-text) | Tap the microphone, say next page, go back, read to me or stop, in any of the 8 UI languages | All plans, signed in; needs a microphone. One clip per tap, up to 7 seconds; a clip with no speech in it is not sent (where the browser can measure sound). Same page limits as the buttons (free read-aloud once per page). The clip goes to Cloudflare Workers AI for speech-to-text, for every account, and is not sent to OpenAI; Time2Read keeps neither the recording nor the transcript |
| Read-aloud coach | [ReadAloudCoach.tsx](../../src/components/ReadAloudCoach.tsx), [voice-to-text](../../supabase/functions/voice-to-text) | Speech-to-text feedback on a read sentence | Free: 5 sentences a day; signed in. A clip with no speech in it is not sent (where the browser can measure sound). The clip goes to Cloudflare Workers AI for speech-to-text, for every account, is not sent to OpenAI, and is not stored by Time2Read |
| Vocabulary lists | [practice words](../../supabase/functions/_shared/practiceWords.ts), [story form](../../src/components/forms/steps/FormStep3Personalization.tsx), [parent dashboard](../../src/components/ParentDashboard.tsx) ("Teacher Word List"), [story page merge](../../src/components/CleanStoryDisplay.tsx) | Words for one story (up to 10) must appear in it, are highlighted, and feed that story's quiz; a saved list per child (or a default for all children) joins every story | Per-story words: every plan. Saved list: Premium only. Quizzes: Premium only |
| Quizzes and games | [quiz](../../src/components/ComprehensionQuiz.tsx), [quiz function](../../supabase/functions/generate-quiz), [session end](../../src/pages/SessionEnded.tsx), [MiniGames.tsx](../../src/components/MiniGames.tsx) | Grade-level quiz on 8 skills; mini-games | Premium only |
| Family progress | [per-child progress](../../src/hooks/useChildProgressData.ts), [parent dashboard](../../src/components/ParentDashboard.tsx) | Reading habit, comprehension, vocabulary, game results | Vocabulary and saved-story totals are account-level, not per child. Use does not establish proficiency |
| Rewards | [story page](../../src/components/CleanStoryDisplay.tsx), [progress towers](../../src/components/ModernProgressTowers.tsx) | Points, badges, progress towers, level-up message | Free: this session only |
| Child profiles | [useChildProfiles.ts](../../src/hooks/useChildProfiles.ts) | Up to 40 per adult account | Children are profiles, not logins |
| School workspace | [/schools page](../../src/pages/Institutions.tsx), [institutions.sql](../../supabase/migrations/20261031050519_institutions.sql), [phase-8-institutions.md](../phase-8-institutions.md) | Assigned-class teachers, school-scoped admins, classes, records | Live on main since PR #130 (merged 31 Oct 2026). Each school and its first admin are set up by us, not self-service |
| School sample class | [/schools/sample page](../../src/pages/SampleClass.tsx), [sample data](../../src/data/sampleClass.ts) | Eight invented children and the records a school sees, labelled as invented on every view and printed page; nothing is saved or read from the database | Open to anyone, no sign-in |
| School roster | [CSV and ClassLink](../../src/lib/institutions/api.ts), [roster function](../../supabase/functions/institution-roster), [roster rules](../../supabase/functions/_shared/institutionRoster.ts) | CSV import up to 1000 rows; every child imports, whatever the grade: TK is read as Pre-K, 11th, 12th and ungraded are kept with the grade not recorded (stories stop at 10th grade); imports only add children, never delete; no student logins created | ClassLink (OneRoster): built, awaiting first school connection; not yet live with any school. Stores first name and last initial only. No paid rostering service |
| School reports | [report.ts](../../src/lib/institutions/report.ts) | Minutes, sessions, dated levels and skills, paired coverage, question-weighted class percentages | Observational only; no causal or efficacy claim |
| App reading in class view | [app reading migration](../../supabase/migrations/20261031210000_institution_app_reading.sql) | A profile on the teacher's own account linked to a roster child | Home family accounts are never linked; nothing before the link is copied |
| School privacy lane | [privacyLane.ts](../../supabase/functions/_shared/privacyLane.ts), [guard](../../src/test/guards/school-privacy-lane.test.ts) | Pictures off; the reader's name masked in story and quiz requests; text on Workers AI, OpenAI's paid API only when Workers AI fails | School accounts only |
| Access codes | [code rules](../../supabase/functions/_shared/accessCodeRules.ts), [redeem function](../../supabase/functions/redeem-access-code/index.ts) | Longer trial or Premium with no card | One code trial per account |
| Family plans | [PRICING.md](../PRICING.md), [checkout](../../supabase/functions/create-checkout/index.ts) | 3 free stories; $12.99/month or $99/year; 7-day trial | No institutional seat checkout |
| Languages | [UI resources](../../src/i18n/config.ts), [story languages](../../src/constants/storyLanguages.ts) | UI in 8 languages | Stories English only |
| Kindle book companion | [BookCompanion.tsx](../../src/pages/BookCompanion.tsx) | A page printed inside our own Kindle book that offers a free story at the reader's level | Our own books only; not a library or partner integration |
| Consent and data rights | [consent function](../../supabase/functions/verify-parental-consent/index.ts), [export](../../src/components/DataExportButton.tsx), [deletion](../../src/components/AccountDeletion.tsx) | Parent email consent; data download; account deletion | Not a legal conclusion; see [privacy summary](privacy-security.md) |

## Do not imply

These are not built. Describe them only as planned, never as available:

- Single sign-on (SSO) or student sign-in of any kind; children never log in.
- A live roster connection or live data exchange with any roster system. The ClassLink connection is built and awaiting its first school connection; until a school is connected it is not live. No paid rostering service is used.
- Automatic copying of home family accounts into school reports.
- Library-card sign-in, library portals or branch licensing.
- District-wide dashboards, consolidated cross-school reporting or district provisioning.
- Institutional billing, seat checkout or purchase-order invoicing.
- A sponsor or partner reporting portal.
- Automatic school export or retention workflows; self-service school sign-up.
- Stories in any language other than English.
- Automatic step-up for Free readers or for Reads at Pre-K-5th.

Never claim reading gains, grade jumps or test-score changes. Never make medical,
clinical or dyslexia claims. Never use "no screens" or anti-AI framing: this is a
device-based product that uses AI. There are no customers, testimonials, adoption
statistics, certifications or validated learning gains to cite. Commercial bands
and rollout timing in this packet are proposals. Review the
[privacy evidence](../privacy/sales-review.md) before sharing security answers.
Recheck this page against main before calling anything new available.
