// The stand-in database client every function gets by default. PostgREST sends a written row
// back only when the request asks for it, so a write followed by select() has to ask.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "../../../supabase/functions/_vendor/supabase-js@2.57.4.bundle.mjs";

/** A write as PostgREST answers it: the new row only when asked for, otherwise an empty 201. */
const written = (init?: RequestInit) => {
  const prefer = new Headers(init?.headers).get("Prefer") ?? "";
  return /return=representation/.test(prefer) && !/return=minimal/.test(prefer)
    ? new Response(JSON.stringify([{ id: "row-1" }]), { status: 201, headers: { "Content-Type": "application/json" } })
    : new Response(null, { status: 201 });
};

describe("what our database client asks for", () => {
  afterEach(() => vi.unstubAllGlobals());

  const sent = async (work: (db: ReturnType<typeof createClient>) => Promise<unknown>) => {
    const prefers: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      prefers.push(new Headers(init?.headers).get("Prefer") ?? "");
      return written(init);
    });
    await work(createClient("https://project.supabase.test", "service-key"));
    return prefers;
  };

  it("asks for the row back when a write is followed by select, and only for that request", async () => {
    let row: unknown;
    const prefers = await sent(async (db) => {
      row = (await db.from("t").insert({ a: 1 }).select("id")).data;
      await db.from("t").insert({ a: 2 });
    });
    expect(row).toEqual([{ id: "row-1" }]);
    expect(prefers).toEqual(["return=representation", "return=minimal"]);
  });

  it("does not turn the next insert into an upsert, or keep a count request", async () => {
    const prefers = await sent(async (db) => {
      await db.from("t").upsert({ a: 1 }).select("id");
      await db.from("t").select("id", { count: "exact" });
      await db.from("t").insert({ a: 2 });
    });
    expect(prefers).toEqual([
      "resolution=merge-duplicates, return=representation",
      "return=minimal, count=exact",
      "return=minimal",
    ]);
  });
});
