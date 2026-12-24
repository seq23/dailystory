import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

// A parent reads the site and then opens one free story. The page may only say what that story
// does. Three claims were on the site and were not true (24 Dec 2026):
//   1. made stories come with pictures (story pictures are switched off);
//   2. every word can be tapped, or highlighting is precise or word by word on every plan;
//   3. child profiles are something Premium buys (every signed-in account has them).
//
// CI cannot read the edge secret that switches pictures on (supabase/functions/_shared/
// pictureSwitch.ts: STORY_PICTURES is "on" and RUNWARE_API_KEY is set). The live state is what
// scripts/monitor/function-health.sh reports: provider "off". The day pictures are switched on,
// change the wording and this guard in the same pull request (docs/OPERATIONS.md, Story pictures).
//
// This is a tripwire on our own copy, not a reading of what anyone meant: every line that uses one
// of these words is either on the list below, with the reason it is true, or the test fails.

const root = resolve(__dirname, "../../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

function walk(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = `${dir}/${name}`;
    return statSync(join(root, path)).isDirectory() ? walk(path) : [path];
  });
}

const PICTURE: Record<string, RegExp> = {
  en: /pictur|illustrat|artwork/i,
  es: /imagen|imágenes|ilustr|dibuj/i,
  fr: /\bimages?\b|illustr|dessin/i,
  pt: /imagem|imagens|ilustr|desenh/i,
  // Arabic needs a word start: "dinosaurs" holds the letters of "pictures", and "fees" is "drawings".
  ar: /(?<!\p{L})[وبفل]{0,2}(ال)?(صور|صورة|صورت|رسمة|رسومات)/u,
  hi: /चित्र|तस्वीर/,
  ur: /تصویر|تصاویر|خاکہ|خاکے/,
  zh: /图片|插画|插图|图画|配图|绘图/,
};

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

// Message keys whose value may use one of these words. Controls, states and school notices:
// none of them offers a made picture to someone deciding to sign up or pay.
const ALLOWED_KEYS = new Set<string>([
  "accessibility.loadingImage",
  "avatarPicker.picture",
  "endStory.choose.line",
  "formStep3.avatar",
  "formStep3.hobbiesPlaceholder",
  "screens.avatarInformationIsMissingPlease",
  "screens.chosenPicture",
  "screens.creatingIllustrationForThisPage",
  "screens.failedToLoadImageAfter",
  "screens.generatingStoryIllustrations",
  "screens.generatingStoryIllustrations2",
  "screens.pictureFocusedWithMinimalText",
  "screens.picturesAreTakingABreak",
  "screens.sPicture",
  "screens.storyIllustration",
  "screens.typePicture",
  "ui.change_their_name_grade_age_or_picture",
  "ui.extra_fallback",
  "ui.extra_image_generation_temporarily_unavailable_your_story_continues_without_illustrations",
  "ui.extra_loading_image",
  "ui.extra_next_slide",
  "ui.extra_no_internet_connection_images_will_be_generated_when_connection_is_restored",
  "ui.extra_previous_slide",
  "ui.extra_switch_to_modern_layout_for_automatic_image_generation",
  "ui.extra_try_child_friendly_activities_like_reading_sports_or_art",
  "ui.failed_to_generate_images",
  "ui.fix_images",
  "ui.fix_missing_illustrations",
  "ui.hide_images",
  "ui.hide_story_images",
  "ui.images_generated_successfully",
  "ui.language_and_reading_level_for_stories_each_child_s_name_grade_and_picture_are_under_your_",
  "ui.names_grades_and_pictures_are_kept_on_each_child",
  "ui.no_image_available",
  "ui.pictures_are_off_for_school_accounts_and_accounts_linked_to_a_class",
  "ui.reading_page_options_timer_towers_pictures",
  "ui.school_and_linked_accounts_use_the_same_app_that_families_use",
  "ui.show_images",
  "ui.show_story_images",
  "ui.story_images",
  "ui.toggle_story_images",
  "ui.update_your_child_s_name_age_grade_level_native_language_avatar_favorite_topics_and_more_t",
  "userInfoForm.fields.avatar.label",
  "userInfoForm.fields.avatarPreview.label",
  "userInfoForm.fields.avatarTypes.label",
  "userInfoForm.fields.hobbies.placeholder",
  "userInfoForm.fields.readingAbility.storyDisplay.illustration.creating",
  "userInfoForm.fields.readingAbility.storyDisplay.illustration.loading",
  "userInfoForm.sections.personalization",
  // These two cheer each new word learned; neither is about tapping.
  "ui.good_progress_each_new_word_improves_reading_fluency",
  "ui.every_new_word_counts_encourage_tapping_unfamiliar_words_during_reading",
  // Chinese says "word by word" for the Premium, Pre-K to 4th grade highlighting.
  "ui.extra_text_to_speech_narration_and_word_by_word_highlighting",
]);

