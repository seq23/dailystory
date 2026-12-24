import React, { useState, useEffect } from 'react';
import { DebugLogger } from '@/services/DebugLogger';
import { globalResizeService } from '@/services/GlobalResizeService';
import { performanceManager } from '@/services/PerformanceManager';
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { MobileOptimizedButton } from "@/components/MobileOptimizedButton";
import { Badge } from "@/components/ui/badge";
import { StorySessionBreadcrumb } from "@/components/StorySessionBreadcrumb";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Home, TrendingUp, TrendingDown, Loader2, Wand, LogOut } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import type { DifficultyLevel, UserInfo } from '@/types';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import NewStoryCTA from "@/components/NewStoryCTA";
import { DifficultyLevelMapper } from "@/services/DifficultyLevelMapper";
import { readsAtLabel } from "@/lib/readingLevelMap";
import { AvatarUtils } from "@/utils/avatarUtils";
import { uiText } from '@/i18n/uiText';
interface ResponsiveStoryHeaderProps {
  storyTitle?: string;
  currentDifficulty?: string; // Frontend difficulty format ("beginner", "developing", etc.)
  userInfo?: UserInfo;
  onHome?: () => void;
  onNewStory?: () => void;
  onUpgrade?: () => void;
  onIncreaseDifficulty?: () => void;
  onDecreaseDifficulty?: () => void;
  showLevelControls?: boolean;
  isChangingDifficulty?: boolean;
  changeDirection?: 'increase' | 'decrease' | 'badge';
  canIncrease?: boolean;
  canDecrease?: boolean;
  /** Badge text from the reading ladder, e.g. "2nd grade" (src/lib/readingLadder.ts). */
  levelLabel?: string;
  /** Button text: the level a tap goes to, or "Already at the hardest level". */
  increaseHint?: string;
  decreaseHint?: string;
  onEndSession?: () => void;
  onSaveStory?: () => void;
  isSaving?: boolean;
  highlightSave?: boolean;
  isPremium?: boolean;
  wandPulse?: boolean;
  isGeneratingRewrite?: boolean;
}

