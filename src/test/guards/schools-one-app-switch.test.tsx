import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { schoolsOneAppOn } from "@/config/schoolsOneApp";
import { ImageFallbackService } from "@/services/ImageFallbackService";
import { StoryImageService } from "@/services/StoryImageService";

// One app for schools ships switched off. Only the exact build value "on" turns it on, and it only
// changes what the school-facing screen says: the school privacy lane is decided on the server.
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

const COMING_SOON = "/story-picture-placeholder.svg";
const OFF_FOR_SCHOOLS = "/story-picture-off.svg";
const picture = async (answer: unknown) => {
  invoke.mockResolvedValue({ data: answer, error: null });
  return StoryImageService.generateStoryImage("A fox finds a kite.", {}, "test-session", 1);
};

beforeEach(() => {
  StoryImageService.clearSession();
  sessionStorage.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the one-app-for-schools switch", () => {
  it.each([undefined, null, "", "true", "1", "ON", "on ", "off", true])("stays off for %j", (value) => {
    vi.stubEnv("VITE_SCHOOLS_ONE_APP", undefined as unknown as string);
    expect(schoolsOneAppOn(value)).toBe(false);
  });

  it('turns on only for the exact value "on"', () => {
    expect(schoolsOneAppOn("on")).toBe(true);
  });

  it("is off in this repository: no environment file, build config or workflow turns it on", () => {
    // journey.yml may build a second copy with the switch on, to walk that state. Nothing else may.
    for (const file of [".env", "vite.config.ts", "package.json", ".github/workflows/deploy-functions.yml", ".github/workflows/sync-edge-secrets.yml"])
      expect(readFileSync(file, "utf8"), file).not.toContain("VITE_SCHOOLS_ONE_APP");
  });

  it("off: a school account's refused picture shows exactly what it shows today", async () => {
    await expect(picture({ success: false, skipped: "school-privacy" })).resolves.toMatchObject({ url: COMING_SOON, isFallback: true });
  });

  it("on: a school account's refused picture says pictures are off, and counts as a stand-in picture", async () => {
    vi.stubEnv("VITE_SCHOOLS_ONE_APP", "on");
    const shown = await picture({ success: false, skipped: "school-privacy" });
    expect(shown).toMatchObject({ url: OFF_FOR_SCHOOLS, isFallback: true });
    expect(ImageFallbackService.isFallbackImage(shown.url)).toBe(true);
    expect(readFileSync(`public${OFF_FOR_SCHOOLS}`, "utf8")).toContain("Pictures are off for school accounts");
  });

  it("on: a family whose pictures fail is never told its account is a school account", async () => {
    vi.stubEnv("VITE_SCHOOLS_ONE_APP", "on");
    await expect(picture({ success: false, error: "pictures-off" })).resolves.toMatchObject({ url: COMING_SOON });
  });
});
