// confirm-parental-consent, run as the real function (src/test/edge/harness.ts) over a small fake
// table that honours the filters: opening a link records nothing, only the button's POST does, and
// nothing that could not be read or written is ever reported as recorded.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runFunction } from "./harness";
import { edgeState } from "./state";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  rows: [] as Row[],
  audit: [] as Row[],
  calls: [] as string[],
  fail: {} as { read?: boolean; write?: boolean; audit?: boolean; throws?: boolean },
  /** Runs between the read and the write: another press or a withdrawal getting there first. */
  beforeWrite: null as null | (() => void),
}));

vi.mock("./stub-supabase", () => ({
  createClient: () => ({
    from(table: string) {
      const filters: [string, unknown][] = [];
      let patch: Row | null = null;
      const match = () => db.rows.filter((r) => filters.every(([k, v]) => (r[k] ?? null) === v));
      const run = async (one: boolean) => {
        if (db.fail.throws) throw new Error("socket closed at db.internal");
        if (patch) {
          db.calls.push("update");
          db.beforeWrite?.();
          if (db.fail.write) return { data: null, error: { message: "write refused by db.internal" } };
          const hit = match();
          hit.forEach((r) => Object.assign(r, patch));
          return { data: hit.map((r) => ({ id: r.id })), error: null };
        }
        db.calls.push("read");
        if (db.fail.read) return { data: null, error: { message: "timeout at db.internal" } };
        const hit = match().map((r) => ({ ...r }));
        return { data: one ? hit[0] ?? null : hit, error: null };
      };
      const query = {
        select: () => query,
        eq: (k: string, v: unknown) => (filters.push([k, v]), query),
        is: (k: string, v: unknown) => (filters.push([k, v]), query),
        update: (p: Row) => ((patch = p), query),
        maybeSingle: () => run(true),
        insert: async (row: Row) => {
          if (table !== "security_audit_log") throw new Error(`unexpected insert into ${table}`);
          if (db.fail.audit) return { error: { message: "audit refused" } };
          db.audit.push(row);
          return { error: null };
        },
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => run(false).then(ok, bad),
      };
      return query;
    },
  }),
}));

const TOKEN = "11111111-2222-4333-8444-555555555555";
const URL_BASE = "https://project.example/functions/v1/confirm-parental-consent";
const NOW = Date.parse("2026-12-22T12:00:00.000Z");

