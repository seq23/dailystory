import React, { useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useTranslation } from 'react-i18next';
import { charlotteVoiceService } from '@/services/CharlotteVoiceService';
import { ENDING_KINDS, type EndingKind } from '../../../supabase/functions/_shared/storyEndings';

/** After this long the card says it is still writing. */
export const STILL_WRITING_AFTER_MS = 8_000;
/** How long the card Surprise me picked stays lit before the ending is asked for. */
export const SURPRISE_SHOW_MS = 1_000;

interface EndingChoiceProps {
  /** Resolves once the ending is on the page; the caller then closes this screen. */
  onChoose: (kind: EndingKind) => Promise<void>;
  onKeepReading: () => void;
}

// The heights are !important: the reader's `.mobile-optimized button` rule would otherwise flatten them.
const CARDS: Record<EndingKind, { label: string; border: string; fill: string; ink: string; icon: React.ReactNode }> = {
  home: {
    label: 'Home and cozy', border: 'border-[#2f6fd0]', fill: 'bg-[#eaf2ff]', ink: 'text-[#2f6fd0]',
    icon: <><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" /></>,
  },
  cheer: {
    label: 'Everyone cheers', border: 'border-[#c2621a]', fill: 'bg-[#fff1e4]', ink: 'text-[#c2621a]',
    icon: <><circle cx="7" cy="9" r="2.4" /><circle cx="17" cy="9" r="2.4" /><path d="M7 12v5m0-5L3 8m4 4l4-3m6 3v5m0-5l4-4m-4 4l-4-3M7 17l-2 4m2-4l2 4m8-4l-2 4m2-4l2 4M12 2v3M9 3l1 2m5-2l-1 2" /></>,
  },
  find: {
    label: 'Find something new', border: 'border-[#23835a]', fill: 'bg-[#e7f7ee]', ink: 'text-[#23835a]',
    icon: <><circle cx="10" cy="10" r="7" /><path d="M15.5 15.5L21 21" /><path d="M10 6.5l1 2.4 2.5.2-1.9 1.6.6 2.5-2.2-1.4-2.2 1.4.6-2.5-1.9-1.6 2.5-.2z" /></>,
  },
};

