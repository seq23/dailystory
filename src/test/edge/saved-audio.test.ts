// Saved read-aloud audio can say a child's name, so deleting an account must take it too.
// Real path: the two voice functions and delete-user-account, run as deployed (./harness.ts),
// over the storage stub in ./stub-supabase.ts. Plus the count of files no account owns.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./stub-supabase";
import { edgeState } from "./state";
import { ENV, FAKE_MP3, runFunction, tokenFor, type Run } from "./harness";
import { REMOVAL_ENABLED, sweep } from "../../../scripts/privacy/saved-audio-sweep.mjs";

const ONE = "11111111-1111-1111-1111-111111111111";
const TWO = "22222222-2222-2222-2222-222222222222";
const GONE = "33333333-3333-3333-3333-333333333333";
const TOKEN_ONE = tokenFor("authenticated", ONE);
const TOKEN_TWO = tokenFor("authenticated", TWO);
const NAME = "Quillon";
const STORY = `${NAME} looked up at the night sky and waved at the tiny silver rocket.`;
const HEX = (n: number) => createHash("sha256").update(String(n)).digest("hex");

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === TOKEN_ONE ? ONE : t === TOKEN_TWO ? TWO : null);
  s.emailFor = () => "parent@example.test";
  s.rpc = { paid_call_hit: null, institution_ai_lane: "family" };
  s.tables = { subscribers: [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }] };
  s.tableErrors = {};
  s.storage = {};
  s.storageErrors = {};
  s.removeIsIgnored = false;
  s.onRemove = undefined;
  s.deletedUsers = [];
  s.getUserError = undefined;
  s.deleteUserError = undefined;
});
afterEach(() => vi.unstubAllGlobals());

const files = () => Object.keys(edgeState().storage!).sort();
const filesOf = (id: string) => files().filter((f) => f.startsWith(`tts-cache/users/${id}/`));
const put = (path: string) => {
  edgeState().storage![`tts-cache/${path}`] = new Uint8Array([7]);
};

const VOICE = [
  { fn: "elevenlabs-tts-smart", body: { text: STORY, voice_id: "XB0fDUnXU5powFXDhCwa", model_id: "eleven_flash_v2_5", context: "learning" }, audioOf: (j: Record<string, unknown>) => j.audio_base64 },
  { fn: "elevenlabs-tts", body: { text: STORY, voice: "XB0fDUnXU5powFXDhCwa", model: "eleven_turbo_v2_5", language: "en" }, audioOf: (j: Record<string, unknown>) => j.audio },
] as const;

