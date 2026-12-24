// Deleting an account must stop its billing, or a parent is charged with nothing left to cancel
// from. Real path: delete-user-account run as deployed (./harness.ts) over the Stripe and Supabase
// stubs. The stub answers follow what Stripe TEST mode did (PR body, 23 Dec 2026).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState, type StripeFake } from "./state";
import { ENV, runFunction, tokenFor } from "./harness";
import { stopBilling, type BillingStripe } from "../../../supabase/functions/_shared/stopBilling";
import { syncSubscriptionEvent } from "../../../supabase/functions/_shared/subscriptionUpdate";

const ONE = "11111111-1111-1111-1111-111111111111";
const TWO = "22222222-2222-2222-2222-222222222222";
const GONE = "33333333-3333-3333-3333-333333333333";
const TOKEN = tokenFor("authenticated", ONE);
const AUDIO = `tts-cache/users/${ONE}/aa.mp3`;
const STOPPED = "Your subscription has been cancelled and will not charge again.";
const UNCHECKED = "We could not check and cancel your subscription just now, so your account has not been deleted. Please try again in a few minutes, or contact support.";
const PARTLY = "We cancelled part of your subscription but could not finish, so your account has not been deleted. Please try again in a few minutes, or contact support.";

const sub = (id: string, customer = "cus_one", owner: string | null = ONE, status = "active") => ({
  id,
  customer,
  status,
  metadata: (owner ? { user_id: owner } : {}) as Record<string, string>,
});
const stripe = (): StripeFake => edgeState().stripe!;
const statusOf = (id: string) => stripe().subscriptions.find((s) => s.id === id)!.status;
const cancels = () => stripe().calls.filter((c) => c.method === "subscriptions.cancel").map((c) => (c.args as { id: string }).id);
const row = (user_id: string, stripe_customer_id: string | null, stripe_livemode: boolean | null = false) => ({ user_id, stripe_customer_id, stripe_livemode });

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === TOKEN ? ONE : null);
  s.headerOnlyLookupFails = true;
  s.emailFor = () => "parent@example.test";
  s.rpc = {};
  s.tables = { subscribers: [row(ONE, "cus_one")] };
  s.tableErrors = {};
  s.storage = { [AUDIO]: new Uint8Array([7]) };
  s.storageErrors = {};
  s.removeIsIgnored = false;
  s.onRemove = undefined;
  s.deletedUsers = [];
  s.getUserError = undefined;
  s.deleteUserError = undefined;
  s.stripe = { customers: [], subscriptions: [sub("sub_a")], sessions: [], calls: [] };
});
afterEach(() => vi.unstubAllGlobals());

async function deleteAccount(body: unknown = {}) {
  const run = await runFunction(
    "delete-user-account",
    new Request("https://project.supabase.test/functions/v1/delete-user-account", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) }),
    "audio",
  );
  return { status: run.response.status, ...(JSON.parse(run.text) as { success: boolean; error?: string }) };
}

/** Nothing of the family's was touched. */
function expectAccountKept() {
  expect(edgeState().writes).toEqual([]);
  expect(edgeState().deletedUsers).toEqual([]);
  expect(Object.keys(edgeState().storage!)).toEqual([AUDIO]);
}
const audit = (event: string) =>
  (edgeState().inserts ?? []).map((i) => i.row as { event_type?: string; details?: Record<string, unknown> }).find((r) => r.event_type === event);

