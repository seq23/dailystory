import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { ImageWithFallback } from "@/components/ImageWithFallback";
import i18n from "@/i18n/config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { schoolsOneAppOn } from "@/config/schoolsOneApp";
import { ImageFallbackService } from "@/services/ImageFallbackService";
import { StoryImageService } from "@/services/StoryImageService";

// One app for schools ships switched off. Only the exact build value "on" turns it on, and it only
// changes the sentence on /schools: the school privacy lane is decided on the server, and the honest
// picture stand-in for a refused account does not wait for the switch.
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

  it.each([undefined, "on"])("switch %j: a refused school or class-linked account is told pictures are off", async (value) => {
    vi.stubEnv("VITE_SCHOOLS_ONE_APP", value as string);
    const shown = await picture({ success: false, skipped: "school-privacy" });
    expect(shown).toMatchObject({ url: OFF_FOR_SCHOOLS, isFallback: true });
    expect(ImageFallbackService.isFallbackImage(shown.url)).toBe(true);
    // The picture draws no words (they would be English for everyone); the screen writes them.
    const svg = new DOMParser().parseFromString(readFileSync(`public${OFF_FOR_SCHOOLS}`, "utf8"), "image/svg+xml");
    expect(svg.getElementsByTagName("path").length).toBeGreaterThan(5);
    expect(svg.getElementsByTagName("text")).toHaveLength(0);
    for (const [language, words] of [
      ["en", "Pictures are off for school accounts and accounts linked to a class"],
      ["es", "Las imágenes están desactivadas en las cuentas escolares y en las cuentas vinculadas a una clase"],
      ["ar", "الصور متوقفة في الحسابات المدرسية والحسابات المرتبطة بصف"],
    ]) {
      await i18n.changeLanguage(language);
      const drawn = render(<ImageWithFallback src={shown.url} alt="story picture" />);
      expect((await drawn.findByTestId("pictures-off-words")).textContent).toBe(words);
      drawn.unmount();
    }
    await i18n.changeLanguage("en");
    // Any other picture carries no school wording.
    const other = render(<ImageWithFallback src={COMING_SOON} alt="story picture" />);
    await other.findByRole("img");
    expect(other.queryByTestId("pictures-off-words")).toBeNull();
    other.unmount();
  });

  it("an account the server could not check keeps the usual picture, never school wording", async () => {
    await expect(picture({ success: false, skipped: "school-privacy", laneUnread: true })).resolves.toMatchObject({ url: COMING_SOON });
  });

  it("a family whose pictures fail is never told its account is a school account", async () => {
    await expect(picture({ success: false, error: "pictures-off" })).resolves.toMatchObject({ url: COMING_SOON });
  });
});
