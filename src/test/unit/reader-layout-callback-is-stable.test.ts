// The story screen passes a callback built on fallbackToClassic down to the picture, which reports to it
// from an effect. A new fallbackToClassic on every render made that effect fire on every render, the
// screen redrew about 250 times a second, and "End without saving" never left the story (23 Dec 2026).
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useReaderLayout } from '@/hooks/useReaderLayout';

afterEach(() => { cleanup(); localStorage.clear(); });

describe('the reader layout fallback keeps one identity', () => {
  it('is the same function after the screen redraws and after it has been used', () => {
    const { result, rerender } = renderHook(() => useReaderLayout());
    const first = result.current.fallbackToClassic;
    rerender();
    expect(result.current.fallbackToClassic).toBe(first);
    act(() => result.current.fallbackToClassic('image-error'));
    expect(result.current.layout).toBe('classic');
    expect(result.current.fallbackToClassic).toBe(first);
  });
});