describe("deleting an account stops its billing first", () => {
  it("accepts a signed-in parent with the library that is deployed, which needs the token passed in", async () => {
    const result = await deleteAccount();
    expect(result).toMatchObject({ status: 200, success: true });
    expect(edgeState().deletedUsers).toEqual([ONE]);
  });

  it("cancels every subscription before anything is deleted, then deletes", async () => {
    stripe().subscriptions = [sub("sub_a"), sub("sub_b"), sub("sub_c", "cus_elsewhere")];
    const atCancel: unknown[] = [];
    stripe().onCall = (method) => {
      if (method === "subscriptions.cancel") atCancel.push([edgeState().writes!.length, edgeState().deletedUsers!.length, Object.keys(edgeState().storage!).length]);
    };
    expect((await deleteAccount()).success).toBe(true);
    expect(cancels().sort()).toEqual(["sub_a", "sub_b", "sub_c"]);
    expect(atCancel).toEqual([[0, 0, 1], [0, 0, 1], [0, 0, 1]]);
    expect(edgeState().deletedUsers).toEqual([ONE]);
    expect(audit("account_deletion_completed")!.details!.subscriptions_cancelled).toEqual(["sub_a", "sub_b", "sub_c"]);
  });

  it("ends them at once, with no final invoice and no credit, and says why on each", async () => {
    await deleteAccount();
    expect(stripe().calls.find((c) => c.method === "subscriptions.cancel")!.args).toEqual({
      id: "sub_a",
      args: { invoice_now: false, prorate: false, cancellation_details: { comment: "account_deleted" } },
    });
  });

  it("reads every page, of the customer and of the account's own subscriptions", async () => {
    stripe().pageSize = 1;
    stripe().subscriptions = [sub("sub_a", "cus_one", null), sub("sub_b", "cus_one", null), sub("sub_c", "cus_x"), sub("sub_d", "cus_y")];
    expect((await deleteAccount()).success).toBe(true);
    expect(cancels().sort()).toEqual(["sub_a", "sub_b", "sub_c", "sub_d"]);
  });

  it.each(["active", "trialing", "past_due", "unpaid", "paused", "incomplete"])("cancels a %s subscription: it could still charge", async (status) => {
    stripe().subscriptions = [sub("sub_a", "cus_one", ONE, status)];
    await deleteAccount();
    expect(statusOf("sub_a")).toBe("canceled");
  });

  it.each(["canceled", "incomplete_expired"])("leaves a %s subscription alone and carries on", async (status) => {
    stripe().subscriptions = [sub("sub_a", "cus_one", ONE, status)];
    expect((await deleteAccount()).success).toBe(true);
    expect(cancels()).toEqual([]);
  });

  it.each([
    ["no subscription", [row(ONE, "cus_one")]],
    ["no Stripe customer", [row(ONE, null, null)]],
    ["no subscribers row", []],
  ])("carries on with %s", async (_what, rows) => {
    edgeState().tables.subscribers = rows as never;
    stripe().subscriptions = [];
    expect((await deleteAccount()).success).toBe(true);
    expect(edgeState().deletedUsers).toEqual([ONE]);
  });

  it("carries on when Stripe has no such customer", async () => {
    stripe().subscriptions = [];
    stripe().unknownCustomers = { cus_one: "No such customer: 'cus_one'" };
    expect((await deleteAccount()).success).toBe(true);
  });

  it("is safe to run twice", async () => {
    expect((await deleteAccount()).success).toBe(true);
    expect((await deleteAccount()).success).toBe(true);
    expect(cancels()).toEqual(["sub_a"]);
  });

  it("counts a subscription someone else cancelled meanwhile as done", async () => {
    stripe().onCall = (method) => {
      if (method === "subscriptions.cancel") stripe().subscriptions[0].status = "canceled";
    };
    expect((await deleteAccount()).success).toBe(true);
  });
});

