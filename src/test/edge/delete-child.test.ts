// Removing one child must take the saved read-aloud audio with it: it can say the child's name.
// Before this, the browser deleted the profile row only. Real path: delete-child run as deployed
// (./harness.ts) over the Supabase stub. Made-up accounts only.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor } from "./harness";

const PARENT = "11111111-1111-1111-1111-111111111111";
const STRANGER = "22222222-2222-2222-2222-222222222222";
const CHILD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const THEIRS = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOKEN = tokenFor("authenticated", PARENT);
const AUDIO = `tts-cache/users/${PARENT}/aa.mp3`;
const OTHER_AUDIO = `tts-cache/users/${STRANGER}/bb.mp3`;
const SORRY = "We couldn't remove that child just now. Please try again.";

const children = [
  { id: CHILD, parent_user_id: PARENT },
  { id: THEIRS, parent_user_id: STRANGER },
];

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (token) => (token === TOKEN ? PARENT : null);
  s.rpc = {};
  s.tables = { child_profiles: children };
  s.tableErrors = {};
  s.storage = { [AUDIO]: new Uint8Array([7]), [OTHER_AUDIO]: new Uint8Array([8]) };
  s.storageErrors = {};
  s.removeIsIgnored = false;
  s.onRemove = undefined;
});
afterEach(() => vi.unstubAllGlobals());

async function remove(childId: unknown, token: string | null = TOKEN) {
  const run = await runFunction(
    "delete-child",
    new Request("https://project.supabase.test/functions/v1/delete-child", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ child_id: childId }),
    }),
    "audio",
  );
  return { status: run.response.status, ...(JSON.parse(run.text) as { success: boolean; error?: string }) };
}
const stored = () => Object.keys(edgeState().storage!).sort();
const deletes = () => (edgeState().writes ?? []).filter((w) => w.op === "delete");

/** Neither the profile nor any audio was touched. */
function expectNothingRemoved() {
  expect(deletes()).toEqual([]);
  expect(stored()).toEqual([AUDIO, OTHER_AUDIO].sort());
}

describe("removing one child", () => {
  it("removes the account's saved audio and the parent's own child, and no other family's", async () => {
    expect(await remove(CHILD)).toEqual({ status: 200, success: true });
    expect(stored()).toEqual([OTHER_AUDIO]);
    expect(deletes()).toEqual([{ table: "child_profiles", op: "delete", filters: [["id", CHILD], ["parent_user_id", PARENT]] }]);
  });

  it("refuses another parent's child and touches nothing", async () => {
    expect(await remove(THEIRS)).toMatchObject({ status: 404, success: false });
    expectNothingRemoved();
  });

  it.each([
    ["no sign-in", null],
    ["a token that is nobody's", "not-a-token"],
  ])("refuses %s", async (_name, token) => {
    expect(await remove(CHILD, token)).toMatchObject({ status: 401, success: false });
    expectNothingRemoved();
  });

  it.each([undefined, 5, "", "1 or 1=1"])("refuses the child id %j", async (bad) => {
    expect(await remove(bad)).toMatchObject({ status: 400, success: false });
    expectNothingRemoved();
  });

  it("keeps the child when the profile cannot be read", async () => {
    edgeState().tableErrors = { child_profiles: "database unavailable" };
    expect(await remove(CHILD)).toEqual({ status: 200, success: false, error: SORRY });
    expectNothingRemoved();
  });

  it.each(["list", "remove"] as const)("keeps the child when the audio %s keeps failing", async (kind) => {
    edgeState().storageErrors = { [kind]: Infinity };
    expect(await remove(CHILD)).toEqual({ status: 200, success: false, error: SORRY });
    expectNothingRemoved();
  });

  // The stub answers the ownership read first and the delete second.
  it("says it failed when the delete removed no row", async () => {
    let read = 0;
    edgeState().tables = { get child_profiles() { return read++ === 0 ? children : []; } };
    expect(await remove(CHILD)).toEqual({ status: 200, success: false, error: SORRY });
  });

  it("removes a read-aloud that was saved while the child was being removed", async () => {
    let read = 0;
    const late = `tts-cache/users/${PARENT}/late.mp3`;
    edgeState().tables = {
      get child_profiles() {
        if (read++ === 1) edgeState().storage![late] = new Uint8Array([9]);
        return children;
      },
    };
    expect(await remove(CHILD)).toEqual({ status: 200, success: true });
    expect(stored()).toEqual([OTHER_AUDIO]);
  });
});
