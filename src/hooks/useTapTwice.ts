import { useCallback, useEffect, useRef, useState } from 'react';
import { ManagedTimers } from '@/utils/TimerManager';

const OWNER = 'TapTwice';

export interface TapTwice {
  armed: boolean;
  /** The first tap arms; a second within 3 seconds runs `act`. */
  tap: (act: () => void) => void;
}

/**
 * "Tap again to end". The reading screen holds one of these and hands it to both guest End
 * buttons (the timer pill and the phone dock), so either one finishes what the other started.
 */
export function useTapTwice(): TapTwice {
  const [armed, setArmed] = useState(false);
  const timer = useRef<string | null>(null);
  useEffect(() => () => { ManagedTimers.clearComponentTimers(OWNER); }, []);

  const tap = useCallback((act: () => void) => {
    if (timer.current) ManagedTimers.clearTimer(timer.current);
    if (armed) {
      setArmed(false);
      act();
      return;
    }
    setArmed(true);
    // A small buzz on phones that have it.
    try {
      navigator.vibrate?.(15);
    } catch {
      // A blocked vibration changes nothing.
    }
    timer.current = ManagedTimers.setTimeout(() => setArmed(false), 3000, OWNER);
  }, [armed]);

  return { armed, tap };
}
