# GDPR Article 30 - Records of Processing Activities

**Document Version:** 1.0  
**Last Updated:** 2026-01-22  
**Data Controller:** Time2Read LLC  
**Contact Email:** privacy@time-2-read.com  
**Data Protection Officer:** [To be appointed if required]

---

## 1. Controller Information

| Field | Value |
|-------|-------|
| **Organization Name** | Time2Read LLC |
| **Address** | [Company Address] |
| **Country** | United States |
| **Contact Email** | privacy@time-2-read.com |
| **Website** | https://time-2-read.com |
| **Representative in EU** | [To be designated if required] |

---

## 2. Categories of Data Subjects

| Category | Description | Approximate Count |
|----------|-------------|-------------------|
| **Parent Users** | Adults who create accounts and manage child profiles | Active users |
| **Child Users (Under 13)** | Children whose profiles are created by parents (COPPA) | Subset of profiles |
| **Premium Subscribers** | Users with paid subscriptions | Paying customers |
| **Guest Users** | Anonymous trial users (minimal data) | Session-based only |

---

## 3. Processing Activities Register

### 3.1 User Authentication & Account Management

| Field | Description |
|-------|-------------|
| **Purpose** | User registration, login, password management |
| **Categories of Personal Data** | Email address, password (hashed), display name, avatar |
| **Legal Basis** | Contract (Art. 6(1)(b)) - necessary for service provision |
| **Source of Data** | Directly from data subject during registration |
| **Recipients** | Supabase (processor) |
| **Transfers to Third Countries** | USA (Supabase infrastructure) |
| **Transfer Safeguards** | Standard Contractual Clauses |
| **Retention Period** | Until account deletion + 30 days backup |
| **Technical Measures** | Password hashing, TLS encryption, RLS policies |

### 3.2 Child Profile Management (COPPA)

| Field | Description |
|-------|-------------|
| **Purpose** | Create personalized reading experiences for children |
| **Categories of Personal Data** | Display name, birth year/month, grade level, avatar, interests, parent email |
| **Categories of Data Subjects** | Children under 13 |
| **Legal Basis** | Consent (Art. 6(1)(a)) - Verifiable Parental Consent |
| **Source of Data** | Parent user creating profile |
| **Recipients** | Supabase (processor), Resend (COPPA notifications) |
| **Transfers to Third Countries** | USA |
| **Transfer Safeguards** | Standard Contractual Clauses |
| **Retention Period** | Until deleted by parent or account closure |
| **Technical Measures** | RLS (parent can only access own children), encryption |

### 3.3 Story Generation & Reading

| Field | Description |
|-------|-------------|
| **Purpose** | Generate personalized AI stories for reading practice |
| **Categories of Personal Data** | Reading preferences, grade level, interests, and the reader’s typed request; story and quiz prompts have the reader’s name replaced by a stand-in (other names typed into a request are sent as written); text a reader asks to spell, translate or define is sent as written to routes that do not train on it |
| **Legal Basis** | Contract (Art. 6(1)(b)) - service delivery |
| **Source of Data** | User preferences and profile |
| **Recipients** | Cloudflare Workers AI (story text, quizzes, word help, and a story page’s text to describe its picture), OpenAI through its paid API (the same text except the picture step, only when Workers AI fails or gives an unusable answer) (processors; text with the reader’s name replaced by a stand-in; text a reader asks to spell, translate or define, as written, to Workers AI or OpenAI only). OpenRouter is no longer called (5 Dec 2026); Anthropic is no longer called (22 Nov 2026); the Lovable AI Gateway is no longer called (23 Dec 2026). Full list: /subprocessors |
| **Transfers to Third Countries** | USA |
| **Transfer Safeguards** | The DPA each processor signed or accepted, as shown on /subprocessors |
| **Retention Period** | Prompts: Cloudflare Workers AI keeps no inputs or outputs after the request; OpenAI (only when Workers AI fails or gives an unusable answer) keeps API inputs and outputs up to 30 days for abuse monitoring, storage off, no zero data retention; Generated stories: until session ends or saved |
| **Technical Measures** | Story and quiz prompts have the reader’s name replaced by a stand-in; children’s text goes to Workers AI called directly (never through a logging gateway), and, only when it fails or gives an unusable answer, to OpenAI’s paid API called directly with storage off; function logs record lengths, not the text; session isolation |

