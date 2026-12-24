// Guard: a function that spends money per call answers only a real caller, and only
// so often (3 Nov 2026). An outside scan found elevenlabs-tts generating audio for a
// request with no Authorization header at all (confirmed live: HTTP 200 with audio),
// so a loop could run up the ElevenLabs bill or use up the month's characters before
// real children heard a word. Code: supabase/functions/_shared/paidCallGuard.ts.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  BODY_TOO_LARGE_CODE,
  BODY_UNREADABLE_CODE,
  DEFAULT_MAX_BODY_BYTES,
  GUEST_PASS_HEADER,
  OUTAGE_ALLOWANCE,
  PAID_CALL_LIMITS,
  type PaidCallDeps,
  chargePaidCall,
  clientIp,
  clientIpOrNull,
  guardPaidCall,
  identifyPaidCaller,
  issueGuestPass,
  readJsonCapped,
} from "../../../supabase/functions/_shared/paidCallGuard";
import { GUEST_PAID_FUNCTIONS, withGuestPass } from "@/lib/guestPass";

const root = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const ANON = `${b64({ alg: "HS256" })}.${b64({ role: "anon", ref: "proj" })}.sig`;
const OTHER_ANON = `${b64({ alg: "HS256" })}.${b64({ role: "anon", ref: "other" })}.sig2`;
const SERVICE = "service-role-secret";
const USER_TOKEN = `${b64({ alg: "HS256" })}.${b64({ role: "authenticated", sub: "u1" })}.real`;

/** In-memory twin of public.paid_call_hit: all-or-nothing, a refused call is not counted. */
function fakeDeps(now = 1_800_000_000): PaidCallDeps & { counts: Map<string, number> } {
  const counts = new Map<string, number>();
  return {
    counts,
    anonKey: ANON,
    serviceKey: SERVICE,
    nowSeconds: () => now,
    getUserId: async (t) => (t === USER_TOKEN ? "u1" : null),
    hit: async (buckets, windows, limits) => {
      const keys = buckets.map((b, i) => `${b}@${Math.floor(now / windows[i])}`);
      const full = keys.findIndex((k, i) => (counts.get(k) ?? 0) + 1 > limits[i]);
      if (full >= 0) return buckets[full];
      keys.forEach((k) => counts.set(k, (counts.get(k) ?? 0) + 1));
      return null;
    },
  };
}

/** A paid function as the real ones are built: guard first, then the (mocked) TTS call. */
async function paidFunction(req: Request, deps: PaidCallDeps, tts: () => Promise<void>) {
  const { refusal } = await guardPaidCall(req, "elevenlabs-tts", deps);
  if (refusal) return refusal;
  await tts();
  return new Response("audio", { status: 200 });
}

const post = (headers: Record<string, string> = {}) =>
  new Request("https://x.supabase.co/functions/v1/elevenlabs-tts", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...headers },
    body: JSON.stringify({ text: "a" }),
  });