// [file, the exact words, why they are true]. Only those words are excused: anything else on the
// same line is still read.
const ALLOWED_LINES: [string, string, string][] = [
  ["src/components/CleanStoryDisplay.tsx", "This picture did not load", "a loading, missing or failed state on a screen that already has a picture slot"],
  ["src/components/CleanStoryDisplay.tsx", "prompt: `Page ${parseInt(index) + 1} illustration`", "a retry request, never shown"],
  ["src/components/CleanStoryDisplay.tsx", "Fix missing illustrations", "a control for pictures a saved story already has"],
  ["src/components/ImageGenerationStatusIndicator.tsx", "Generating story illustrations...", "a status box no screen renders"],
  ["src/components/ImageGenerationStatusIndicator.tsx", "Creating illustration for this page...", "a status box no screen renders"],
  ["src/components/ImageGenerationStatusIndicator.tsx", "Image generation temporarily unavailable. Your story continues without illustrations.", "a status box no screen renders"],
  ["src/components/ImageGenerationStatusIndicator.tsx", "tap 'Generate illustration' to create images for your story pages.", "a status box no screen renders"],
  ["src/components/ImageGenerationStatusIndicator.tsx", "Ready to generate illustrations for your story pages automatically.", "a status box no screen renders"],
  ["src/components/ImageWithFallback.tsx", "Pictures are off for school accounts and accounts linked to a class", "says pictures are off for school and linked accounts"],
  ["src/components/ImageWithFallback.tsx", "This picture did not load", "a loading, missing or failed state on a screen that already has a picture slot"],
  ["src/components/InteractiveWord.tsx", "using colors and brushes to make pictures", "the meaning of the word 'painting'"],
  ["src/components/InteractiveWord.tsx", "making pictures with pencils or crayons", "the meaning of the word 'drawing'"],
  ["src/components/PremiumProfileEditor.tsx", "name, grade and picture are under", "the avatar a child picks, not a story picture"],
  ["src/components/PremiumProfileEditor.tsx", "Names, grades and pictures are kept on each child.", "the avatar a child picks, not a story picture"],
  ["src/components/PremiumSidebar.tsx", "Reading page options (timer, towers, pictures)", "a control for pictures a saved story already has"],
  ["src/components/children/ChildDialog.tsx", "Change their name, grade, age or picture.", "the avatar a child picks, not a story picture"],
  ["src/components/children/ChildrenList.tsx", "{{name}}'s picture", "the avatar a child picks, not a story picture"],
  ["src/components/story/EndingChoice.tsx", "Tap a picture.", "the drawn buttons that choose an ending"],
  ["src/components/ui/avatar-picker.tsx", "{{type}} picture", "the avatar a child picks, not a story picture"],
  ["src/components/ui/avatar-picker.tsx", "Chosen picture: {{type}}, {{tone}} skin tone", "the avatar a child picks, not a story picture"],
  ["src/pages/Institutions.tsx", "story pictures are turned off.", "says pictures are off for school and linked accounts"],
  ["src/pages/Institutions.tsx", "Pictures are turned off.", "says pictures are off for school and linked accounts"],
  ["src/pages/StylePreview.tsx", "Vintage story illustration on the left page", "an internal layout preview, not linked or in the sitemap"],
  ["src/pages/StylePreview.tsx", "Saved story illustration", "an internal layout preview, not linked or in the sitemap"],
  ["src/pages/Subprocessors.tsx", "The sentence that describes a story picture is now", "a dated change note on the legal provider page"],
  ["src/data/blueOceanGuides.ts", "effective high/low books support readers with illustrations", "a sourced sentence about printed books"],
  ["src/data/guidePages.ts", "draw a picture in the box", "a worksheet the child draws on"],
  ["src/components/PricingSection.tsx", "Stories are words and narration, with no pictures for now.", "the honest answer"],
  ["src/data/landingPages.ts", "Do the books have pictures?", "the question a parent asks"],
  ["src/data/landingPages.ts", "Not the stories made for your child: those are words and narration for now.", "the honest answer"],
  ["src/data/landingPages.ts", "Toddler enjoying a picture book at home", "describes the photo on the page"],
  ["src/data/phonicsMiniDict.ts", "'picture': ['pik', 'cher']", "how to sound out the word"],
  ["src/data/subprocessors.ts", "describes story pictures", "legal list of what each provider receives"],
  ["src/data/subprocessors.ts", "To describe a story picture (never on school accounts)", "legal list of what each provider receives"],
  ["src/data/subprocessors.ts", "no picture is made", "legal list of what each provider receives"],
  ["src/data/subprocessors.ts", "admin-only fallback pictures", "legal list of what each provider receives"],
  ["src/data/subprocessors.ts", "Admin pictures: a fixed picture description", "legal list of what each provider receives"],
  ["src/data/subprocessors.ts", "draws the story pictures", "legal list of what each provider receives"],
  ["src/data/subprocessors.ts", "AI image generation for story illustrations", "legal list of what each provider receives"],
  ["src/data/subprocessors.ts", "The picture scene, plus the reader’s avatar look", "legal list of what each provider receives"],
  ["docs/sales/capabilities.md", "Story pictures are switched off today, on every plan and account.", "says they are off"],
  ["docs/sales/capabilities.md", "to the big picture", "a turn of phrase about quiz skills"],
  ["docs/sales/capabilities.md", "pictures are switched off", "says pictures are off for school and linked accounts"],
  ["docs/sales/capabilities.md", "To describe a story picture (never on school accounts)", "says pictures are off for school and linked accounts"],
  ["docs/sales/capabilities.md", "no picture is made", "says pictures are off for school and linked accounts"],
  ["docs/sales/capabilities.md", "| Illustrations |", "the row that says they are off"],
  ["docs/sales/capabilities.md", "Story pictures: built, not switched on", "says they are off"],
  ["docs/sales/capabilities.md", "Pictures off;", "says pictures are off for school and linked accounts"],
  ["docs/sales/faq.md", "the illustrative schedule", "means 'example'"],
  ["docs/sales/implementation.md", "## Illustrative six-to-eight-week sequence", "means 'example'"],
  ["docs/sales/overview.md", "pictures off;", "says pictures are off for school and linked accounts"],
  ["docs/sales/privacy-security.md", "story, illustration and narration features can transmit", "a data warning, not an offer"],
  ["src/components/InteractiveStoryTester.tsx", "Click any word to test", "a developer test panel"],
  ["src/components/MultilingualWordTester.tsx", "Click any word in the sentence above to test", "a developer test panel"],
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

// The pricing page says there are no pictures. Only that exact sentence is excused, in each
// language: anything else in the same line is still read.
const HONEST_SENTENCES: Record<string, string> = {
  en: "Stories are words and narration, with no pictures for now.",
  es: "Por ahora, los cuentos son texto y narración, sin imágenes.",
  fr: "Pour l’instant, les histoires sont faites de texte et de narration, sans images.",
  pt: "Por enquanto, as histórias são texto e narração, sem imagens.",
  hi: "फ़िलहाल कहानियाँ सिर्फ़ शब्द और आवाज़ हैं, तस्वीरें नहीं हैं।",
  ur: "فی الحال کہانیاں صرف الفاظ اور آواز ہیں، تصاویر نہیں ہیں۔",
  ar: "القصص حاليًا نص وسرد صوتي، بلا صور.",
  zh: "目前故事只有文字和朗读，没有图片。",
};

function localeHits(table: Record<string, RegExp>): string[] {
  return LOCALES.flatMap((path) => {
    const name = path.split("/").pop()!.replace(".json", "");
    const pattern = table[name] ?? table.en;
    return flatten(JSON.parse(read(path)))
      .filter(([key, value]) => pattern.test(value.replace(HONEST_SENTENCES[name] ?? "", "")) && !ALLOWED_KEYS.has(key))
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

  it("promises no picture in a made story, on any page, search tag or sales sheet", () => {
    expect(SITE_FILES.flatMap((p) => fileHits(p, PICTURE.en))).toEqual([]);
  });

  it("promises no picture in any language", () => {
    expect(localeHits(PICTURE)).toEqual([]);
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