describe("when billing cannot be stopped, nothing is deleted", () => {
  it("Stripe cannot be reached: the account is kept and told plainly; trying later works", async () => {
    stripe().down = true;
    const answer = await deleteAccount();
    expect(answer).toMatchObject({ status: 200, success: false, error: UNCHECKED });
    expectAccountKept();
    expect(audit("account_deletion_billing_failed")).toBeTruthy();
    stripe().down = false;
    expect((await deleteAccount()).success).toBe(true);
    expect(statusOf("sub_a")).toBe("canceled");
  });

  it.each(["checkout.sessions.list", "subscriptions.list", "subscriptions.search", "subscriptions.cancel"])("Stripe refuses %s", async (method) => {
    stripe().refuse = [method];
    expect(await deleteAccount()).toMatchObject({ success: false, error: UNCHECKED });
    expectAccountKept();
  });

  it("the second cancel is refused: the parent is told part of it was cancelled", async () => {
    stripe().subscriptions = [sub("sub_a"), sub("sub_b")];
    let seen = 0;
    stripe().onCall = (method) => {
      if (method === "subscriptions.cancel" && ++seen === 2) stripe().refuse = ["subscriptions.cancel"];
    };
    expect(await deleteAccount()).toMatchObject({ success: false, error: PARTLY });
    expectAccountKept();
    expect(audit("account_deletion_billing_failed")!.details!.cancelled).toEqual(["sub_a"]);
  });

  it.each([
    ["the subscribers row cannot be read", () => { edgeState().tableErrors = { subscribers: "database down" }; }],
    ["there is no Stripe key", () => { delete edgeState().env.STRIPE_SECRET_KEY; }],
    ["a live account meets a test key", () => { edgeState().tables.subscribers = [row(ONE, "cus_one", true)]; }],
  ])("%s", async (_what, arrange) => {
    arrange();
    expect(await deleteAccount()).toMatchObject({ success: false, error: UNCHECKED });
    expect(stripe().calls).toEqual([]);
    expectAccountKept();
  });

  it("a live account with a live key is cancelled", async () => {
    edgeState().env.STRIPE_SECRET_KEY = "sk_live_stub";
    edgeState().tables.subscribers = [row(ONE, "cus_one", true)];
    expect((await deleteAccount()).success).toBe(true);
    expect(statusOf("sub_a")).toBe("canceled");
  });

  it("a live customer asked for with a test key is not read as 'no customer'", async () => {
    stripe().subscriptions = [];
    stripe().unknownCustomers = { cus_one: "No such customer: 'cus_one'; a similar object exists in live mode, but a test mode key was used to make this request." };
    expect((await deleteAccount()).success).toBe(false);
    expectAccountKept();
  });
});

describe("only this account's billing", () => {
  it("ignores any customer or account the browser sends", async () => {
    edgeState().tables.subscribers = [row(ONE, "cus_one"), row(TWO, "cus_two")];
    stripe().subscriptions = [sub("sub_a"), sub("sub_two", "cus_two", TWO)];
    expect((await deleteAccount({ customerId: "cus_two", stripe_customer_id: "cus_two", userId: TWO, user_id: TWO })).success).toBe(true);
    expect(cancels()).toEqual(["sub_a"]);
    expect(statusOf("sub_two")).toBe("active");
  });

  it("leaves another family's subscription on the customer our row records", async () => {
    stripe().subscriptions = [sub("sub_a"), sub("sub_two", "cus_one", TWO)];
    expect((await deleteAccount()).success).toBe(true);
    expect(cancels()).toEqual(["sub_a"]);
  });

  it("keeps the account when an untagged subscription sits on a customer another account also records", async () => {
    edgeState().tables.subscribers = [row(ONE, "cus_shared"), row(TWO, "cus_shared")];
    stripe().subscriptions = [sub("sub_unknown", "cus_shared", null)];
    expect(await deleteAccount()).toMatchObject({ success: false, error: UNCHECKED });
    expect(statusOf("sub_unknown")).toBe("active");
    expectAccountKept();
  });

  it("cancels what is left from an account of ours that no longer exists", async () => {
    stripe().subscriptions = [sub("sub_old", "cus_one", GONE)];
    edgeState().deletedUsers = [GONE];
    expect((await deleteAccount()).success).toBe(true);
    expect(statusOf("sub_old")).toBe("canceled");
  });

  it("keeps the account when it cannot find out whether the other account exists", async () => {
    stripe().subscriptions = [sub("sub_old", "cus_one", GONE)];
    edgeState().getUserError = "auth unavailable";
    expect((await deleteAccount()).success).toBe(false);
    expect(statusOf("sub_old")).toBe("active");
    expectAccountKept();
  });

  it("never picks a customer by email", async () => {
    stripe().customers = [{ id: "cus_same_email", email: "parent@example.test" }];
    stripe().subscriptions = [sub("sub_email", "cus_same_email", null)];
    expect((await deleteAccount()).success).toBe(true);
    expect(statusOf("sub_email")).toBe("active");
    expect(stripe().calls.map((c) => c.method)).not.toContain("customers.list");
  });

  it("puts nothing but an account id into the Stripe search", async () => {
    const result = await stopBilling(
      {} as BillingStripe,
      "sk_test_edge",
      { userId: "x' OR status:'active", storedCustomerId: null, storedLivemode: null },
      { recordsCustomer: async () => false, exists: async () => false },
    );
    expect(result).toMatchObject({ ok: false, reason: "Account id is not a uuid" });
  });
});

