// The app removes a child through the delete-child function, which also removes the saved audio; a
// refusal or an outage keeps the child on screen.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const invoke = vi.fn();
const from = vi.fn((_table: string) => ({ upsert: async () => ({ error: null }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    // Never answers, so the store keeps what the test put there.
    auth: { getSession: () => new Promise(() => {}), onAuthStateChange: () => {} },
    from: (table: string) => from(table),
  },
}));

import { __resetChildProfilesStore, useChildProfiles, type ChildProfile } from '@/hooks/useChildProfiles';

const ONE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TWO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const child = (id: string) => ({ id, display_name: 'Sam' }) as ChildProfile;

function signedIn() {
  __resetChildProfilesStore({ children: [child(ONE), child(TWO)], activeChildId: TWO, loading: false, userId: 'parent-1' });
  return renderHook(() => useChildProfiles()).result;
}

beforeEach(() => {
  invoke.mockReset();
  from.mockClear();
});

describe('removing a child from the app', () => {
  it('asks the server and drops the child once it says yes', async () => {
    invoke.mockResolvedValue({ data: { success: true }, error: null });
    const hook = signedIn();
    await act(() => hook.current.deleteChild(ONE));
    expect(invoke).toHaveBeenCalledWith('delete-child', { body: { child_id: ONE } });
    expect(from).not.toHaveBeenCalledWith('child_profiles');
    expect(hook.current.children.map((c) => c.id)).toEqual([TWO]);
  });

  it.each([
    ['says no', { data: { success: false, error: 'no' }, error: null }],
    ['cannot be reached', { data: null, error: new Error('down') }],
    ['answers nothing', { data: null, error: null }],
  ])('keeps the child when the server %s', async (_name, answer) => {
    invoke.mockResolvedValue(answer);
    const hook = signedIn();
    await expect(hook.current.deleteChild(ONE)).rejects.toThrow("We couldn't remove that child just now. Please try again.");
    expect(hook.current.children.map((c) => c.id)).toEqual([ONE, TWO]);
  });
});
