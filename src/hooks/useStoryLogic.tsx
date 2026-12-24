import { useState, useEffect, useCallback, useRef } from "react";
import { DebugLogger } from '@/services/DebugLogger';
import { generateSessionId, generateSessionIdWithPrefix } from '@/utils/sessionId';
import type { UserInfo, DifficultyLevel, ExpertGradeLevel } from '@/types';

export interface StoryState {
  story: string[];
  currentPage: number;
  storyId: string;
  storyTitle: string;
  isStoryComplete: boolean;
  isStoryStable: boolean;
  liveContext: any;
  timeRemaining: number;
  isTimerRunning: boolean;
  isTimerCanceled: boolean;
  timerEnabled: boolean;
  userPausedTimer: boolean;
  hasChosenUntimed: boolean;
  isGeneratingEnding: boolean;
}

export interface StoryActions {
  setStory: (story: string[]) => void;
  setCurrentPage: (page: number) => void;
  setStoryId: (id: string) => void;
  setStoryTitle: (title: string) => void;
  setIsStoryComplete: (complete: boolean) => void;
  setIsStoryStable: (stable: boolean) => void;
  setLiveContext: (context: any) => void;
  setTimeRemaining: (time: number) => void;
  setIsTimerRunning: (running: boolean) => void;
  setIsTimerCanceled: (canceled: boolean) => void;
  setTimerEnabled: (enabled: boolean) => void;
  setUserPausedTimer: (paused: boolean) => void;
  setHasChosenUntimed: (chosen: boolean) => void;
  setIsGeneratingEnding: (generating: boolean) => void;
}

export interface UseStoryLogicProps {
  userInfo: UserInfo;
  isPremium: boolean;
  initialDifficulty: DifficultyLevel;
  expertGradeLevel?: ExpertGradeLevel;
  onSessionEnded?: (stats: any) => void;
  netflixSessionId?: string; // Add optional Netflix session ID
  /**
   * Pages and words read so far (the one counter, src/lib/lastReadStory.ts pagesReadCount).
   * The timer-end stats used to send wordsRead: 0 (27 Oct 2026: /session-ended showed
   * wordsRead 0 with pagesRead 3). Guard: src/test/guards/live-page.test.ts.
   */
  readProgress?: () => { pagesRead: number; wordsRead: number; totalPages?: number; lastPageReached?: boolean };
  /**
   * True while a new story is being written. Time running out then starts a fresh 20 minutes
   * for that story instead of ending the session (27 Oct 2026, final live tests: the timer hit
   * 0:00 while a new story was being written, the app went to /session-ended and the new story
   * was lost). Guard: src/test/guards/tap-buttons.test.ts.
   */
  deferSessionEnd?: () => boolean;
}

/** One reading session: 20 minutes. */
export const SESSION_SECONDS = 20 * 60;