describe("who may make a paid call", () => {
  it("no Authorization header → 401, and ElevenLabs is never called", async () => {
    const tts = vi.fn(async () => {});
    const res = await paidFunction(post(), fakeDeps(), tts);
    expect(res.status).toBe(401);
    expect(tts).not.toHaveBeenCalled();
  });

  it("the public anon key alone (or any anon-role JWT) → 401", async () => {
    for (const t of [ANON, OTHER_ANON]) {
      const tts = vi.fn(async () => {});
      const res = await paidFunction(post({ Authorization: `Bearer ${t}`, apikey: ANON }), fakeDeps(), tts);
      expect(res.status).toBe(401);
      expect(tts).not.toHaveBeenCalled();
    }
  });

  it("a token Supabase auth does not recognise → 401", async () => {
    const tts = vi.fn(async () => {});
    const forged = `${b64({ alg: "HS256" })}.${b64({ role: "authenticated", sub: "u1" })}.forged`;
    expect((await paidFunction(post({ Authorization: `Bearer ${forged}` }), fakeDeps(), tts)).status).toBe(401);
    expect(tts).not.toHaveBeenCalled();
  });

  it("a signed-in user under the limit reaches TTS once and is charged to their own buckets", async () => {
    const deps = fakeDeps();
    const tts = vi.fn(async () => {});
    const res = await paidFunction(post({ Authorization: `Bearer ${USER_TOKEN}` }), deps, tts);
    expect(res.status).toBe(200);
    expect(tts).toHaveBeenCalledTimes(1);
    expect([...deps.counts.keys()].some((k) => k.startsWith("user:u1:elevenlabs-tts|600@"))).toBe(true);
    expect([...deps.counts.keys()].some((k) => k.startsWith("all:elevenlabs-tts|86400@"))).toBe(true);
  });

  it("over the per-user limit → a calm 429 with Retry-After, and TTS is not called", async () => {
    const deps = fakeDeps();
    const tts = vi.fn(async () => {});
    const max = PAID_CALL_LIMITS.user[0].max;
    for (let i = 0; i < max; i++) {
      expect((await paidFunction(post({ Authorization: `Bearer ${USER_TOKEN}` }), deps, tts)).status).toBe(200);
    }
    const res = await paidFunction(post({ Authorization: `Bearer ${USER_TOKEN}` }), deps, tts);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("600");
    expect((await res.json()).code).toBe("RATE_LIMITED");
    expect(tts).toHaveBeenCalledTimes(max);
  });

  it("the daily ceiling per function stops everyone together", async () => {
    const deps = fakeDeps();
    const key = `all:elevenlabs-tts|86400@${Math.floor(1_800_000_000 / 86400)}`;
    deps.counts.set(key, PAID_CALL_LIMITS.allPerFunction.max);
    const tts = vi.fn(async () => {});
    expect((await paidFunction(post({ Authorization: `Bearer ${USER_TOKEN}` }), deps, tts)).status).toBe(429);
    expect(tts).not.toHaveBeenCalled();
  });

  it("a guest with a valid signed pass gets through; a tampered or expired pass does not", async () => {
    const deps = fakeDeps();
    const { pass } = await issueGuestPass(SERVICE, 1_800_000_000);
    const tts = vi.fn(async () => {});
    const ok = await paidFunction(post({ Authorization: `Bearer ${ANON}`, [GUEST_PASS_HEADER]: pass }), deps, tts);
    expect(ok.status).toBe(200);
    expect([...deps.counts.keys()].some((k) => k.startsWith("guestip:"))).toBe(true);

    const tampered = pass.replace(/^v1\.(.)/, (_m, c) => `v1.${c === "A" ? "B" : "A"}`);
    expect((await paidFunction(post({ [GUEST_PASS_HEADER]: tampered }), deps, tts)).status).toBe(401);
    const later = fakeDeps(1_800_000_000 + 3 * 3600);
    expect((await paidFunction(post({ [GUEST_PASS_HEADER]: pass }), later, tts)).status).toBe(401);
    const otherKey = await issueGuestPass("some-other-secret", 1_800_000_000);
    expect((await paidFunction(post({ [GUEST_PASS_HEADER]: otherKey.pass }), deps, tts)).status).toBe(401);
    expect(tts).toHaveBeenCalledTimes(1);
  });

  it("admin-only functions refuse guests and ordinary users; the service role is never charged", async () => {
    const deps = fakeDeps();
    const { pass } = await issueGuestPass(SERVICE, 1_800_000_000);
    expect(await identifyPaidCaller(post({ [GUEST_PASS_HEADER]: pass }), deps, { adminUserIds: ["admin"] })).toHaveProperty("status", 401);
    expect(await identifyPaidCaller(post({ Authorization: `Bearer ${USER_TOKEN}` }), deps, { adminUserIds: [] })).toHaveProperty("status", 403);
    const svc = await identifyPaidCaller(post({ Authorization: `Bearer ${SERVICE}` }), deps, { adminUserIds: [] });
    expect(svc).toMatchObject({ kind: "service" });
    expect(await chargePaidCall(svc as never, "x", deps)).toBeNull();
    expect(deps.counts.size).toBe(0);
  });
});

