import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, renderHook, screen, fireEvent, act } from '@testing-library/react';
import { useValidationOnSubmit } from '@/hooks/useValidationOnSubmit';
import { SpecialRequestDialog } from '@/components/SpecialRequestDialog';
import { MultiStepUserForm } from '@/components/forms/MultiStepUserForm';
import { TagInput } from '@/components/ui/tag-input';
import { InputSanitizer } from '@/utils/inputSanitizer';
import { FormStep3Personalization } from '@/components/forms/steps/FormStep3Personalization';
import type { UserInfo } from '@/types';

// The submit check must really stop a wish carrying personal information, on each screen
// that sends one. All text here is made up.

const { logIncident, toast } = vi.hoisted(() => ({ logIncident: vi.fn(), toast: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }), toast }));
vi.mock('@/hooks/useIncidentLogger', () => ({ useIncidentLogger: () => ({ logIncident }) }));
vi.mock('@/hooks/useChildProfiles', () => ({
  useChildProfiles: () => ({ children: [], activeChild: null, setActiveChild: vi.fn(), switching: false }),
}));
vi.mock('@/services/spellcheckService', () => ({
  spellcheckService: { checkSpelling: vi.fn(async (text: string) => ({ hadErrors: false, correctedText: text })) },
}));

const ADDRESS = 'I live at 12 Oak Street';
const ORDINARY = 'a dragon who is 7';
const REFUSED = 'Personal information detected - please review for safety';

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
/** Two taps in the same moment, before the check has had a chance to finish. */
const doubleTap = async (el: HTMLElement) => {
  act(() => { fireEvent.click(el); fireEvent.click(el); });
  await settle();
};

beforeEach(() => {
  logIncident.mockReset();
  logIncident.mockResolvedValue(undefined);
});

describe('the submit check', () => {
  it.each([
    ['never answers', () => new Promise<void>(() => {})],
    ['fails', () => Promise.reject(new Error('log down'))],
  ])('refuses at once when the incident log %s', async (_name, log) => {
    logIncident.mockImplementation(log);
    const { result } = renderHook(() => useValidationOnSubmit());
    let answer: unknown;
    await act(async () => {
      answer = await Promise.race([
        result.current.validateFormOnSubmit({ specialRequest: ADDRESS }),
        new Promise((r) => setTimeout(() => r('still waiting'), 500)),
      ]);
    });
    expect(answer).toBe(false);
    expect(logIncident).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logIncident.mock.calls)).not.toContain('Oak');
    expect(result.current.validationState.errors.join(' ')).not.toContain('Oak');
  });

  it('accepts a long list of ordinary hobbies, each already accepted on its own', async () => {
    const hobbies = 'soccer, drawing, music, swimming, reading books, building blocks, dancing, baking cookies, gardening, puzzles';
    expect(hobbies.length).toBeGreaterThan(100);
    const { result } = renderHook(() => useValidationOnSubmit());
    let answer: unknown;
    await act(async () => { answer = await result.current.validateFormOnSubmit({ hobbies }); });
    expect(answer).toBe(true);
  });
});

