// Stops an account's billing BEFORE the account is deleted (23 Dec 2026). Deleting used to leave
// the Stripe subscription running: the parent kept being charged with no account to cancel from.
//
// Anything it cannot be sure of is `ok: false`, and the caller then deletes nothing. No refunds,
// no final invoice, no credit: it only stops what would charge again.
// Stripe: docs.stripe.com/api/subscriptions/cancel, /checkout/sessions/expire.
// Pure (no imports), so vitest and deno both load it. Tests: src/test/edge/delete-stops-billing.test.ts.

interface Sub {
  id: string;
  status: string;
  customer: string | { id: string };
  metadata?: Record<string, string> | null;
}
interface Session {
  id: string;
  status?: string | null;
  metadata?: Record<string, string> | null;
  subscription?: string | { id: string } | null;
}
interface Page<T> {
  data: T[];
  has_more?: boolean;
  next_page?: string | null;
}

// The Stripe calls this needs, typed loosely so the SDK and the test stub both fit.
export interface BillingStripe {
  subscriptions: {
    list(args: { customer: string; status: "all"; limit: number; starting_after?: string }): Promise<Page<Sub>>;
    search(args: { query: string; limit: number; page?: string }): Promise<Page<Sub>>;
    retrieve(id: string): Promise<Sub>;
    cancel(id: string, args: { invoice_now: boolean; prorate: boolean; cancellation_details: { comment: string } }): Promise<Sub>;
  };
  checkout: {
    sessions: {
      list(args: { status: "open"; limit: number; starting_after?: string }): Promise<Page<Session>>;
      retrieve(id: string): Promise<Session>;
      expire(id: string): Promise<Session>;
    };
  };
}

export interface BillingAccount {
  userId: string;
  /** subscribers.stripe_customer_id and .stripe_livemode on this account's own row. */
  storedCustomerId: string | null;
  storedLivemode: boolean | null;
}

/** Both throw when the answer cannot be had. */
export interface OtherAccounts {
  /** True when another account's subscribers row records this customer. */
  recordsCustomer(customerId: string): Promise<boolean>;
  exists(userId: string): Promise<boolean>;
}

export type StopResult = { ok: true; cancelled: string[] } | { ok: false; cancelled: string[]; reason: string };

/** Written on every cancel made here, so stripe-webhook knows no account is left to update. */
export const ACCOUNT_DELETED_COMMENT = "account_deleted";

const ENDED = new Set(["canceled", "incomplete_expired"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id ?? "");

/** "No such customer". A live customer asked for with a test key is NOT that: it is still charging. */
function isMissing(e: unknown): boolean {
  const err = e as { code?: string; statusCode?: number; message?: string } | null;
  if (/exists in live mode/i.test(err?.message ?? "")) return false;
  return err?.code === "resource_missing" || err?.statusCode === 404;
}

export async function stopBilling(
  stripe: BillingStripe,
  secretKey: string | undefined,
  account: BillingAccount,
  others: OtherAccounts,
): Promise<StopResult> {
  const cancelled: string[] = [];
  try {
    if (!secretKey) throw new Error("STRIPE_SECRET_KEY is not set");
    if (account.storedLivemode === true && !/^(sk|rk)_live_/.test(secretKey)) {
      throw new Error("A live account cannot be cancelled with a key that is not live");
    }
    const { userId } = account;
    // The id goes inside a Stripe search query: only a real uuid is ever put there.
    if (!UUID.test(userId)) throw new Error("Account id is not a uuid");
    const found = new Map<string, Sub>();

    // 1. A checkout page still open could start a subscription after the account is gone.
    let after: string | undefined;
    do {
      const page = await stripe.checkout.sessions.list({ status: "open", limit: 100, ...(after ? { starting_after: after } : {}) });
      for (const session of page.data) {
        if (session.metadata?.user_id !== userId) continue;
        try {
          await stripe.checkout.sessions.expire(session.id);
        } catch (e) {
          // Paid or timed out while we worked.
          const now = await stripe.checkout.sessions.retrieve(session.id);
          if (now.status === "complete" && now.subscription) {
            const started = await stripe.subscriptions.retrieve(idOf(now.subscription));
            found.set(started.id, started);
          } else if (now.status !== "expired") throw e;
        }
      }
      after = page.has_more ? page.data[page.data.length - 1]?.id : undefined;
    } while (after);

    // 2. Every subscription on the customer this account's own row records.
    const customer = (account.storedCustomerId ?? "").trim();
    if (customer) {
      let last: string | undefined;
      do {
        let page: Page<Sub>;
        try {
          page = await stripe.subscriptions.list({ customer, status: "all", limit: 100, ...(last ? { starting_after: last } : {}) });
        } catch (e) {
          if (!isMissing(e)) throw e;
          break;
        }
        for (const s of page.data) found.set(s.id, s);
        last = page.has_more ? page.data[page.data.length - 1]?.id : undefined;
      } while (last);
    }

    // 3. Every subscription create-checkout tagged with this account, whatever customer it is on.
    let next: string | undefined;
    do {
      const page = await stripe.subscriptions.search({ query: `metadata['user_id']:'${userId}'`, limit: 100, ...(next ? { page: next } : {}) });
      for (const s of page.data) if (!found.has(s.id)) found.set(s.id, s);
      next = page.has_more ? page.next_page ?? undefined : undefined;
    } while (next);

    for (const sub of found.values()) {
      if (ENDED.has(sub.status)) continue;
      const owner = sub.metadata?.user_id;
      if (owner !== userId) {
        // On our customer but not tagged as ours: never stop another family's billing.
        if (owner) {
          if (await others.exists(owner)) continue;
        } else if (await others.recordsCustomer(idOf(sub.customer))) {
          throw new Error(`Cannot tell whose subscription ${sub.id} is: another account records its customer`);
        }
      }
      try {
        const done = await stripe.subscriptions.cancel(sub.id, {
          invoice_now: false,
          prorate: false,
          cancellation_details: { comment: ACCOUNT_DELETED_COMMENT },
        });
        if (done.status !== "canceled") throw new Error(`Stripe answered ${done.status} after cancelling ${sub.id}`);
        cancelled.push(sub.id);
      } catch (e) {
        // Already cancelled (a second run: Stripe's search can lag a minute behind) is done.
        const now = await stripe.subscriptions.retrieve(sub.id);
        if (!ENDED.has(now.status)) throw e;
      }
    }
    return { ok: true, cancelled };
  } catch (e) {
    return { ok: false, cancelled, reason: e instanceof Error ? e.message : String(e) };
  }
}
