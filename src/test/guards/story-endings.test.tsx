// Finish Story asks how the story should end (docs/story-choices.md): the screen, the
// request, and the ready-made ending of the same kind when no written one arrives.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import '@/i18n/config';
import i18n from 'i18next';
import { EndingChoice } from '@/components/story/EndingChoice';
import { ENDING_KINDS, endingKindInstruction, readyEnding } from '../../../supabase/functions/_shared/storyEndings';

const { generateStory, stop, speak, reported } = vi.hoisted(() => ({ generateStory: vi.fn(), stop: vi.fn(), speak: vi.fn(), reported: vi.fn() }));
vi.mock('@/services/storyGenerationService', () => ({ StoryGenerationService: { generateStory } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { getUser: vi.fn() } } }));
vi.mock('@/services/CharlotteVoiceService', () => ({ charlotteVoiceService: { stop, charlotteInteractiveAudio: speak } }));
vi.mock('@/lib/reportStoryFailure', () => ({ reportBackupModeUsed: reported }));
import { LiveGenerationService, type LiveGenerationContext } from '@/services/LiveGenerationService';

const PAGE = 'The little fox walks to a big tree. A bird sits on a low branch. The fox sees a blue door and a small red key.';
const user = { name: 'Pip', age: 5, grade: 'K', readingGrade: 'K', difficultyLevel: 'pre-reader', avatar: { type: 'prefer-not-to-answer' } } as any;
const context: LiveGenerationContext = { userInfo: user, difficulty: 'pre-reader', storyContext: [PAGE], currentPage: 1, totalExpectedPages: 999, characters: ['Pip'] };
const WRITTEN = 'The fox and the bird walk home together. They are safe and happy. The end.';
const read = (p: string) => readFileSync(join(__dirname, '../../..', p), 'utf8');

beforeEach(async () => { generateStory.mockReset(); stop.mockReset(); speak.mockReset().mockResolvedValue(undefined); reported.mockReset(); await i18n.changeLanguage('en'); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('the request and the answer', () => {
  it.each(ENDING_KINDS)('%s: the pick is sent and the written ending that echoes it is shown', async (kind) => {
    generateStory.mockResolvedValue({ success: true, pages: [WRITTEN], metadata: { endingKind: kind } });
    const result = await LiveGenerationService.generateEndingPage(context, kind, 'K');
    expect(generateStory.mock.calls[0][1]).toMatchObject({ isEndingPage: true, endingKind: kind, sessionType: 'premium' });
    expect(generateStory.mock.calls[0][1].sessionId).not.toContain('Pip');
    expect(result.content).toBe(WRITTEN);
    expect(result.isBackup).toBeUndefined();
    expect(reported).not.toHaveBeenCalled();
  });

  it.each(ENDING_KINDS.flatMap((kind) => ([
    [kind, 'a returned error', () => generateStory.mockResolvedValue({ success: false, error: 'busy' })],
    [kind, 'a thrown error', () => generateStory.mockRejectedValue(new Error('offline'))],
    [kind, 'a backup page (no echo)', () => generateStory.mockResolvedValue({ success: true, pages: [WRITTEN] })],
    [kind, 'an answer for another kind', () => generateStory.mockResolvedValue({ success: true, pages: [WRITTEN], metadata: { endingKind: 'other' } })],
    [kind, 'no pages', () => generateStory.mockResolvedValue({ success: true, pages: [], metadata: { endingKind: kind } })],
    [kind, 'an empty page', () => generateStory.mockResolvedValue({ success: true, pages: ['  '], metadata: { endingKind: kind } })],
  ] as const)))('%s: %s gives the ready-made ending of that kind', async (kind, _why, arrange) => {
    arrange();
    const result = await LiveGenerationService.generateEndingPage(context, kind, 'K');
    expect(result).toEqual({ content: readyEnding(kind, 'K', 'Pip'), isComplete: true, isBackup: true });
    // The backup count carries why, never which ending was picked.
    expect(reported).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(reported.mock.calls[0])).not.toMatch(/home|cheer|find|Pip/);
  });

  it('waits 35 seconds and then shows the ready-made ending', async () => {
    vi.useFakeTimers();
    generateStory.mockReturnValue(new Promise(() => {}));
    let result: unknown;
    void LiveGenerationService.generateEndingPage(context, 'find', '4').then((r) => { result = r; });
    await vi.advanceTimersByTimeAsync(34_000);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_100);
    expect(result).toEqual({ content: readyEnding('find', '4', 'Pip'), isComplete: true, isBackup: true });
  });

  it('short words to grade 1, longer from grade 2, and never a raw name slot', () => {
    for (const kind of ENDING_KINDS) {
      const early = readyEnding(kind, 'K', 'Pip');
      for (const grade of ['PreK', '1', undefined]) expect(readyEnding(kind, grade, 'Pip')).toBe(early);
      const older = readyEnding(kind, '2', 'Pip');
      expect(older).not.toBe(early);
      expect(readyEnding(kind, '10', 'Pip')).toBe(older);
      for (const text of [early, older, readyEnding(kind, 'K'), readyEnding(kind, '4', '  ')]) {
        expect(text).not.toContain('{name}');
        expect(text).not.toMatch(/(^|[.!?] )our friend/);
        expect(text.endsWith('The end.')).toBe(true);
      }
    }
    expect(readyEnding('home', 'K')).toContain('Our friend waved goodbye');
    expect(endingKindInstruction('nonsense')).toBe('');
  });
});