const pending = (over: Row = {}): Row => ({
  id: "consent-1",
  child_profile_id: "child-1",
  consent_token: TOKEN,
  consent_status: "pending",
  token_expires_at: new Date(NOW + 3_600_000).toISOString(),
  revoked_at: null,
  verified_at: null,
  ...over,
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(URL_BASE, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7", "user-agent": "test-browser", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

async function call(req: Request) {
  const run = await runFunction("confirm-parental-consent", req, "fail");
  return { ...run, consent: run.text ? (JSON.parse(run.text).consent as string) : "" };
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  edgeState().env = { SUPABASE_URL: "https://project.example", SUPABASE_SERVICE_ROLE_KEY: "test-key" };
  Object.assign(db, { rows: [pending()], audit: [], calls: [], fail: {}, beforeWrite: null });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("opening a consent link records nothing", () => {
  it.each(["GET", "HEAD"])("%s sends the reader to the page and touches no data", async (method) => {
    const run = await call(new Request(`${URL_BASE}?token=${TOKEN}`, { method }));
    expect(run.response.status).toBe(303);
    expect(run.response.headers.get("location")).toBe(`https://time-2-read.com/confirm-consent?token=${TOKEN}`);
    expect(db.calls).toEqual([]);
    expect(db.audit).toEqual([]);
    expect(db.rows[0].consent_status).toBe("pending");
  });

  it.each(["", "?token=", "?token=not-a-token", "?token=//other.example", "?next=https://other.example"])(
    "a bad or missing token (%s) is dropped and the target stays our site",
    async (query) => {
      const run = await call(new Request(`${URL_BASE}${query}`, { headers: { host: "other.example" } }));
      expect(run.response.headers.get("location")).toBe("https://time-2-read.com/confirm-consent");
      expect(db.calls).toEqual([]);
    },
  );

  it.each(["PUT", "DELETE", "PATCH"])("%s is refused without touching data", async (method) => {
    const run = await call(new Request(URL_BASE, { method }));
    expect(run.response.status).toBe(405);
    expect(db.calls).toEqual([]);
  });
});

describe("the button's POST records consent once", () => {
  it("records a pending, unexpired request and writes the audit line", async () => {
    const run = await call(post({ token: TOKEN }));
    expect([run.response.status, run.consent]).toEqual([200, "recorded"]);
    expect(db.rows[0]).toMatchObject({ consent_status: "verified", ip_address: "203.0.113.7", user_agent: "test-browser" });
    expect(db.rows[0].verified_at).toEqual(expect.any(String));
    expect(db.audit).toHaveLength(1);
    expect(db.audit[0]).toMatchObject({ event_type: "parental_consent_verified" });
  });

  it("changes only the request the token names", async () => {
    db.rows.push(pending({ id: "consent-2", consent_token: "99999999-2222-4333-8444-555555555555" }));
    await call(post({ token: TOKEN }));
    expect(db.rows.map((r) => r.consent_status)).toEqual(["verified", "pending"]);
  });

  it("answers already, and overwrites nothing, the second time", async () => {
    db.rows = [pending({ consent_status: "verified", verified_at: "2026-12-21T00:00:00.000Z" })];
    const run = await call(post({ token: TOKEN }));
    expect(run.consent).toBe("already");
    expect(db.rows[0].verified_at).toBe("2026-12-21T00:00:00.000Z");
    expect(db.calls).toEqual(["read"]);
    expect(db.audit).toEqual([]);
  });

  it.each([
    ["one hour ago", new Date(NOW - 3_600_000).toISOString()],
    ["this very instant", new Date(NOW).toISOString()],
    ["missing", null],
    ["unreadable", "soon"],
  ])("refuses an expiry that is %s", async (_name, token_expires_at) => {
    db.rows = [pending({ token_expires_at })];
    const run = await call(post({ token: TOKEN }));
    expect(run.consent).toBe("expired");
    expect(db.rows[0].consent_status).toBe("pending");
  });

  it.each([
    ["revoked", { revoked_at: "2026-12-21T00:00:00.000Z" }],
    ["revoked after it was confirmed", { consent_status: "verified", revoked_at: "2026-12-21T00:00:00.000Z" }],
    ["closed with another status", { consent_status: "revoked" }],
  ])("refuses a request that is %s", async (_name, over) => {
    db.rows = [pending(over)];
    const run = await call(post({ token: TOKEN }));
    expect(run.consent).toBe("invalid");
    expect(db.calls).toEqual(["read"]);
  });

  it("answers invalid for a token nobody holds", async () => {
    const run = await call(post({ token: "99999999-2222-4333-8444-555555555555" }));
    expect(run.consent).toBe("invalid");
    expect(db.rows[0].consent_status).toBe("pending");
  });

  it.each(["", "not json", "null", "{}", '{"token":123}', '{"token":["11111111-2222-4333-8444-555555555555"]}', '{"token":"1 or 1=1"}'])(
    "answers invalid for the body %j without a database call",
    async (body) => {
      const run = await call(post(body));
      expect([run.response.status, run.consent]).toEqual([200, "invalid"]);
      expect(db.calls).toEqual([]);
    },
  );

  it("refuses an oversized body without a database call", async () => {
    const run = await call(post({ token: TOKEN, padding: "x".repeat(2000) }));
    expect(run.response.status).toBe(413);
    expect(db.calls).toEqual([]);
  });

  it("ignores a status or id the caller sends", async () => {
    db.rows = [pending({ token_expires_at: new Date(NOW - 1000).toISOString() })];
    const run = await call(post({ token: TOKEN, consent_status: "verified", id: "consent-1", token_expires_at: "2100-01-01" }));
    expect(run.consent).toBe("expired");
    expect(db.calls).toEqual(["read"]);
  });
});

describe("a failure is never reported as a recorded consent", () => {
  it.each([
    ["the read fails", { read: true }],
    ["the write fails", { write: true }],
    ["the connection throws", { throws: true }],
  ])("says unknown when %s, and repeats no error text", async (_name, fail) => {
    db.fail = fail;
    const run = await call(post({ token: TOKEN }));
    expect([run.response.status, run.consent]).toEqual([503, "unknown"]);
    expect(run.text).not.toContain("db.internal");
    expect(db.rows[0].consent_status).toBe("pending");
    expect(db.audit).toEqual([]);
  });

  it("still says recorded when only the audit line fails, and logs it", async () => {
    db.fail = { audit: true };
    const run = await call(post({ token: TOKEN }));
    expect(run.consent).toBe("recorded");
    expect(run.logs.join("\n")).toContain("AUDIT_FAILED");
  });

  it.each([
    ["a withdrawal", { revoked_at: "2026-12-22T11:59:59.000Z" }, 200, "invalid"],
    ["another press", { consent_status: "verified", verified_at: "2026-12-22T11:59:59.000Z" }, 200, "already"],
  ])("does not overwrite %s that lands between the read and the write", async (_name, change, status, consent) => {
    db.beforeWrite = () => Object.assign(db.rows[0], change);
    const run = await call(post({ token: TOKEN }));
    expect([run.response.status, run.consent]).toEqual([status, consent]);
    expect(db.rows[0]).toMatchObject(change);
    expect(db.audit).toEqual([]);
  });

  it("says unknown when the write changed nothing and the row still looks open", async () => {
    db.beforeWrite = () => { db.rows[0].id = "consent-moved"; };
    const run = await call(post({ token: TOKEN }));
    expect([run.response.status, run.consent]).toEqual([503, "unknown"]);
    expect(db.audit).toEqual([]);
  });
});
