# Time-2-Read — Customer Trust Package

**Prepared by:** Spry VSL LLC  
**Date:** March 2026  
**Contact:** privacy@time-2-read.com  
**Website:** https://time-2-read.lovable.app

---

## 1. Company Overview

Time-2-Read is an AI-powered children's reading platform that generates personalized, never-ending stories with illustrations and text-to-speech narration. Built by Spry VSL LLC (Delaware, USA).

**Our data philosophy:** Collect the minimum, protect it completely, never sell it.

---

## 2. Security Overview

### Infrastructure

| Layer | Provider | Certification |
|-------|----------|---------------|
| Hosting & CDN | Cloudflare Pages | SOC 2, ISO 27001 |
| Database & Auth | Supabase (AWS) | SOC 2 Type II |
| Payments | Stripe | PCI DSS Level 1 |
| Email | Resend | SOC 2 Type II |

### Security Controls

| Control | Status |
|---------|--------|
| Encryption in transit (TLS 1.2+) | ✅ Enforced |
| Encryption at rest (AES-256) | ✅ Via Supabase/AWS |
| Row Level Security (all 29 tables) | ✅ Enforced |
| API rate limiting | ✅ Enforced |
| Secret management (no secrets in code) | ✅ Enforced |
| WAF & DDoS protection | ✅ Via Cloudflare |
| Least privilege access | ✅ Enforced |
| MFA on infrastructure | ✅ Enforced |
| Security audit logging | ✅ Active |
| Automated data cleanup | ✅ Active |

### Data We Collect

| Category | Data | Notes |
|----------|------|-------|
| Account | Email, display name | Required for service |
| Preferences | Reading level, grade, interests | Personalizes stories |
| Child profiles | First name, grade level | No last names, no addresses |
| Usage | Reading sessions, progress | Internal analytics only |
| Payment | Email only | Card data handled entirely by Stripe |

### Data We Do NOT Collect

- Social Security numbers or government IDs
- Precise geolocation or GPS data
- Biometric data or voice recordings
- Health or medical information
- Browsing history outside our platform

---

## 3. Compliance Summary

| Framework | Status | Details |
|-----------|--------|---------|
| **GDPR** (EU) | ✅ Compliant | Full rights workflow (access, rectification, erasure, portability, restriction, objection). DPO contact: privacy@time-2-read.com. Lawful basis documented per data type. Breach notification within 72 hours. |
| **CCPA/CPRA** (California) | ✅ Compliant | Right to know, delete, correct, opt-out. We do not sell personal data. Non-discrimination policy. |
| **COPPA** (Children) | ✅ Compliant | Parental consent via verified email with token confirmation. Minimal child data collection. No behavioral advertising of minors. Automated PII detection in child inputs. |
| **FERPA** (Education) | ✅ Compliant | Student data ownership by school/district. Access controls documented. DPA available for school contracts. |
| **VCDPA / CPA / CTDPA** (U.S. States) | ✅ Covered | Substantively covered by GDPR + CCPA framework. |
| **SOC 2** | 🟡 83% Ready | Controls implemented. Formal audit planned when scale warrants. |

### Data Subject Rights Implementation

| Right | How It Works |
|-------|-------------|
| Access / Export | One-click JSON export of all user data |
| Deletion | Full cascading deletion across all tables |
| Rectification | Self-service via account settings |
| Restriction | Account freeze capability |
| Consent withdrawal | Granular consent management with audit trail |
| Breach notification | Automated logging, 72-hour notification target |

---

## 4. Subprocessor List

