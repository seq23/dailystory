// The "account deleted" words were a toast that died with the reload, so a parent saw nothing (23 Dec 2026).
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const order: string[] = [];
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: { invoke: async () => ({ data: { success: true }, error: null }) },
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'test' } } }),
      // the app empties sessionStorage on sign-out
      signOut: async () => { sessionStorage.clear(); order.push('signed out'); return { error: null }; },
    },
  },
}));

import { AccountDeletion } from '@/components/AccountDeletion';
import AccountDeletedNotice from '@/components/AccountDeletedNotice';

afterEach(() => { cleanup(); sessionStorage.clear(); });

describe('deleting an account says so after the reload', () => {
  it('says nothing to someone who has not deleted anything', () => {
    render(createElement(AccountDeletedNotice));
    expect(screen.queryByText('Your account has been deleted.')).toBeNull();
  });

  it('leaves the note after sign-out has emptied storage, shows it, and drops it on Close', async () => {
    render(createElement(AccountDeletion, {}));
    fireEvent.click(screen.getByRole('button', { name: /Delete My Account/ }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'DELETE' } });
    fireEvent.click(screen.getByRole('button', { name: /Delete Forever/ }));
    await vi.waitFor(() => expect(sessionStorage.getItem('account-deleted')).toBe('1'));
    expect(order).toEqual(['signed out']);
    cleanup();

    render(createElement(AccountDeletedNotice));
    expect(screen.getByText('Your account has been deleted.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(sessionStorage.getItem('account-deleted')).toBeNull();
  });
});
