// The story and its pictures describe one child: the story writer is told the same hair and
// clothes the picture maker is given, from the same settings. All names here are invented.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction } from "./harness";
import { childLook, buildCharacterSheet } from "../../../supabase/functions/_shared/imagePrompt";

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV };
  s.rpc = { paid_call_hit: null, institution_ai_lane: "family" };
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// The settings as each side receives them: the app sends the story writer `avatarType` and keeps
// the skin tone apart, and sends the picture maker one `avatar`.
const SETTINGS = { name: "Zephyrine", age: 7, nativeLanguage: "en", favoriteColor: "Red" };
const PICTURE_SIDE = { ...SETTINGS, avatar: { type: "boy", skinTone: "medium" } };

describe("one child in the words and the pictures", () => {
  it("is the same on every page: nothing but the settings decides the look", () => {
    expect(childLook(PICTURE_SIDE)).toEqual(childLook({ ...PICTURE_SIDE }));
    expect(childLook(PICTURE_SIDE).outfit).toBe("a red t-shirt, blue jeans and white sneakers");
    expect(childLook(PICTURE_SIDE).hair).toMatch(/short/);
    expect(childLook({ ...PICTURE_SIDE, avatar: { type: "girl", skinTone: "medium" } }).hair).toMatch(/long/);
    expect(buildCharacterSheet(PICTURE_SIDE)).toContain(childLook(PICTURE_SIDE).hair);
  });

  it("the story writer is told that hair and those clothes", async () => {
    const body = {
      bundle: {
        sessionId: "s1",
        storyContent: `Write page 1. Character Info: ${JSON.stringify({ ...SETTINGS, avatarType: "boy" })}\nSpecial request: a story about a red kite.`,
        avatarData: { skinTone: "medium" },
        systemSettings: { gradeLevel: 1, complianceTarget: 90 },
      },
      config: { sessionType: "premium", pageNumber: 1, sessionId: "s1" },
    };
    const req = new Request("https://project.supabase.test/functions/v1/generate-adaptive-story", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ENV.SUPABASE_SERVICE_ROLE_KEY}` },
      body: JSON.stringify(body),
    });
    const run = await runFunction("generate-adaptive-story", req, "echo");
    const asked = run.outbound.map((o) => o.body ?? "").join("\n");
    const look = childLook(PICTURE_SIDE);
    expect(asked, run.text.slice(0, 200)).toContain(`has ${look.hair} and wears ${look.outfit}.`);
  }, 30000);
});
