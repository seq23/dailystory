import { render, screen } from '@testing-library/react';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ProgressDashboard } from '@/components/ProgressDashboard';
import i18n from '@/i18n/config';
import { shortDuration } from '@/i18n/duration';

vi.mock('@/hooks/useRealProgressData', () => ({
  useRealProgressData: () => ({
    loading: false, storiesRead: 1, totalReadingTimeMinutes: 8, wordsLearned: 0, savedStories: 0,
    averageComprehensionScore: 0, quizzesTaken: 0, gamesPlayed: 0, averageGameScore: 0,
    currentStreak: 0, longestStreak: 0, recentActivity: [],
  }),
}));

afterAll(() => i18n.changeLanguage('en'));

describe('reading time is said in the screen language', () => {
  it('keeps the short English form', async () => {
    await i18n.changeLanguage('en');
    expect(shortDuration(8)).toBe('8m');
    expect(shortDuration(68)).toBe('1h 8m');
  });

  it.each([['ar', 'د'], ['ur', 'منٹ'], ['hi', 'मि'], ['zh', '分']])('the progress screen in %s has no Latin "m"', async (lang, word) => {
    await i18n.changeLanguage(lang);
    render(<ProgressDashboard userInfo={{ name: 'Pip' } as never} userId="u" isVisible onClose={() => {}} />);
    const card = screen.getByText(shortDuration(8));
    expect(card.textContent).toContain(word);
    expect(screen.queryByText('8m')).toBeNull();
  });
});