describe("a checkout page still open", () => {
  const session = (id: string, owner: string) => ({ id, status: "open" as "open" | "complete" | "expired", metadata: { user_id: owner } as Record<string, string>, subscription: undefined as string | undefined });

  it("is closed, so it cannot start a subscription after the account is gone; others stay open", async () => {
    stripe().pageSize = 1;
    stripe().sessions = [session("cs_two", TWO), session("cs_one", ONE)];
    expect((await deleteAccount()).success).toBe(true);
    expect(stripe().sessions!.map((s) => s.status)).toEqual(["open", "expired"]);
  });

  it("was paid while we worked: the subscription it started is cancelled", async () => {
    stripe().sessions = [session("cs_one", ONE)];
    stripe().subscriptions = [];
    stripe().onCall = (method) => {
      if (method !== "checkout.sessions.expire") return;
      stripe().subscriptions.push(sub("sub_new", "cus_new", null));
      Object.assign(stripe().sessions![0], { status: "complete", subscription: "sub_new" });
    };
    expect((await deleteAccount()).success).toBe(true);
    expect(statusOf("sub_new")).toBe("canceled");
  });

  it("cannot be closed: the account is kept", async () => {
    stripe().sessions = [session("cs_one", ONE)];
    stripe().refuse = ["checkout.sessions.expire"];
    expect(await deleteAccount()).toMatchObject({ success: false, error: UNCHECKED });
    expectAccountKept();
  });
});

describe("what comes after the cancel", () => {
  it.each([
    ["the saved audio cannot be removed", () => { edgeState().storageErrors = { remove: Infinity }; }],
    ["the sign-in cannot be removed", () => { edgeState().deleteUserError = "auth down"; }],
  ])("when %s the parent is also told billing stopped", async (_what, arrange) => {
    arrange();
    const answer = await deleteAccount();
    expect(answer.success).toBe(false);
    expect(answer.error!.endsWith(STOPPED)).toBe(true);
  });

  it("and is not told so when there was nothing to cancel", async () => {
    stripe().subscriptions = [];
    edgeState().storageErrors = { remove: Infinity };
    expect((await deleteAccount()).error).not.toContain("subscription");
  });

  // The cascade has removed the subscribers row by the time Stripe sends the event.
  const noRow = { from: () => ({ update: () => ({ eq: async () => ({ error: null, count: 0 }) }) }) };
  const event = (status: string, comment?: string) => ({
    type: "customer.subscription.deleted",
    data: { object: { customer: "cus_one", status, cancellation_details: comment ? { comment } : null } },
  });

  it("Stripe's event for that cancel is accepted though no row is left", async () => {
    await deleteAccount();
    await expect(syncSubscriptionEvent(event("canceled", stripe().subscriptions[0].comment), noRow)).resolves.toBe(true);
  });

  it.each([["canceled", undefined], ["active", "account_deleted"]])("any other event for a missing row (%s, %s) is still retried", async (status, comment) => {
    await expect(syncSubscriptionEvent(event(status, comment), noRow)).rejects.toThrow("not linked");
  });
});