describe("story generation and the expensive functions", () => {
  const user = () => post({ Authorization: `Bearer ${USER_TOKEN}` });
  const downDeps = (now?: number) => ({ ...fakeDeps(now), hit: async () => { throw new Error("db down"); } });

  it("when the counter is unreachable every paid function but read aloud is refused (503)", async () => {
    for (const fn of ["generate-adaptive-story", "runware-generate-image", "elevenlabs-agent-signed-url", "generate-quiz", "correct-spelling", "translate-universal", "word-dictionary"]) {
      const { refusal } = await guardPaidCall(user(), fn, downDeps());
      expect(refusal?.status, fn).toBe(503);
    }
    expect(read("supabase/functions/generate-adaptive-story/index.ts")).not.toMatch(/checkRateLimit/);
  });

  it.each(["elevenlabs-tts", "elevenlabs-tts-smart", "voice-to-text"])("%s keeps a small allowance per reader, then is refused", async (fn) => {
    const now = 1_800_000_000 + OUTAGE_ALLOWANCE.window * (fn.length + 1);
    const deps = downDeps(now);
    for (let i = 0; i < OUTAGE_ALLOWANCE.perCaller; i++) expect((await guardPaidCall(user(), fn, deps)).refusal).toBeNull();
    expect((await guardPaidCall(user(), fn, deps)).refusal?.status).toBe(503);
    // The next ten minutes start again.
    expect((await guardPaidCall(user(), fn, downDeps(now + OUTAGE_ALLOWANCE.window))).refusal).toBeNull();
  });

  it("the outage allowance holds a guest by address and everyone by a total", async () => {
    const now = 1_800_000_000 + OUTAGE_ALLOWANCE.window * 100;
    const charge = (kind: "guest" | "user", id: string, ip: string) =>
      chargePaidCall({ kind, id, ip } as never, "elevenlabs-tts", downDeps(now));
    for (let i = 0; i < OUTAGE_ALLOWANCE.perCaller; i++) expect(await charge("guest", `pass-${i}`, "203.0.113.9")).toBeNull();
    // A new guest pass from the same address is not a new allowance.
    expect((await charge("guest", "pass-new", "203.0.113.9"))?.status).toBe(503);
    for (let i = OUTAGE_ALLOWANCE.perCaller; i < OUTAGE_ALLOWANCE.total; i++) expect(await charge("user", `u-${i}`, "198.51.100.1")).toBeNull();
    expect((await charge("user", "one-more", "198.51.100.2"))?.status).toBe(503);
  });

  it("a verified admin of an admin-only function is not held up by the outage", async () => {
    const { refusal } = await guardPaidCall(user(), "system-diagnostics", downDeps(), { adminUserIds: ["u1"] });
    expect(refusal).toBeNull();
  });

  it("a guest gets the sample story but is stopped after its story allowance; no-login is 401", async () => {
    const deps = fakeDeps();
    const { pass } = await issueGuestPass(SERVICE, 1_800_000_000);
    const guest = () => post({ Authorization: `Bearer ${ANON}`, [GUEST_PASS_HEADER]: pass });
    const max = PAID_CALL_LIMITS.guest[0].max;
    const storyMax = (await import("../../../supabase/functions/_shared/paidCallGuard")).FUNCTION_LIMITS["generate-adaptive-story"].guest[0].max;
    expect(storyMax).toBeLessThan(max);
    for (let i = 0; i < storyMax; i++) expect((await guardPaidCall(guest(), "generate-adaptive-story", deps)).refusal).toBeNull();
    expect((await guardPaidCall(guest(), "generate-adaptive-story", deps)).refusal?.status).toBe(429);
    // Its own bucket: the story allowance does not use up the reading voice.
    expect((await guardPaidCall(guest(), "elevenlabs-tts", deps)).refusal).toBeNull();
    expect((await guardPaidCall(post(), "runware-generate-image", deps)).refusal?.status).toBe(401);
  });

  it("a guest's voice clip is refused at the server: voice-to-text is signed-in only (R-KID-02)", async () => {
    // A guest client that skips the hidden mic and calls voice-to-text directly.
    const { pass } = await issueGuestPass(SERVICE, 1_800_000_000);
    const guest = () => post({ Authorization: `Bearer ${ANON}`, [GUEST_PASS_HEADER]: pass });
    const deps = fakeDeps();
    for (const opts of [{}, { allowGuests: false }]) {
      const r = await guardPaidCall(guest(), "voice-to-text", deps, opts);
      expect(r.refusal?.status).toBe(401);
      expect(await r.refusal!.json()).toMatchObject({ code: "SIGN_IN_REQUIRED" });
    }
    expect([...deps.counts.keys()]).toEqual([]);
    expect(GUEST_PAID_FUNCTIONS as readonly string[]).not.toContain("voice-to-text");
    // Outage: the sign-in check cannot be reached, so the call is refused, never let through.
    const down = { ...fakeDeps(), getUserId: async () => { throw new Error("auth down"); } };
    expect((await guardPaidCall(post({ Authorization: `Bearer ${USER_TOKEN}` }), "voice-to-text", down, { allowGuests: false })).refusal?.status).toBe(401);
    // A signed-in account still gets through.
    expect((await guardPaidCall(post({ Authorization: `Bearer ${USER_TOKEN}` }), "voice-to-text", fakeDeps(), { allowGuests: false })).refusal).toBeNull();
  });

  it("the unused OpenAI voice functions are gone, not left deployed (22 Nov 2026)", () => {
    // openai-tts was guest-passable with no caller in the app; openai-realtime had none either.
    for (const fn of ["openai-tts", "openai-realtime"]) {
      expect(existsSync(join(root, "supabase/functions", fn)), fn).toBe(false);
      expect(read("supabase/config.toml"), fn).not.toContain(`[functions.${fn}]`);
      expect(GUEST_PAID_FUNCTIONS as readonly string[]).not.toContain(fn);
    }
  });
});

