// Messages built outside a screen (sign-in errors, payment and code refusals, child
// profile errors) reached an Arabic parent in English (23 Dec 2026). The browser walk
// cannot force most of these failures, so they are forced here.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const invoke = vi.fn();
const getSession = vi.fn(async () => ({ data: { session: null } }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    auth: {
      getSession: () => getSession(),
      getUser: async () => ({ data: { user: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: () => { throw new Error('no database in this test'); },
  },
}));

import i18n from '@/i18n/config';
import { uiText } from '@/i18n/uiText';
import { parentAuthMessage } from '@/lib/authMessages';
import { redeemAccessCode } from '@/lib/accessCode';
import { startTrialCheckout } from '@/lib/trialCheckout';
import { __resetChildProfilesStore, useChildProfiles } from '@/hooks/useChildProfiles';
import { deletionMessage } from '@/components/AccountDeletion';

const ARABIC = /[؀-ۿ]/;

beforeEach(async () => { await i18n.changeLanguage('ar'); });
afterEach(async () => { await i18n.changeLanguage('en'); invoke.mockReset(); });

describe('messages built in code reach an Arabic parent in Arabic', () => {
  it.each([
    'Invalid login credentials',
    'User already registered',
    'Password should be at least 8 characters',
    'Email not confirmed',
    'email rate limit exceeded',
    'Unable to validate email address: invalid format',
    'something new from the server',
    'For security purposes, too many requests',
  ])('a sign-in error: %s', (raw) => {
    expect(parentAuthMessage(raw)).toMatch(ARABIC);
  });

  it('a leaked password says choose a different one, never a longer one', async () => {
    // Supabase's own text (supabase/auth internal/api/password.go).
    const raw = 'Password is known to be weak and easy to guess, please choose a different one.';
    const arabic = parentAuthMessage(raw);
    expect(arabic).toMatch(ARABIC);
    expect(arabic).not.toBe(parentAuthMessage('Password should be at least 8 characters'));
    await i18n.changeLanguage('en');
    expect(parentAuthMessage(raw)).toBe("That password has shown up in a data leak, so it isn't safe to use. Please choose a different one.");
    // Too short AND leaked arrives as one message: a longer copy is still refused.
    expect(parentAuthMessage(`Password should be at least 8 characters. ${raw}`)).toContain('choose a different one');
  });

  it('a checkout that cannot open', async () => {
    invoke.mockRejectedValue(new Error('down'));
    expect(await startTrialCheckout('monthly', () => {})).toMatch(ARABIC);
  });

  it('a refused access code', async () => {
    invoke.mockResolvedValue({ data: { activated: false, message: "That code is for a first free trial, and this account has already had one. You can still subscribe without the code." } });
    const result = await redeemAccessCode('HOMESCHOOL15');
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(ARABIC);
  });

  it('an accepted access code keeps its number of days', async () => {
    invoke.mockResolvedValue({ data: { activated: true, trial_days: 15, premium_until: null, message: 'Code accepted. Premium is on for 15 days.' } });
    const result = await redeemAccessCode('HOMESCHOOL15');
    expect(result.message).toMatch(ARABIC);
    expect(result.message).toContain('15');
  });

  it('an account that already has Premium', async () => {
    invoke.mockResolvedValue({ data: { activated: false, alreadyPremium: true, message: 'You already have Premium.' } });
    expect((await redeemAccessCode('HOMESCHOOL15')).message).toMatch(ARABIC);
  });

  it('a free-access discount code, whose welcome carries a day count', async () => {
    invoke
      .mockResolvedValueOnce({ data: { error: 'INVALID_ACCESS_CODE' }, error: new Error('400') })
      .mockResolvedValueOnce({ data: { activated: true, message: 'Welcome! Your 30 days of free premium starts now!' } });
    const result = await redeemAccessCode('FRIEND30');
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(ARABIC);
  });

  it('every sentence the sign-up code check can answer with', () => {
    const server = readFileSync('supabase/functions/validate-discount-code/index.ts', 'utf8');
    const sentences = [...server.matchAll(/message: '([^']+)'/g)].map((found) => found[1]);
    expect(sentences.length).toBeGreaterThanOrEqual(7);
    expect(sentences.filter((sentence) => !ARABIC.test(uiText(sentence)))).toEqual([]);
  });

  it('every sentence the delete-account function can show, with and without the billing note', () => {
    const server = readFileSync('supabase/functions/delete-user-account/index.ts', 'utf8');
    const note = /const stopped = [^?]*\? " ([^"]+)"/.exec(server)![1];
    const sentences = [...server.matchAll(/"((?:We |Your account is closed)[^"]+)"/g)].map((found) => found[1]);
    expect(sentences.length).toBeGreaterThanOrEqual(5);
    for (const sentence of [...sentences, ...sentences.map((said) => `${said} ${note}`)]) {
      expect(deletionMessage(sentence), sentence).not.toMatch(/[A-Za-z]{2,}/);
    }
  });

  it('a child profile change without a signed-in parent', async () => {
    __resetChildProfilesStore();
    const { result } = renderHook(() => useChildProfiles());
    await expect(result.current.setActiveChild('00000000-0000-4000-8000-000000000000')).rejects.toThrow(ARABIC);
  });
});
