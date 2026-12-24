// The two log functions can tell a signed-in caller from everyone else. They run here with the
// real Supabase SDK (not the edge stub), so getUser and the insert are the SDK's own requests;
// only the sign-in server and the database behind them are stood in.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ENV, runFunction, tokenFor, type Route } from "./harness";
import { edgeState } from "./state";
import { INCIDENT_KINDS } from "../../../supabase/functions/_shared/incidentFields";

vi.mock("./stub-supabase", async () => await vi.importActual("@supabase/supabase-js"));

beforeEach(() => {
  edgeState().env = { ...ENV };
});

const USER = "user-1";
const MINE = "00000000-0000-4000-8000-00000000000a";
const THEIRS = "00000000-0000-4000-8000-00000000000b";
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
    return q.get("id") === `eq.${MINE}` && q.get("parent_user_id") === `eq.${USER}`
      ? json({ id: MINE })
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
    body: { childProfileId: MINE, violationType: "phone_number", contextField: "specialRequest", ...forged },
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
    const { response, w } = await call(incident.name, `Bearer ${GOOD}`, { ...incident.body, childProfileId: THEIRS });
    expect(response.status).toBe(500);
    expect(w.rows.filter((r) => r.table === incident.table)).toEqual([]);
  });
});

// What a child typed reaches the server from an old cached page, or from anyone who calls it.
// None of it may reach the row, the database request, the answer or a log. All made up.
const PHONE = "555-010-4477";
const ADDRESS = "48 Juniper Lane";
const NAME = "Wilhelmina Featherstone";
const TYPED = `my name is ${NAME}, I live at ${ADDRESS}, call ${PHONE}`;
const PIECES = [PHONE, ADDRESS, NAME, "Wilhelmina", "Juniper"];

describe("a child's words are not kept", () => {
  /** Calls a function and returns everything it wrote, asked for, answered or logged. */
  const everything = async (name: string, body: unknown, failing = "") => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const sent: string[] = [];
    const w: World = { asked: [], rows: [] };
    const inner = route(w);
    const req = new Request(`https://project.supabase.test/functions/v1/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${GOOD}` },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const res = await runFunction(name, req, "routed", (url, init) => {
      sent.push(decodeURIComponent(url.replace(/\+/g, " ")), String(init?.body ?? ""));
      // A database error can quote the row it refused, and the row once held the text.
      if (failing && init?.method === "POST" && url.includes(`/rest/v1/${failing}`)) {
        return json({ code: "23502", message: `Failing row contains (${TYPED})`, details: TYPED }, 400);
      }
      return inner(url, init);
    });
    const logged = spies.flatMap((spy) => spy.mock.calls).map((args) =>
      args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : JSON.stringify(a))).join(" "),
    );
    spies.forEach((spy) => spy.mockRestore());
    const out = [...sent, ...logged, JSON.stringify(res.body), JSON.stringify(w.rows)].join("\n");
    return { ...res, w, logged, out };
  };

  const expectNone = (out: string) => {
    for (const piece of PIECES) expect(out).not.toContain(piece);
  };

  it.each([
    ["an old cached page", { violationType: "Contains personal information that shouldn't be shared (addresses)", detectedContent: TYPED, contextField: "specialRequest" }, "personal_info", "specialRequest"],
    ["text in the kind and the field", { violationType: TYPED, detectedContent: TYPED, contextField: TYPED, userAgent: TYPED, note: TYPED }, "personal_info", "other"],
    ["text beside a listed kind", { violationType: `address, ${NAME}, phone_number`, contextField: NAME }, "address, phone_number", "other"],
  ])("writes the incident without the text of %s", async (_what, body, kinds, field) => {
    const { response, w, out, logged } = await everything("log-personal-info-incident", { childProfileId: MINE, ...body });
    expect(response.status).toBe(200);
    const rows = w.rows.filter((r) => r.table === "personal_info_incidents");
    expect(rows).toHaveLength(1);
    expect(rows[0].row).toMatchObject({
      user_id: USER,
      child_profile_id: MINE,
      violation_type: kinds,
      detected_content: `[not stored] ${kinds}`,
      context_field: field,
      email_notification_sent: false,
    });
    expect(logged.length).toBeGreaterThan(0);
    expectNone(out);
  });

  it("keeps every listed kind, and counts the incident", async () => {
    const { response, w } = await everything("log-personal-info-incident", {
      violationType: INCIDENT_KINDS.join(", "),
      contextField: "hobbies",
    });
    expect(response.status).toBe(200);
    expect(w.rows.find((r) => r.table === "personal_info_incidents")?.row.violation_type).toBe(INCIDENT_KINDS.join(", "));
    const answer = (await response.clone().json()) as Record<string, unknown>;
    expect(answer).toMatchObject({ success: true, recentIncidentCount: 1, shouldTriggerEmail: true });
  });

  it.each([
    ["a child id that is text", "log-personal-info-incident", { childProfileId: TYPED, violationType: "address" }],
    ["a body that is not JSON", "log-personal-info-incident", `${NAME} ${ADDRESS} ${PHONE}`],
    ["a body that is not JSON", "log-security-event", `${NAME} ${ADDRESS} ${PHONE}`],
    ["an event type that is text", "log-security-event", { eventType: TYPED }],
  ])("refuses %s (%s) without repeating it", async (_what, name, body) => {
    const { response, w, out } = await everything(name, body);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(w.rows.filter((r) => r.row.event_type !== "function_access")).toEqual([]);
    expectNone(out);
  });

  it.each([
    ["log-personal-info-incident", "personal_info_incidents", { violationType: "address", detectedContent: TYPED }],
    ["log-security-event", "security_audit_log", { eventType: "validation_failure" }],
  ])("%s does not repeat a database error that quotes the row", async (name, table, body) => {
    const { response, logged, out } = await everything(name, body, table);
    expect(response.status).toBe(500);
    expect(logged.length).toBeGreaterThan(0);
    // The request this test forced to fail carried no text either.
    expectNone(out);
  });

  // suspicious_activity is one of the types the function also prints to its log.
  it.each(["incident_logging_error", "suspicious_activity"])("writes a %s event with listed details only", async (eventType) => {
    const { response, w, out } = await everything("log-security-event", {
      eventType,
      details: {
        error: TYPED,
        url: `https://time-2-read.com/?q=${TYPED}`,
        violationType: TYPED,
        contextField: TYPED,
        context: TYPED,
        errors: [TYPED],
        riskLevel: TYPED,
        inputLength: TYPED,
        client_timestamp: TYPED,
        [NAME]: ADDRESS,
      },
    });
    expect(response.status).toBe(200);
    const row = w.rows.find((r) => r.table === "security_audit_log")!.row;
    expect(row.details).toMatchObject({ violationType: "personal_info", contextField: "other" });
    expectNone(out);
  });

  it("keeps the listed details of a real failure event", async () => {
    const { w } = await everything("log-security-event", {
      eventType: "incident_logging_failure",
      details: { violationType: "address, school", contextField: "hobbies", riskLevel: "high", inputLength: 12, client_timestamp: "2026-12-24T20:00:00.000Z" },
    });
    expect(w.rows.find((r) => r.table === "security_audit_log")?.row.details).toMatchObject({
      violationType: "address, school",
      contextField: "hobbies",
      riskLevel: "high",
      inputLength: 12,
      client_timestamp: "2026-12-24T20:00:00.000Z",
    });
  });
});
