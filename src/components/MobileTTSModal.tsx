import { uiText } from "@/i18n/uiText";
import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Volume2, HelpCircle, Layers, X, BookmarkPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { UserInfo } from "@/types";

interface MobileTTSModalProps {
  isOpen: boolean;
  onClose: () => void;
  word: string;
  onHearIt: () => void;
  onExplain: () => void;
  onSyllables: () => void;
  onSave?: () => void;
  isPremium?: boolean;
  userInfo?: UserInfo;
  isPlaying?: boolean;
  isLoadingWordData?: boolean;
  isSaved?: boolean;
  /** What Explain or Break into Syllables found, shown in the panel as well as read aloud. */
  info?: { kind: "meaning" | "syllables"; text: string } | null;
}

export const MobileTTSModal = ({
  isOpen,
  onClose,
  word,
  onHearIt,
  onExplain,
  onSyllables,
  onSave,
  isPremium,
  userInfo,
  isPlaying = false,
  isLoadingWordData = false,
  isSaved = false,
  info = null,
}: MobileTTSModalProps) => {
  const { t } = useTranslation();
  
  const cleanWord = word.replace(/[.,!?;:'"()]/g, '');

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent aria-describedby="word-modal-desc" className="mobile-modal-content w-[90vw] max-w-md mx-auto rounded-lg p-0">
        <DialogHeader className="p-6 pb-4 border-b">
          <DialogTitle className="text-xl font-semibold text-center flex items-center justify-between">
            <span className="flex-1 text-center">"{cleanWord}"</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="h-8 w-8 p-0 hover:bg-gray-100"
              aria-label={uiText("Close modal")}
            >
              <X className="h-4 w-4" />
            </Button>
          </DialogTitle>
          <DialogDescription id="word-modal-desc" className="sr-only">
             {uiText("Hear pronunciation, get an explanation, or break the word into syllables.")} </DialogDescription>
        </DialogHeader>
        
        <div className="p-6 space-y-4">
          {info && (
            <div className="rounded-lg border bg-muted/40 p-4 text-center" aria-live="polite">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {info.kind === "meaning" ? uiText('What it means') : uiText("Syllables")}
              </p>
              <p className={info.kind === "syllables" ? "mt-1 text-2xl font-semibold tracking-wide" : "mt-1 text-base"}>
                {info.text}
              </p>
            </div>
          )}
          {/* Hear It Button */}
          <Button
            onClick={onHearIt}
            disabled={isPlaying || isLoadingWordData}
            className="w-full h-12 text-lg font-medium bg-primary hover:bg-primary/90 text-primary-foreground"
            size="lg"
          >
            <Volume2 className="mr-3 h-5 w-5" />
            {isPlaying ? uiText('Playing...') : t('interactiveWord.hearIt', 'Hear It')}
          </Button>

          {/* Explain Button */}
          <Button
            onClick={onExplain}
            disabled={isPlaying || isLoadingWordData}
            className="w-full h-12 text-lg font-medium bg-secondary hover:bg-secondary/90 text-secondary-foreground"
            size="lg"
            variant="secondary"
          >
            <HelpCircle className="mr-3 h-5 w-5" />
            {isLoadingWordData ? t('interactiveWord.loading', 'Loading...') : t('interactiveWord.explain', 'Explain')}
          </Button>

          {/* Syllables Button */}
          <Button
            onClick={onSyllables}
            disabled={isPlaying || isLoadingWordData}
            className="w-full h-12 text-lg font-medium bg-accent hover:bg-accent/90 text-accent-foreground"
            size="lg"
            variant="outline"
          >
            <Layers className="mr-3 h-5 w-5" />
             {uiText("Break into Syllables")} </Button>

          {/* Save Word Button (Premium/Saved) */}
          {(isPremium || isSaved) && (
            isSaved ? (
              <Button
                disabled
                className="w-full h-12 text-lg font-medium"
                size="lg"
                variant="outline"
              >
                <BookmarkPlus className="mr-3 h-5 w-5" />
                 {uiText("✓ Saved to word list")} </Button>
            ) : (
              onSave && (
                <Button
                  onClick={onSave}
                  disabled={isPlaying || isLoadingWordData}
                  className="w-full h-12 text-lg font-medium"
                  size="lg"
                  variant="outline"
                >
                  <BookmarkPlus className="mr-3 h-5 w-5" />
                   {uiText("Save Word")} </Button>
              )
            )
          )}

        </div>
      </DialogContent>
    </Dialog>
  );
};