describe('the screen a child picks on', () => {
  const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
  const show = (onChoose = vi.fn(() => new Promise<void>(() => {})), onKeepReading = vi.fn()) => {
    const view = render(<EndingChoice onChoose={onChoose} onKeepReading={onKeepReading} />);
    return { onChoose, onKeepReading, ...view };
  };

  it('offers three pictures, Surprise me and Keep reading, and plays nothing unasked', () => {
    show();
    expect(screen.getByRole('dialog', { name: 'How should it end?' })).toBeTruthy();
    for (const name of ['Home and cozy', 'Everyone cheers', 'Find something new', 'Surprise me', 'Keep reading']) expect(card(name)).toBeTruthy();
    expect(speak).not.toHaveBeenCalled();
  });

  it('one tap writes at once; more taps do nothing; after 8 seconds it says it is still writing', () => {
    vi.useFakeTimers();
    const { onChoose, onKeepReading } = show();
    fireEvent.click(card('Everyone cheers'));
    fireEvent.click(card('Everyone cheers'));
    fireEvent.click(card('Home and cozy'));
    fireEvent.click(card('Surprise me'));
    fireEvent.click(card('Keep reading'));
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith('cheer');
    expect(onKeepReading).not.toHaveBeenCalled();
    expect(card('Home and cozy')).toHaveProperty('disabled', true);
    expect(screen.getByTestId('ending-writing').textContent).toBe('Writing your ending...');
    act(() => { vi.advanceTimersByTime(7_900); });
    expect(screen.getByTestId('ending-writing').textContent).toBe('Writing your ending...');
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.getByTestId('ending-writing').textContent).toBe('Still writing...');
  });

  it('a speaker says its own label and picks nothing', () => {
    const { onChoose } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Hear: Find something new' }));
    expect(speak).toHaveBeenCalledWith({ text: 'Find something new', context: 'interactive' });
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('a screen in another language has the pictures and labels but no English speaker', async () => {
    await i18n.changeLanguage('es');
    show();
    expect(screen.getByRole('button', { name: /^En casa y a gusto/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Escuchar|Hear/ })).toBeNull();
  });

  it.each([[0, 'home'], [0.5, 'cheer'], [0.99, 'find']] as const)('Surprise me (%s) lights the %s card for a second, then writes it', (random, kind) => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(random);
    const { onChoose } = show();
    fireEvent.click(card('Surprise me'));
    const lit = document.querySelector(`[data-ending="${kind}"]`)!;
    expect(lit.getAttribute('aria-pressed')).toBe('true');
    expect(onChoose).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(onChoose).toHaveBeenCalledWith(kind);
  });

  it('closing the screen during the Surprise me pause asks for nothing', () => {
    vi.useFakeTimers();
    const { onChoose, unmount } = show();
    fireEvent.click(card('Surprise me'));
    unmount();
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('Keep reading and Escape go back to the story without writing', () => {
    const first = show();
    fireEvent.click(card('Keep reading'));
    expect(first.onKeepReading).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(first.onKeepReading).toHaveBeenCalledTimes(2);
    expect(first.onChoose).not.toHaveBeenCalled();
  });

  it('is what Finish Story opens in the reader, in place of the confirm box', () => {
    const display = read('src/components/CleanStoryDisplay.tsx');
    expect(display).toMatch(/isPremium && showConfirmEndStory && \(\s*<EndingChoice\s+onChoose=\{async \(kind\) => \{ await handleGenerateEndingPage\(kind\)/);
    expect(display).not.toContain('endStory.confirm');
  });
});

describe('the pick is not kept', () => {
  it('no storage, database or analytics call sits in the ending screen or its words', () => {
    for (const file of ['src/components/story/EndingChoice.tsx', 'supabase/functions/_shared/storyEndings.ts']) {
      expect(read(file)).not.toMatch(/localStorage|sessionStorage|supabase\.from|\.insert\(|track\(|gtag|analytics|console\./);
    }
  });

  it('the app hands the pick to the server and takes the echo back', () => {
    const service = read('src/services/storyGenerationService.ts');
    expect(service).toContain('endingKind: config.endingKind,');
    expect(service).toContain('endingKind: data.metadata?.endingKind');
  });
});