describe("request size: the real bytes, never the Content-Length the client claims", () => {
  // Reviewer, 22 Nov 2026: the cap read the client's Content-Length, so leaving it out
  // (or lying, or chunking) made the body unbounded. readBodyCapped counts what arrives.
  const user = { Authorization: `Bearer ${USER_TOKEN}` };
  /** A body sent as a stream (chunked: no Content-Length), recording how much was pulled. */
  function streamed(total: number, chunk = 4096, extra: Record<string, string> = {}, failAt?: number) {
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (failAt !== undefined && sent >= failAt) { c.error(new Error("connection reset")); return; }
        if (sent >= total) { c.close(); return; }
        const n = Math.min(chunk, total - sent);
        sent += n;
        c.enqueue(new Uint8Array(n).fill(0x61));
      },
    });
    const req = new Request("https://x.supabase.co/functions/v1/elevenlabs-tts", {
      method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...user, ...extra },
      body: stream, duplex: "half",
    } as RequestInit);
    return { req, pulled: () => sent };
  }
  const bytes = (n: number) => new Request("https://x.supabase.co/functions/v1/elevenlabs-tts", {
    method: "POST", headers: { "content-type": "application/json", ...user }, body: `{"text":"${"a".repeat(n - 11)}"}`,
  });

  it("abuse: a body over the cap with no Content-Length → 413, before auth and before TTS", async () => {
    const { req } = streamed(DEFAULT_MAX_BODY_BYTES + 1);
    expect(req.headers.get("content-length")).toBeNull();
    const deps = fakeDeps();
    const getUserId = vi.spyOn(deps, "getUserId");
    const tts = vi.fn(async () => {});
    const res = await paidFunction(req, deps, tts);
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ code: BODY_TOO_LARGE_CODE });
    expect(tts).not.toHaveBeenCalled();
    expect(getUserId).not.toHaveBeenCalled();
    expect(deps.counts.size).toBe(0);
  });

  it("abuse: a small Content-Length on a big body → 413 (the header is not believed)", async () => {
    const { req } = streamed(DEFAULT_MAX_BODY_BYTES * 4, 4096, { "content-length": "12" });
    expect(req.headers.get("content-length")).toBe("12");
    const tts = vi.fn(async () => {});
    expect((await paidFunction(req, fakeDeps(), tts)).status).toBe(413);
    expect(tts).not.toHaveBeenCalled();
  });

  it("abuse: a chunked body is refused the moment it passes the cap; the rest is never read", async () => {
    const total = 50 * 1024 * 1024;
    const { req, pulled } = streamed(total, 1024);
    const r = await guardPaidCall(req, "elevenlabs-tts", fakeDeps());
    expect(r.refusal?.status).toBe(413);
    // Pulled at most the cap plus the stream's read-ahead, never the 50 MB.
    expect(pulled()).toBeLessThan(DEFAULT_MAX_BODY_BYTES + 64 * 1024);
  });

  it("no harm: a body exactly at the cap passes, and the function can still read all of it", async () => {
    const req = bytes(DEFAULT_MAX_BODY_BYTES);
    expect(new TextEncoder().encode(await req.clone().text()).byteLength).toBe(DEFAULT_MAX_BODY_BYTES);
    const r = await guardPaidCall(req, "elevenlabs-tts", fakeDeps());
    expect(r.refusal).toBeNull();
    expect(((await req.json()) as { text: string }).text.length).toBe(DEFAULT_MAX_BODY_BYTES - 11);
    // One byte more is refused.
    expect((await guardPaidCall(bytes(DEFAULT_MAX_BODY_BYTES + 1), "elevenlabs-tts", fakeDeps())).refusal?.status).toBe(413);
  });

  it("no harm: a normal call, streamed or not, still works and its body is intact", async () => {
    const tts = vi.fn(async () => {});
    expect((await paidFunction(post(user), fakeDeps(), tts)).status).toBe(200);
    const { req } = streamed(2000);
    const r = await guardPaidCall(req, "elevenlabs-tts", fakeDeps());
    expect(r.refusal).toBeNull();
    expect((await req.text()).length).toBe(2000);
    // A bodiless call (a GET) is not read at all.
    const get = new Request("https://x.supabase.co/functions/v1/voice-to-text", { headers: user });
    expect((await guardPaidCall(get, "voice-to-text", fakeDeps(), { allowGuests: false })).refusal).toBeNull();
    expect(tts).toHaveBeenCalledTimes(1);
  });

  it("outage: a body stream that breaks is a 400, never a pass and never a crash", async () => {
    const { req } = streamed(10_000, 1000, {}, 3000);
    const tts = vi.fn(async () => {});
    const res = await paidFunction(req, fakeDeps(), tts);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: BODY_UNREADABLE_CODE });
    expect(tts).not.toHaveBeenCalled();
    // A body already read before the guard has no knowable size: refused, not passed.
    const used = post(user);
    await used.text();
    expect((await guardPaidCall(used, "elevenlabs-tts", fakeDeps())).refusal?.status).toBe(400);
  });

  it("the privacy-lane step before the guard reads under the same cap (correct-spelling, translate-universal)", async () => {
    const { req, pulled } = streamed(10 * 1024 * 1024, 1024);
    expect(await readJsonCapped(req)).toHaveProperty("status", 413);
    expect(pulled()).toBeLessThan(DEFAULT_MAX_BODY_BYTES + 64 * 1024);
    const ok = post(user);
    expect(await readJsonCapped(ok)).toEqual({ body: { text: "a" } });
    expect(await ok.json()).toEqual({ text: "a" }); // the handler still reads the original
    const notJson = new Request("https://x/fn", { method: "POST", body: "not json" });
    expect(await readJsonCapped(notJson)).toEqual({ body: null });
  });

  it("one helper: the header-only check is gone and no guarded function parses a body before the cap", () => {
    expect(read("supabase/functions/_shared/paidCallGuard.ts")).not.toMatch(/headers\.get\(["']content-length["']\)/i);
    expect(read("supabase/functions/voice-to-text/index.ts")).toMatch(/maxBodyBytes:\s*8 \* 1024 \* 1024/);
    expect(read("supabase/functions/elevenlabs-tts-smart/index.ts")).toMatch(/String\(rawText\)\.slice\(0, TTS_MAX_CHARACTERS\)/);
    const guarded = readdirSync(join(root, "supabase/functions"))
      .filter((d) => existsSync(join(root, "supabase/functions", d, "index.ts")))
      .filter((d) => /paidCallGuardDeno\.ts/.test(read(`supabase/functions/${d}/index.ts`)));
    expect(guarded.length).toBeGreaterThanOrEqual(15); // 17 until openai-tts and openai-realtime were deleted
    const laneReaders: string[] = [];
    for (const fn of guarded) {
      const src = read(`supabase/functions/${fn}/index.ts`);
      // A clone parsed before the guard skips the cap: it must go through readJsonBeforeGuard.
      expect(src, fn).not.toMatch(/\.clone\(\)\s*\.\s*(json|text|arrayBuffer|formData|blob)\(/);
      if (/privacyLaneForRequest\(req, laneBody\)/.test(src)) {
        expect(src, fn).toMatch(/const \{ body: laneBody, refused \} = await readJsonBeforeGuard\(req, corsHeaders\);\s*\n\s*if \(refused\) return refused;/);
        laneReaders.push(fn);
      }
    }
    // The branch above must check something: translate and spelling read the lane from the capped body.
    expect(laneReaders.sort()).toEqual(["correct-spelling", "translate-universal"]);
  });
});

describe("every paid function is wired to the guard", () => {
  const guestFns = [...GUEST_PAID_FUNCTIONS];
  const adminFns = ["elevenlabs-dictionary-manager", "generate-fallback-images", "unified-debug-service", "system-diagnostics"];
  const signedInFns = ["voice-to-text", "elevenlabs-agent-signed-url"];

  it("guards before the paid API, and lets the guest pass header through CORS", () => {
    expect(guestFns.length).toBeGreaterThan(0);
    for (const fn of [...guestFns, ...adminFns, ...signedInFns]) {
      const src = read(`supabase/functions/${fn}/index.ts`);
      expect(src, fn).toMatch(/from ["']\.\.\/_shared\/paidCallGuardDeno\.ts["']/);
      const gate = Math.max(src.indexOf("identifyCaller(req"), src.indexOf("paidCallRefusal(req"), src.indexOf("guardCallWithCors(req"));
      expect(gate, `${fn} calls the guard`).toBeGreaterThan(0);
      // The read-only credit check (/v1/user/subscription, service role only) is free.
      // Request entry: the handler (helpers above it are only reached through it).
      const entry = src.search(/const handleRequest = async|^(?:Deno\.)?serve\(/m);
      expect(entry, `${fn} has a request handler`).toBeGreaterThan(0);
      expect(gate, `${fn} guards inside its handler`).toBeGreaterThan(entry);
      const after = src.slice(entry);
      const paidRel = after.search(/fetch\(\s*[`'"]https:\/\/api\.(?!elevenlabs\.io\/v1\/user\/)|chatCompletionWithFallback\(|translateSingleText\(|detectIfEnglish\(/);
      if (paidRel > 0) expect(gate, `${fn} guards before its paid call`).toBeLessThan(entry + paidRel);
      if (guestFns.includes(fn as never) && /Access-Control-Allow-Headers['"]?\s*:/.test(src)) {
        expect(src, `${fn} CORS allows ${GUEST_PASS_HEADER}`).toMatch(/Access-Control-Allow-Headers['"]?\s*:\s*['"][^'"]*x-t2r-guest/);
      }
    }
    for (const fn of adminFns) expect(read(`supabase/functions/${fn}/index.ts`)).toMatch(/adminUserIds:\s*adminUserIds\(\)/);
    for (const fn of signedInFns) expect(read(`supabase/functions/${fn}/index.ts`), fn).toMatch(/(?:paidCallRefusal|guardCallWithCors)\(req, '[a-z-]+', corsHeaders, \{ allowGuests: false\b/);
  });

  it("the TTS functions charge only on a cache miss, never on cached audio", () => {
    for (const fn of ["elevenlabs-tts", "elevenlabs-tts-smart"]) {
      const src = read(`supabase/functions/${fn}/index.ts`);
      const identify = src.indexOf("identifyCaller(req");
      // The saved audio is read through the one per-account helper (_shared/accountAudio.ts).
      const cache = src.indexOf("await readSavedAudio(");
      const charge = src.indexOf("chargeCall(caller");
      // Two paid calls since 5 Dec 2026: ElevenLabs (home accounts) and Workers AI (linked and
      // school accounts, supabase/functions/_shared/readAloudVoice.ts). Both come after the charge.
      const elevenLabs = src.search(/voiceFetch\(lane,\s*(apiUrl|`https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech)/);
      const workersAi = src.search(/speakForSchool\(/);
      expect(identify).toBeGreaterThan(0);
      expect(identify).toBeLessThan(cache);
      expect(cache).toBeLessThan(charge);
      expect(elevenLabs).toBeGreaterThan(0);
      expect(workersAi).toBeGreaterThan(0);
      expect(charge).toBeLessThan(Math.min(elevenLabs, workersAi));
    }
  });

  it("the counter is an additive migration callable only by the service role; guest-pass is deployed open", () => {
    const sql = read("supabase/migrations/20261103120000_paid_call_rate.sql");
    expect(sql).toMatch(/create table if not exists public\.paid_call_rate/);
    expect(sql).toMatch(/revoke all on function public\.paid_call_hit\(text\[\], integer\[\], integer\[\]\) from public, anon, authenticated/);
    expect(sql).not.toMatch(/\bdrop\s+table\b|\bdelete\s+from\s+public\.(?!paid_call_rate)/i);
    expect(read("supabase/config.toml")).toMatch(/\[functions\.guest-pass\]\s*\nverify_jwt = false/);
  });

  it("no app code calls a paid function with a raw fetch that skips the session", () => {
    const src = read("src/components/InteractiveWord.tsx");
    expect(src).not.toMatch(/fetch\(\s*['"`]https:\/\/[^'"`]+\/functions\/v1\/elevenlabs-tts/);
  });
});

describe("the app sends a guest pass only when signed out", () => {
  const URL_TTS = "https://p.supabase.co/functions/v1/elevenlabs-tts";
  function harness() {
    const calls: { url: string; headers: Headers }[] = [];
    const base = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      if (url.endsWith("/guest-pass")) return new Response(JSON.stringify({ pass: "v1.g.9999999999.s", expires_at: 9999999999 }), { status: 200 });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    return { calls, f: withGuestPass(base, "https://p.supabase.co", ANON) };
  }

  it("signed out: the paid call carries the pass", async () => {
    const { calls, f } = harness();
    await f(URL_TTS, { method: "POST", headers: { Authorization: `Bearer ${ANON}` } });
    const tts = calls.find((c) => c.url === URL_TTS)!;
    expect(tts.headers.get(GUEST_PASS_HEADER)).toBe("v1.g.9999999999.s");
  });

  it("signed in: the session token goes as is, with no pass and no guest-pass fetch", async () => {
    const { calls, f } = harness();
    await f(URL_TTS, { method: "POST", headers: { Authorization: `Bearer ${USER_TOKEN}` } });
    expect(calls.map((c) => c.url)).toEqual([URL_TTS]);
    expect(calls[0].headers.get("Authorization")).toBe(`Bearer ${USER_TOKEN}`);
    expect(calls[0].headers.get(GUEST_PASS_HEADER)).toBeNull();
  });
});

describe("the caller's address cannot be chosen by the caller (d10 audit)", () => {
  const r = (h: Record<string, string>) => new Request("https://example.test/f", { headers: h });

  it("Cloudflare's cf-connecting-ip wins over a forged X-Forwarded-For", () => {
    expect(clientIp(r({ "cf-connecting-ip": "198.51.100.9", "x-forwarded-for": "203.0.113.1, 10.0.0.1" }))).toBe("198.51.100.9");
    expect(clientIp(r({ "cf-connecting-ip": " 198.51.100.9 ", "x-real-ip": "203.0.113.2" }))).toBe("198.51.100.9");
  });

  it("a new forged X-Forwarded-For per request does not open a new bucket while Cloudflare names the caller", () => {
    const seen = new Set(["203.0.113.1", "203.0.113.2", "203.0.113.3"].map((f) => clientIp(r({ "cf-connecting-ip": "198.51.100.9", "x-forwarded-for": f }))));
    expect([...seen]).toEqual(["198.51.100.9"]);
  });

  it("without Cloudflare it falls back to the first forwarded hop, then x-real-ip, then unknown", () => {
    expect(clientIp(r({ "x-forwarded-for": "203.0.113.1, 10.0.0.1" }))).toBe("203.0.113.1");
    expect(clientIp(r({ "cf-connecting-ip": "  ", "x-forwarded-for": "203.0.113.1" }))).toBe("203.0.113.1");
    expect(clientIp(r({ "x-real-ip": "203.0.113.2" }))).toBe("203.0.113.2");
    expect(clientIp(r({}))).toBe("unknown");
    expect(clientIpOrNull(r({}))).toBeNull();
    expect(clientIpOrNull(r({ "cf-connecting-ip": "198.51.100.9" }))).toBe("198.51.100.9");
  });

  it("every function that limits or records by address reads it through clientIp, never a raw header", () => {
    const raw: string[] = [];
    const fnRoot = join(root, "supabase/functions");
    for (const d of readdirSync(fnRoot, { withFileTypes: true }).filter((e) => e.isDirectory())) {
      for (const f of readdirSync(join(fnRoot, d.name), { recursive: true }) as string[]) {
        const rel = `${d.name}/${f}`;
        if (!/\.(ts|js)$/.test(f) || rel === "_shared/paidCallGuard.ts") continue;
        // corsAdvanced only lists header names it allows.
        if (["_shared/corsAdvanced.js", "_shared/corsAdvanced.ts"].includes(rel)) continue;
        if (/headers\.get\(\s*['"](x-forwarded-for|x-real-ip|cf-connecting-ip)['"]/i.test(readFileSync(join(fnRoot, rel), "utf8"))) raw.push(rel);
      }
    }
    expect(raw).toEqual([]);
  });
});
