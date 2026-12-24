import { uiText } from "@/i18n/uiText";
import React from 'react';
import { useImageWithFallback } from '@/hooks/useImageWithFallback';
import { ImageFallbackService } from '@/services/ImageFallbackService';
import { devToolsAllowed } from '@/lib/devTools';
import { useSmartObjectFit } from '@/hooks/useSmartObjectFit';
import { DebugLogger } from '@/services/DebugLogger';

interface ImageWithFallbackProps {
  src?: string;
  alt: string;
  className?: string;
  containerClassName?: string;
  fallbackText?: string;
  onLoadingChange?: (isLoading: boolean) => void;
  onFallbackUsed?: (isUsingFallback: boolean) => void;
  smartObjectFit?: boolean;
  containerHeight?: number;
}

export const ImageWithFallback: React.FC<ImageWithFallbackProps> = ({
  src,
  alt,
  className = '',
  containerClassName = '',
  fallbackText,
  onLoadingChange,
  onFallbackUsed,
  smartObjectFit = false,
  containerHeight,
}) => {
  const { imageSrc, isLoading, error, isUsingFallback } = useImageWithFallback(src, {
    fallbackText
  });

  const { objectFitStyle, onImageLoad } = useSmartObjectFit(containerHeight);

  React.useEffect(() => {
    onLoadingChange?.(isLoading);
  }, [isLoading, onLoadingChange]);

  React.useEffect(() => {
    onFallbackUsed?.(isUsingFallback);
  }, [isUsingFallback, onFallbackUsed]);

  // Check if debug mode is active for console optimization
  const isDebugMode = typeof window !== 'undefined' && 
    new URLSearchParams(window.location.search).get('debug') === '1';

  if (isLoading) {
    return (
      <div className={`animate-pulse bg-muted rounded-lg ${containerClassName} ${className}`}>
        <div className="flex items-center justify-center h-full text-muted-foreground">
          <div className="text-center">
            <div className="w-8 h-8 mx-auto mb-2 rounded-full bg-muted-foreground/20"></div>
            <p className="text-sm"> {uiText("Loading image...")} </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative ${containerClassName} ${smartObjectFit && objectFitStyle.containerStyle ? objectFitStyle.containerStyle : ''}`}>
      <img
        src={imageSrc}
        alt={alt}
        className={smartObjectFit ? `w-full h-full ${objectFitStyle.objectFit} rounded-lg` : className}
        style={{ 
          display: 'block',
          transition: 'opacity 200ms ease-in-out'
        }}
        onLoad={(e) => {
          if (smartObjectFit) {
            onImageLoad(e.currentTarget);
          }
        }}
        onError={(e) => {
          if (isDebugMode) {
            DebugLogger.error('image', 'ImageWithFallback: Image display error', {
              src: imageSrc,
              error: e
            });
          }
        }}
      />
      {/* The stand-in picture has no words of its own, so they can be in the reader's language. */}
      {imageSrc === ImageFallbackService.PICTURES_OFF_FOR_SCHOOLS && (
        <p data-testid="pictures-off-words" className="absolute inset-x-2 bottom-2 rounded-lg bg-card/95 px-3 py-1 text-center text-sm text-card-foreground">
          {uiText("Pictures are off for school accounts and accounts linked to a class")}
        </p>
      )}
      {/* Developer label only; a family just sees the calm placeholder picture. */}
      {isUsingFallback && devToolsAllowed() && (
        <div className="absolute top-2 right-2 bg-background/80 rounded px-2 py-1 text-xs text-muted-foreground">
           {uiText("Fallback")} </div>
      )}
      {error && !isDebugMode && !isUsingFallback && (
        <div className="absolute bottom-2 left-2 bg-background/90 border rounded px-2 py-1 text-xs text-muted-foreground">
           {uiText("This picture did not load")} </div>
      )}
    </div>
  );
};