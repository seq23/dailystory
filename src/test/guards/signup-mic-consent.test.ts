// The grown-up tick at sign-up is the parental consent the privacy page names for voice clips,
// so it has to name the microphone, in every language the screen has.
import { readFileSync } from 'node:fs';
import { globSync } from 'glob';
import { describe, expect, it } from 'vitest';

const KEY = 'i_m_the_parent_or_guardian_18_or_older_my_children_read_under_this_account_and_i_agree_to_';
const MICROPHONE: Record<string, string> = {
  en: 'microphone', es: 'micrófono', fr: 'micro', ar: 'الميكروفون',
  hi: 'माइक्रोफ़ोन', pt: 'microfone', ur: 'مائیکروفون', zh: '麦克风',
};

function find(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  for (const [key, entry] of Object.entries(value)) {
    if (key === KEY && typeof entry === 'string') return entry;
    const inside = find(entry);
    if (inside) return inside;
  }
  return undefined;
}
const tick = (language: string) => find(JSON.parse(readFileSync(`src/i18n/locales/${language}.json`, 'utf8')))!;

describe('the sign-up tick', () => {
  it.each(Object.keys(MICROPHONE))('names the microphone in %s', (language) => {
    expect(tick(language)).toContain(MICROPHONE[language]);
  });

  it('says what the microphone is for, and that it opens on a tap', () => {
    expect(tick('en')).toContain('only when tapped, for voice commands and read-aloud practice');
    const privacy = readFileSync('src/pages/Privacy.tsx', 'utf8').replace(/\s+/g, ' ');
    expect(privacy).toContain('opens only when a child or adult taps it');
  });

  it('is what the sign-up screen shows', () => {
    const screen = readFileSync('src/components/LoginScreen.tsx', 'utf8');
    const label = screen.slice(screen.indexOf('data-testid="signup-guardian-consent"'), screen.indexOf('</label>', screen.indexOf('data-testid="signup-guardian-consent"')));
    expect(label).toContain(`uiText("${tick('en')}")`);
  });

  it('is on the only way to make an account', () => {
    // A second way in (Google, a link, an invite) would skip the tick: add it there first.
    const makesAccount = /auth\s*\.\s*(signUp|signInWithOAuth|signInWithIdToken|signInWithOtp|signInWithSSO|signInAnonymously)\b|auth\.admin\s*\.\s*(createUser|inviteUserByEmail|generateLink)\b/g;
    const found = globSync(['src/**/*.{ts,tsx}', 'supabase/functions/**/*.ts'], { ignore: ['src/test/**', 'src/**/__tests__/**', '**/*.test.ts'] })
      .flatMap((file) => [...readFileSync(file, 'utf8').matchAll(makesAccount)].map((hit) => `${file}: ${hit[1] ?? hit[2]}`));
    expect(found).toEqual(['src/components/LoginScreen.tsx: signUp']);
  });
});
