// CodeQL js/stack-trace-exposure (10 Dec 2026): an edge function's error answer carries a
// fixed message and the status; the detail goes only to the function log, with email
// addresses masked and length capped. Our own caller-facing messages (PublicError) pass on.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  errorResponse,
  GENERIC_ERROR,
  logError,
  PublicError,
  publicErrorMessage,
} from "../../../supabase/functions/_shared/sanitizeError";

const internal = () =>
  new Error('relation "subscribers" violates constraint for parent@example.test at db.internal:5432');

afterEach(() => vi.restoreAllMocks());

describe("errorResponse: the caller never sees the error's detail", () => {
  it("an internal error answers the fixed message with the status, and nothing from the error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse("create-checkout", internal(), { status: 502, headers: { "X-Cors": "1" } });
    expect(res.status).toBe(502);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(res.headers.get("X-Cors")).toBe("1");
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: GENERIC_ERROR });
    expect(text).not.toMatch(/subscribers|parent@|db\.internal|at /);
  });

  it("a thrown string or object is not passed on either", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(publicErrorMessage("fn", "Stripe key sk_test_123 refused")).toBe(GENERIC_ERROR);
    expect(publicErrorMessage("fn", { message: "secret" })).toBe(GENERIC_ERROR);
    expect(publicErrorMessage("fn", undefined, "Translation failed")).toBe("Translation failed");
  });

  it("our own PublicError message reaches the caller as written, with the fixed fields kept", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse("create-checkout", new PublicError("You already have an active premium subscription. No payment needed!"), {
      body: { success: false },
    });
    expect(await res.json()).toEqual({ success: false, error: "You already have an active premium subscription. No payment needed!" });
  });

  it("a fixed field can never overwrite the public error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse("fn", internal(), { body: { error: "leak" } });
    expect((await res.json()).error).toBe(GENERIC_ERROR);
  });
});

describe("logError: the detail is logged without user data", () => {
  it("logs the name, the message with emails masked, and stack frames", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("create-checkout", internal());
    expect(spy).toHaveBeenCalledTimes(1);
    const line = spy.mock.calls[0].join(" ");
    expect(line).toContain("[create-checkout] error");
    expect(line).toContain("violates constraint");
    expect(line).toContain("[email]");
    expect(line).not.toContain("parent@example.test");
    const logged = JSON.parse(spy.mock.calls[0][1] as string) as { name: string; frames: string[] };
    expect(logged.name).toBe("Error");
    expect(logged.frames.length).toBeGreaterThan(0);
    expect(logged.frames.length).toBeLessThanOrEqual(5);
  });

  it("caps a long message", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("fn", new Error("x".repeat(5000)));
    const logged = JSON.parse(spy.mock.calls[0][1] as string) as { message: string };
    expect(logged.message.length).toBe(300);
  });
});

// CodeQL alerts 71/72 (10 Dec 2026): the CORS error reply echoed any string it was handed, so a thrown
// string (a caught value) reached the caller. Only a PublicError's own text may pass.
describe("createDynamicCorsErrorResponse: never echoes a caught value", () => {
  it("a thrown string answers the fixed message; a PublicError passes on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { createDynamicCorsErrorResponse } = await import("../../../supabase/functions/_shared/corsAdvanced.js");
    const leaked = await createDynamicCorsErrorResponse("db.internal:5432 at handler (index.ts:12)", null, 500).text();
    expect(JSON.parse(leaked).error).toBe(GENERIC_ERROR);
    expect(leaked).not.toMatch(/db\.internal|index\.ts/);
    const ours = await createDynamicCorsErrorResponse(new PublicError("Invalid action parameter"), null, 400).json();
    expect(ours.error).toBe("Invalid action parameter");
  });
});
