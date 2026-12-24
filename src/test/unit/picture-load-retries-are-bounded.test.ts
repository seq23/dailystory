/**
 * A picture that will not load is tried a fixed number of times, then the fallback stands.
 * The retry used to restart itself for ever: React spun on it, and a child could not leave
 * the story, because the screen change behind "End without saving" never got a turn.
 */
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useImageWithFallback } from '@/hooks/useImageWithFallback';
import { ImageLoadingManager } from '@/services/ImageLoadingManager';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a picture that will not load', () => {
  it('is tried three times, then shows the fallback and stops', async () => {
    const load = vi.spyOn(ImageLoadingManager, 'loadImage')
      .mockImplementation(() => new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1)));

    const { result, unmount } = renderHook(() => useImageWithFallback('/serious-readers-corner.png', { retryDelay: 5 }));
    await waitFor(() => expect(result.current.isUsingFallback).toBe(true));
    await pause(300);

    expect(load).toHaveBeenCalledTimes(3);
    expect(result.current.isLoading).toBe(false);
    unmount();
    load.mockRestore();
  });
});