const Icon = ({ className, children }: { className: string; children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

/**
 * "How should it end?" The child picks a picture; nothing is read aloud unless a
 * speaker is tapped. The pick goes with the ending request and is not kept anywhere.
 */
export function EndingChoice({ onChoose, onKeepReading }: EndingChoiceProps) {
  const { t, i18n } = useTranslation();
  const [picked, setPicked] = useState<EndingKind | null>(null);
  const [writing, setWriting] = useState(false);
  const [stillWriting, setStillWriting] = useState(false);
  const taken = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const screen = useRef<HTMLDivElement>(null);
  // The spoken labels are English, so the speaker shows only on an English screen.
  const canHear = (i18n.language || 'en').startsWith('en');

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const label = (kind: EndingKind) => t(`endStory.choose.${kind}`, CARDS[kind].label);

  const write = async (kind: EndingKind) => {
    setWriting(true);
    timers.current.push(setTimeout(() => setStillWriting(true), STILL_WRITING_AFTER_MS));
    try {
      await onChoose(kind);
    } catch {
      // The ending service always answers; if the page could not take it, let the child tap again.
      timers.current.forEach(clearTimeout);
      taken.current = false;
      setPicked(null);
      setWriting(false);
      setStillWriting(false);
    }
  };

  const pick = (kind: EndingKind, showFirstMs = 0) => {
    if (taken.current) return;
    taken.current = true;
    charlotteVoiceService.stop();
    setPicked(kind);
    if (showFirstMs) timers.current.push(setTimeout(() => void write(kind), showFirstMs));
    else void write(kind);
  };

  const hear = (kind: EndingKind) => {
    charlotteVoiceService.stop();
    void Promise.resolve(charlotteVoiceService.charlotteInteractiveAudio({ text: label(kind), context: 'interactive' })).catch(() => {});
  };

  const leave = () => {
    if (taken.current) return;
    charlotteVoiceService.stop();
    onKeepReading();
  };

  const writingWords = stillWriting
    ? t('endStory.choose.stillWriting', 'Still writing...')
    : t('endStory.choose.writing', 'Writing your ending...');

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) leave(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[150] bg-[#fbf7ff]" />
        <DialogPrimitive.Content
          ref={screen}
          data-testid="ending-choice"
          className="fixed inset-0 z-[160] overflow-y-auto bg-[#fbf7ff] px-4 py-5 font-fun text-[#241a3a] focus:outline-none"
          onOpenAutoFocus={(e) => { e.preventDefault(); screen.current?.focus(); }}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center">
            <DialogPrimitive.Title className="mb-1 mt-2 text-center text-2xl font-bold">
              {t('endStory.choose.title', 'How should it end?')}
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="mb-4 text-center text-[15px] text-[#5b5175]">
              {t('endStory.choose.line', 'Tap a picture.')}
            </DialogPrimitive.Description>

            {ENDING_KINDS.map((kind) => {
              const card = CARDS[kind];
              const chosen = picked === kind;
              return (
                <div key={kind} className="mb-3 flex gap-2.5">
                  <button
                    type="button"
                    data-ending={kind}
                    aria-pressed={chosen}
                    disabled={picked !== null && !chosen}
                    onClick={() => pick(kind)}
                    className={`flex !min-h-[112px] min-w-0 flex-1 touch-manipulation items-center gap-3 rounded-[22px] border-[3px] p-3 text-start text-[21px] font-bold leading-tight disabled:opacity-40 max-[359px]:text-[18px] ${card.border} ${card.fill} ${chosen ? 'ring-4 ring-[#241a3a] ring-offset-2' : ''}`}
                  >
                    <Icon className={`h-16 w-16 ${card.ink}`}>{card.icon}</Icon>
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {label(kind)}
                      {chosen && writing && (
                        <span className="mt-1 block text-[15px] font-medium" data-testid="ending-writing">{writingWords}</span>
                      )}
                    </span>
                  </button>
                  {canHear && (
                    <button
                      type="button"
                      aria-label={t('endStory.choose.hear', { defaultValue: 'Hear: {{label}}', label: label(kind) })}
                      disabled={picked !== null}
                      onClick={() => hear(kind)}
                      className="grid w-[60px] shrink-0 touch-manipulation place-items-center rounded-[22px] border-[3px] border-[#d9d0ee] bg-white disabled:opacity-40"
                    >
                      <Icon className="h-7 w-7">
                        <path d="M4 9v6h4l5 4V5L8 9z" /><path d="M16 9a4 4 0 010 6" /><path d="M19 6a8 8 0 010 12" />
                      </Icon>
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              data-ending="surprise"
              disabled={picked !== null}
              onClick={() => pick(ENDING_KINDS[Math.floor(Math.random() * ENDING_KINDS.length)], SURPRISE_SHOW_MS)}
              className="flex !min-h-[76px] w-full touch-manipulation items-center justify-center gap-3 rounded-[22px] border-[3px] border-dashed border-[#7a4bd1] bg-white p-2 text-[20px] font-bold disabled:opacity-40"
            >
              <Icon className="h-10 w-10 text-[#7a4bd1]">
                <rect x="4" y="4" width="16" height="16" rx="4" />
                <path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" strokeWidth="3" />
              </Icon>
              <span>{t('endStory.choose.surprise', 'Surprise me')}</span>
            </button>

            <button
              type="button"
              disabled={picked !== null}
              onClick={leave}
              className="mx-auto mt-4 block !min-h-[48px] touch-manipulation px-6 text-base underline disabled:opacity-40"
            >
              {t('endStory.choose.keepReading', 'Keep reading')}
            </button>
            <p className="sr-only" role="status">{writing ? writingWords : ''}</p>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