export const ResponsiveStoryHeader = ({
  storyTitle,
  currentDifficulty = 'beginner', // Frontend difficulty default
  userInfo,
  onHome,
  onNewStory,
  onUpgrade,
  onIncreaseDifficulty,
  onDecreaseDifficulty,
  showLevelControls = true,
  isChangingDifficulty = false,
  changeDirection,
  canIncrease = true,
  canDecrease = true,
  levelLabel,
  increaseHint,
  decreaseHint,
  onEndSession,
  onSaveStory,
  isSaving = false,
  highlightSave = false,
  isPremium,
  wandPulse = false,
  isGeneratingRewrite = false,
}: ResponsiveStoryHeaderProps) => {
  const { t } = useTranslation();
  const { isMobile, isTablet, isMobileOrTablet } = useIsMobile();
  
  // Animation states for buttons
  const [buttonAnimations, setButtonAnimations] = useState({
    increase: false,
    decrease: false,
    badge: false
  });

  // Handle animation effects
  useEffect(() => {
    if (isChangingDifficulty && changeDirection) {
      setButtonAnimations(prev => ({ ...prev, [changeDirection]: true }));
      
      // Reset animation after completion
      const timer = setTimeout(() => {
        setButtonAnimations(prev => ({ ...prev, [changeDirection]: false }));
      }, 600);
      
      return () => clearTimeout(timer);
    }
  }, [isChangingDifficulty, changeDirection]);

  // Auto-compact actions on tablet when space is constrained
  const headerRowRef = React.useRef<HTMLDivElement>(null);
  const actionsRef = React.useRef<HTMLDivElement>(null);
  const [forceIconOnly, setForceIconOnly] = useState(false);
  
  useEffect(() => {
    if (!isTablet) { 
      setForceIconOnly(false); 
      return; 
    }
    
    const els = [headerRowRef.current, actionsRef.current].filter(Boolean) as HTMLElement[];
    if (els.length === 0) return;

    // Detect sidebar state (expanded/collapsed) without requiring context
    const sidebarEl = document.querySelector('div.peer[data-state]') as HTMLElement | null;
    
    // Debounce overflow checks to prevent forced reflows
    let checkTimeout: NodeJS.Timeout;
    let isChecking = false;
    
    const debouncedCheck = () => {
      if (isChecking) return;
      
      clearTimeout(checkTimeout);
      checkTimeout = setTimeout(() => {
        requestAnimationFrame(() => {
          try {
            isChecking = true;
            
            // Batch DOM reads to minimize reflows
            const measurements = els.map(el => ({
              scrollWidth: el.scrollWidth,
              clientWidth: el.clientWidth
            }));
            
            const constrained = measurements.some(m => m.scrollWidth > m.clientWidth + 2);
            const isSidebarExpanded = !!(sidebarEl && sidebarEl.getAttribute('data-state') === 'expanded');
            const active = constrained || (isTablet && isSidebarExpanded);
            
            setForceIconOnly(active);
            DebugLogger.log('ui', 'Header compact mode', { constrained, isSidebarExpanded, active });
            
            isChecking = false;
          } catch {
            isChecking = false;
          }
        });
      }, 16); // One frame delay
    };

    debouncedCheck();

    // Use ResizeObserver for efficient resize detection
    const unsubscribers = els.map(el => {
      return globalResizeService.observe(el, () => debouncedCheck());
    });

    // Observe sidebar attribute changes (expanded/collapsed)
    let mo: MutationObserver | null = null;
    if (sidebarEl) {
      mo = new MutationObserver(() => debouncedCheck());
      try { 
        mo.observe(sidebarEl, { 
          attributes: true, 
          attributeFilter: ['data-state', 'style'] 
        }); 
      } catch {}
    }

    return () => {
      clearTimeout(checkTimeout);
      unsubscribers.forEach(unsubscribe => { 
        try { unsubscribe(); } catch {} 
      });
      if (mo) { 
        try { mo.disconnect(); } catch {} 
      }
    };
  }, [isTablet]);

  // Measure overlay height on mobile/tablet when overlaying PremiumHeader
  const overlayRef = React.useRef<HTMLDivElement | null>(null);
  const [overlayHeight, setOverlayHeight] = useState(0);

  useEffect(() => {
    if (!isMobileOrTablet || !isPremium) return;
    const el = overlayRef.current;
    if (!el) return;
    
    // Use single measurement function with throttling to prevent performance issues
    let timeout: NodeJS.Timeout;
    const measure = () => {
      clearTimeout(timeout);
      timeout = performanceManager.setTimeout(() => {
        requestAnimationFrame(() => {
          const h = el.getBoundingClientRect().height;
          setOverlayHeight(prev => (Math.abs(prev - h) > 1 ? h : prev));
        });
      }, 16, 'overlay height measure'); // Throttle to ~60fps
    };
    
    measure();
    const unsubscribe = globalResizeService.observe(el, measure);
    
    window.addEventListener('resize', measure);
    return () => {
      clearTimeout(timeout);
      try { unsubscribe(); } catch {}
      window.removeEventListener('resize', measure);
    };
  }, [isMobileOrTablet, isPremium]);

  const getDifficultyColor = (difficulty: string) => {
    // Normalize to backend format for consistent mapping
    const backendLevel = DifficultyLevelMapper.normalizeLevel(difficulty);
    
    const colors = {
      beginner: "bg-blue-100 text-blue-800 border-blue-200",
      easy: "bg-green-100 text-green-800 border-green-200",
      medium: "bg-yellow-100 text-yellow-800 border-yellow-200",
      hard: "bg-orange-100 text-orange-800 border-orange-200",
      expert: "bg-red-100 text-red-800 border-red-200"
    };
    return colors[backendLevel as keyof typeof colors] || colors.easy;
  };

  // Truncate title for mobile
  const truncateTitle = (title: string, maxLength: number) => {
    if (title.length <= maxLength) return title;
    return title.substring(0, maxLength - 3) + '...';
  };

  const maxTitleLength = !!isPremium
    ? (isMobile ? 32 : isTablet ? 64 : 80)
    : (isMobile ? 20 : isTablet ? 40 : 60);
  const displayTitle = storyTitle ? truncateTitle(storyTitle, maxTitleLength) : '';

  // Avatar helper functions
  const getAvatarUrl = () => {
    return AvatarUtils.getAvatarUrl(userInfo?.avatar);
  };

  const hasSelectedAvatar = AvatarUtils.hasValidAvatarData(userInfo?.avatar);

  if (!isPremium && isMobile) {
    return (
      <header className={cn(
        "w-full bg-white/95 backdrop-blur-sm border-b border-gray-200 z-30",
        "sticky top-0"
      )}>
        <div className="safe-area-padding">
          <div className="relative px-2 py-1">
            {/* Avatar + Free Trial badge pinned top-right (first row) */}
            <div className="absolute right-2 top-1 flex items-center gap-2">
              <Badge variant="guest">{t("welcomeHero.freeTrial", "Free Trial")}</Badge>
              <Avatar className="h-8 w-8">
                {hasSelectedAvatar && (
                  <AvatarImage src={getAvatarUrl()} alt={userInfo?.name || uiText('Guest')} />
                )}
                <AvatarFallback>{userInfo?.name?.charAt(0)?.toUpperCase() || "G"}</AvatarFallback>
              </Avatar>
            </div>

            {/* Icons row (row 2): single line in this order: Home → New Story → difficulty down → level badge → difficulty up */}
            <div className="mt-8 w-full flex flex-nowrap items-center justify-center gap-1">
              {onHome && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <MobileOptimizedButton
                        variant="ghost"
                        size="sm"
                        onClick={onHome}
                        className="min-h-[36px] min-w-[36px] rounded-full p-1"
                        aria-label={t("common.home", "Home")}
                      >
                        <Home className="w-4 h-4" />
                      </MobileOptimizedButton>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">{t("tooltips.home", "Home")}</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}

              {onNewStory && (
                <NewStoryCTA
                  isPremium={false}
                  iconOnly
                  onNewStory={onNewStory}
                  onUpgrade={onUpgrade || (() => {})}
                  size="sm"
                  wandPulse={wandPulse}
                />
              )}
              {showLevelControls && (
                <>
                  {onDecreaseDifficulty && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <MobileOptimizedButton
                            variant="outline"
                            size="sm"
                            onClick={onDecreaseDifficulty}
                            disabled={!canDecrease || isChangingDifficulty}
                            className={cn(
                              "min-h-[36px] min-w-[36px] rounded-full p-1",
                              "transition-all duration-300",
                              buttonAnimations.decrease ? "animate-scale-in bg-secondary/20 border-secondary" : ""
                            )}
                            aria-label={(decreaseHint ?? t("storyDisplay.decreaseDifficulty", "Make easier"))}
                          >
                            {isChangingDifficulty && changeDirection === 'decrease' ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <TrendingDown className="w-4 h-4" />
                            )}
                          </MobileOptimizedButton>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          {(decreaseHint ?? t("storyDisplay.decreaseDifficulty", "Make easier"))}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}

                  <Badge
                    variant="outline"
                    className={cn(
                      "border px-2 py-1 transition-all duration-300 text-xs",
                      getDifficultyColor(currentDifficulty),
                      buttonAnimations.badge ? 'animate-[wiggle_0.5s_ease-in-out] scale-110' : ''
                    )}
                  >
                    {levelLabel ?? readsAtLabel(null, currentDifficulty)}
                  </Badge>

                  {onIncreaseDifficulty && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <MobileOptimizedButton
                            variant="outline"
                            size="sm"
                            onClick={onIncreaseDifficulty}
                            disabled={!canIncrease || isChangingDifficulty}
                            className={cn(
                              "min-h-[36px] min-w-[36px] rounded-full p-1",
                              "transition-all duration-300",
                              buttonAnimations.increase ? 'animate-[glow-pulse_0.6s_ease-in-out,_edgeBounce_0.4s_ease-out] border-primary/50 shadow-lg shadow-primary/25' : ''
                            )}
                            aria-label={(increaseHint ?? t("storyDisplay.increaseDifficulty", "Make harder"))}
                          >
                            {isChangingDifficulty && changeDirection === 'increase' ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <TrendingUp className="w-4 h-4" />
                            )}
                          </MobileOptimizedButton>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          {(increaseHint ?? t("storyDisplay.increaseDifficulty", "Make harder"))}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </header>
    );
  }
  // For premium users, only render story-specific controls as an overlay
  // PremiumHeader already handles navigation, so avoid duplicate headers
  if (isPremium) {
    return (
      <div className={cn(
        "relative bg-white/90 backdrop-blur-sm border-b border-gray-200/50 z-40",
        isMobileOrTablet && (
          isTablet 
            ? "sticky top-[-36px]"  // tablet: moved up to sit under premium header
            : "sticky top-[calc(var(--app-header-height,56px)-72px)]"   // mobile: -16px (unchanged)
        )
      )}>
        {/* Breadcrumb Navigation - Desktop/Tablet Premium Only */}
        {storyTitle && !isMobile && (
          <div className="border-b border-border/40 bg-background/50">
            <div className={cn(
            isMobileOrTablet ? (isTablet ? "safe-area-padding px-4 pt-0 pb-8" : "safe-area-padding px-4 py-2") : "max-w-7xl mx-auto px-6 py-2"
            )}>
              <StorySessionBreadcrumb
                storyTitle={storyTitle}
                onNavigateHome={onHome}
                variant={isTablet ? "minimal" : "default"}
              />
            </div>
          </div>
        )}
        
        {/* Story Controls Only - No duplicate navigation */}
        <div className={cn(
          isMobileOrTablet ? (isTablet ? "safe-area-padding px-4 pt-0 pb-8" : "safe-area-padding px-4 py-2") : "max-w-7xl mx-auto px-6 py-2"
        )}>
          <div className={cn("flex items-center justify-between", isMobile && "flex-wrap gap-y-1")}>
            {/* Story Title: on a phone it gets its own line (up to two) above the controls,
                which left it a few letters and an ellipsis at 320-390 px. */}
            {displayTitle && (
              <h1 data-testid="story-title" className={cn(
                "font-semibold",
                isMobile ? "text-sm basis-full line-clamp-2" : isTablet ? "text-base truncate" : "text-xl truncate"
              )}>
                <bdi lang="en">{displayTitle}</bdi>
              </h1>
            )}
            
            {/* Story Controls: kept at the row's end on a phone too (where they sat beside the
                title before), so the "Start here!" chip under them stays on screen. */}
            {showLevelControls && (
              <div data-testid="story-controls" className={cn("ms-auto flex items-center", isMobile ? "gap-1" : "gap-2")}>
                 {onNewStory && (
                  <NewStoryCTA
                    isPremium={true}
                    iconOnly={isMobile}
                    narrowRow={isMobile}
                    onNewStory={onNewStory}
                    onUpgrade={onUpgrade || (() => {})}
                    size={isMobileOrTablet ? "sm" : "md"}
                    wandPulse={wandPulse}
                    isGeneratingRewrite={isGeneratingRewrite}
                    tooltipText={isMobile ? "Refresh story" : undefined}
                    labelOverride={!isMobile ? "Refresh" : undefined}
                  />
                )}
                
                {onDecreaseDifficulty && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <MobileOptimizedButton
                          mobileSize="sm"
                          variant="outline"
                          size="sm"
                          onClick={onDecreaseDifficulty}
                          disabled={!canDecrease || isChangingDifficulty}
                          className={cn(
                            "min-h-[36px] min-w-[36px] rounded-full p-1",
                            "transition-all duration-300",
                            buttonAnimations.decrease ? "animate-scale-in bg-secondary/20 border-secondary" : ""
                          )}
                        >
                          {isChangingDifficulty && changeDirection === 'decrease' ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <TrendingDown className="w-4 h-4" />
                          )}
                        </MobileOptimizedButton>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        {(decreaseHint ?? t("storyDisplay.decreaseDifficulty", "Make easier"))}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}

                <Badge
                  variant="outline"
                  data-testid="level-badge"
                  className={cn(
                    "border py-1 transition-all duration-300 text-xs whitespace-nowrap shrink-0",
                    // Phones: the four controls share a ~240 px row at 320 (e2e/start-here-chip.spec.ts).
                    isMobile ? "px-1.5" : "px-2",
                    getDifficultyColor(currentDifficulty),
                    buttonAnimations.badge ? 'animate-[wiggle_0.5s_ease-in-out] scale-110' : ''
                  )}
                >
                  {levelLabel ?? readsAtLabel(null, currentDifficulty)}
                </Badge>

                {onIncreaseDifficulty && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <MobileOptimizedButton
                          mobileSize="sm"
                          variant="outline"
                          size="sm"
                          onClick={onIncreaseDifficulty}
                          disabled={!canIncrease || isChangingDifficulty}
                          className={cn(
                            "min-h-[36px] min-w-[36px] rounded-full p-1",
                            "transition-all duration-300",
                            buttonAnimations.increase ? 'animate-[glow-pulse_0.6s_ease-in-out,_edgeBounce_0.4s_ease-out] border-primary/50 shadow-lg shadow-primary/25' : ''
                          )}
                        >
                          {isChangingDifficulty && changeDirection === 'increase' ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <TrendingUp className="w-4 h-4" />
                          )}
                        </MobileOptimizedButton>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        {(increaseHint ?? t("storyDisplay.increaseDifficulty", "Make harder"))}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}

                 {onEndSession && !isMobileOrTablet && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <MobileOptimizedButton
                          variant="destructive"
                          size="sm"
                          onClick={onEndSession}
                          className="transition-all duration-300"
                        >
                          <LogOut className="w-4 h-4" />
                          {!isMobileOrTablet && <span className="ms-2">{t("nav.endSession", "End Session")}</span>}
                        </MobileOptimizedButton>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">{t("nav.endSession", "End Session")}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // For free users, render full header (no PremiumHeader above)
  return (
    <header className={cn(
      "w-full bg-white/95 backdrop-blur-sm border-b border-gray-200 z-30",
      isMobileOrTablet && "sticky top-0"
    )}>
      
      <div className={cn(
        isMobileOrTablet ? "safe-area-padding" : "max-w-7xl mx-auto px-6"
      )}>
         <div ref={headerRowRef} className={cn(
            "flex items-center justify-between flex-nowrap",
            isMobile && "gap-2 px-3 py-1.5",
            isTablet && "gap-3 px-5 py-2",
            !isMobileOrTablet && "gap-5 py-3"
          )}>
          {/* Left Section: User Avatar & Action Buttons */}
          <div className={cn(
            "flex-shrink-0 flex items-center",
            isMobileOrTablet ? "gap-2" : "gap-4"
          )}>
            {/* Avatar removed from subheader per design; handled in profile dropdown */}
            
            {/* Action Buttons */}
            <div className={cn(
              "flex items-center",
              isMobileOrTablet ? "gap-1" : "gap-2 ms-4"
            )}>
              {onHome && !isPremium && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <MobileOptimizedButton
                        variant="ghost"
                        size={isMobile ? "sm" : "default"}
                        onClick={onHome}
                        className={cn(
                          isMobileOrTablet 
                            ? "min-h-[44px] min-w-[44px] rounded-full p-2" 
                            : "h-12 px-4 rounded-xl hover:bg-gray-100"
                        )}
                        aria-label={t("common.home", "Home")}
                      >
                        <Home className={cn(
                          isMobile ? "w-4 h-4" : "w-5 h-5",
                          !isMobileOrTablet && "me-2"
                        )} />
                        {!isMobileOrTablet && t("common.home", "Home")}
                      </MobileOptimizedButton>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">{t("tooltips.home", "Home")}</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}


              {/* Inline avatar + Free Trial badge next to Home (tablet guests) */}
              {!isPremium && isTablet && (
                <div className="flex items-center gap-2 ms-1">
                  <Avatar className="h-7 w-7">
                    {hasSelectedAvatar && (
                      <AvatarImage src={getAvatarUrl()} alt={userInfo?.name || uiText('Guest')} />
                    )}
                    <AvatarFallback>{userInfo?.name?.charAt(0)?.toUpperCase() || "G"}</AvatarFallback>
                  </Avatar>
                  <Badge variant="guest">{t("welcomeHero.freeTrial", "Free Trial")}</Badge>
                </div>
              )}

              {/* Desktop guests: show avatar + Free Trial badge */}
              {!isPremium && !isMobileOrTablet && (
                <div className="flex items-center gap-2 ms-1">
                  <Avatar className="h-8 w-8">
                    {hasSelectedAvatar && (
                      <AvatarImage src={getAvatarUrl()} alt={userInfo?.name || uiText('Guest')} />
                    )}
                    <AvatarFallback>{userInfo?.name?.charAt(0)?.toUpperCase() || "G"}</AvatarFallback>
                  </Avatar>
                  <Badge variant="guest">{t("welcomeHero.freeTrial", "Free Trial")}</Badge>
                </div>
              )}

            </div>
          </div>

          {/* Center Section: Title */}
          <div className="flex-1 min-w-0 text-center">
            {displayTitle && (
              <h1 className={cn(
                "font-semibold truncate",
                isMobile ? "text-sm" : isTablet ? "text-base" : "text-xl max-w-md mx-auto"
              )}>
                <bdi lang="en">{displayTitle}</bdi>
              </h1>
            )}
          </div>

          {/* Right Section: Level Controls (icons row only for guests) */}
          <div className={cn(
            "flex items-center gap-2",
            isMobile && "w-full justify-end flex-nowrap overflow-x-auto",
            isTablet ? (!isPremium ? "flex-1 justify-center" : "flex-shrink-0") : "flex-shrink-0"
          )}>
            {showLevelControls && !isPremium && (
              <div 
                className={cn(
                  "flex items-center reading-level-controls difficulty-controls",
                  isMobileOrTablet ? "gap-1 sm:gap-2" : "gap-3 bg-gray-50 rounded-xl p-2"
                )}
                id="reading-level-controls"
                data-id="reading-level"
              >
                {onNewStory && (
                  <NewStoryCTA
                    isPremium={false}
                    iconOnly
                    onNewStory={onNewStory}
                    onUpgrade={onUpgrade || (() => {})}
                    size={isMobileOrTablet ? "sm" : "md"}
                    wandPulse={wandPulse}
                  />
                )}
                <span className={cn(
                  "text-xs sm:text-sm text-gray-600 whitespace-nowrap",
                  isMobileOrTablet ? "me-1" : "font-medium px-2"
                )}>
                  {t("storyDisplay.readingLevel", "Reading Level")}:
                </span>

                {onDecreaseDifficulty && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <MobileOptimizedButton
                          variant="outline"
                          size={isMobileOrTablet ? "sm" : "default"}
                          onClick={onDecreaseDifficulty}
                          disabled={!canDecrease || isChangingDifficulty}
                          className={cn(
                            isMobileOrTablet 
                              ? "min-h-[44px] min-w-[44px] rounded-full p-2"
                              : "h-10 w-10 rounded-lg hover:bg-red-50 hover:border-red-200",
                            "transition-all duration-300",
                            buttonAnimations.decrease 
                              ? 'animate-scale-in bg-secondary/20 border-secondary' 
                              : ''
                          )}
                          aria-label={(decreaseHint ?? t("storyDisplay.decreaseDifficulty", "Make easier"))}
                        >
                          {isChangingDifficulty && changeDirection === 'decrease' ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <TrendingDown className={cn(
                              "w-4 h-4",
                              !isMobileOrTablet && "text-red-600"
                            )} />
                          )}
                        </MobileOptimizedButton>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        {(decreaseHint ?? t("storyDisplay.decreaseDifficulty", "Make easier"))}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}

                {/* Current Difficulty Badge */}
                <Badge 
                  variant="outline" 
                  className={cn(
                    "border px-2 py-1 transition-all duration-300",
                    isMobile ? "text-xs" : 
                    isMobileOrTablet ? "text-sm" :
                    "px-4 py-2 text-sm font-medium border-2 rounded-lg",
                    getDifficultyColor(currentDifficulty),
                    buttonAnimations.badge 
                      ? 'animate-[wiggle_0.5s_ease-in-out] scale-110' 
                      : ''
                  )}
                  >
                    {levelLabel ?? readsAtLabel(null, currentDifficulty)}
                  </Badge>

                {onIncreaseDifficulty && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <MobileOptimizedButton
                          variant="outline"
                          size={isMobileOrTablet ? "sm" : "default"}
                          onClick={onIncreaseDifficulty}
                          disabled={!canIncrease || isChangingDifficulty}
                          className={cn(
                            isMobileOrTablet 
                              ? "min-h-[44px] min-w-[44px] rounded-full p-2"
                              : "h-10 w-10 rounded-lg hover:bg-green-50 hover:border-green-200",
                            "transition-all duration-300",
                            buttonAnimations.increase 
                              ? 'animate-[glow-pulse_0.6s_ease-in-out,_edgeBounce_0.4s_ease-out] border-primary/50 shadow-lg shadow-primary/25' 
                              : ''
                          )}
                          aria-label={(increaseHint ?? t("storyDisplay.increaseDifficulty", "Make harder"))}
                        >
                          {isChangingDifficulty && changeDirection === 'increase' ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <TrendingUp className={cn(
                              "w-4 h-4",
                              !isMobileOrTablet && "text-green-600"
                            )} />
                          )}
                        </MobileOptimizedButton>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">
                        {(increaseHint ?? t("storyDisplay.increaseDifficulty", "Make harder"))}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </div>
            )}


          </div>

        </div>
        {isPremium && (
          <div className={cn(
            "flex items-center flex-nowrap",
            (isMobile || isTablet) ? "justify-center px-5 pb-3" : "justify-center py-2 overflow-x-auto"
          )}>
            <div className={cn("flex items-center flex-nowrap", isMobileOrTablet ? "gap-1 sm:gap-2" : "gap-3")}> 
              {(isMobile || isTablet) && (
                <div className={cn("flex items-center gap-2", isMobile ? "me-1" : "me-2")}>
                  {onHome && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <MobileOptimizedButton
                            variant="ghost"
                            size={isMobileOrTablet ? "sm" : "default"}
                            onClick={onHome}
                            className="min-h-[44px] min-w-[44px] rounded-full p-2"
                            aria-label={t("common.home", "Home")}
                          >
                            <Home className="w-4 h-4" />
                          </MobileOptimizedButton>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">{t("tooltips.home", "Home")}</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                </div>
              )}

              {!isMobileOrTablet && (
                <div className="flex items-center gap-2">
                  {onHome && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <MobileOptimizedButton
                            variant="ghost"
                            size="default"
                            onClick={onHome}
                            className="h-12 px-4 rounded-xl hover:bg-gray-100"
                            aria-label={t("common.home", "Home")}
                          >
                            <Home className="w-5 h-5 me-2" />
                            {t("common.home", "Home")}
                          </MobileOptimizedButton>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">{t("tooltips.home", "Home")}</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}

                </div>
              )}
              <div ref={actionsRef} className={cn("flex items-center", isMobileOrTablet ? "gap-1" : "gap-2")}> 
                {onNewStory && (
                  <NewStoryCTA
                    isPremium={!!isPremium}
                    iconOnly={isMobile || (isTablet && forceIconOnly)}
                    onNewStory={onNewStory}
                    onUpgrade={onUpgrade || (() => {})}
                    size={isMobileOrTablet ? "sm" : "md"}
                    wandPulse={wandPulse}
                    labelOverride={isMobile ? undefined : "Re-write this story"}
                    tooltipText={isMobile ? "Re-write this story" : "you will get to update any special requests"}
                    className={!isMobile ? "rounded-full px-6" : undefined}
                    showCoachOnSignIn={false}
                    isGeneratingRewrite={isGeneratingRewrite}
                  />
                )}
              </div>

              {showLevelControls && (
                <div 
                  className={cn(
                    "flex items-center reading-level-controls difficulty-controls flex-nowrap",
                    isMobileOrTablet ? "gap-1 sm:gap-2" : "gap-3 bg-gray-50 rounded-xl p-2"
                  )}
                  id="reading-level-controls"
                  data-id="reading-level"
                >
                  {/* Level Label - always visible */}
                  {!isMobile && (
                    <span className={cn(
                      "text-xs sm:text-sm text-gray-600 whitespace-nowrap",
                      isMobileOrTablet ? "me-1" : "font-medium px-2"
                    )}>
                      {t("storyDisplay.readingLevel", "Reading Level")}:
                    </span>
                  )}
                  {onDecreaseDifficulty && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <MobileOptimizedButton
                            variant="outline"
                            size={isMobileOrTablet ? "sm" : "default"}
                            onClick={onDecreaseDifficulty}
                            disabled={!canDecrease || isChangingDifficulty}
                            className={cn(
                              isMobileOrTablet 
                                ? "min-h-[44px] min-w-[44px] rounded-full p-2"
                                : "h-10 w-10 rounded-lg hover:bg-red-50 hover:border-red-200",
                              "transition-all duration-300",
                              buttonAnimations.decrease 
                                ? 'animate-scale-in bg-secondary/20 border-secondary' 
                                : ''
                            )}
                            aria-label={(decreaseHint ?? t("storyDisplay.decreaseDifficulty", "Make easier"))}
                          >
                            {isChangingDifficulty && changeDirection === 'decrease' ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <TrendingDown className={cn(
                                "w-4 h-4",
                                !isMobileOrTablet && "text-red-600"
                              )} />
                            )}
                          </MobileOptimizedButton>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          {(decreaseHint ?? t("storyDisplay.decreaseDifficulty", "Make easier"))}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}

                  <Badge 
                    variant="outline" 
                    className={cn(
                      "border px-2 py-1 transition-all duration-300",
                      isMobile ? "text-xs" : 
                      isMobileOrTablet ? "text-sm" :
                      "px-4 py-2 text-sm font-medium border-2 rounded-lg",
                      getDifficultyColor(currentDifficulty),
                      buttonAnimations.badge 
                        ? 'animate-[wiggle_0.5s_ease-in-out] scale-110' 
                        : ''
                    )}
                  >
                    {levelLabel ?? readsAtLabel(null, currentDifficulty)}
                  </Badge>

                  {onIncreaseDifficulty && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <MobileOptimizedButton
                            variant="outline"
                            size={isMobileOrTablet ? "sm" : "default"}
                            onClick={onIncreaseDifficulty}
                            disabled={!canIncrease || isChangingDifficulty}
                            className={cn(
                              isMobileOrTablet 
                                ? "min-h-[44px] min-w-[44px] rounded-full p-2"
                                : "h-10 w-10 rounded-lg hover:bg-green-50 hover:border-green-200",
                              "transition-all duration-300",
                              buttonAnimations.increase 
                                ? 'animate-[glow-pulse_0.6s_ease-in-out,_edgeBounce_0.4s_ease-out] border-primary/50 shadow-lg shadow-primary/25' 
                                : ''
                            )}
                            aria-label={(increaseHint ?? t("storyDisplay.increaseDifficulty", "Make harder"))}
                          >
                            {isChangingDifficulty && changeDirection === 'increase' ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <TrendingUp className={cn(
                                "w-4 h-4",
                                !isMobileOrTablet && "text-green-600"
                              )} />
                            )}
                          </MobileOptimizedButton>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">
                          {(increaseHint ?? t("storyDisplay.increaseDifficulty", "Make harder"))}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                </div>
              )}
              {!isMobileOrTablet && onEndSession && (
                <div className="flex items-center gap-2 order-last">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <MobileOptimizedButton
                          variant="destructive"
                          size="default"
                          onClick={onEndSession}
                          className="h-12 px-4 rounded-xl"
                          aria-label={t("nav.endSession", "End Session")}
                        >
                          {t("nav.endSession", "End Session")}
                        </MobileOptimizedButton>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">{t("tooltips.endSession", "This will end this session. You will have the option to save this story as is.")}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
};