const read = (fn: string, body: unknown, token: string) =>
  runFunction(
    fn,
    new Request(`https://project.supabase.test/functions/v1/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }),
    "audio",
  );
const spoken = (r: Run) => r.outbound.filter((o) => /aura-2/.test(o.url));

describe.each(VOICE)("saved audio from $fn", ({ fn, body, audioOf }) => {
  it("is kept only in the folder of the account that asked, never where anyone can share it", async () => {
    await read(fn, body, TOKEN_ONE);
    expect(files()).toHaveLength(1);
    expect(files()[0]).toMatch(new RegExp(`^tts-cache/users/${ONE}/[0-9a-f]{64}\\.mp3$`));
  });

  it("is played back to that account without the voice service being paid again", async () => {
    await read(fn, body, TOKEN_ONE);
    edgeState().storage![files()[0]] = new Uint8Array([9, 9]);
    const again = await read(fn, body, TOKEN_ONE);
    expect(spoken(again)).toEqual([]);
    expect(Buffer.from(String(audioOf(JSON.parse(again.text))), "base64")).toEqual(Buffer.from([9, 9]));
  });

  it("is never another family's file, even for the very same story", async () => {
    await read(fn, body, TOKEN_ONE);
    const other = await read(fn, body, TOKEN_TWO);
    expect(spoken(other)).toHaveLength(1);
    expect(filesOf(ONE)).toHaveLength(1);
    expect(filesOf(TWO)).toHaveLength(1);
  });

  it("ignores an account id or path the browser sends", async () => {
    await read(fn, { ...body, userId: TWO, user_id: TWO, path: `users/${TWO}/x.mp3` }, TOKEN_ONE);
    expect(filesOf(TWO)).toEqual([]);
    expect(filesOf(ONE)).toHaveLength(1);
  });

  it.each([
    ["a signed-out visitor", ENV.SUPABASE_ANON_KEY, 401],
    ["a caller with the server's own key, which is no one's account", ENV.SUPABASE_SERVICE_ROLE_KEY, 200],
  ])("keeps nothing for %s: there is no account that could delete it", async (_who, token, status) => {
    const r = await read(fn, body, token);
    expect(r.response.status).toBe(status);
    expect(files()).toEqual([]);
  });

  it.each([
    ["the account was deleted while it was being written", () => (edgeState().deletedUsers = [ONE])],
    ["the account cannot be confirmed", () => (edgeState().getUserError = "auth unavailable")],
  ])("does not stay when %s, and the reader still hears the page", async (_why, arrange) => {
    arrange();
    const r = await read(fn, body, TOKEN_ONE);
    expect(audioOf(JSON.parse(r.text))).toBeTruthy();
    expect(files()).toEqual([]);
  });

  it("does not make the reader wait where the runtime can finish it afterwards", async () => {
    const later: Promise<unknown>[] = [];
    vi.stubGlobal("EdgeRuntime", { waitUntil: (p: Promise<unknown>) => later.push(p) });
    await read(fn, body, TOKEN_ONE);
    expect(later.length).toBeGreaterThan(0);
    await Promise.all(later);
    expect(filesOf(ONE)).toHaveLength(1);
  });

  it("writes no story words to the log when saving fails", async () => {
    edgeState().storageErrors = { upload: Infinity };
    const r = await read(fn, body, TOKEN_ONE);
    expect(r.logs.some((l) => l.includes("Saved audio write failed"))).toBe(true);
    expect(r.logs.filter((l) => l.includes("Saved audio")).join(" ")).not.toContain(NAME);
  });
});

const remove = (token: string | null = TOKEN_ONE, body?: unknown) =>
  runFunction(
    "delete-user-account",
    new Request("https://project.supabase.test/functions/v1/delete-user-account", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    }),
    "fail",
  );
const answer = (r: Run) => JSON.parse(r.text) as { success: boolean; error?: string };
const seed = () => {
  put(`users/${ONE}/${HEX(1)}.mp3`);
  put(`users/${ONE}/${HEX(2)}.mp3`);
  put(`users/${TWO}/${HEX(1)}.mp3`);
  put(`audio/${HEX(3)}.mp3`);
};
const rowsTouched = () => (edgeState().writes ?? []).map((w) => w.table);

describe("delete-user-account and saved audio", () => {
  it("removes every file of this account, and no one else's", async () => {
    seed();
    const r = await remove();
    expect(answer(r).success).toBe(true);
    expect(edgeState().deletedUsers).toEqual([ONE]);
    expect(files()).toEqual([`tts-cache/audio/${HEX(3)}.mp3`, `tts-cache/users/${TWO}/${HEX(1)}.mp3`]);
  });

  it("removes more files than one storage call can take", async () => {
    for (let i = 0; i < 2300; i++) put(`users/${ONE}/${HEX(i)}.mp3`);
    expect(answer(await remove()).success).toBe(true);
    expect(filesOf(ONE)).toEqual([]);
  });

  it("takes the account from the sign-in, never from what the browser sends", async () => {
    seed();
    await remove(TOKEN_ONE, { userId: TWO, user_id: TWO });
    expect(edgeState().deletedUsers).toEqual([ONE]);
    expect(filesOf(TWO)).toHaveLength(1);
  });

  it.each([null, ENV.SUPABASE_ANON_KEY])("removes nothing for a caller who is not signed in (%s)", async (token) => {
    seed();
    const r = await remove(token);
    expect(r.response.status).toBe(401);
    expect(files()).toHaveLength(4);
  });

  it("tries again when storage fails once", async () => {
    seed();
    edgeState().storageErrors = { list: 1, remove: 1 };
    expect(answer(await remove()).success).toBe(true);
    expect(filesOf(ONE)).toEqual([]);
  });

  it.each([
    ["the folder cannot be listed", () => (edgeState().storageErrors = { list: Infinity })],
    ["the files cannot be removed", () => (edgeState().storageErrors = { remove: Infinity })],
    ["storage says fine but removes nothing", () => (edgeState().removeIsIgnored = true)],
  ])("says the account was not deleted, and deletes nothing, when %s", async (_why, arrange) => {
    seed();
    arrange();
    const r = await remove();
    expect(r.response.status).toBe(200);
    expect(answer(r)).toMatchObject({ success: false, error: expect.stringContaining("has not been deleted") });
    expect(edgeState().deletedUsers).toEqual([]);
    expect(rowsTouched()).toEqual([]);
  });

  it.each(["saved_stories", "child_profiles", "ai_prompt_debug_log", "analytics_sessions", "cost_tracking"])(
    "keeps the account and does not report success when %s fails",
    async (table) => {
      edgeState().tableErrors = { [table]: "permission denied" };
      const r = await remove();
      expect(answer(r).success).toBe(false);
      expect(edgeState().deletedUsers).toEqual([]);
    },
  );

  it("removes the rows that can hold story words, only ever this account's", async () => {
    await remove();
    const writes = edgeState().writes!;
    for (const table of ["saved_stories", "ai_prompt_debug_log", "image_generation_debug", "read_aloud_practice", "read_aloud_time_zone"]) {
      expect(writes).toContainEqual({ table, op: "delete", filters: [["user_id", ONE]] });
    }
    expect(writes).toContainEqual({ table: "user_content_signatures", op: "delete", filters: [["user_identifier", ONE]] });
    expect(writes).toContainEqual({ table: "cost_tracking", op: "update", filters: [["user_id", ONE]] });
    for (const write of writes) expect(write.filters.map(([, value]) => value)).toEqual([ONE]);
  });

  it("leaves the school's records, which follow the school's agreement", async () => {
    await remove();
    expect(rowsTouched().filter((t) => t.startsWith("institution_"))).toEqual([]);
  });

  it("removes a file that arrives while the account is being deleted", async () => {
    seed();
    // A page still being read saves its audio after the first sweep, just before the sign-in goes.
    const auth = edgeState().deletedUsers!;
    const push = auth.push.bind(auth);
    auth.push = (id: string) => {
      put(`users/${ONE}/${HEX(98)}.mp3`);
      return push(id);
    };
    expect(answer(await remove()).success).toBe(true);
    expect(filesOf(ONE)).toEqual([]);
  });

  it("does not report success when a late file cannot be removed", async () => {
    const auth = edgeState().deletedUsers!;
    const push = auth.push.bind(auth);
    auth.push = (id: string) => {
      put(`users/${ONE}/${HEX(98)}.mp3`);
      edgeState().storageErrors = { remove: Infinity };
      return push(id);
    };
    const r = await remove();
    expect(answer(r)).toMatchObject({ success: false, error: expect.stringContaining("contact support") });
    expect(edgeState().inserts!.map((i) => (i.row as { event_type?: string }).event_type)).toContain("account_deletion_files_left");
  });

  it("does not report success when the sign-in record cannot be removed", async () => {
    edgeState().deleteUserError = "auth unavailable";
    expect(answer(await remove()).success).toBe(false);
  });

  it("refuses an account id that would widen the sweep to other families", async () => {
    // Loaded by a built path, as harness.ts does: the app typecheck must not follow Deno code.
    const name = "accountAudio";
    const { accountAudioFolder } = await import(/* @vite-ignore */ `../../../supabase/functions/_shared/${name}.ts`);
    for (const id of ["", "..", `${ONE}/..`, `${ONE}/x`]) expect(() => accountAudioFolder(id)).toThrow();
    expect(accountAudioFolder(ONE)).toBe(`users/${ONE}`);
  });

  it("deletes stored files through the storage service, never by editing its tables", () => {
    // A row removed from storage.objects by SQL leaves the real file behind.
    const root = "supabase";
    const sources = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.(ts|sql)$/.test(f));
    expect(sources.length).toBeGreaterThan(20);
    for (const f of sources) expect(readFileSync(`${root}/${f}`, "utf8"), f).not.toMatch(/delete\s+from\s+storage\.objects/i);
  });
});

describe("the count of audio no account owns", () => {
  const arrange = () => {
    put(`audio/${HEX(1)}.mp3`);
    put(`audio/${HEX(2)}.mp3`);
    put("audio/keep-me.txt");
    put(`users/${ONE}/${HEX(3)}.mp3`);
    put(`users/${GONE}/${HEX(4)}.mp3`);
    edgeState().deletedUsers = [GONE];
  };

  it("counts and removes nothing, even when asked to remove: the switch is off", async () => {
    arrange();
    expect(REMOVAL_ENABLED).toBe(false);
    const report = await sweep(createClient(), { execute: true });
    expect(report).toEqual({ old: 2, unrecognised: 1, orphanAccounts: 1, orphanFiles: 1, unchecked: 0, removed: 0 });
    expect(files()).toHaveLength(5);
  });

  it("removes nothing without --execute once the switch is on", async () => {
    arrange();
    await sweep(createClient(), { enabled: true });
    expect(files()).toHaveLength(5);
  });

  it("once on, removes only unowned saved audio: never a live account's, never another kind of file", async () => {
    arrange();
    const report = await sweep(createClient(), { execute: true, enabled: true });
    expect(report.removed).toBe(3);
    expect(files()).toEqual(["tts-cache/audio/keep-me.txt", `tts-cache/users/${ONE}/${HEX(3)}.mp3`]);
  });

  it("keeps an account's files when it cannot tell whether the account exists", async () => {
    arrange();
    edgeState().getUserError = "auth unavailable";
    const report = await sweep(createClient(), { execute: true, enabled: true });
    expect(report).toMatchObject({ orphanAccounts: 0, unchecked: 2 });
    expect(filesOf(GONE)).toHaveLength(1);
  });

  it("stops rather than reporting a count when a folder cannot be listed", async () => {
    arrange();
    edgeState().storageErrors = { list: Infinity };
    await expect(sweep(createClient(), {})).rejects.toThrow(/could not list/);
  });
});