export const useStoryLogic = ({
  userInfo,
  isPremium,
  initialDifficulty,
  expertGradeLevel,
  onSessionEnded,
  netflixSessionId,
  readProgress,
  deferSessionEnd
}: UseStoryLogicProps) => {
  const readProgressRef = useRef(readProgress);
  readProgressRef.current = readProgress;
  const deferSessionEndRef = useRef(deferSessionEnd);
  deferSessionEndRef.current = deferSessionEnd;
  // Core story state
  const [story, setStory] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [storyId, setStoryId] = useState(() => generateSessionIdWithPrefix('story'));
  const [storyTitle, setStoryTitle] = useState('');
  const [isStoryComplete, setIsStoryComplete] = useState(false);
  const [isStoryStable, setIsStoryStable] = useState(false);
  const [liveContext, setLiveContext] = useState<any>(null);

  // Timer state
  const [timeRemaining, setTimeRemaining] = useState(20 * 60); // 20 minutes
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [isTimerCanceled, setIsTimerCanceled] = useState(false);
  const [timerEnabled, setTimerEnabled] = useState(true);
  const [userPausedTimer, setUserPausedTimer] = useState(false);
  const [hasChosenUntimed, setHasChosenUntimed] = useState(false);
  const [isGeneratingEnding, setIsGeneratingEnding] = useState(false);

  // Loading states
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingNextPage, setIsLoadingNextPage] = useState(false);
  const [isGeneratingNewStory, setIsGeneratingNewStory] = useState(false);
  const [isGeneratingRewrite, setIsGeneratingRewrite] = useState(false);

  // Session tracking
  const sessionStartTime = useRef(Date.now());
  // Use Netflix session ID if provided, otherwise generate a new character session ID
  const characterSessionId = useRef(netflixSessionId || generateSessionId());

  // Log session ID usage for debugging
  useEffect(() => {
    DebugLogger.logToDebugMonitorOnly('story', 'useStoryLogic: Session ID initialized', {
      netflixSessionId,
      characterSessionId: characterSessionId.current,
      usedNetflixSession: !!netflixSessionId
    });
  }, [netflixSessionId]);

  // Initialize timer on mount
  useEffect(() => {
    if (!isPremium) {
      // Guests always have timer enabled
      setIsTimerRunning(true);
    } else {
      // Premium users check localStorage preference
      try {
        const timerPref = localStorage.getItem('readingTimerEnabled');
        const enabled = timerPref !== '0';
        setTimerEnabled(enabled);
        if (enabled) {
          setIsTimerRunning(true);
        }
      } catch (error) {
        DebugLogger.warn('story', 'Failed to load timer preference', error);
      }
    }
  }, [isPremium]);

  // Timer countdown effect
  useEffect(() => {
    if (!isTimerRunning || isTimerCanceled || hasChosenUntimed) return;

    const interval = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          if (deferSessionEndRef.current?.()) return SESSION_SECONDS;
          setIsTimerRunning(false);
          if (onSessionEnded) {
            const read = readProgressRef.current?.();
            const sessionStats = {
              timeSpent: (20 * 60 - prev) * 1000,
              wordsRead: read?.wordsRead ?? 0,
              pagesRead: read?.pagesRead ?? currentPage + 1,
              totalPages: read?.totalPages,
              lastPageReached: read?.lastPageReached,
              startTime: sessionStartTime.current
            };
            onSessionEnded(sessionStats);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isTimerRunning, isTimerCanceled, hasChosenUntimed, currentPage, onSessionEnded]);

  // Navigation handlers
  const handleNext = useCallback(() => {
    if (currentPage < story.length - 1) {
      // ANTI-FLICKER: Mark story unstable during navigation (50ms debounce as per Anti-Flicker System)
      setIsStoryStable(false);
      
      setCurrentPage(currentPage + 1);
      
      DebugLogger.logToDebugMonitorOnly('story', 'Navigated to next page', { 
        newPage: currentPage + 1, 
        totalPages: story.length,
        markedUnstable: true
      });
      
      // Debounced re-stabilization to prevent image generation race conditions
      setTimeout(() => {
        setIsStoryStable(true);
        DebugLogger.logToDebugMonitorOnly('story', 'Story re-stabilized after navigation');
      }, 50);
    }
  }, [currentPage, story.length]);

  const handlePrevious = useCallback(() => {
    if (currentPage > 0) {
      // ANTI-FLICKER: Mark story unstable during navigation (50ms debounce as per Anti-Flicker System)
      setIsStoryStable(false);
      
      setCurrentPage(currentPage - 1);
      
      DebugLogger.logToDebugMonitorOnly('story', 'Navigated to previous page', { 
        newPage: currentPage - 1,
        markedUnstable: true
      });
      
      // Debounced re-stabilization to prevent image generation race conditions
      setTimeout(() => {
        setIsStoryStable(true);
        DebugLogger.logToDebugMonitorOnly('story', 'Story re-stabilized after navigation');
      }, 50);
    }
  }, [currentPage]);

  // Timer controls
  const handleToggleTimer = useCallback(() => {
    if (userPausedTimer) {
      setIsTimerRunning(true);
      setUserPausedTimer(false);
    } else {
      setIsTimerRunning(false);
      setUserPausedTimer(true);
    }
    DebugLogger.logToDebugMonitorOnly('story', 'Timer toggled', { 
      isRunning: !isTimerRunning, 
      userPaused: !userPausedTimer 
    });
  }, [isTimerRunning, userPausedTimer]);

  const handleReduceTime = useCallback(() => {
    const reduction = 5 * 60; // 5 minutes
    setTimeRemaining(prev => Math.max(60, prev - reduction)); // Minimum 1 minute
    DebugLogger.logToDebugMonitorOnly('story', 'Time reduced', { reduction, newTime: timeRemaining - reduction });
  }, [timeRemaining]);

  return {
    // State
    state: {
      story,
      currentPage,
      storyId,
      storyTitle,
      isStoryComplete,
      isStoryStable,
      liveContext,
      timeRemaining,
      isTimerRunning,
      isTimerCanceled,
      timerEnabled,
      userPausedTimer,
      hasChosenUntimed,
      isGeneratingEnding,
      isLoading,
      isLoadingNextPage,
      isGeneratingNewStory,
      isGeneratingRewrite
    },

    // Actions
    actions: {
      setStory,
      setCurrentPage,
      setStoryId,
      setStoryTitle,
      setIsStoryComplete,
      setIsStoryStable,
      setLiveContext,
      setTimeRemaining,
      setIsTimerRunning,
      setIsTimerCanceled,
      setTimerEnabled,
      setUserPausedTimer,
      setHasChosenUntimed,
      setIsGeneratingEnding,
      setIsLoading,
      setIsLoadingNextPage,
      setIsGeneratingNewStory,
      setIsGeneratingRewrite
    },

    // Handlers
    handlers: {
      handleNext,
      handlePrevious,
      handleToggleTimer,
      handleReduceTime
    },

    // Refs
    refs: {
      sessionStartTime,
      characterSessionId
    }
  };
};