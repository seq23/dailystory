import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { MobileOptimizedButton } from "@/components/MobileOptimizedButton";
import { cn } from "@/lib/utils";
import { Volume2, Mic, Save, Square, GraduationCap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useVoiceIntegration } from '@/hooks/useVoiceIntegration';
import { VOICE_HELPER_AVAILABLE } from '@/config/voiceHelper';
import { useIsMobile } from '@/hooks/use-mobile';
import { uiText } from '@/i18n/uiText';

interface MobileActionDockProps {
  isPremium: boolean;
  onPlayAudio?: () => void;
  onVoiceCommand?: () => void;
  onCoach?: () => void;
  onSave?: () => void;
  onEnd?: () => void;
  /** The first End tap has landed and the next one ends (guest). */
  endArmed?: boolean;
  isSaving?: boolean;
  audioDisabled?: boolean;
  isAudioPlaying?: boolean;
  isAudioLoading?: boolean;
  className?: string;
}

export const MobileActionDock: React.FC<MobileActionDockProps> = ({
  isPremium,
  onPlayAudio,
  onVoiceCommand,
  onCoach,
  onSave,
  onEnd,
  endArmed = false,
  isSaving = false,
  audioDisabled = false,
  isAudioPlaying = false,
  isAudioLoading = false,
  className,
}) => {
  const { t } = useTranslation();
  const { isMobileOrTablet } = useIsMobile();
  
  // Direct voice integration for mobile dock
  const { status: voiceStatus, isSpeaking, handleVoiceToggle, isConnected, isConnecting } = useVoiceIntegration();

  const [vcLevel, setVcLevel] = useState(0);
  useEffect(() => {
    const onLevel = (e: any) => setVcLevel(Math.max(0, Math.min(1, Number(e?.detail?.level ?? 0))));
    window.addEventListener('voice:level', onLevel as EventListener);
    return () => {
      window.removeEventListener('voice:level', onLevel as EventListener);
    };
  }, []);

  const endLabel = endArmed ? t('floatingTimer.endNowConfirm', 'Tap again to end') : undefined;

  return (
    <nav
      className={cn(
        "fixed bottom-0 left-0 right-0 z-40",
        "bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80",
        "border-t border-border",
        "px-3 pt-2 pb-[calc(env(safe-area-inset-bottom)+8px)]",
        "shadow-[0_-6px_24px_hsl(var(--foreground)/0.06)]",
        className
      )}
      aria-label={t("common.navigation", "Navigation")}
    >
      <div className="mx-auto max-w-7xl">
          {/* the columns give way on a 320 px phone and long words wrap, so no button is pushed off either side */}
          <div className="grid grid-flow-col auto-cols-[minmax(0,max-content)] justify-center gap-1 [&>*]:min-w-0 [&_button]:h-auto [&_button]:min-h-12 [&_button]:whitespace-normal [&_button]:text-center [&_button]:px-1 min-[400px]:[&_button]:px-4 [&_button_span]:leading-tight">
            {/* Audio */}
            {isMobileOrTablet ? (
              <MobileOptimizedButton
                variant="outline"
                className="h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl"
                onClick={onPlayAudio}
                disabled={(audioDisabled && !isAudioPlaying) || isAudioLoading}
                aria-label={isAudioLoading ? t("audioReading.syncing", "Syncing") : isAudioPlaying ? t("audioReading.stop", "Stop") : t("audioReading.playAudio", "Read to me")}
                longPressDuration={500}
                mobileSize="default"
              >
                {isAudioLoading ? (
                  <div className="animate-spin h-5 w-5 border-2 border-primary border-t-transparent rounded-full" />
                ) : isAudioPlaying ? (
                  <Square className="w-5 h-5" />
                ) : (
                  <Volume2 className="w-5 h-5" />
                )}
                <span className="text-[11px] leading-none">
                  {isAudioLoading ? t("audioReading.syncing", "Syncing") : isAudioPlaying ? t("audioReading.stop", "Stop") : t("audioReading.play", "Read")}
                </span>
              </MobileOptimizedButton>
            ) : (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <Button
                        variant="outline"
                        className="h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl"
                        onClick={onPlayAudio}
                        disabled={(audioDisabled && !isAudioPlaying) || isAudioLoading}
                        aria-label={isAudioLoading ? t("audioReading.syncing", "Syncing") : isAudioPlaying ? t("audioReading.stop", "Stop") : t("audioReading.playAudio", "Read to me")}
                      >
                        {isAudioLoading ? (
                          <div className="animate-spin h-5 w-5 border-2 border-primary border-t-transparent rounded-full" />
                        ) : isAudioPlaying ? (
                          <Square className="w-5 h-5" />
                        ) : (
                          <Volume2 className="w-5 h-5" />
                        )}
                        <span className="text-[11px] leading-none">
                          {isAudioLoading ? t("audioReading.syncing", "Syncing") : isAudioPlaying ? t("audioReading.stop", "Stop") : t("audioReading.play", "Read")}
                        </span>
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {isAudioLoading
                      ? t("tooltips.dock.syncing", "Preparing audio...")
                      : isAudioPlaying
                        ? t("tooltips.dock.stop", "Stop playback")
                        : audioDisabled
                          ? t("audioReading.audioUsedTooltip", "Audio used (1x per page for free users)")
                          : t("tooltips.dock.play", "Read this page to me")}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            {/* Voice Commands */}
            {VOICE_HELPER_AVAILABLE && (
              isMobileOrTablet ? (
                <MobileOptimizedButton
                  variant="outline"
                  className={cn(
                    "h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all",
                    isConnected && "bg-[hsl(var(--warning))] text-white hover:bg-[hsl(var(--warning))]/90",
                    isSpeaking && "ring-2 ring-primary/40"
                  )}
                  style={isConnected ? { boxShadow: `0 0 ${4 + vcLevel * 10}px hsl(var(--primary))`, opacity: 0.95 } : undefined}
                  onClick={handleVoiceToggle}
                  disabled={!isPremium || isConnecting}
                  aria-label={isConnected ? uiText('Stop talking to Buddy') : uiText('Talk to Buddy')}
                  longPressDuration={500}
                  mobileSize="default"
                >
                  <Mic className={cn("w-5 h-5 transition-transform", isSpeaking && "animate-pulse")} style={{ transform: isConnected ? `scale(${1 + vcLevel * 0.05})` : undefined }} />
                  <span className="text-[11px] leading-none">
                    {isConnecting ? uiText('Connecting...') : isConnected ? "Buddy" : "Buddy"}
                  </span>
                </MobileOptimizedButton>
              ) : (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <Button
                          variant="outline"
                          className={cn(
                            "h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all",
                            isConnected && "bg-[hsl(var(--warning))] text-white hover:bg-[hsl(var(--warning))]/90",
                            isSpeaking && "ring-2 ring-primary/40"
                          )}
                          style={isConnected ? { boxShadow: `0 0 ${4 + vcLevel * 10}px hsl(var(--primary))`, opacity: 0.95 } : undefined}
                          onClick={handleVoiceToggle}
                          disabled={!isPremium || isConnecting}
                          aria-label={isConnected ? uiText('Stop talking to Buddy') : uiText('Talk to Buddy')}
                        >
                          <Mic className={cn("w-5 h-5 transition-transform", isSpeaking && "animate-pulse")} style={{ transform: isConnected ? `scale(${1 + vcLevel * 0.05})` : undefined }} />
                          <span className="text-[11px] leading-none">
                            {isConnecting ? uiText('Connecting...') : isConnected ? "Buddy" : "Buddy"}
                          </span>
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {!isPremium
                        ? t("tooltips.dock.voicePremium", "Premium only. Voice commands / feedback.")
                        : t("tooltips.dock.voice", "Use voice commands like 'next page' or 'repeat")}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )
            )}

            {/* Coach */}
            {isMobileOrTablet ? (
              <MobileOptimizedButton
                variant="outline"
                className="h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl"
                onClick={onCoach}
                disabled={!onCoach}
                aria-label={t("audioReading.readingCoach", "Coach")}
                longPressDuration={500}
                mobileSize="default"
              >
                <GraduationCap className="w-5 h-5" />
                <span className="text-[11px] leading-none">{t("audioReading.coach", "Coach")}</span>
              </MobileOptimizedButton>
            ) : (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <Button
                        variant="outline"
                        className="h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl"
                        onClick={onCoach}
                        disabled={!onCoach}
                        aria-label={t("audioReading.readingCoach", "Coach")}
                      >
                        <GraduationCap className="w-5 h-5" />
                        <span className="text-[11px] leading-none">{t("audioReading.coach", "Coach")}</span>
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {t("tooltips.dock.coach", "Practice reading and get feedback")}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            {/* Save */}
            {isMobileOrTablet ? (
              <MobileOptimizedButton
                variant="secondary"
                className="h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl"
                onClick={onSave}
                disabled={!isPremium || isSaving || !onSave}
                aria-label={t("nav.save", "Save")}
                longPressDuration={500}
                mobileSize="default"
              >
                <Save className="w-5 h-5" />
                <span className="text-[11px] leading-none">{t("nav.save", "Save")}</span>
              </MobileOptimizedButton>
            ) : (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <Button
                        variant="secondary"
                        className="h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl"
                        onClick={onSave}
                        disabled={!isPremium || isSaving || !onSave}
                        aria-label={t("nav.save", "Save")}
                      >
                        <Save className="w-5 h-5" />
                        <span className="text-[11px] leading-none">{t("nav.save", "Save")}</span>
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {!isPremium
                      ? t("tooltips.dock.savePremium", "Premium only. Save to Library.")
                      : t("tooltips.dock.save", "Save your story to the Library")}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            {/* End Session */}
            {isMobileOrTablet ? (
              <MobileOptimizedButton
                variant="destructive"
                className="h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl"
                onClick={onEnd}
                disabled={!onEnd}
                aria-label={endLabel ?? t("nav.endSession", "End Session")}
                longPressDuration={500}
                mobileSize="default"
              >
                <Square className="w-5 h-5" />
                <span className="text-[11px] leading-none">{endLabel ?? t("nav.end", "End")}</span>
              </MobileOptimizedButton>
            ) : (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <Button
                        variant="destructive"
                        className="h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl"
                        onClick={onEnd}
                        disabled={!onEnd}
                        aria-label={endLabel ?? t("nav.endSession", "End Session")}
                      >
                        <Square className="w-5 h-5" />
                        <span className="text-[11px] leading-none">{endLabel ?? t("nav.end", "End")}</span>
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {t("tooltips.dock.end", "End the session and view stats")}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
          </div>
      </div>
    </nav>
  );
};

export default MobileActionDock;
