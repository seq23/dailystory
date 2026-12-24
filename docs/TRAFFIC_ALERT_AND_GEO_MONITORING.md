# Traffic Alert & Geo Monitoring System

**Last Updated:** 2026-04-10  
**Status:** ✅ Fully Operational

## Overview

Automated monthly traffic monitoring that detects anomalies and sends email alerts with cost breakdowns and anonymous geographic data. Designed to be zero-noise: **only sends when something is unusual**.

## Components

### 1. Traffic Alert Edge Function (`traffic-alert`)

**Schedule:** 1st of every month at 9:00 AM UTC via `pg_cron`  
**Email:** `privacy@time-2-read.com`

#### Alert Triggers (any one triggers an email)
| Trigger | Threshold |
|---------|-----------|
| Daily session average | ≥ 50 |
| Traffic spike | ≥ 3× baseline (prior 30-day window) |
| Traffic drop | ≥ 80% below baseline |
| Estimated AI costs | ≥ $100 cumulative |

#### Email Contents
- **Alert summary** — which triggers fired
- **Session comparison** — current vs baseline 30-day windows with daily averages
- **AI cost breakdown** — by provider (OpenAI, Runware, ElevenLabs, Resend) and by call type (story_generation, image_generation, email_send, etc.)
- **Top 15 locations** — city, state/region, country detail from anonymous geo tracking

### 2. Anonymous Geo Tracking (Zero-PII)

**Table:** `daily_country_stats`  
**Source:** Cloudflare CDN headers (`cf-ipcountry`, `cf-ipregion`, `cf-ipcity`)

- **No IPs stored** — only country, region, city as text
- **Aggregated daily** — e.g., "5 requests from US, California, Los Angeles on Apr 10"
- **Fire-and-forget** — logged non-blocking on every AI story generation call
- **Logged from:** `generate-adaptive-story` edge function

#### Table Schema
| Column | Type | Description |
|--------|------|-------------|
| stat_date | date | Day of the aggregation |
| country | text | Country name from Cloudflare |
| region | text | State/region from Cloudflare |
| city | text | City from Cloudflare |
| request_count | integer | Number of requests for this combo on this day |

### 3. Daily Usage Stats

**Table:** `daily_usage_stats`

Tracks AI call volume by operation type for cost estimation.

| Column | Type | Description |
|--------|------|-------------|
| stat_date | date | Day of the aggregation |
| operation_type | text | e.g., story_generation, image_generation, tts |
| call_count | integer | Number of calls |
| total_input_tokens | integer | Input tokens used |
| total_output_tokens | integer | Output tokens used |
| estimated_cost | numeric | Estimated cost in USD |
| provider | text | e.g., openai, runware, elevenlabs |

### 4. Schedule

`.github/workflows/ops-reports.yml` runs it on the 1st of every month at 04:00 CT with the
`x-ops-secret` header (`OPS_CRON_SECRET`). The function refuses every other caller (403), and
refuses everyone (503, NAMED STOP) when the secret is not set. The old pg_cron job, which sent
the public anon key, was unscheduled on 23 Nov 2026.

## Security & Privacy

- **RLS:** Both tables are service-role-only (no client access)
- **Zero PII:** No IPs, user IDs, or personal data in geo stats
- **Cloudflare headers:** Provided by CDN infrastructure, not collected from users
- **Data retention:** Follow standard cleanup policies

## Testing

Invoke manually to test:
```bash
gh workflow run ops-reports.yml -R seq23/dailystory -f report=traffic-alert
```

If no thresholds are exceeded, returns `alert_sent: false` with current stats.

## File References

- `supabase/functions/_shared/costLogger.ts` — Shared fire-and-forget cost logging utility
- `supabase/functions/traffic-alert/index.ts` — Alert logic & email builder
- `supabase/functions/generate-adaptive-story/index.ts` — Geo logging (fire-and-forget)
- `supabase/migrations/*_enable_pg_cron.sql` — Extension enablement
- `supabase/migrations/*_schedule_monthly_traffic_alert.sql` — Cron job

## Cost Tracking Coverage

All cost-incurring edge functions log to `cost_tracking` via the shared `costLogger.ts` utility:

| Function | Provider | Operation Type |
|----------|----------|---------------|
| `generate-adaptive-story` | openai | story_generation |
| `elevenlabs-tts` | elevenlabs | tts |
| `elevenlabs-tts-smart` | elevenlabs | tts |
| `runware-template-cd` | runware | image_generation |
| `runware-template-ab` | runware | image_generation |
| `runware-generate-image` | runware | image_generation (fallback) |
| `ai-visual-scene-creator` | openai | scene_description |
| `correct-spelling` | openai | spelling_correction |
| `translate-universal` | openai | translation_to/from_english |
| `word-dictionary` | openai | word_definition |
| `voice-to-text` | workers-ai | speech_to_text |
| `generate-fallback-images` | openai | image_generation (deprecated) |
| `traffic-alert` | resend | email_send |
| `notify-data-breach` | resend | email_send |
