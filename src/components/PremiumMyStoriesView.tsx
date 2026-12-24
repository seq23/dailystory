import { uiText, useUiLanguage } from "@/i18n/uiText";
import { useScreenHistory } from "@/hooks/useScreenHistory";
import { storyAskedFor, storyEnded } from "@/utils/forgetStory";
import { useState, useEffect, useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import NewStoryCTA from "@/components/NewStoryCTA";
import { Badge } from "@/components/ui/badge";
import { DebugLogger } from '@/services/DebugLogger';
import { Input } from "@/components/ui/input";
import { 
  BookOpen, 
  Plus, 
  Search, 
  Star, 
  StarOff,
  Trash2,
  Play,
  Filter
} from "lucide-react";
import { PremiumStoryLibrary } from "@/components/PremiumStoryLibrary";
import { supabase } from "@/integrations/supabase/client";
import { StorySessionCache } from "@/services/storySessionCache";
import CleanStoryDisplay from "@/components/CleanStoryDisplay";
import { StoryPaywall } from "@/components/StoryPaywall";
import type { UserInfo, Story, SessionStats } from "@/types";
import { SpecialRequestDialog } from "@/components/SpecialRequestDialog";
import { useChildProfiles } from "@/hooks/useChildProfiles";
import { APP_CONFIG } from "@/config/appConfig";
import { startingReadingGrade, withReadingGrade } from "@/lib/readingLadder";
import { normalizeGrade } from "@/lib/grades";
import { childAge } from "@/components/children/childInfo";

interface PremiumMyStoriesViewProps {
  userInfo: UserInfo;
  isPremium: boolean;
  isSubscriptionActive: boolean;
  onSessionEnded: (stats: SessionStats) => void;
  /** Open the new-story form on arrival (e.g. "Create Your First Story" on the Story Library page). */
  openNewStoryOnArrival?: boolean;
  isActive?: boolean;
}

export const PremiumMyStoriesView = ({ userInfo, isPremium, isSubscriptionActive, onSessionEnded, openNewStoryOnArrival = false, isActive = true }: PremiumMyStoriesViewProps) => {
  useUiLanguage();
  const [screen, setCurrentView] = useScreenHistory<'library' | 'reading'>('stories', 'library');
  const currentView = screen === 'reading' && storyEnded() ? 'library' : screen;
  const [storyVersion, setStoryVersion] = useState(0);
  const [currentStory, setCurrentStory] = useState<(Story & { isFromSavedStory?: boolean }) | null>(null);
  const [showTutorial, setShowTutorial] = useState(false);
  const [requestDialogOpen, setRequestDialogOpen] = useState(openNewStoryOnArrival);
  const [specialRequest, setSpecialRequest] = useState("");
  useEffect(() => {
    if (openNewStoryOnArrival && isActive) setRequestDialogOpen(true);
  }, [openNewStoryOnArrival, isActive]);
  const { activeChild, setChildReadingGrade } = useChildProfiles();

  // Move useMemo hooks to top level to fix hooks ordering violation
  const effectiveUserInfo: UserInfo = useMemo(() => {
      if (!activeChild) return { ...userInfo, specialRequest };
      // The story is written at the child's reading level: the one chosen on the story
      // page (reading_grade), else their school grade (src/lib/readingLadder.ts).
      const readingGrade = startingReadingGrade({
        readingGrade: (activeChild as { reading_grade?: string | null }).reading_grade,
        grade: activeChild.grade_level,
        gradeLevel: userInfo.gradeLevel,
        age: userInfo.age,
      });
      // Topics follow the CHILD's real age and school grade (not the grown-up's profile).
      const age = childAge(activeChild) ?? userInfo.age;
      return withReadingGrade({
        ...userInfo,
        age,
        grade: normalizeGrade(activeChild.grade_level) ?? userInfo.grade,
        schoolGrade: normalizeGrade(activeChild.grade_level) ?? undefined,
        name: activeChild.display_name || userInfo.name,
        storyLanguagePreference: userInfo.storyLanguagePreference, // Use parent's language preference
        avatar: (activeChild.avatar as any) || userInfo.avatar,
        specialRequest,
      }, readingGrade);
  }, [storyVersion, activeChild?.display_name, activeChild?.grade_level, activeChild?.avatar /* reading_grade is read when a story opens; the story page keeps it live from there */, userInfo, specialRequest]);

  const readingAsName = activeChild?.display_name && activeChild.display_name !== userInfo.name
    ? activeChild.display_name
    : undefined;


  // Check if user has read stories before to prevent auto-tutorial
  useEffect(() => {
    const hasReadStoriesBefore = localStorage.getItem(`user_${userInfo.name}_has_read_stories`);
    setShowTutorial(!hasReadStoriesBefore);
  }, [userInfo.name]);

  useEffect(() => {
    DebugLogger.log('ui', 'PremiumMyStoriesView currentView:', currentView);
  }, [currentView]);

// Auto-resume reading if allowed and a cached premium session exists and timer not expired
useEffect(() => {
  (async () => {
    try {
      // Don't auto-resume if subscription is inactive
      if (!isSubscriptionActive) return;
      
      const urlParams = new URLSearchParams(window.location.search);
      const allowOverride = APP_CONFIG.features.resumeOnRefresh.allowUrlOverride;
      const viaUrl = allowOverride && urlParams.get('resume') === '1';
      const enableResume = APP_CONFIG.features.resumeOnRefresh.premium || viaUrl;

      let id = userInfo.name || 'premium';
      try { const { data: { user } } = await supabase.auth.getUser(); if (user?.id) id = user.id; } catch {}

      // Safety: clear session via URL
      if (urlParams.get('clearSession') === '1') {
        try {
          sessionStorage.removeItem(`premium.timer.endTs.${id}`);
          sessionStorage.removeItem(`premium.timer.remaining.${id}`);
          StorySessionCache.clearCachedSession(id);
        } catch {}
        window.history.replaceState(window.history.state, '', window.location.pathname);
        return;
      }

      if (!enableResume) return;

      const cached = StorySessionCache.getCachedStorySession(id);
      const endRaw = Number(sessionStorage.getItem(`premium.timer.endTs.${id}`) || '0');
      if (cached && cached.pages?.length && endRaw > Date.now()) {
        setCurrentView('reading');
      }
  } catch {}
  })();
}, [userInfo?.name, isSubscriptionActive]);

  const [hasOpenedStory, setHasOpenedStory] = useState(false);
  useEffect(() => { if (currentView === 'reading') setHasOpenedStory(true); }, [currentView]);

  // Hard-block entire premium display if subscription is inactive
  if (!isSubscriptionActive) {
    return (
      <StoryPaywall />
    );
  }

  const handleLoadStory = (story: Story) => {
    storyAskedFor();
    setStoryVersion(v => v + 1);
    setCurrentStory({ ...story, isFromSavedStory: true });
    setCurrentView('reading');
    
    // Mark user as having read stories
    localStorage.setItem(`user_${userInfo.name}_has_read_stories`, 'true');
  };

  const handleStartNewStory = () => {
    setSpecialRequest("");
    setRequestDialogOpen(true);
  };

  const handleBackToLibrary = () => {
    setCurrentView('library');
  };

  return (<>
    <div hidden={currentView !== 'reading'}>
    {hasOpenedStory && (
      <CleanStoryDisplay
        key={storyVersion}
        isActive={isActive && currentView === 'reading'}
        currentStory={currentStory}
        userInfo={effectiveUserInfo}
        onReadingGradeChange={activeChild ? (grade) => setChildReadingGrade(activeChild.id, grade).then(() => undefined) : undefined}
        isPremium={isPremium}
        onSessionEnded={(stats) => {
          setHasOpenedStory(false); // the ended reader is taken down, words and all
          setCurrentStory(null);
          onSessionEnded(stats);
        }}
        onHome={handleBackToLibrary}
        onUpgrade={() => {}}
        onNewStory={handleStartNewStory}
        readingAsName={readingAsName}
      />
    )}
    </div>
    <div hidden={currentView !== 'library'} className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-y-2">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-gradient-primary/20 rounded-full">
            <BookOpen className="w-6 h-6 text-primary" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">{uiText("My Stories")}</h1>
        </div>
        
        <div className="flex items-center gap-2 ms-auto">
          <NewStoryCTA
            isPremium={isSubscriptionActive}
            iconOnly={false}
            onNewStory={() => setRequestDialogOpen(true)}
            onUpgrade={() => {}}
            className="rounded-full ps-2 pe-3 sm:ps-3 sm:pe-4 md:px-6 hover-scale justify-start text-start shrink-0"
            size="md"
            wandPulse
            coachEnd
            labelOverride={uiText("New Story")}
          />
        </div>
      </div>

      {/* Quick Stats - removed hardcoded values, stats are shown in Progress Dashboard */}

      {/* Story Library */}
      <Card>
        <CardContent className="p-6">
          <PremiumStoryLibrary
            onLoadStory={handleLoadStory}
            onStartNewStory={() => setRequestDialogOpen(true)}
            currentStory={currentStory}
          />
        </CardContent>
      </Card>


      <SpecialRequestDialog
        open={requestDialogOpen}
        onOpenChange={setRequestDialogOpen}
        initialValue={specialRequest}
        onSubmit={async (composed) => {
          // A new story request starts a new story. Resume-on-refresh restored the last live
          // story instead, so a child asking for a new story got the old one (26 Oct 2026).
          try {
            const { data: { user } } = await supabase.auth.getUser();
            const ids = [user?.id, userInfo.name, 'premium'].filter(Boolean) as string[];
            for (const id of ids) await StorySessionCache.clearOnNextStory(id);
          } catch (e) {
            DebugLogger.warn('story', 'Clearing the last story before a new one failed', e);
          }
          storyAskedFor();
          setStoryVersion(v => v + 1);
          setSpecialRequest(composed);
          setRequestDialogOpen(false);
          setCurrentStory(null);
          setCurrentView('reading');
          localStorage.setItem(`user_${userInfo.name}_has_read_stories`, 'true');
        }}
        isGenerating={false}
        mode="new"
      />
    </div>
  </>);
};
