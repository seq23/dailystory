# Vendor Data Processing Agreement (DPA) Tracker

**Document Version:** 2.0  
**Last Updated:** 2026-12-05  
**Owner:** Spry VSL LLC — Legal/Compliance  
**Contact:** privacy@time-2-read.com  
**Review Cycle:** Annual or upon vendor changes

---

## Purpose

This document tracks the status of Data Processing Agreements (DPAs) with all third-party vendors who process data on behalf of Time-2-Read. DPAs are required under GDPR Article 28.

---

## Vendor DPA Status Matrix

| Vendor | Purpose | Data Processed | DPA Status | DPA URL |
|--------|---------|----------------|------------|---------|
| **Supabase** | Database, Auth, Edge Functions | User accounts, profiles, reading data, child profiles | ✅ Signed | [Supabase DPA](https://supabase.com/legal/dpa) |
| **Stripe** | Payment Processing | Email, payment info, subscription data | ✅ Signed | [Stripe DPA](https://stripe.com/dpa) |
| **OpenAI** | Story text only when Workers AI fails or gives an unusable answer | Story prompts and quizzes with the reader’s name replaced, and text to spell, translate or define, only when Workers AI fails or gives an unusable answer, through OpenAI’s paid API with storage off; OpenAI does not train on API data and keeps it up to 30 days for abuse monitoring (no zero data retention); no voice clips since December 24, 2026 (home accounts’ clips went to OpenAI until that day) | ✅ Signed | [OpenAI DPA](https://openai.com/policies/data-processing-agreement) |
| **Resend** | Email Delivery | Email addresses, transactional email content | ✅ Signed | [Resend DPA](https://resend.com/legal/dpa) |
| **Cloudflare** | Hosting, CDN, DDoS Protection | IP addresses, request metadata | ✅ Signed | [Cloudflare DPA](https://www.cloudflare.com/cloudflare-customer-dpa/) |
| **GitHub** | Source Code, CI/CD | Source code only (no user data) | ✅ Signed | [GitHub DPA](https://github.com/customer-terms/github-data-protection-agreement) |
| **ElevenLabs** | No reader feature since December 2026; administrators’ voice tools only | Nothing new from any reader: reading aloud moved from ElevenLabs to Cloudflare Workers AI and the talking voice helper is switched off. Sent before those changes: for home accounts (until December 23, 2026) and for linked and school accounts (until December 5, 2026), story text (including the child’s first name when the story used it) and words and explanations a reader tapped to hear; for signed-in accounts that used voice mode (until December 23, 2026), what the reader said, the words they asked about and, in some conversations, the story’s title, which can include the reader’s first name. The voice helper ran on Anthropic’s Claude through ElevenLabs, with backups from Google, Anthropic or OpenAI. ElevenLabs deletes the text of those voice conversations after 30 days. A record that each call happened stays, and deleting an account does not remove it. A parent or school can ask us to delete those call records, and any story text sent until December 23, 2026 that we can trace to the child, by writing to privacy@time-2-read.com | ⏳ In progress | [ElevenLabs DPA](https://elevenlabs.io/dpa) |
| **Runware** | AI Image Generation | The picture scene and the reader’s avatar look, age and favorite color; never a name | ⏳ In progress | [Runware Terms](https://runware.ai) |
| **Anthropic** | Was the voice helper’s model (Claude), through ElevenLabs | No direct call since 22 Nov 2026; received voice-mode text through ElevenLabs until the voice helper was switched off in December 2026. Nothing new from any reader | ⏳ In progress | [Anthropic DPA](https://www.anthropic.com/legal/dpa) |

---

The public list, with exactly what each vendor receives, is [/subprocessors](https://time-2-read.com/subprocessors); its badges come from `src/data/subprocessors.ts`, which a test (`src/test/guards/subprocessors-page.test.tsx`) holds equal to the status column above and to the table below. A status change goes in both places in the same PR.

---

## Other vendors on /subprocessors

Vendors outside the nine above, each checked against the vendor's live legal page on 22 Nov 2026. OpenRouter was removed on 5 Dec 2026: no code calls it; children’s text goes to Cloudflare Workers AI, and, only when it fails or gives an unusable answer, to OpenAI’s paid API. A "DPA signed" status here links the page that makes it so. These are not counted in the 9 above.

| Vendor | What we send | Status | Source |
|--------|--------------|--------|--------|
| **Cloudflare Workers AI** | Story prompts and quizzes with the reader’s name replaced; text a reader asks to spell, translate or define, as written (first route; OpenAI only when it fails or gives an unusable answer, 5 Dec 2026); the finished story read aloud, including the reader’s first name when the story uses it, and words and explanations a reader taps to hear (5 Dec 2026); a story page’s text, with the reader’s saved name replaced by a stand-in, to write the picture description (never on school accounts); short voice clips from every account (home accounts since December 24, 2026) after a tap on the microphone, to turn them into text | DPA signed (Cloudflare) | [Cloudflare Customer DPA](https://www.cloudflare.com/cloudflare-customer-dpa/) (v6.4, April 2026): covers all Cloudflare cloud services under the same account and Self-Serve Subscription Agreement as the hosting row above |
| **ClassLink** | Nothing: we read a school’s rosters from ClassLink (GET requests only) | School’s provider (district DPA) | [ClassLink privacy](https://www.classlink.com/company/privacy); the district contracts with ClassLink, and our only call is `supabase/functions/_shared/institutionRoster.ts` |
| **Free Dictionary API** | One word, with no account details; a reader’s or account’s name is never sent | No personal data sent | [`supabase/functions/_shared/wordFallback.ts`](../../supabase/functions/_shared/wordFallback.ts) and `word-dictionary/index.ts` (names answered without any outside call) |

---

## DPA Status Legend

| Status | Description |
|--------|-------------|
| ✅ Signed | DPA executed or accepted (standard terms) |
| ⏳ In progress | Not yet signed or accepted |
| ⚠️ Review Needed | DPA exists but requires update or renewal |
| ❌ Not Available | Vendor does not offer DPA |

---

## Vendor Risk Tiering

| Tier | Vendors | Criteria |
|------|---------|----------|
| **High Risk** (stores personal data) | Supabase, Stripe, Resend | Direct access to PII |
| **Medium Risk** (processes content we send) | OpenAI, Anthropic, ElevenLabs, Runware | Receives prompts, text or picture scenes. ElevenLabs gets nothing new from readers since December 2026 and keeps what it was sent before (Cloudflare Workers AI reads to every account); Runware keeps images up to 7 days |
| **Low Risk** (infrastructure only) | Cloudflare, GitHub | No direct user data processing |

---

## Action Items

### Completed

6 of 9 vendor DPAs are signed or accepted (standard API terms): Supabase, Stripe, OpenAI, Resend, Cloudflare, GitHub.

### In progress

- [ ] ElevenLabs
- [ ] Runware
- [ ] Anthropic (no direct call by the code; nothing new since the voice helper was switched off in December 2026)

### Annual Review

- [ ] Verify all DPAs are current
- [ ] Check for subprocessor changes
- [ ] Review data transfer mechanisms (SCCs if applicable)
- [ ] Update security certifications

---

## DPA Request Template

```
Subject: Data Processing Agreement Request - Time-2-Read

Dear [Vendor] Legal Team,

Time-2-Read (time-2-read.lovable.app) uses [Vendor Product] to [describe purpose].

Under GDPR Article 28, we require a Data Processing Agreement to document
our data protection responsibilities.

Please provide:
1. Your standard DPA for signing
2. List of subprocessors
3. Data location and transfer mechanisms
4. Security certifications

Company: Spry VSL LLC
Contact: privacy@time-2-read.com

Thank you,
Compliance Team
Time-2-Read
```

---

*This document is maintained by the Compliance Team and reviewed whenever vendors are added, removed, or change their data processing practices.*
