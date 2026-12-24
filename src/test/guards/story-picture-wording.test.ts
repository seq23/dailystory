import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { freeFeatures, premiumFeatures, additionalOfferings } from "@/constants/featureLists";

// A parent reads the site and then opens one free story. The page may only say what that story
// does. Since 24 Dec 2026 family stories come with pictures, Premium saves them with the story,
// and school accounts and accounts linked to a class have none yet. So the site may not:
//   1. say family stories have no pictures;
//   2. promise a picture on every page (a picture can fail to load or to be drawn);
//   3. say a free reader saves or keeps pictures (saving is Premium);
//   4. say every word can be tapped, or highlighting is precise or word by word on every plan;
//   5. sell child profiles as something Premium buys (every signed-in account has them).
//
// CI cannot read the edge secret that switches pictures on (supabase/functions/_shared/
// pictureSwitch.ts). The live state is what scripts/monitor/function-health.sh reports. Switching
// pictures off again means changing the wording and this guard in the same pull request
// (docs/OPERATIONS.md, Story pictures).
//
// This is a tripwire on our own copy, not a reading of what anyone meant: every line that uses one
// of these phrasings is either on the list below, with the reason it is true, or the test fails.

const root = resolve(__dirname, "../../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

function walk(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = `${dir}/${name}`;
    return statSync(join(root, path)).isDirectory() ? walk(path) : [path];
  });
}

