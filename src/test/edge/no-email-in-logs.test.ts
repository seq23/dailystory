// A parent's email address is never written into a server log. Real path: each function run as
// deployed (./harness.ts), then every log line it wrote is read. The last test reads the source
// of every server log call, so a new one cannot bring an address back.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Route } from "./harness";

const PARENT = "parent.person@example.test";
const ONE = "11111111-1111-1111-1111-111111111111";
const CHILD = "44444444-4444-4444-4444-444444444444";
const TOKEN = tokenFor("authenticated", ONE);

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV, STRIPE_WEBHOOK_SECRET: "whsec_test", RESEND_API_KEY: "re_test", COST_REPORT_EMAIL: "owner@example.test" };
  s.userIdFor = (t) => (t === TOKEN ? ONE : null);
  s.emailFor = () => PARENT;
  s.rpc = {};
  s.tables = {};
  s.tableErrors = {};
  s.storage = {};
  s.storageErrors = {};
  s.deletedUsers = [];
  s.getUserError = undefined;
  s.emailConfirmedAt = undefined;
  s.deleteUserError = undefined;
  s.stripe = { customers: [], subscriptions: [], sessions: [], calls: [] };
});
afterEach(() => vi.unstubAllGlobals());

const post = (name: string, body: unknown, headers: Record<string, string> = { Authorization: `Bearer ${TOKEN}` }, route?: Route) =>
  runFunction(
    name,
    new Request(`https://project.supabase.test/functions/v1/${name}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }),
    "audio",
    route,
  );

/** The line that proves the path ran is there, and no line holds the address. */
function expectNoAddress(logs: string[], ran: string) {
  expect(logs.some((line) => line.includes(ran))).toBe(true);
  expect(logs.filter((line) => line.includes(PARENT))).toEqual([]);
}

describe("billing functions", () => {
  it("checkout names the account id, not the address", async () => {
    const run = await post("create-checkout", { priceType: "monthly" });
    expectNoAddress(run.logs, "User authenticated");
  });

  it("the billing screen names the account id, not the address", async () => {
    const run = await post("customer-portal", {});
    expectNoAddress(run.logs, "User authenticated");
  });

  it("the subscription check names the account id, not the address", async () => {
    const run = await post("sync-subscription-status", {}, undefined, (url) =>
      url.includes("/auth/v1/user") ? Response.json({ id: ONE, email: PARENT }) : undefined);
    expectNoAddress(run.logs, "Syncing subscription for user");
  });

  const checkoutDone = () =>
    post("stripe-webhook", {
      type: "checkout.session.completed",
      livemode: false,
      data: { object: { id: "cs_test_1", customer: "cus_one", customer_email: PARENT, metadata: { user_id: ONE, plan: "monthly" } } },
    }, { "stripe-signature": "t=1,v1=test" });

  it("a finished checkout is logged without the address", async () => {
    const run = await checkoutDone();
    expectNoAddress(run.logs, "Checkout completed");
  });

  it("a database message that quotes the address is masked", async () => {
    edgeState().tableErrors = { subscribers: `Key (email)=(${PARENT}) already exists` };
    const run = await checkoutDone();
    expectNoAddress(run.logs, "Failed to upsert subscriber");
  });
});

describe("a mail refusal that quotes the address", () => {
  const refused: Route = (url) =>
    new URL(url).hostname === "api.resend.com"
      ? new Response(JSON.stringify({ message: `Invalid to field: ${PARENT}` }), { status: 422 })
      : undefined;

  it("is masked when the consent email is refused", async () => {
    edgeState().emailConfirmedAt = "2026-01-01T00:00:00Z";
    edgeState().tables = {
      child_profiles: [{ id: CHILD, parent_user_id: ONE, display_name: "Test Child" }],
      parental_consents: [{ id: "consent-1" }],
    };
    const run = await post("verify-parental-consent", { child_profile_id: CHILD }, undefined, refused);
    expectNoAddress(run.logs, "SEND_FAILED");
  });

  it("is masked when the feedback email is refused", async () => {
    const run = await post("send-feedback-notification", { rating: 4, category: "bug", message: "TEST feedback from a test" }, undefined, refused);
    expectNoAddress(run.logs, "SEND_FAILED");
  });

  it("is masked in the trial-and-renewal emails' result", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(`Invalid to field: ${PARENT}`, { status: 422 })));
    const { lifecycleDeps } = await import("../../../supabase/functions/_shared/lifecycleEmail/deps");
    const deps = lifecycleDeps({} as never, { get: (k: string) => (k === "RESEND_API_KEY" ? "re_test" : undefined) });
    const sent = await deps.send({ from: "a@example.test", to: PARENT, reply_to: "b@example.test", subject: "TEST", html: "", text: "", headers: {} });
    expect(sent).toMatchObject({ ok: false, status: 422, error: "Invalid to field: [email]" });
  });

  it("is masked when the cost report email is refused", async () => {
    edgeState().env!.OPS_CRON_SECRET = "test-ops-secret";
    const run = await post("cost-report", {}, { "x-ops-secret": "test-ops-secret" }, refused);
    expectNoAddress(run.logs, "SEND_FAILED");
  });
});

// These helpers print whatever a caller hands them, an error message included.
describe("a billing log helper", () => {
  it.each(["create-checkout", "customer-portal", "stripe-webhook", "sync-subscription-status"])("in %s masks what it prints", (name) => {
    const source = readFileSync(join(process.cwd(), "supabase/functions", name, "index.ts"), "utf8");
    const printed = [...source.matchAll(/console\.log\((.*)\);/g)].map((m) => m[1]).filter((arg) => arg.includes("${step}"));
    expect(printed).toHaveLength(1);
    expect(printed[0]).toMatch(/^maskEmails\(/);
  });
});

describe("every server log call", () => {
  const root = join(process.cwd(), "supabase/functions");
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const path = join(dir, e.name);
      if (e.isDirectory()) return e.name === "_vendor" ? [] : files(path);
      return /\.(ts|js)$/.test(e.name) ? [path] : [];
    });
  const LOGGER = /^(console\.\w+|log|logStep|debugLog)$/;
  // A value named as an address: email, userEmail, customer_email. `shouldTriggerEmail` is a yes or no.
  const ADDRESS = /^(?!(should|is|has|send)[A-Z_])(\w*(Email|_email)|e-?mails?)$/;

  it("reads no address into a log line unless it is masked", () => {
    const hits: string[] = [];
    let calls = 0;
    for (const file of files(root)) {
      const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && LOGGER.test(node.expression.getText(src))) {
          calls++;
          const read = (n: ts.Node) => {
            if (ts.isCallExpression(n) && n.expression.getText(src) === "maskEmails") return;
            if (ts.isIdentifier(n) && ADDRESS.test(n.text)) {
              hits.push(`${relative(root, file)}:${src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1} ${n.text}`);
            }
            ts.forEachChild(n, read);
          };
          node.arguments.forEach(read);
        }
        ts.forEachChild(node, visit);
      };
      visit(src);
    }
    expect(calls).toBeGreaterThan(500);
    expect(hits).toEqual([]);
  });
});
