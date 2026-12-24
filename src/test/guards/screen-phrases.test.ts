import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GRADE_PROFILES } from '@/lib/grades';
import { readingStep } from '@/lib/readingLadder';
import { scanScreenPhrases } from '../../../scripts/i18n/scan-screen-phrases.mjs';
import i18n from '@/i18n/config';

/**
 * A family never meets an English or missing phrase. This reads every source
 * file a screen is built from and every phrase file, so a new raw sentence, a
 * missing translation or an English copy fails here.
 */
const ROOT = join(__dirname, '../../..');
type Hit = { file: string; line: number; kind: string; text: string };

// Developer tools: reachable only by the Time-2-Read team.
const DEVELOPER = /(testing\/|template-testing\/|\/dev\/|Debug|Tester|ScenarioSimulator|PromptStudio|PromptTesting|TemplateTesting|StylePreview|VoiceAdmin|TierCascadeViewer|AudioE2ETestingPanel|AudioEventMonitor|DiagnosticPanel|RunwareQualityControls|Tier1Template)/;

// Read and followed, but their English is not family app copy.
const NOT_APP_COPY: [RegExp, string][] = [
  [/data\/(blueOceanGuides|guidePages|landingPages|landingJsonLd)|pages\/(LandingPage|BookCompanion|About)\.tsx|src\/seo\//, 'public search and marketing pages, English only'],
  [/pages\/(Privacy|Terms|CCPA|GDPR|FERPA|DataTransfers|Subprocessors|Accessibility)\.tsx|data\/subprocessors/, 'legal text, English only until a legal translation is approved'],
  [/pages\/Institutions\.tsx|lib\/institutions\/|InstitutionRosterImport|SchoolTable/, 'school administrator screens'],
  [/_shared\/quiz\.ts/, 'quiz questions teach English words'],
  [/CharlotteVoiceService/, 'spoken English about an English story'],
  [/storyQualityChecker|ABTestingFramework|AdvancedPerformanceMonitor/, 'internal logs, never drawn on a screen'],
];

// Exact strings allowed in one file: names, units, story titles and developer panels.
const ALLOWED: Record<string, string[]> = {
  'src/components/AdaptiveEnhancedLoading.tsx': ['Orbit v2'],
  'src/components/WelcomeHero.tsx': ['EN', 'ES', 'PT', 'FR', 'Time', 'Read', 'Español', 'Português', 'Français'],
  'src/components/MobileActionDock.tsx': ['Buddy'],
  'src/components/DismissibleSystemStatus.tsx': ['ms'],
  'src/lib/readingLadder.ts': ['{{v0}} grade'], // checked grade by grade below
  'src/data/groupBackupStory.ts': ['The Reading Crew and the Humming Box'], // the story is English, so its title is too
  'src/components/CleanStoryDisplay.tsx': [
    // the story is English, so its title is too
    "{{v0}}'s Story", "{{v0}}'s Adventure", "{{v0}}'s Live Adventure",
    'Developer Diagnostics', '🔧 DEBUG INFO', 'px | M:', '| MT:', '| Dock:', 'SHOW', 'HIDE', '🎨 AI OUTPUTS',
    'Scene:', 'Setting:', 'Action:', 'Mood:', 'Pose:', 'Not available', 'Tier 2.5 Test:', 'Not tested',
  ],
};

const flat = (value: object, prefix = ''): [string, string][] =>
  Object.entries(value).flatMap(([key, entry]) => typeof entry === 'string'
    ? [[prefix + key, entry] as [string, string]] : flat(entry, `${prefix}${key}.`));
const LOCALES = join(ROOT, 'src/i18n/locales');
// the phrase files the app loads, as config.ts imports them
const LOADED = [...readFileSync(join(ROOT, 'src/i18n/config.ts'), 'utf8').matchAll(/from '\.\/locales\/([\w-]+\.json)'/g)].map((m) => m[1]);
const catalogs = Object.fromEntries(LOADED.map((f) =>
  [f.replace('.json', ''), Object.fromEntries(flat(JSON.parse(readFileSync(join(LOCALES, f), 'utf8'))))]));
const english = catalogs.en;
const slots = (s: string) => (s.match(/\{\{\s*[\w.]+\s*\}\}|\{\w+\}/g) ?? []).sort().join();

const scan = scanScreenPhrases(ROOT, (rel: string) => DEVELOPER.test(rel)) as { files: string[]; hits: Hit[] };

describe('every screen phrase is in the catalog', () => {
  it('really read the app: a few hundred source files and thousands of phrases', () => {
    expect(scan.files.length).toBeGreaterThan(300);
    expect(scan.hits.length).toBeGreaterThan(1500);
    for (const screen of ['src/components/LoginScreen.tsx', 'src/components/CleanStoryDisplay.tsx', 'src/components/ParentDashboard.tsx', 'src/components/SubscriptionManager.tsx']) {
      expect(scan.files).toContain(screen);
    }
  });

  it('draws no raw English and passes uiText only phrases the catalog holds', () => {
    const known = new Set(Object.values(english));
    const gaps = scan.hits
      .filter((h) => !NOT_APP_COPY.some(([path]) => path.test(h.file)))
      .filter((h) => !ALLOWED[h.file]?.includes(h.text))
      .filter((h) => (h.kind === 'prop' || h.kind === 'uiText' ? !known.has(h.text) : true))
      .map((h) => `${h.file}:${h.line} ${h.kind} ${h.text}`);
    expect(gaps).toEqual([]);
  });

  it('has a phrase for every reading grade', () => {
    const known = new Set(Object.values(english));
    for (const grade of Object.keys(GRADE_PROFILES)) {
      expect(known, grade).toContain(readingStep(grade as keyof typeof GRADE_PROFILES).label);
    }
  });
});

// Names and symbols that are the same in every language.
const SAME = /^(\W*|Time-2-Read|Time2Read|Premium|Stripe|Email|OK|Buddy|PDF|URL)$/i;
const SCRIPT: Record<string, RegExp> = { ar: /\p{Script=Arabic}/u, ur: /\p{Script=Arabic}/u, hi: /\p{Script=Devanagari}/u, zh: /\p{Script=Han}/u };

describe('every phrase file is complete', () => {
  it('reads all eight languages', () => {
    expect(Object.keys(catalogs).sort()).toEqual(['ar', 'en', 'es', 'fr', 'hi', 'pt', 'ur', 'zh']);
    expect(Object.keys(english).length).toBeGreaterThan(800);
  });

  it.each(['ar', 'es', 'fr', 'hi', 'pt', 'ur', 'zh'])('%s has every phrase, with the same slots, in its own language', (language) => {
    const catalog = catalogs[language];
    const missing = Object.keys(english).filter((key) => !catalog[key]?.trim());
    const wrongSlots = Object.keys(english).filter((key) => catalog[key] && slots(catalog[key]) !== slots(english[key]));
    // a sentence of two or more words that reads exactly like the English was never translated
    const stillEnglish = Object.keys(english).filter((key) => {
      const words = english[key].replace(/\{\{[^}]*\}\}|\{\w+\}|Time-2-Read/g, '').match(/\p{L}{2,}/gu) ?? [];
      if (SAME.test(english[key].trim()) || words.length < 2) return false;
      return catalog[key] === english[key] || (SCRIPT[language] !== undefined && !SCRIPT[language].test(catalog[key] ?? ''));
    });
    expect({ missing, wrongSlots, stillEnglish }).toEqual({ missing: [], wrongSlots: [], stillEnglish: [] });
  });
});

// Arabic and Urdu draw "$99" as "99$" unless the price is held in a left-to-right isolate.
describe('a price stays readable right to left', () => {
  it.each(['ar', 'ur', 'en'])('%s draws a price as written, from the file or from a slot', async (language) => {
    await i18n.changeLanguage(language);
    const [open, close] = language === 'ar' || language === 'ur' ? ['\u2066', '\u2069'] : ['', ''];
    expect(i18n.t('loginScreen.payment.annual')).toContain(`${open}$99${close}`);
    const slot = i18n.t('ui.days_days_free_then_price_a_month_renews_automatically_every_month_until_you_cancel', { days: 7, price: '$12.99' });
    expect(slot).toContain(`${open}$12.99${close}`);
    if (!open) expect(slot).not.toContain('\u2066');
  });
});
