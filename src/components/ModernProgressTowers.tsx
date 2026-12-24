import { uiText } from "@/i18n/uiText";
import React, { useState, useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { ProgressTower } from '@/components/ui/progress-tower';
import { AchievementPopup } from '@/components/ui/achievement-popup';
import { useGamification } from '@/hooks/useGamification';
import { useTranslation } from 'react-i18next';
import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '@/components/ui/button';
import { MobileOptimizedButton } from '@/components/MobileOptimizedButton';
import { 
  BookOpen, 
  FileText, 
  Lightbulb, 
  Clock,
  ChevronLeft, 
  ChevronRight,
  Trophy,
  Sparkles,
  X,
  Star
} from 'lucide-react';
import { DebugLogger } from '@/services/DebugLogger';

interface ModernProgressTowersProps {
  userId?: string;
  userType?: 'free' | 'premium';
  currentWordsRead?: number;
  currentPagesRead?: number;
  vocabularyLearned?: number;
  timeSpent?: number;
  className?: string;
  onProgressUpdate?: (type: string, value: number) => void;
}

interface TowerData {
  key: string;
  icon: React.ComponentType<any>;
  label: string;
  color: 'blue' | 'green' | 'gold' | 'purple';
  getValue: (stats: any, current: any) => number;
  getMaxValue: (isPremium: boolean) => number;
}

// The round tower markers: each colour's gradient and the icon colour drawn on it
// (checked for 4.5:1 by src/test/guards/white-text-on-gradients.test.ts).
export const towerMarker = {
  blue: { gradient: 'from-blue-600 to-blue-800', fg: 'text-white' },
  green: { gradient: 'from-green-700 to-green-800', fg: 'text-white' },
  gold: { gradient: 'from-yellow-300 to-amber-400', fg: 'text-amber-950' },
  purple: { gradient: 'from-purple-600 to-purple-800', fg: 'text-white' },
} as const;

export const ModernProgressTowers: React.FC<ModernProgressTowersProps> = ({
  userId,
  userType = 'premium',
  currentWordsRead = 0,
  currentPagesRead = 0,
  vocabularyLearned = 0,
  timeSpent = 0,
  className,
  onProgressUpdate
}) => {
  const { t } = useTranslation();
  const { isMobile, isTablet } = useIsMobile();
  // Phones and tablets: the story fills the width, so a floating rail covers words and
  // buttons. There the rail sits in the page, under the story, and can cover nothing.
  const isDocked = isMobile || isTablet;
  const [isExpanded, setIsExpanded] = useState(false);
  const [activeAchievement, setActiveAchievement] = useState<any>(null);
  const [previousValues, setPreviousValues] = useState<Record<string, number>>({});
  const [animatingTowers, setAnimatingTowers] = useState<Record<string, boolean>>({});
  const [celebrationMode, setCelebrationMode] = useState(false);
  const [sparkleMode, setSparkleMode] = useState(false);
  const [shakeMode, setShakeMode] = useState(false);
  const [recentAchievements, setRecentAchievements] = useState<any[]>(() => {
    try {
      const stored = sessionStorage.getItem('recentAchievements');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [enabled, setEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem('progressTowersEnabled') !== '0'; } catch { return true; }
  });
  
  const autoCollapseRef = useRef<NodeJS.Timeout>();

  // Load and clear achievements from sessionStorage on mount/unmount
  useEffect(() => {
    DebugLogger.log('ui', 'ProgressTowers component mounted', { achievementsCount: recentAchievements.length });
    
    // Clear achievements when gamification stats are reset
    const handleStatsReset = () => {
      DebugLogger.log('ui', 'Stats reset detected, clearing achievements');
      setRecentAchievements([]);
      try {
        sessionStorage.removeItem('recentAchievements');
      } catch (error) {
        DebugLogger.warn('ui', 'Failed to clear recent achievements', error);
      }
    };
    
    window.addEventListener('gamificationStatsReset', handleStatsReset);
    
    return () => {
      DebugLogger.log('ui', 'ProgressTowers component unmounting');
      window.removeEventListener('gamificationStatsReset', handleStatsReset);
    };
  }, []);

  // Sync visibility with global toggle events
  useEffect(() => {
    const handler = (e: any) => {
      const next = !!(e as CustomEvent).detail;
      setEnabled(next);
      try { DebugLogger.log('ui', 'ProgressTowers enabled status', { enabled: next }); } catch {}
    };
    window.addEventListener('progressTowersToggle', handler as EventListener);
    return () => window.removeEventListener('progressTowersToggle', handler as EventListener);
  }, []);

  const { 
    userStats, 
    updateActivity,
    newAchievements,
    hasNewAchievements,
    getNextAchievement,
    clearNewAchievements
  } = useGamification({
    userId,
    userType,
    enablePersistence: userType === 'premium'
  });

  // Define tower configurations
  const towers: TowerData[] = [
    {
      key: 'words',
      icon: BookOpen,
      label: t('progress.words', 'Words Read'),
      color: 'blue',
      getValue: (stats, current) => stats.totalWordsRead + current.words,
      getMaxValue: (isPremium) => isPremium ? 2000 : 500
    },
    {
      key: 'pages',
      icon: FileText,
      label: t('progress.pages', 'Pages Read'),
      color: 'green',
      getValue: (stats, current) => Math.floor((stats.totalWordsRead + current.words) / 200) + current.pages,
      getMaxValue: (isPremium) => isPremium ? 500 : 100
    },
    {
      key: 'vocabulary',
      icon: Lightbulb,
      label: t('progress.vocabulary', 'Vocabulary'),
      color: 'gold',
      getValue: (stats, current) => current.vocabulary || stats.vocabularyWordsLearned,
      getMaxValue: (isPremium) => isPremium ? 1000 : 200
    },
    {
      key: 'time',
      icon: Clock,
      label: t('progress.time', 'Minutes'),
      color: 'purple',
      getValue: (stats, current) => {
        const totalTime = (stats.totalTimeSpent || 0) + (current.time || 0);
        return Math.floor(totalTime / 60000);
      },
      getMaxValue: (isPremium) => isPremium ? 120 : 30
    }
  ];

  const currentValues = {
    words: currentWordsRead,
    pages: currentPagesRead,
    vocabulary: vocabularyLearned,
    time: timeSpent
  };

  // Handle progress changes and animations
  useEffect(() => {
    const newValues: Record<string, number> = {};
    const newAnimations: Record<string, boolean> = {};
    let hasChanges = false;

    towers.forEach(tower => {
      const currentValue = tower.getValue(userStats, currentValues);
      const previousValue = previousValues[tower.key] || 0;
      
      newValues[tower.key] = currentValue;
      
      if (currentValue > previousValue && previousValue > 0) {
        newAnimations[tower.key] = true;
        hasChanges = true;
        
        // Trigger progress update callback
        onProgressUpdate?.(tower.key, currentValue);
        
        // Check for significant progress (story completion)
        if (tower.key === 'words' && currentValue - previousValue >= 100) {
          setCelebrationMode(true);
          setTimeout(() => setCelebrationMode(false), 3000);
        }
      }
    });

    if (hasChanges) {
      setPreviousValues(newValues);
      setAnimatingTowers(newAnimations);
      
      // Trigger sparkle effects instead of expanding
      setSparkleMode(true);
      setTimeout(() => {
        setSparkleMode(false);
      }, 3000);
      
      // Clear animations after delay
      setTimeout(() => {
        setAnimatingTowers({});
      }, 2000);
    } else if (Object.keys(previousValues).length === 0) {
      // Initialize previous values
      setPreviousValues(newValues);
    }
  }, [userStats, currentWordsRead, currentPagesRead, vocabularyLearned, timeSpent]);

  // Handle new achievements - trigger sparkle and shake for ALL achievements
  useEffect(() => {
    if (hasNewAchievements) {
      const achievement = getNextAchievement();
      if (achievement) {
        DebugLogger.log('ui', 'New achievement received', achievement);
        
        // Add to recent achievements for display in progress towers
        const updatedAchievements = [achievement, ...recentAchievements.slice(0, 4)]; // Keep only 5 most recent
        setRecentAchievements(updatedAchievements);
        
        // Persist to sessionStorage
        try {
          sessionStorage.setItem('recentAchievements', JSON.stringify(updatedAchievements));
          DebugLogger.log('ui', 'Persisted achievements to sessionStorage', { count: updatedAchievements.length });
        } catch (error) {
          DebugLogger.warn('ui', 'Failed to persist recent achievements', error);
        }
        
        // Trigger visual effects for all achievements
        setSparkleMode(true);
        setShakeMode(true);
        
        // Only show full popup for epic/legendary achievements
        if (achievement.rarity === 'epic' || achievement.rarity === 'legendary') {
          setActiveAchievement(achievement);
        }
        
        // Clear visual effects after duration
        setTimeout(() => {
          setSparkleMode(false);
          setShakeMode(false);
        }, 2000);
      }
    }
  }, [hasNewAchievements, getNextAchievement, recentAchievements]);

  const scheduleAutoCollapse = () => {
    if (autoCollapseRef.current) {
      clearTimeout(autoCollapseRef.current);
    }
    
    autoCollapseRef.current = setTimeout(() => {
      setIsExpanded(false);
    }, 12000); // Increased from 8s to 12s for better UX
  };

  const handleToggle = () => {
    const newExpanded = !isExpanded;
    setIsExpanded(newExpanded);
    try { DebugLogger.log('ui', 'ProgressTowers toggle', { isExpanded: newExpanded }); } catch {}
    if (newExpanded) {
      scheduleAutoCollapse();
    }
  };

  const handleMouseEnter = () => {
    // Only clear auto-collapse timer, no other interactions
    if (autoCollapseRef.current) {
      clearTimeout(autoCollapseRef.current);
    }
  };

  const handleMouseLeave = () => {
    // Only restart auto-collapse if expanded
    if (isExpanded) {
      scheduleAutoCollapse();
    }
  };

  // Dismiss only when expanded
  const handleDismiss = () => {
    try { localStorage.setItem('progressTowersEnabled', '0'); } catch {}
    setEnabled(false);
    try { DebugLogger.log('ui', 'ProgressTowers dismissed'); } catch {}
    window.dispatchEvent(new CustomEvent('progressTowersToggle', { detail: false }));
  };

  return (
    <>
      <div
        data-testid="reading-tools-rail"
        className={cn(
          "fixed right-4 transform z-40",
          isExpanded ? "top-1/2 -translate-y-1/2" : "top-[60%] -translate-y-1/2",
          !isExpanded && isTablet && "top-[64%] -translate-y-1/2",
          !isExpanded && isMobile && "top-[68%] -translate-y-1/2",
          "transition-all duration-500 ease-out",
          className,
          // Last, so it beats the floating classes above and the caller's "fixed". z-0 keeps it
          // under the bottom dock; the margins reuse the page's dock padding and clear the dock.
          isDocked && "relative z-0 top-auto right-auto translate-y-0 ml-auto mr-2 w-fit max-w-[calc(100%-1rem)]",
          isDocked && "-mt-[calc(env(safe-area-inset-bottom)+80px)] md:-mt-6 mb-[calc(env(safe-area-inset-bottom)+88px)]"
        )}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {/* Main container */}
        {!enabled && (
          <div className={cn("relative", isDocked && "h-12 w-12")}>
            <MobileOptimizedButton
              variant="ghost"
              size="icon"
              onClick={() => {
                try { localStorage.setItem('progressTowersEnabled', '1'); } catch {}
                setEnabled(true);
                try { DebugLogger.log('ui', 'ProgressTowers re-enabled via trophy'); } catch {}
                window.dispatchEvent(new CustomEvent('progressTowersToggle', { detail: true }));
              }}
              className={cn(
                "absolute flex items-center justify-center",
                "w-12 h-12 rounded-full backdrop-blur-sm border transition-all duration-300",
                "bg-gradient-to-br from-primary/20 to-primary/30 border-primary/30",
                "hover:from-primary/30 hover:to-primary/40 hover:border-primary/40",
                "shadow-lg hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-primary/50",
                "group relative overflow-hidden",
                "bottom-4 left-1/2 -translate-x-1/2",
                isMobile && "w-9 h-9",
                isDocked && "bottom-0 left-0 translate-x-0 bg-none bg-white",
                sparkleMode && "animate-pulse shadow-primary/20",
                shakeMode && "animate-achievement-shake",
                celebrationMode && "ring-2 ring-primary/30 shadow-xl shadow-primary/10"
              )}
              aria-label={uiText("Show progress towers")}
              longPressDuration={500}
            >
              <Trophy className="w-5 h-5 text-primary group-hover:text-primary/80" />
            </MobileOptimizedButton>
            
            {/* Sparkle effect around dismissed trophy */}
            {sparkleMode && (
              <div className="absolute inset-0 pointer-events-none">
                {[...Array(6)].map((_, i) => (
                  <div
                    key={`trophy-sparkle-${i}`}
                    className="absolute animate-pulse"
                    style={{
                      left: `${-20 + (i * 20)}%`,
                      top: `${-10 + (i * 15)}%`,
                      animationDelay: `${i * 200}ms`,
                      animationDuration: '1.5s'
                    }}
                  >
                    <Sparkles className="w-3 h-3 text-amber-400" />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className={cn(
          "relative overflow-hidden rounded-2xl backdrop-blur-lg",
          "bg-gradient-to-br from-white/90 via-white/80 to-white/70",
          "border border-white/20 shadow-2xl",
          "transition-all duration-500 ease-out",
          isExpanded ? "w-80 p-6" : "w-20 pt-8 pb-4 px-4",
          isMobile && !isExpanded && "w-14 pt-7 pb-2 px-2",
          isTablet && !isExpanded && "w-16 pt-7 pb-3 px-3",
          isDocked && !isExpanded && "flex w-auto items-center gap-3 p-2",
          isDocked && isExpanded && "max-w-full",
          celebrationMode && "animate-pulse ring-4 ring-amber-400/50",
          sparkleMode && "relative overflow-visible",
          !enabled && "hidden"
        )}>
          
          {/* Background effects */}
          <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-accent/5" />
          
          {/* Sparkle effects when progress is made */}
          {sparkleMode && (
            <div className="absolute inset-0 pointer-events-none overflow-visible">
              {[...Array(8)].map((_, i) => (
                <div
                  key={`sparkle-${i}`}
                  className={cn(
                    "absolute w-2 h-2 text-amber-400",
                    i % 2 === 0 ? "animate-sparkleTrail1" : "animate-sparkleTrail2"
                  )}
                  style={{
                    left: `${20 + (i * 10)}%`,
                    top: `${10 + (i * 8)}%`,
                    animationDelay: `${i * 200}ms`,
                    animationDuration: '2s'
                  }}
                >
                  ✨
                </div>
              ))}
              {/* Additional floating sparkles around the container */}
              {[...Array(6)].map((_, i) => (
                <div
                  key={`float-sparkle-${i}`}
                  className="absolute animate-float-gentle"
                  style={{
                    left: `${-20 + (i * 25)}%`,
                    top: `${-10 + (i * 15)}%`,
                    animationDelay: `${i * 300}ms`,
                    animationDuration: '3s'
                  }}
                >
                  <Sparkles className="w-3 h-3 text-purple-400 opacity-80" />
                </div>
              ))}
            </div>
          )}
          
          {/* Celebration particles */}
          {celebrationMode && (
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
              {[...Array(15)].map((_, i) => (
                <div
                  key={i}
                  className="absolute animate-confetti"
                  style={{
                    left: `${Math.random() * 100}%`,
                    animationDelay: `${i * 100}ms`,
                    animationDuration: '3s'
                  }}
                >
                  {['🎉', '✨', '🌟', '🎊'][i % 4]}
                </div>
              ))}
            </div>
          )}

          {/* Toggle button - Aligned with colored icons */}
          <button
            onClick={handleToggle}
            className={cn(
              "absolute flex items-center justify-center",
              "w-12 h-12 rounded-full backdrop-blur-sm border transition-all duration-300",
              "bg-gradient-to-br from-primary/20 to-primary/30 border-primary/30",
              "hover:from-primary/30 hover:to-primary/40 hover:border-primary/40",
              "shadow-lg hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-primary/50",
              "group relative overflow-hidden touch-manipulation",
              isExpanded ? "top-4 right-4" : "top-5 left-1/2 -translate-x-1/2",
              isMobile && !isExpanded && "w-9 h-9",
              isDocked && !isExpanded && "shrink-0 top-0 left-0 translate-x-0",
              // Remove auto-animations, only celebration mode spins
              celebrationMode && "animate-spin [animation-duration:1s] [animation-iteration-count:1]",
              sparkleMode && "ring-2 ring-amber-400/50"
            )}
          >
            {/* Animated background ripple effect - no pulsing */}
            <div className={cn(
              "absolute inset-0 rounded-full opacity-0 group-hover:opacity-100",
              "bg-gradient-to-br from-primary/40 to-accent/40 transition-opacity duration-500"
            )} />
            
            {/* Icon with smooth transitions */}
            <div className={cn(
              "relative z-10 transition-transform duration-300",
              isExpanded && "rotate-180"
            )}>
              {isExpanded ? (
                <ChevronRight className="w-5 h-5 text-primary group-hover:text-primary/80" />
              ) : (
                <ChevronLeft className="w-5 h-5 text-primary group-hover:text-primary/80" />
              )}
            </div>
            
            {/* Progress indicator dots - sparkle instead of pulsing */}
            {!isExpanded && sparkleMode && (
              <div className="absolute -top-1 -right-1">
                <div className="w-3 h-3 bg-gradient-to-br from-amber-400 to-orange-500 rounded-full shadow-lg animate-pulse">
                  <div className="absolute inset-0 animate-ping rounded-full bg-amber-400/50" />
                </div>
              </div>
            )}
            
            {/* Achievement indicator */}
            {!isExpanded && (hasNewAchievements || recentAchievements.length > 0) && (
              <div className="absolute -top-2 -right-2">
                <div className="w-4 h-4 bg-gradient-to-br from-yellow-400 to-amber-500 rounded-full shadow-lg animate-bounce [animation-duration:1s] [animation-iteration-count:2]">
                  <div className="w-full h-full flex items-center justify-center text-xs">🏆</div>
                </div>
              </div>
            )}
          </button>

          {/* Dismiss button (expanded only, pinned to container top-right) */}
          {isExpanded && (
            <div className="absolute top-4 right-16 z-20">
              <MobileOptimizedButton 
                variant="ghost" 
                size="sm" 
                onClick={handleDismiss} 
                aria-label={uiText("Dismiss progress towers")}
                className="h-8"
                longPressDuration={500}
              >
                <X className="w-4 h-4 mr-1" />
                 {uiText("Dismiss")} </MobileOptimizedButton>
            </div>
          )}

          {/* Content */}
          <div className={cn(
            "transition-all duration-500",
            isExpanded ? "opacity-100 translate-x-0 mt-4" : "opacity-0 translate-x-8 pointer-events-none"
          )}>
            {isExpanded && (
              <>
                {/* Header with Achievement Counter */}
                <div className="text-center mb-6">
                  <div className="flex items-center justify-center gap-2 mb-2">
                    <Trophy className="w-5 h-5 text-primary" />
                    <h3 className="text-lg font-bold text-foreground">
                      {t('progress.title', 'Reading Progress')}
                    </h3>
                    {userType === 'premium' && (
                      <Sparkles className="w-4 h-4 text-amber-500" />
                    )}
                    {/* Achievement Counter Badge */}
                    {(userStats.achievements.length > 0 || recentAchievements.length > 0) && (
                      <div className="ml-2 bg-gradient-to-r from-amber-300 to-amber-400 text-amber-950 text-xs px-2 py-1 rounded-full font-bold shadow-md">
                        🏆 {userStats.achievements.length}
                      </div>
                    )}
                 </div>

                 {/* Recent Achievements Display */}
                 {recentAchievements.length > 0 && (
                   <div className="mt-3 p-3 bg-gradient-to-r from-amber-50 to-yellow-50 rounded-lg border border-amber-200">
                     <div className="text-sm font-medium text-amber-800 mb-2 flex items-center gap-1">
                       <Star className="w-4 h-4" />
                        {uiText("Recent Achievements")} </div>
                     <div className="space-y-1">
                       {recentAchievements.slice(0, 3).map((achievement, index) => (
                         <div 
                           key={index}
                           className="text-xs bg-white/80 px-2 py-1 rounded flex items-center gap-2 animate-fade-in"
                           style={{ animationDelay: `${index * 100}ms` }}
                         >
                           <span className="text-amber-600">{achievement.icon}</span>
                           <span className="font-medium text-amber-800">{achievement.title}</span>
                           <span className="text-amber-600 ml-auto">+{achievement.points} {uiText("pts")} </span>
                         </div>
                       ))}
                     </div>
                   </div>
                 )}

                 <p className="text-sm text-muted-foreground">
                   {celebrationMode 
                     ? t('progress.celebration', 'Amazing progress!')
                     : t('progress.subtitle', 'Keep climbing higher!')
                   }
                 </p>
               </div>

                {/* Progress towers grid */}
                <div className={cn(
                  "grid gap-4",
                  isMobile ? "grid-cols-2" : "grid-cols-2 lg:grid-cols-4"
                )}>
                  {towers.map((tower) => {
                    const currentValue = tower.getValue(userStats, currentValues);
                    const maxValue = tower.getMaxValue(userType === 'premium');
                    const previousValue = previousValues[tower.key] || 0;
                    const isActive = animatingTowers[tower.key] || false;

                    return (
                      <ProgressTower
                        key={tower.key}
                        value={currentValue}
                        maxValue={maxValue}
                        label={tower.label}
                        icon={<tower.icon className="w-full h-full" />}
                        color={tower.color}
                        isPremium={userType === 'premium'}
                        isActive={isActive}
                        previousValue={previousValue}
                        showMilestones={true}
                      />
                    );
                  })}
                </div>

                {/* Stats summary */}
                <div className="mt-6 p-4 rounded-lg bg-gradient-to-r from-primary/5 to-accent/5 border border-primary/10">
                  <div className="grid grid-cols-2 gap-4 text-center">
                    <div>
                      <p className="text-xs text-muted-foreground"> {uiText("Current Level")} </p>
                      <p className="text-lg font-bold text-primary">{userStats.currentLevel || 1}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground"> {uiText("Total Points")} </p>
                      <p className="text-lg font-bold text-accent">{userStats.totalPoints || 0}</p>
                    </div>
                  </div>
                </div>
                
                {/* Recent Achievements */}
                {recentAchievements.length > 0 && (
                  <div className="mt-4 p-4 rounded-lg bg-gradient-to-r from-yellow-50 to-amber-50 border border-yellow-200/50">
                    <div className="flex items-center gap-2 mb-3">
                      <Trophy className="w-4 h-4 text-yellow-600" />
                      <h4 className="text-sm font-semibold text-yellow-700">
                        {t('progress.recentAchievements', 'Recent Achievements')}
                      </h4>
                    </div>
                    <div className="space-y-2">
                      {recentAchievements.slice(0, 3).map((achievement, index) => (
                        <div 
                          key={`${achievement.id}-${index}`}
                          className="flex items-center gap-3 p-2 bg-white/80 rounded-lg border border-yellow-200/30"
                        >
                          <div className="text-lg">{achievement.icon}</div>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium text-yellow-800 truncate">
                              {achievement.title}
                            </div>
                            <div className="text-xs text-yellow-600 truncate">
                              {achievement.description}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-xs font-bold text-yellow-700">+{achievement.points}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                    {recentAchievements.length > 3 && (
                      <div className="text-xs text-yellow-600 mt-2 text-center">
                        +{recentAchievements.length - 3}  {uiText("more achievements unlocked!")} </div>
                    )}
                  </div>
                )}

                {/* Badge Collection Display */}
                {userStats.badges && userStats.badges.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="text-sm font-semibold text-foreground flex items-center gap-1">
                      <Trophy className="w-4 h-4 text-amber-500" />
                      {t('progress.badges', 'Badge Collection')} ({userStats.badges.length})
                    </h4>
                    <div className="grid grid-cols-3 gap-2">
                      {userStats.badges.slice(-6).map((badge: any, index: number) => (
                        <div
                          key={badge.id}
                          className="bg-white/80 rounded-lg p-2 text-center shadow-sm border border-gray-200/50 hover:shadow-md transition-shadow duration-200"
                          title={`${badge.name}: ${badge.description}`}
                        >
                          <div className="text-sm mb-1">{badge.icon}</div>
                          <div className="text-xs font-medium text-gray-700 truncate">
                            {badge.name.split(' ')[0]}
                          </div>
                          <div 
                            className="w-2 h-2 rounded-full mx-auto mt-1" 
                            style={{ backgroundColor: badge.color }}
                          />
                        </div>
                      ))}
                    </div>
                    {userStats.badges.length > 6 && (
                      <div className="text-center text-xs text-muted-foreground">
                        +{userStats.badges.length - 6}  {uiText("more badges")} </div>
                    )}
                  </div>
                )}

                {/* Premium indicator */}
                {userType === 'premium' ? (
                  <div className="mt-4 text-center">
                    <p className="text-xs text-amber-600 font-medium">
                       {uiText("Progress saved permanently")} </p>
                  </div>
                ) : (
                  <div className="mt-4 text-center">
                    <p className="text-xs text-muted-foreground">
                       {uiText("Session progress • Upgrade to save forever")} </p>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Collapsed state indicators - Adjusted spacing for new toggle position */}
          {!isExpanded && (
            <div className={cn("flex flex-col items-center gap-4 mt-12", isDocked && "flex-row items-start gap-3 mt-0")}>
              {towers.slice(0, 3).map((tower, index) => {
                const isActive = animatingTowers[tower.key] || false;
                const currentValue = tower.getValue(userStats, currentValues);
                
                return (
                  <div key={tower.key} className="relative flex flex-col items-center">
                    <div
                      className={cn(
                        "w-10 h-10 rounded-full flex items-center justify-center",
                        "transition-all duration-300 shadow-lg border-2 border-white/50",
                        `bg-gradient-to-br ${towerMarker[tower.color].gradient} ${towerMarker[tower.color].fg}`,
                        isMobile && "w-8 h-8",
                        isTablet && "w-9 h-9",
                        isActive && "ring-2 ring-primary/50 scale-110",
                        sparkleMode && "animate-pulse"
                      )}
                    >
                      <tower.icon className={cn(isMobile ? "w-4 h-4" : isTablet ? "w-4 h-4" : "w-5 h-5")} />
                    </div>
                    
                    {/* Value display below icon - no overlap */}
                    <div className="mt-2 text-center">
                      <div className={cn(
                        "text-xs font-bold px-2 py-1 rounded-full bg-white/90 shadow-sm border",
                        tower.color === 'blue' ? 'text-blue-600 border-blue-200' :
                        tower.color === 'green' ? 'text-green-600 border-green-200' :
                        tower.color === 'gold' ? 'text-amber-600 border-amber-200' :
                        'text-purple-600 border-purple-200',
                        isActive && "animate-pulse"
                      )}>
                        {currentValue}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Achievement popup */}
      {activeAchievement && (
        <AchievementPopup
          achievement={activeAchievement}
          isVisible={!!activeAchievement}
          onClose={() => setActiveAchievement(null)}
        />
      )}
    </>
  );
};