### 3.4 Image Generation

| Field | Description |
|-------|-------------|
| **Purpose** | Generate illustrations for stories |
| **Categories of Personal Data** | The picture scene and the reader’s avatar look, age and favorite color; never a name |
| **Legal Basis** | Contract (Art. 6(1)(b)) |
| **Source of Data** | Derived from avatar settings |
| **Recipients** | Runware (processor) |
| **Transfers to Third Countries** | Europe / United States |
| **Transfer Safeguards** | Standard API Terms (DPA in progress) |
| **Retention Period** | Runware keeps generated images up to 7 days; saved pictures until the story is deleted |
| **Technical Measures** | No name in image prompts |

### 3.5 Voice/Text-to-Speech

| Field | Description |
|-------|-------------|
| **Purpose** | Read stories aloud to users |
| **Categories of Personal Data** | Story text, which includes the child’s first name when the story uses it, and words and explanations a reader taps to hear. The talking voice helper has been switched off since December 2026 |
| **Legal Basis** | Contract (Art. 6(1)(b)) |
| **Source of Data** | Generated story content |
| **Recipients** | Cloudflare Workers AI (processor) reads aloud for every account |
| **Transfers to Third Countries** | USA/EU |
| **Transfer Safeguards** | Cloudflare DPA; for what was sent to ElevenLabs before those changes (home accounts until December 23, 2026; linked and school accounts until December 5, 2026), its standard API terms (DPA in progress) |
| **Retention Period** | Time-2-Read stores no voice clips; generated narration audio is cached in our own storage (audio ElevenLabs made, for home accounts until December 23, 2026 and for linked and school accounts until December 5, 2026, is kept and no longer played); Cloudflare states that Workers AI keeps no inputs or outputs after the request; ElevenLabs deletes the text of voice-mode conversations held before December 23, 2026 after 30 days, a record that each call happened stays, and deleting an account does not remove it. Account deletion does not reach what ElevenLabs may still hold from when it was used (until December 23, 2026): voice-mode call records, and story text we can trace to the child, are deleted on written request to privacy@time-2-read.com. |
| **Technical Measures** | Encrypted in transit (TLS) |

### 3.6 Payment Processing

| Field | Description |
|-------|-------------|
| **Purpose** | Process subscription payments |
| **Categories of Personal Data** | Email, payment card details, billing address |
| **Legal Basis** | Contract (Art. 6(1)(b)) |
| **Source of Data** | Directly from data subject via Stripe checkout |
| **Recipients** | Stripe (independent controller for card data) |
| **Transfers to Third Countries** | USA/EU (Stripe regional processing) |
| **Transfer Safeguards** | Stripe DPA, PCI DSS compliance |
| **Retention Period** | Transaction records: 7 years (legal requirement) |
| **Technical Measures** | PCI DSS, we never see full card numbers |

### 3.7 Email Communications

| Field | Description |
|-------|-------------|
| **Purpose** | Transactional emails, COPPA notifications, parental consent |
| **Categories of Personal Data** | Email addresses, parent email addresses |
| **Legal Basis** | Contract (transactional), Legal Obligation (COPPA) |
| **Source of Data** | User registration, parent email field |
| **Recipients** | Resend (processor) |
| **Transfers to Third Countries** | USA |
| **Transfer Safeguards** | Resend DPA |
| **Retention Period** | Email logs: 30 days |
| **Technical Measures** | TLS encryption |

### 3.8 Analytics & Security Monitoring

| Field | Description |
|-------|-------------|
| **Purpose** | Service security, fraud prevention, incident response |
| **Categories of Personal Data** | IP addresses, user agents, event logs |
| **Legal Basis** | Legitimate Interest (Art. 6(1)(f)) - security |
| **Source of Data** | Automatically collected during service use |
| **Recipients** | Internal only (Supabase database) |
| **Transfers to Third Countries** | USA (Supabase) |
| **Transfer Safeguards** | Standard Contractual Clauses |
| **Retention Period** | Security logs: 90 days |
| **Technical Measures** | RLS, service role access only |

### 3.9 Reading Progress & Comprehension

