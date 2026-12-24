import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Accessibility from '@/pages/Accessibility';
import { PremiumProfileEditor } from '@/components/PremiumProfileEditor';
import type { UserInfo } from '@/types';

vi.mock('@/hooks/useLanguageSync', () => ({ useLanguageSync: () => ({ syncLanguagesForPremium: vi.fn() }) }));

afterEach(() => { vi.useRealTimers(); });

describe('the accessibility statement', () => {
  it('keeps the date it was really changed, whatever year it is read in', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-06-15T12:00:00Z'));
    render(<MemoryRouter><Accessibility /></MemoryRouter>);
    expect(screen.getByText(/^Last updated:/).textContent).toBe('Last updated: December 24, 2026');
  });
});

describe('grown-up settings', () => {
  it('offers no story language choice, and says stories are in English', () => {
    const userInfo = { name: 'Pip', age: 7, grade: '2', nativeLanguage: 'es', avatar: {} } as unknown as UserInfo;
    render(<PremiumProfileEditor userInfo={userInfo} onSave={() => {}} onCancel={() => {}} onManageChildren={() => {}} />);
    expect(screen.queryByText('Story Language Preference')).toBeNull();
    expect(screen.getByText('Only English is supported for stories at this time.')).toBeInTheDocument();
  });
});