The complete current list, with exactly what each vendor receives, is [time-2-read.com/subprocessors](https://time-2-read.com/subprocessors). The tables below cover the vendors with a DPA on record.

### High Risk — Processes Personal Data

| Vendor | Purpose | Data Processed | Location | DPA |
|--------|---------|----------------|----------|-----|
| Supabase | Database, auth, backend | User accounts, profiles, reading data | US (AWS) | ✅ Signed |
| Stripe | Payment processing | Email, payment info | US | ✅ Signed |
| Resend | Email delivery | Email addresses, transactional content | US | ✅ Signed |

### Medium Risk — Processes What We Send

| Vendor | Purpose | Data Processed | Location | DPA |
|--------|---------|----------------|----------|-----|
| Cloudflare Workers AI | Story text, quizzes and word help (first route); reading aloud for linked and school accounts | Story prompts (age, grade, favorites, hobbies, typed request) and quizzes with the reader’s name replaced by a stand-in; text a reader asks to spell, translate or define, as written; for linked and school accounts, the finished story read aloud, including the reader’s first name when the story uses it, and words a reader taps to hear; not used for training, not kept after the request | Global | ✅ Signed (Cloudflare) |
| OpenAI | Story text, quizzes and word help only when Workers AI fails or gives an unusable answer; speech-to-text | The same story prompts and quizzes with the reader’s name replaced, and text to spell, translate or define, only when Workers AI fails or gives an unusable answer, through OpenAI’s paid API with storage off; OpenAI does not train on API data and keeps it up to 30 days for abuse monitoring (no zero data retention); voice clips after a tap on the microphone | US | ✅ Signed |
| Anthropic | No direct call since 22 Nov 2026; runs the ElevenLabs voice helper | Voice-mode text, through ElevenLabs | US | ⏳ In progress |
| ElevenLabs | Text-to-speech (home accounts); voice mode | Home accounts: story text, including the child’s first name when the story uses it, and words a reader taps; linked and school accounts: nothing for reading aloud; every signed-in account, in voice mode: what the reader says, and the words the reader asks about. The app does not send the story’s title, the story’s text or the reader’s saved name to the voice helper; “that word” is sent in place of a word that matches the saved name. A name said aloud near the microphone, a nickname or another form of the name can still reach the voice helper; the voice helper runs on Anthropic’s Claude through ElevenLabs (backups: Google, Anthropic, OpenAI); ElevenLabs keeps a text record of each conversation with no end date set | US | ⏳ In progress |
| Runware | Image generation | Picture scene and the reader’s avatar look, age and favorite color; never a name; generated images kept up to 7 days | EU/US | ⏳ In progress |

### Low Risk — Infrastructure Only

| Vendor | Purpose | Data Processed | Location | DPA |
|--------|---------|----------------|----------|-----|
| Cloudflare | Hosting, CDN, WAF | IP addresses, request metadata | Global | ✅ Signed |
| GitHub | Source code, CI/CD | Source code only (no user data) | US | ✅ Signed |

**Key:** Whichever service reads a story aloud receives the child’s first name when the story uses it: ElevenLabs on home accounts, Cloudflare Workers AI on linked and school accounts (since 5 Dec 2026; ElevenLabs is never called to read aloud for them, even when Workers AI fails); Runware never receives a name. Since 5 Dec 2026 story text, quizzes and word help are written by Cloudflare Workers AI, with the reader’s name replaced by a stand-in; other names typed into a request are sent as written. Text a reader asks to spell, translate or define is sent as written, so it may hold any name; Workers AI does not train on it or keep it after the request. When Workers AI fails or gives an unusable answer, the same request goes to OpenAI’s paid API with storage off: OpenAI does not train on API data and keeps it up to 30 days for abuse monitoring (no zero data retention). Only when both fail does the app serve its own backup story or quiz, leaves spelling as typed, shows no translation, and looks a word up in its own dictionary or the Free Dictionary API. To describe a story picture (never on school accounts), Workers AI receives the story page’s text with the reader’s name replaced by a stand-in; other names on the page are sent as written; if it fails, no picture is made and that text is not sent to OpenAI. OpenAI also receives voice clips.

---

## 5. Data Processing Agreement

We provide a standard DPA for enterprise and education customers covering:

- Scope of processing and data categories
- Processor obligations (confidentiality, security measures, breach notification)
- Full subprocessor transparency with change notification
- Data subject rights assistance
- Data retention and deletion terms
- Audit rights
- International transfer safeguards (Standard Contractual Clauses)

**To execute a DPA:** Contact privacy@time-2-read.com or see attached DPA template.

---

## 6. Data Retention

| Data Type | Retention | Method |
|-----------|-----------|--------|
| Active user data | Duration of account | Manual deletion available |
| Debug/diagnostic logs | 30 days | Automatic cleanup |
| Security audit logs | 90 days | Automatic cleanup |
| Inactive accounts | 3 years | Automatic anonymization |
| Post-termination | 30 days | Deletion or return on request |

---

## 7. Incident Response

We maintain a documented Incident Response Plan:

1. **Detect** — Security monitoring with risk classification
2. **Contain** — Account restriction, rate limiting, access revocation
3. **Assess** — Scope, affected data, severity
4. **Notify** — Within 72 hours per GDPR Article 33
5. **Remediate** — Root cause analysis, preventive measures
6. **Document** — Full incident record for audit trail

No data breaches have occurred to date.

---

## 8. For Educational Institutions

- DPA template available for school/district contracts
- FERPA compliance documented
- Student data ownership retained by school/district
- No advertising or profiling of student data
- Parental consent system with verified email confirmation
- Student data deletion within 30 days on request
- Security assessment documentation available

---

## 9. Frequently Asked Questions

**Q: Do you sell data?**  
A: No. We never sell, rent, or share personal data for advertising or marketing.

**Q: Where is data stored?**  
A: United States (Supabase on AWS). Application hosted on Cloudflare (global CDN).

**Q: Do AI providers retain user data?**  
A: Time-2-Read does not store voice clips. Cloudflare Workers AI writes story text and quizzes and answers word help; for linked and school accounts it also reads stories and tapped words aloud, including the reader’s first name when the story uses it. Cloudflare states that it does not use that content to train models and keeps inputs and outputs only as long as needed to answer the request (https://developers.cloudflare.com/workers-ai/platform/data-usage/). Only when Workers AI fails or gives an unusable answer does the same request go to OpenAI’s paid API with storage off. When a story picture is made (never on school accounts), Workers AI also receives the story page’s text with the reader’s name replaced by a stand-in; other names on the page are sent as written. OpenAI also turns short voice clips, recorded after a tap on the microphone, into text. OpenAI does not train on API data and states how long it keeps each kind of call on its API data controls page (https://developers.openai.com/api/docs/guides/your-data); Time-2-Read does not have its zero data retention. Story and quiz requests carry a stand-in in place of the reader’s saved name, whole, and for each word of it that has three letters or more. A one-letter name, a shorter word of a longer name used on its own (the “Al” of “Al Smith”), other names, and text a reader asks to spell, translate or define go as written. On home accounts ElevenLabs reads aloud: it receives story text, which includes the child’s first name when the story uses it, and the words a reader taps to hear. In voice mode it also receives what any signed-in reader says to the voice helper and the words the reader asks about, school and linked accounts included. The app does not send the story’s title, the story’s text or the reader’s saved name to the voice helper; “that word” is sent in place of a word that matches the saved name. A name said aloud near the microphone, a nickname or another form of the name can still reach the voice helper. Guests cannot start voice mode, and it does not start when the account type cannot be read. The voice helper runs on Anthropic’s Claude through ElevenLabs, with ElevenLabs’ backup models from Google, Anthropic or OpenAI. ElevenLabs keeps a text record of each voice conversation with no end date set, and deleting an account does not delete that record. Time-2-Read does not ask ElevenLabs for zero retention, so it keeps these as its own terms say. Runware, the picture maker, keeps generated images up to 7 days. See /subprocessors.

**Q: Can you sign our DPA?**  
A: Yes. Contact privacy@time-2-read.com.

**Q: Do you have SOC 2?**  
A: 83% of controls are implemented. Formal audit planned when scale warrants.

**Q: How do you handle deletion requests?**  
A: Full cascading deletion across all database tables, processed within 30 days.

**Q: What happens in a breach?**  
A: Detection → containment → notification within 72 hours → remediation → documentation.

---

## 10. Contact

**Privacy / Security / Compliance:**  
Email: privacy@time-2-read.com  
Company: Spry VSL LLC  

**Public legal pages:**  
- Privacy Policy: /privacy  
- GDPR Rights: /gdpr  
- CCPA Rights: /ccpa  
- Subprocessors: /subprocessors  
- Data Transfers: /data-transfers  

---

*This document is provided for enterprise and education procurement. For additional information, security questionnaire responses (125+ pre-answered), or to schedule a security review, contact privacy@time-2-read.com.*