| Field | Description |
|-------|-------------|
| **Purpose** | Track reading progress, vocabulary learning, quiz scores |
| **Categories of Personal Data** | Reading sessions, scores, time spent, vocabulary words |
| **Legal Basis** | Contract (Art. 6(1)(b)) - service feature |
| **Source of Data** | User activity during reading sessions |
| **Recipients** | None (internal processing only) |
| **Transfers to Third Countries** | USA (Supabase) |
| **Retention Period** | Until account deletion |
| **Technical Measures** | RLS - users access only own data |

---

## 4. Transfers to Third Countries

| Recipient | Country | Transfer Mechanism | Safeguards |
|-----------|---------|-------------------|------------|
| Supabase | USA | Standard Contractual Clauses | SOC 2 Type II |
| Stripe | USA/EU | Standard Contractual Clauses | PCI DSS, SOC 2 |
| OpenAI | USA | OpenAI DPA (SCCs where it provides them) | DPA signed |
| Resend | USA | Standard Contractual Clauses | DPA |
| ElevenLabs (what was sent before: home accounts until December 23, 2026; linked and school accounts until December 5, 2026) | USA/EU | Standard API Terms | DPA in progress |
| Runware | EU/USA | Standard API Terms | DPA in progress |
| Anthropic | USA | No direct call since 22 Nov 2026; received voice-mode text through ElevenLabs until the voice helper was switched off in December 2026 | DPA in progress |

---

## 5. Retention Schedule Summary

| Data Category | Retention Period | Deletion Method |
|---------------|-----------------|-----------------|
| User accounts | Until deletion request | Cascading delete |
| Child profiles | Until deleted by parent | Cascading delete |
| Reading sessions | Account lifetime | Deleted with account |
| Saved stories | Account lifetime | Deleted with account |
| Payment records | 7 years (legal) | Automated archival |
| Security logs | 90 days | Automated purge |
| Session data | 24 hours | Automated expiry |
| COPPA incidents | 3 years | Automated archival |

---

## 6. Technical and Organizational Measures

### Technical Measures
- [x] Encryption at rest (AES-256)
- [x] Encryption in transit (TLS 1.3)
- [x] Row Level Security (RLS) on all tables
- [x] Password hashing (bcrypt)
- [x] Session token management
- [x] Rate limiting on APIs
- [x] Input validation and sanitization
- [x] SQL injection prevention (parameterized queries)

### Organizational Measures
- [x] Privacy Policy published
- [x] Terms of Service published
- [x] COPPA compliance procedures
- [x] Incident Response Plan documented
- [x] Vendor DPA tracking
- [x] Employee access controls (service role only)
- [ ] Regular security audits (scheduled)
- [ ] Data Protection Impact Assessment (if required)

---

## 7. Data Subject Rights Procedures

| Right | Implementation | Response Time |
|-------|----------------|---------------|
| **Access (Art. 15)** | Export user data feature | 30 days |
| **Rectification (Art. 16)** | Self-service profile editing | Immediate |
| **Erasure (Art. 17)** | Account deletion feature | 30 days |
| **Restriction (Art. 18)** | Contact privacy@time-2-read.com | 30 days |
| **Portability (Art. 20)** | JSON export feature | 30 days |
| **Object (Art. 21)** | Contact privacy@time-2-read.com | 30 days |
| **Automated Decisions (Art. 22)** | N/A - no automated decision-making with legal effects | N/A |

---

## 8. Document History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-01-22 | Compliance | Initial creation |
| 1.1 | 2026-12-05 | Compliance | Story generation: Cloudflare Workers AI first, OpenAI paid API only when Workers AI fails or gives an unusable answer; OpenRouter removed |
| 1.2 | 2026-12-05 | Compliance | Reading aloud for linked and school accounts: Cloudflare Workers AI (Deepgram Aura-2, voice Cora) instead of ElevenLabs; home accounts unchanged |
| 1.3 | 2026-12-23 | Compliance | Reading aloud for home accounts moved from ElevenLabs to Cloudflare Workers AI; the talking voice helper switched off |

---

## 9. Review Schedule

This document must be reviewed:
- Annually (minimum)
- When new processing activities are added
- When new vendors/processors are engaged
- When there are significant changes to data flows
- Following any data protection incident

**Next Review Due:** 2027-01-22

---

*This document is prepared in accordance with GDPR Article 30 requirements and should be made available to supervisory authorities upon request.*