describe('the new-story box', () => {
  const open = (initialValue: string) => {
    const onSubmit = vi.fn();
    render(<SpecialRequestDialog open onOpenChange={() => {}} initialValue={initialValue} onSubmit={onSubmit} />);
    return onSubmit;
  };

  it('stops a prefilled address and shows each message once, without repeating it', async () => {
    const onSubmit = open(ADDRESS);
    fireEvent.click(screen.getByTestId('write-story'));
    await settle();
    expect(onSubmit).not.toHaveBeenCalled();
    const shown = screen.getByText(REFUSED).closest('[role="alert"]')!;
    expect(shown.textContent).not.toContain('Oak');
    expect(shown.textContent!.split('Looks like an address').length - 1).toBe(1);
  });

  it('tells the parent the kind in plain words, once, and never the name of the check', async () => {
    open('my house is at 12 Oak Street and I go to Maple Elementary');
    fireEvent.click(screen.getByTestId('write-story'));
    await settle();
    const shown = screen.getByText(REFUSED).closest('[role="alert"]')!;
    expect(shown.textContent!.split('Looks like an address').length - 1).toBe(1);
    expect(shown.textContent!.split('Looks like a school name').length - 1).toBe(1);
    expect(shown.textContent).not.toMatch(/\((addresses|myHouse|spokenPhone|contact|personal|personalInfo|school|birthdays|name)\)|myHouse|spokenPhone|personal (location|birth|contact) /);
  });

  it('gives one line for one kind, however many checks find it', () => {
    expect(InputSanitizer.validateChildSafeInput('my house is at 12 Oak Street', 'general').issues).toEqual([
      'Looks like an address',
    ]);
  });

  // A school name has none of the words the old test for "is this personal?" looked for.
  it('treats a school name alone as personal information and logs the kind', async () => {
    open('Maple Elementary');
    fireEvent.click(screen.getByTestId('write-story'));
    await settle();
    expect(screen.getByText(REFUSED)).toBeInTheDocument();
    expect(logIncident).toHaveBeenCalledWith(expect.objectContaining({ violationType: 'school' }));
  });

  it('sends an ordinary wish once, however fast it is tapped', async () => {
    const onSubmit = open(ORDINARY);
    await doubleTap(screen.getByTestId('write-story'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(ORDINARY);
  });
});

describe('the tag box', () => {
  it('heads a school name as a privacy matter', async () => {
    render(<TagInput value="" onChange={() => {}} validateInput={(t) => InputSanitizer.validateChildSafeInput(t, 'interest')} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Maple Elementary' } });
    // The warning wraps the box once the text is refused, so look the box up again.
    fireEvent.focusIn(screen.getByRole('textbox'));
    expect((await screen.findAllByText('Privacy Alert')).length).toBeGreaterThan(0);
  });
});

describe('the story form', () => {
  const open = (name: string) => {
    const onSubmit = vi.fn();
    const { container } = render(<MultiStepUserForm onSubmit={onSubmit} onBack={() => {}} />);
    fireEvent.change(container.querySelector('#name')!, { target: { value: name } });
    return onSubmit;
  };
  const skip = () => screen.getByRole('button', { name: 'Skip and create story now' });

  it('stops an address on "skip and create" and says why', async () => {
    const onSubmit = open(ADDRESS);
    await settle();
    fireEvent.click(skip());
    await settle();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(REFUSED).closest('[role="alert"]')!.textContent).not.toContain('Oak');
  });

  it('clears the message as soon as the text is changed', async () => {
    open(ADDRESS);
    fireEvent.click(skip());
    await settle();
    fireEvent.change(document.querySelector('#name')!, { target: { value: 'Pip' } });
    await settle();
    expect(screen.queryByText(REFUSED)).toBeNull();
  });

  it('creates one story for a double tap on an ordinary form', async () => {
    const onSubmit = open('Pip');
    await settle();
    await doubleTap(skip());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('shows no "required fields" toast when the stop was personal information', async () => {
    const onSubmit = open(ADDRESS);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /Add Reading Preferences/ }));
    toast.mockClear();
    fireEvent.click(skip());
    await settle();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(REFUSED)).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });

  it('stops the same address from the reading-preferences step', async () => {
    const onSubmit = open(ADDRESS);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /Add Reading Preferences/ }));
    fireEvent.click(skip());
    await settle();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(REFUSED)).toBeInTheDocument();
  });
});

describe('the personalization step', () => {
  const open = (specialRequest: string) => {
    const onSubmit = vi.fn();
    const formData = { name: 'Pip', age: 7, grade: '2', specialRequest, avatar: {} } as unknown as UserInfo;
    render(
      <FormStep3Personalization
        formData={formData}
        onUpdate={() => {}}
        onComplete={() => {}}
        onBack={() => {}}
        onSubmit={onSubmit}
      />,
    );
    return onSubmit;
  };
  const create = () => screen.getByRole('button', { name: /Create My Perfect Story/ });

  it('stops an address and says why', async () => {
    const onSubmit = open(ADDRESS);
    fireEvent.click(create());
    await settle();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(REFUSED).closest('[role="alert"]')!.textContent).not.toContain('Oak');
  });

  it('creates one story for a double tap on an ordinary wish', async () => {
    const onSubmit = open(ORDINARY);
    await doubleTap(create());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
