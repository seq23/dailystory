/**
 * Shared fire-and-forget cost logger for all edge functions.
 * Usage:
 *   import { logCost } from '../_shared/costLogger.ts';
 *   logCost(supabaseClient, { ... });
 *
 * Never throws. Never blocks. Logs errors to console only.
 */

export interface CostEntry {
  sessionId: string;
  provider: 'openai' | 'runware' | 'elevenlabs' | 'resend' | 'workers-ai' | 'lovable-gateway';
  operationType: string;
  modelUsed: string;
  cost: number;
  inputTokens?: number;
  outputTokens?: number;
  apiEndpoint?: string;
  pricingModel?: string;
  quantityUsed?: number;
  unitCost?: number;
  userId?: string | null;
}

export function logCost(supabase: any, entry: CostEntry): void {
  if (!supabase) return;
  supabase.from('cost_tracking').insert({
    session_id: entry.sessionId,
    user_id: entry.userId ?? null,
    provider: entry.provider,
    operation_type: entry.operationType,
    model_used: entry.modelUsed,
    cost: entry.cost,
    input_tokens: entry.inputTokens ?? 0,
    output_tokens: entry.outputTokens ?? 0,
    api_endpoint: entry.apiEndpoint ?? null,
    pricing_model: entry.pricingModel ?? 'tokens',
    quantity_used: entry.quantityUsed ?? 0,
    unit_cost: entry.unitCost ?? 0,
  }).then(() => {}).catch((e: any) => console.warn('💰 Cost log failed:', e?.message));
}

/**
 * Text cost in USD per million tokens, by the route that wrote the answer
 * (./storyTextProvider.ts TEXT_CHAIN):
 *  - workers-ai: Gemma 4 26B, $0.10 in / $0.30 out (Workers AI models API, read 4 Dec 2026).
 *  - openai: GPT-6 Luna, $0.10 in / $0.50 out (developers.openai.com model page, read 5 Dec 2026).
 */
export const TEXT_PRICES_PER_MILLION = {
  "workers-ai": { input: 0.1, output: 0.3 },
  openai: { input: 0.1, output: 0.5 },
} as const;

/** The cost in USD of one text answer, priced by the route that wrote it. */
export function estimateTextCost(provider: keyof typeof TEXT_PRICES_PER_MILLION, inputTokens: number, outputTokens: number): number {
  const p = TEXT_PRICES_PER_MILLION[provider];
  return (inputTokens / 1_000_000) * p.input + (outputTokens / 1_000_000) * p.output;
}
