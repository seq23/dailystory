# Time2Read pricing

Decided by Sequoia, 25 Oct 2026. This file is read by code:
`src/test/guards/pricing-doc.test.ts` parses the block below and fails if
`supabase/functions/create-checkout/index.ts`, `src/lib/freeStoryAllowance.ts`
(`PLAN_PRICES`, used by PricingSection and StoryPaywall), PremiumUpgrade,
SubscriptionManager, the locale files or `public/llms.txt` say anything else,
or if `src/config/ttsConfig.ts` gives a tier a different voice than `free_voice` /
`premium_voice` below. `src/test/guards/seo-surfaces.test.ts` (blocking, merge gate) fails if
the homepage SoftwareApplication offer prices in `src/seo/schema.ts` differ from `PLAN_PRICES`.
Change the price here and in those places in the same PR.

```pricing
monthly_cents: 1299
annual_cents: 9900
monthly_label: $12.99
annual_label: $99
annual_savings: $57 (36%)
free_stories: 3
trial_days: 7
free_read_aloud_sentences_per_day: 5
code_HOMESCHOOL15_days: 15
previous_monthly_cents: 999
previous_annual_cents: 7900
free_voice: browser
premium_voice: elevenlabs
premium_fallback: browser
```

## What a family pays

| | |
|---|---|
| Free | 3 stories in total, no card. Stories come with pictures; they are not saved. No quizzes |
| Premium includes | Saved stories that keep their pictures, and the story quiz (owner, 24 Dec 2026). Premium is decided on the server (`supabase/functions/_shared/premiumPlan.ts`: paid, an active override, a school account or a site admin). A free account or a guest asking `generate-quiz` gets 402 `QUIZ_NOT_IN_PLAN` and no model is called; a plan that cannot be read gets 503 `PLAN_UNKNOWN`. The price did not change |
| Voice and read-aloud | Signed-in accounts only (her ruling 22 Nov 2026). Free account: voice commands and 5 read-aloud practice sentences a day (`READ_ALOUD_FREE_SENTENCES_PER_DAY`). Counted per the family's local day (the account's IANA zone, set from the browser, changeable once every 30 days). Premium: unlimited practice, meaning no daily practice count; the per-account paid-call ceiling every signed-in account has (`PAID_CALL_LIMITS.user`, 60 clips in 10 minutes, 600 a day: one sentence every 10 seconds for 100 minutes) stays as an abuse ceiling only a script reaches, so the price line is unchanged (decision 22 Nov 2026; raising it is new spend, hers to decide). Guests: neither; `voice-to-text` refuses them at the server |
| Premium monthly | **$12.99/month** |
| Premium yearly | **$99/year**: saves $57 (36%) against 12 x $12.99 = $155.88 |
| Trial | 7 days free, card taken up front, one trial per customer (a returning customer pays from day one) |
| Access codes | A code's own trial length replaces the 7 days. `HOMESCHOOL15` = 15 days. Codes live in `public.access_codes`; rules in `supabase/functions/_shared/accessCodeRules.ts` |

- **The amounts are sent inline** from create-checkout (`price_data`, 1299 / 9900 cents).
  Stripe price-id env overrides (`STRIPE_PRICE_MONTHLY` / `STRIPE_PRICE_ANNUAL`) are not
  read any more, so no stored Stripe Price can quietly win over this file.
  `STRIPE_PRODUCT_ID`, when set, only names the product the inline price hangs off.
- **Existing subscribers keep their price.** Stripe bills a subscription on the Price it was
  created with; nobody was migrated. Before 25 Oct 2026 the price was $9.99/month or $79/year.
  `sync-subscription-status` names the tier by billing interval, so old and new prices both
  show as Monthly/Annual Premium.

## Why $12.99 / $99

Market as of Oct 2026, from comparison sites (re-check before the next change):

| Learn-to-read apps | Monthly | Yearly |
|---|---|---|
| Reading Eggs (reading only) | $9.99 | $69.99 |
| Reading Eggs (reading + math) | $13.99 | $99.99 |
| Homer | – | about $79.99 |
| Hooked on Phonics | – | about $109.99–129.99 |
| Epic! | $13.99 | $84.99 |
| ABCmouse | $14.99 | $45–59.99 |
| Raz-Kids family licence | – | about $120–130 (no official public price) |

| Personalized AI story apps | Yearly |
|---|---|
| Oscar Stories | $39.99 |
| Scarlett Panda | $49 |
| Lullaby.ink | $59.99 |
| BedtimeStory.ai | about $99 |

