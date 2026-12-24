// The two log functions can tell a signed-in caller from everyone else. They run here with the
// real Supabase SDK (not the edge stub), so getUser and the insert are the SDK's own requests;
// only the sign-in server and the database behind them are stood in.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ENV, runFunction, tokenFor, type Route } from "./harness";
import { edgeState } from "./state";

vi.mock("./stub-supabase", async () => await vi.importActual("@supabase/supabase-js"));

beforeEach(() => {
  edgeState().env = { ...ENV };
});

const USER = "user-1";
const GOOD = tokenFor("authenticated", USER);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

interface World {
  /** The bearer token each request to the sign-in server carried. */
  asked: string[];
  /** Every row written, with its table. */
  rows: { table: string; row: Record<string, unknown> }[];
  authDown?: boolean;
}

/** Sign-in server: one good token. Database: keeps what is written, answers reads. */
const route = (w: World): Route => (url, init) => {
  const path = new URL(url).pathname;
  const method = init?.method ?? "GET";
  if (path === "/auth/v1/user") {
    const token = String(new Headers(init?.headers).get("Authorization")).replace("Bearer ", "");
    w.asked.push(token);
    if (w.authDown) return json({ msg: "unavailable" }, 500);
    return token === GOOD ? json({ id: USER, aud: "authenticated" }) : json({ code: 403, msg: "invalid JWT" }, 403);
  }
  if (!path.startsWith("/rest/v1/")) return undefined;
  const table = path.slice("/rest/v1/".length);
  if (method === "POST") {
    const row = JSON.parse(String(init?.body));
    w.rows.push({ table, row });
    const prefer = new Headers(init?.headers).get("Prefer") ?? "";
    return /return=representation/.test(prefer)
      ? json({ id: "row-1", created_at: row.created_at ?? "2026-12-24T00:00:00Z" }, 201)
      : new Response(null, { status: 201 });
  }
  if (table === "child_profiles") {
    const q = new URL(url).searchParams;
    return q.get("id") === "eq.mine" && q.get("parent_user_id") === `eq.${USER}`
      ? json({ id: "mine" })
      : json({ code: "PGRST116", message: "no rows" }, 406);
  }
  return json([]);
};

const forged = { userId: "victim", user_id: "victim" };

const FUNCTIONS = [
  {
    name: "log-security-event",
    table: "security_audit_log",
    body: { eventType: "validation_failure", details: { field: "prompt" }, ...forged },
  },
  {
    name: "log-personal-info-incident",
    table: "personal_info_incidents",
    body: { childProfileId: "mine", violationType: "phone_number", detectedContent: "made up", contextField: "prompt", ...forged },
  },
];

const call = async (name: string, authorization: string | null, body: unknown, over: Partial<World> = {}) => {
  const w: World = { asked: [], rows: [], ...over };
  const headers: Record<string, string> = { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.7" };
  if (authorization !== null) headers.Authorization = authorization;
  const req = new Request(`https://project.supabase.test/functions/v1/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const res = await runFunction(name, req, "routed", route(w));
  return { ...res, w };
};

describe.each(FUNCTIONS)("$name sign-in", ({ name, table, body }) => {
  it("writes one row for a signed-in caller, under the id in their token and not the one in the body", async () => {
    const { response, w } = await call(name, `Bearer ${GOOD}`, body);
    expect(response.status).toBe(200);
    expect(w.asked).toEqual([GOOD]);
    const mine = w.rows.filter((r) => r.table === table);
    expect(mine).toHaveLength(1);
    expect(mine[0].row.user_id).toBe(USER);
  });

  it.each([
    ["no token", null],
    ["an empty token", "Bearer "],
  ])("refuses %s with 401 and writes nothing", async (_what, authorization) => {
    const { response, w } = await call(name, authorization, body);
    expect(response.status).toBe(401);
    expect(w.rows).toEqual([]);
  });

  // The sign-in server has to have been asked, so a function that fails for some
  // other reason does not count as one that refused.
  it.each([
    ["a forged token", tokenFor("authenticated", "victim")],
    ["an expired token", tokenFor("authenticated", "expired")],
    ["the public anon key", ENV.SUPABASE_ANON_KEY],
  ])("refuses %s with 401 and writes nothing", async (_what, token) => {
    const { response, w } = await call(name, `Bearer ${token}`, body);
    expect(w.asked).toEqual([token]);
    expect(response.status).toBe(401);
    expect(w.rows).toEqual([]);
  });

  it("refuses, and writes nothing, when the sign-in server is down", async () => {
    const { response, w } = await call(name, `Bearer ${GOOD}`, body, { authDown: true });
    expect(w.asked.length).toBeGreaterThan(0);
    expect(response.status).toBe(401);
    expect(w.rows).toEqual([]);
  });
});

describe("log-personal-info-incident ownership", () => {
  it("writes no incident against another family's child", async () => {
    const [, incident] = FUNCTIONS;
    const { response, w } = await call(incident.name, `Bearer ${GOOD}`, { ...incident.body, childProfileId: "theirs" });
    expect(response.status).toBe(500);
    expect(w.rows.filter((r) => r.table === incident.table)).toEqual([]);
  });
});
