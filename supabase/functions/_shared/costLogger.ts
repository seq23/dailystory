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
 * Workers AI text cost in USD: Gemma 4 26B, $0.10 per million input tokens and $0.30 per
 * million output tokens (Workers AI models API, read 4 Dec 2026).
 */
export function estimateWorkersAiCost(inputTokens: number, outputTokens: number): number {
  return (inputTokens / 1_000_000) * 0.1 + (outputTokens / 1_000_000) * 0.3;
}