- **Time2Read is both kinds of product.** It is a leveled learn-to-read tool (Dolch/Fry
  words, quizzes, the 20-minute reading timer, a parent dashboard) and a personalized AI
  story app. So it prices at the top of the learn-to-read band (Reading Eggs reading+math,
  Epic!), not with the cheaper bedtime-story apps.
- **The yearly plan stays about 36% off** (was 34%), so the annual pitch stays strong and
  sits right at the $99.99 of the closest comparable.

## Narration: who hears which voice

- **Free and guest readers hear the browser voice** (the device's own speechSynthesis): **$0**,
  for story pages, word help and coaching alike. `GUEST_TTS_PROVIDER: 'browser'`.
- **Premium readers hear Cora** (Cloudflare Workers AI, Deepgram Aura-2 English). "Premium" here is the paid
  status (a subscription or an active override, from `subscribers`), set in
  `AuthenticatedApp`; a signed-in account on its 3 free stories is not premium for the voice.
- **The server voice is for Premium, linked and school accounts** (and the site's admins);
  everyone else hears the browser voice. `premium_voice: elevenlabs` in the block above is the
  code's old name for this route.
- **Linked and school accounts hear Cora** (her pick 5 Dec 2026, "Cora works"):
  Cloudflare Workers AI, Deepgram Aura-2 English, voice `cora`, called directly on
  api.cloudflare.com, never through AI Gateway. The server decides by the account
  (`public.institution_ai_lane`, failing closed to school), whatever voice the browser asks for,
  and ElevenLabs is not called (home accounts too since 23 Dec 2026): when Workers AI fails or its key is missing,
  the page is read once in the browser voice, as below. Price: $0.03 per 1,000 characters on her
  Cloudflare account, logged as `cost_tracking` provider `cloudflare-workers-ai`. Code and route
  door: `supabase/functions/_shared/readAloudVoice.ts`.
- **When the server voice fails** (Workers AI down, its key missing, a slow answer), the page is
  read once in the browser voice: never silence, never two voices at once.
  One code path does this for every voice entry point: `src/services/narrationRouter.ts`.
- **Fallbacks are counted.** When the voice provider cannot speak, `elevenlabs-tts-smart`
  writes a zero-cost `cost_tracking` row (`operation_type 'tts_refused'`, reason in
  `api_endpoint`). The browser counts every fallback from the server voice: it keeps
  `t2r_narration_fallbacks` and fires `audio:fallback`.
  `.github/workflows/tts-usage-report.yml` runs after each Edge Functions deploy and on
  dispatch (no weekly schedule since 1 Nov 2026: nobody read the weekly numbers). It prints
  the refusal count, the characters generated and the credits the deployed key's account
  reports, then **passes quietly when narration is healthy and fails with a named reason**
  (`scripts/tts-usage-alert.mjs`) when the account has under 20% of its plan's characters
  left (`ELEVENLABS_CREDITS_LOW`), a refusal sent a child to the browser voice in the last
  7 days (`NARRATION_FELL_BACK`), or the credits cannot be read (`ELEVENLABS_CREDITS_UNREADABLE`).
- **Caches still apply first:** a persistent `tts-cache` in Supabase storage, then an
  in-memory last-known-good cache; at most 4,000 characters per request.

## What a story costs us

**Narration is Cora on Workers AI: $0.03 per 1,000 characters on her Cloudflare account.**
The figures below were measured before the move, on ElevenLabs.

Measured from `cost_tracking` on 25 Oct 2026 (all time, the numbers `get-cost-analytics`
reads):

| | Measured |
|---|---|
| Stories generated | 307 |
| All logged AI cost, every provider (at list rates) | $14.20, so **about $0.05 a story** |
| ElevenLabs calls / characters | 1,652 calls, 57,334 characters (about 35 characters a call: mostly words and short lines) |
| Sessions that used ElevenLabs | 18, so **about 3,200 characters a narrated session** |
| Last ElevenLabs generation | 22 Jun 2026; **0 characters this month** |
| ElevenLabs refusals logged | 0 (counted from 25 Oct 2026) |

- **Without narration a story costs about $0.02** (gpt-4o-mini text about $0.005,
  Runware illustrations at about $0.0011 an image, about $0.013 for 12 pages).
- Before the next price change, re-read the usage report. If narrated premium use grows
  past what she wants to spend, the lever is a monthly narration allowance; free readers
  already cost nothing to narrate.