/** "Family stories have no pictures", in each language the app speaks. */
const NO_PICTURES: Record<string, RegExp> = {
  en: /\bno pictures\b|\bwithout (pictures|illustrations|images)\b|(pictures?|illustrations?|images?)( are| is)? (switched |turned )?off\b|not switched on|words and narration/i,
  es: /sin (imágenes|dibujos|ilustraciones)|no (hay|tienen?) (imágenes|dibujos)|(imágenes|dibujos|ilustraciones)[^.]{0,30}(desactivad|apagad)/i,
  fr: /sans (images|dessins|illustrations)|pas d['’]images|(images|dessins|illustrations)[^.]{0,30}désactivé/i,
  pt: /sem (imagens|desenhos|ilustrações)|não há (imagens|desenhos)|(imagens|desenhos|ilustrações)[^.]{0,30}desativad/i,
  ar: /بلا صور|بدون صور|لا توجد صور|الصور[^.]{0,30}(متوقفة|معطلة|موقوفة)/,
  hi: /तस्वीरें नहीं|चित्र नहीं|(तस्वीरें|चित्र)[^।]{0,30}बंद/,
  ur: /تصاویر نہیں|تصویریں نہیں|(تصاویر|تصویریں)[^۔]{0,30}بند/,
  zh: /没有(图片|插图|插画)|(图片|插图)[^。]{0,10}(关闭|停用)|不带图片/,
};

const EVERY_PAGE = /(picture|illustrat|drawing)[^.]{0,40}\b(every|each) page\b|\b(every|each) page\b[^.]{0,40}(picture|illustrat|drawing)/i;

const FREE_KEEPS = /\bfree\b[^.]{0,80}\b(save[sd]?|keeps?|kept)\b[^.]{0,40}(picture|illustrat)|(picture|illustrat)[^.]{0,40}\b(saved|kept)\b[^.]{0,40}\bfree\b/i;

const EVERY_WORD: Record<string, RegExp> = {
  en: /\b(every|any|each) word\b|word[- ]by[- ]word|\bprecise/i,
  es: /(cualquier|cada|toda) palabra|palabra por palabra/i,
  fr: /(n['’]importe quel|chaque|tout) mot\b|mot à mot|mot par mot/i,
  pt: /(qualquer|cada|toda) palavra|palavra por palavra/i,
  ar: /أي كلمة|كل كلمة|كلمة بكلمة/,
  hi: /किसी भी शब्द|हर शब्द|शब्द[- ]दर[- ]शब्द/,
  ur: /کسی بھی لفظ|ہر لفظ|لفظ بہ لفظ/,
  zh: /任意单词|任何单词|每个单词|任意词|每个词|逐词|逐字/,
};

const PAID_PROFILES = /premium[^.\n]{0,60}\bprofiles?\b|\bprofiles?\b[^.\n]{0,40}premium/i;

// Message keys that may use one of these phrasings: school notices and failed or offline states.
const ALLOWED_KEYS = new Set<string>([
  "ui.pictures_are_off_for_school_accounts_and_accounts_linked_to_a_class",
  "ui.school_and_linked_accounts_use_the_same_app_that_families_use",
  "ui.extra_image_generation_temporarily_unavailable_your_story_continues_without_illustrations",
  // These two cheer each new word learned; neither is about tapping.
  "ui.good_progress_each_new_word_improves_reading_fluency",
  "ui.every_new_word_counts_encourage_tapping_unfamiliar_words_during_reading",
  // Chinese says "word by word" for the Premium, Pre-K to 4th grade highlighting.
  "ui.extra_text_to_speech_narration_and_word_by_word_highlighting",
  // One picture that failed, the reader's own on/off button, and a delete that did not finish.
  "ui.no_image_available",
  "ui.toggle_story_images",
  "ui.failed_to_generate_images",
  "ui.we_could_not_remove_your_saved_story_pictures_just_now",
]);

// [file, the exact words, why they are true]. Only those words are excused: anything else on the
// same line is still read.
const ALLOWED_LINES: [string, string, string][] = [
  ["src/components/ImageGenerationStatusIndicator.tsx", "Your story continues without illustrations.", "a failed state, in a box no screen renders"],
  ["src/components/ImageWithFallback.tsx", "Pictures are off for school accounts and accounts linked to a class", "school and linked accounts"],
  ["src/pages/Institutions.tsx", "story pictures are turned off.", "school and linked accounts"],
  ["src/pages/Institutions.tsx", "Pictures are turned off.", "school and linked accounts"],
  ["docs/sales/capabilities.md", "School accounts and accounts linked to a class have no pictures yet.", "school and linked accounts"],
  ["docs/sales/capabilities.md", "privacy lane: they have no pictures yet.", "school and linked accounts"],
  ["docs/sales/capabilities.md", "Pictures off;", "school and linked accounts"],
  ["docs/sales/overview.md", "pictures off;", "school and linked accounts"],
  ["src/components/InteractiveStoryTester.tsx", "Click any word to test", "a developer test panel"],
  ["src/components/MultilingualWordTester.tsx", "Click any word in the sentence above to test", "a developer test panel"],
  ["src/pages/StylePreview.tsx", "Images OFF", "a layout preview of the reader's own pictures-off button"],
  ["src/pages/BookCompanion.tsx", "almost every word follows phonics patterns", "about decodable books"],
  ["src/data/blueOceanGuides.ts", "almost every word follows phonics patterns", "about decodable books"],
  ["docs/sales/capabilities.md", "weave every word in", "the adult's own practice words"],
];

/** The runs of prose a source line can show a reader: quoted strings, JSX text, or a bare text line. */
function prose(line: string): string[] {
  const s = line.trim();
  if (/^(\/\/|\*|\/\*|\{\/\*|import |console\.|Debug)/.test(s)) return [];
  const runs: string[] = [];
  for (const m of s.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1|>([^<>{}]+)</g)) runs.push(m[2] ?? m[3] ?? "");
  if (!/[=;{}<>"`]/.test(s)) runs.push(s);
  return runs.map((r) => r.trim()).filter((r) => r.includes(" "));
}

/** "file:line  text" for every line of prose that uses the words and is not excused above. */
function fileHits(path: string, pattern: RegExp): string[] {
  const source = /\.tsx?$/.test(path);
  let text = read(path);
  if (source) text = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ""));
  const allowed = ALLOWED_LINES.filter(([file]) => file === path);
  return text.split("\n").flatMap((line, i) => {
    const rest = allowed.reduce((s, [, words]) => s.split(words).join(""), line);
    const runs = source ? prose(rest) : [rest.trim()];
    return runs.some((r) => pattern.test(r)) ? [`${path}:${i + 1}  ${line.trim()}`] : [];
  });
}

const SITE_FILES = [
  "index.html",
  "public/llms.txt",
  "public/site.webmanifest",
  ...["src/components", "src/pages", "src/data", "src/seo", "src/constants"]
    .flatMap(walk)
    .filter((p) => /\.(tsx?|json)$/.test(p) && !p.startsWith("src/components/testing/")),
  ...walk("docs/sales").filter((p) => p.endsWith(".md")),
];

const flatten = (value: object, prefix = ""): [string, string][] =>
  Object.entries(value).flatMap(([key, entry]) =>
    typeof entry === "object" && entry !== null ? flatten(entry, `${prefix}${key}.`) : [[prefix + key, String(entry)]],
  );

const LOCALES = walk("src/i18n/locales").filter((p) => p.endsWith(".json"));

function localeHits(table: Record<string, RegExp>): string[] {
  return LOCALES.flatMap((path) => {
    const name = path.split("/").pop()!.replace(".json", "");
    const pattern = table[name] ?? table.en;
    return flatten(JSON.parse(read(path)))
      .filter(([key, value]) => pattern.test(value) && !ALLOWED_KEYS.has(key))
      .map(([key, value]) => `${path} ${key}: ${value}`);
  });
}

describe("the site promises only what a story does", () => {
  it("reads the whole site, not an empty folder", () => {
    expect(SITE_FILES).toContain("src/pages/LandingPage.tsx");
    expect(SITE_FILES).toContain("src/constants/featureLists.ts");
    expect(SITE_FILES).toContain("src/seo/schema.ts");
    expect(LOCALES.length).toBeGreaterThanOrEqual(8);
  });

  it("never says a family story has no pictures, on any page, search tag or sales sheet", () => {
    expect(SITE_FILES.flatMap((p) => fileHits(p, NO_PICTURES.en))).toEqual([]);
  });

  it("never says it in any language", () => {
    expect(localeHits(NO_PICTURES)).toEqual([]);
  });

  it("says stories come with pictures where the product is sold", () => {
    for (const path of ["index.html", "public/llms.txt", "public/site.webmanifest", "src/seo/schema.ts", "src/seo/entity.json", "src/components/PricingSection.tsx", "src/components/HomeIntro.tsx"]) {
      expect(read(path), path).toMatch(/picture|illustrat/i);
    }
    expect(freeFeatures).toContain("Stories with pictures");
    expect(premiumFeatures).toContain("Stories with pictures");
    expect(additionalOfferings).toContain("Saved stories keep their pictures");
    expect(freeFeatures.join(" ")).not.toMatch(/keep their pictures|saved stor/i);
  });

  it("still tells schools there are no pictures", () => {
    expect(read("src/pages/Institutions.tsx")).toContain("Pictures are turned off.");
  });

  it("never promises a picture on every page, or that a free reader keeps pictures", () => {
    expect(SITE_FILES.flatMap((p) => fileHits(p, EVERY_PAGE))).toEqual([]);
    expect(SITE_FILES.flatMap((p) => fileHits(p, FREE_KEEPS))).toEqual([]);
    expect(localeHits({ en: EVERY_PAGE })).toEqual([]);
    expect(localeHits({ en: FREE_KEEPS })).toEqual([]);
  });

  it("never says every word taps or highlighting is precise", () => {
    expect(SITE_FILES.flatMap((p) => fileHits(p, EVERY_WORD.en))).toEqual([]);
    expect(localeHits(EVERY_WORD)).toEqual([]);
  });

  it("never sells child profiles as a paid extra", () => {
    expect(SITE_FILES.flatMap((p) => fileHits(p, PAID_PROFILES))).toEqual([]);
    const lists = read("src/constants/featureLists.ts");
    for (const name of ["premiumFeatures", "additionalOfferings"]) {
      const body = lists.split(`export const ${name}: string[] = [`)[1]?.split("];")[0] ?? "";
      expect(body.length, name).toBeGreaterThan(0);
      expect(body, name).not.toMatch(/profile/i);
    }
  });
});
