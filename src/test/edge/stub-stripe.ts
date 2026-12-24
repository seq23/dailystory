// Stands in for https://esm.sh/stripe in edge-function tests: answers from edgeState().stripe and
// records every call, so a test sees exactly which customer a function used. Never reaches Stripe.
import { edgeState, type StripeFake } from "./state";

function fake(): StripeFake {
  const s = edgeState();
  s.stripe ??= { customers: [], subscriptions: [], calls: [] };
  return s.stripe;
}

function call<T>(method: string, args: unknown, answer: (f: StripeFake) => T): Promise<T> {
  const f = fake();
  f.calls.push({ method, args });
  f.onCall?.(method);
  if (f.down) return Promise.reject(Object.assign(new Error("Stripe is unreachable"), { type: "StripeConnectionError" }));
  if (f.refuse?.includes(method)) return Promise.reject(Object.assign(new Error(`Stripe refused ${method}`), { type: "StripeInvalidRequestError", statusCode: 400 }));
  try {
    return Promise.resolve(answer(f));
  } catch (e) {
    return Promise.reject(e);
  }
}

const missing = (what: string) => Object.assign(new Error(`No such ${what}`), { code: "resource_missing", statusCode: 404 });

/** One page of rows, the way Stripe pages: after an id, at most `limit` (or the test's pageSize). */
function page<T extends { id: string }>(f: StripeFake, rows: T[], limit: number | undefined, after?: string) {
  const from = after ? rows.findIndex((r) => r.id === after) + 1 : 0;
  const size = Math.min(limit ?? 10, f.pageSize ?? Infinity);
  return { data: rows.slice(from, from + size), has_more: rows.length > from + size };
}

function found<T extends { id: string }>(rows: T[] | undefined, id: string, what: string): T {
  const row = rows?.find((r) => r.id === id);
  if (!row) throw missing(what);
  return row;
}

export default class Stripe {
  constructor(_key: string, _opts?: unknown) {}

  // The signature is Stripe's to check; a test sends the event itself.
  webhooks = { constructEventAsync: async (raw: string, _signature?: string, _secret?: string) => JSON.parse(raw) };

  customers = {
    retrieve: (id: string) => call("customers.retrieve", id, (f) => {
      const c = f.customers.find((x) => x.id === id);
      if (!c) throw Object.assign(new Error("No such customer"), { code: "resource_missing", statusCode: 404 });
      return c.deleted ? { id: c.id, deleted: true } : { id: c.id, email: c.email };
    }),
    list: (args: { email?: string; limit?: number }) => call("customers.list", args, (f) => ({
      data: f.customers.filter((c) => !c.deleted && (!args.email || c.email === args.email)).slice(0, args.limit ?? 10),
    })),
    create: (args: { email?: string; metadata?: Record<string, string> }) => call("customers.create", args, (f) => {
      const c = { id: `cus_new_${f.customers.length + 1}`, email: args.email ?? "" };
      f.customers.push(c);
      return c;
    }),
  };

  subscriptions = {
    search: (args: { query: string; limit?: number; page?: string }) => call("subscriptions.search", args, (f) => {
      const m = /^metadata\['user_id'\]:'([^']*)'$/.exec(args.query);
      const all = page(f, m ? f.subscriptions.filter((s) => s.metadata.user_id === m[1]) : [], args.limit, args.page);
      return { data: all.data.map((s) => ({ ...s })), has_more: all.has_more, next_page: all.has_more ? all.data[all.data.length - 1].id : null };
    }),
    list: (args: { customer: string; status?: string; limit?: number; starting_after?: string }) => call("subscriptions.list", args, (f) => {
      const unknown = f.unknownCustomers?.[args.customer];
      if (unknown) throw Object.assign(new Error(unknown), { code: "resource_missing", statusCode: 400 });
      const all = page(f, f.subscriptions.filter((s) => s.customer === args.customer && (!args.status || args.status === "all" || s.status === args.status)), args.limit, args.starting_after);
      return { data: all.data.map((s) => ({ ...s, items: { data: [{ id: "si_1", price: { id: "price_1", currency: "usd", product: "prod_1", recurring: { interval: "month" } } }] }, current_period_end: 1893456000 })), has_more: all.has_more };
    }),
    retrieve: (id: string) => call("subscriptions.retrieve", id, (f) => ({ ...found(f.subscriptions, id, "subscription") })),
    cancel: (id: string, args: { cancellation_details?: { comment?: string } }) => call("subscriptions.cancel", { id, args }, (f) => {
      const sub = found(f.subscriptions, id, "subscription");
      // Stripe will not cancel twice.
      if (sub.status === "canceled") throw missing("subscription");
      sub.status = "canceled";
      sub.comment = args.cancellation_details?.comment;
      return { ...sub };
    }),
    update: (id: string, args: unknown) => call("subscriptions.update", { id, args }, () => ({ id })),
  };

  prices = {
    retrieve: (id: string) => call("prices.retrieve", id, () => ({ id, unit_amount: 1299, recurring: { interval: "month" } })),
  };

  billingPortal = {
    sessions: {
      create: (args: { customer: string }) => call("billingPortal.sessions.create", args, () => ({ id: "bps_1", url: `https://billing.stripe.test/session/${args.customer}` })),
    },
  };

  checkout = {
    sessions: {
      create: (args: { customer?: string }) => call("checkout.sessions.create", args, () => ({ id: "cs_test_1", url: "https://checkout.stripe.test/cs_test_1" })),
      list: (args: { status: string; limit?: number; starting_after?: string }) => call("checkout.sessions.list", args, (f) => {
        const all = page(f, (f.sessions ?? []).filter((s) => s.status === args.status), args.limit, args.starting_after);
        return { data: all.data.map((s) => ({ ...s })), has_more: all.has_more };
      }),
      retrieve: (id: string) => call("checkout.sessions.retrieve", id, (f) => ({ ...found(f.sessions, id, "checkout.session") })),
      expire: (id: string) => call("checkout.sessions.expire", id, (f) => {
        const s = found(f.sessions, id, "checkout.session");
        if (s.status !== "open") throw Object.assign(new Error("Only open sessions can be expired"), { statusCode: 400 });
        s.status = "expired";
        return { ...s };
      }),
    },
  };
}

export { Stripe };
