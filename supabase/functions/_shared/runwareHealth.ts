/**
 * Runware (story pictures): can it make a picture right now, and if not, which one of a fixed
 * set of reasons. The reason is the only thing about a failure we store, log or return:
 * a provider message can echo the prompt, and a prompt can hold a child's words.
 */

export const RUNWARE_ENDPOINT = 'https://api.runware.ai/v1';

export type RunwareReason =
  | 'no-key'
  | 'bad-key'
  | 'out-of-credit'
  | 'rate-limited'
  | 'provider-down'
  | 'provider-slow'
  | 'provider-empty'
  | 'provider-error';

/** message = the reason plus, when known, the HTTP status and Runware's error code. */
export class RunwareFailure extends Error {
  constructor(public readonly reason: RunwareReason, detail = '') {
    super(detail ? `${reason} (${detail})` : reason);
    this.name = 'RunwareFailure';
  }
}

// deno-lint-ignore no-explicit-any
function failureFrom(status: number, body: any): RunwareFailure {
  const raw = body?.errors?.[0]?.code;
  const code = typeof raw === 'string' && /^[A-Za-z0-9_]{1,60}$/.test(raw) ? raw : '';
  const detail = [status === 200 ? '' : `HTTP ${status}`, code].filter(Boolean).join(' ');
  const as = (reason: RunwareReason) => new RunwareFailure(reason, detail);
  if (status === 401 || status === 403 || /apikey/i.test(code)) return as('bad-key');
  if (status === 402 || /insufficient|credit|balance/i.test(code)) return as('out-of-credit');
  if (status === 429) return as('rate-limited');
  if (status === 504) return as('provider-slow');
  if (status >= 500) return as('provider-down');
  return as('provider-error');
}

/** The reply body of a good answer; anything else is thrown as a RunwareFailure. */
// deno-lint-ignore no-explicit-any
export async function readRunware(response: Response): Promise<any> {
  const text = await response.text();
  // deno-lint-ignore no-explicit-any
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: judged by the status below.
  }
  if (!response.ok) throw failureFrom(response.status, body);
  if (!body || typeof body !== 'object') throw new RunwareFailure('provider-empty');
  if (body.errors?.length && !body.data?.length) throw failureFrom(response.status, body);
  return body;
}

export function asRunwareFailure(error: unknown): RunwareFailure {
  if (error instanceof RunwareFailure) return error;
  const name = (error as Error)?.name;
  return new RunwareFailure(name === 'AbortError' || name === 'TimeoutError' ? 'provider-slow' : 'provider-down');
}

export type RunwareHealth = { ok: true } | { ok: false; reason: RunwareReason };

/**
 * Free: asks for the account's own details, which needs a working key and shows the credit
 * left, and makes no picture. The reply also holds team emails and keys, so nothing from it
 * leaves this function.
 */
export async function checkRunware(
  apiKey: string | undefined,
  { minBalanceUsd, timeoutMs = 8000 }: { minBalanceUsd: number; timeoutMs?: number },
): Promise<RunwareHealth> {
  if (!apiKey?.trim()) return { ok: false, reason: 'no-key' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(RUNWARE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
      signal: controller.signal,
      body: JSON.stringify([
        { taskType: 'accountManagement', taskUUID: crypto.randomUUID(), operation: 'getDetails' },
      ]),
    });
    const balance = (await readRunware(response)).data?.[0]?.balance;
    if (typeof balance !== 'number') return { ok: false, reason: 'provider-error' };
    return balance < minBalanceUsd ? { ok: false, reason: 'out-of-credit' } : { ok: true };
  } catch (error) {
    return { ok: false, reason: asRunwareFailure(error).reason };
  } finally {
    clearTimeout(timer);
  }
}
