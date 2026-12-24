/**
 * StoryImageService — the ONLY client entry point for story illustrations.
 *
 * Replaces SimpleImageService (2,185 LOC) and its tier cascade with:
 *   cache -> in-flight dedupe -> one edge function call -> static fallback
 *
 * Identical behaviour for guest and premium users.
 *
 * Caching guarantees the product rules:
 *   - navigating BACK always shows the same image (memory + sessionStorage)
 *   - "Next Story" / new session / end of session clears the cache
 */

import { supabase } from '@/integrations/supabase/client';
import { ImageFallbackService } from '@/services/ImageFallbackService';

export interface StoryImageResult {
  success: boolean;
  url: string;
  scene?: string;
  isFallback: boolean;
  error?: string;
}

interface CacheEntry {
  url: string;
  scene?: string;
  /** Which words the picture was drawn for, so it is never shown beside others. */
  page?: string;
  /** true when this is the static placeholder, not a real illustration */
  isFallback?: boolean;
  /** epoch ms the placeholder was stored — used for the retry cooldown */
  at?: number;
}

const STORAGE_PREFIX = 't2r:img:';
/** How long a failed page keeps showing the placeholder before we retry. */
const FALLBACK_RETRY_MS = 45_000;

export class StoryImageService {
  /** page-keyed cache for the active session */
  private static memoryCache = new Map<string, CacheEntry>();
  /** de-dupes concurrent requests for the same page */
  private static inFlight = new Map<string, Promise<StoryImageResult>>();
  /** The words of each page asked for, so a later page is drawn knowing the story. */
  private static told = new Map<string, Map<number, string>>();
  /** Raised when a story ends: an answer still on its way belongs to no page any more. */
  private static epoch = 0;

  /** A short mark for a page's words (djb2). */
  private static mark(pageText: string): string {
    let hash = 5381;
    for (const char of pageText.replace(/\s+/g, ' ').trim()) hash = ((hash << 5) + hash + char.codePointAt(0)!) | 0;
    return (hash >>> 0).toString(36);
  }

  private static key(sessionId: string, pageNumber: number): string {
    return `${sessionId}::${pageNumber}`;
  }

  // -------------------------------------------------------------------------
  // Cache
  // -------------------------------------------------------------------------

  private static readCache(key: string): CacheEntry | null {
    const hit = this.memoryCache.get(key);
    if (hit) return this.freshEnough(hit) ? hit : null;

    try {
      const raw = sessionStorage.getItem(STORAGE_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as CacheEntry;
      if (!parsed?.url) return null;
      if (!this.freshEnough(parsed)) return null;
      this.memoryCache.set(key, parsed);
      return parsed;
    } catch {
      return null;
    }
  }

  /**
   * Real illustrations are cached forever (back-navigation must be stable).
   * Placeholders expire, so one bad minute doesn't poison the page for the
   * whole session — the next visit to that page tries again.
   */
  private static freshEnough(entry: CacheEntry): boolean {
    if (!entry.isFallback) return true;
    return Date.now() - (entry.at ?? 0) < FALLBACK_RETRY_MS;
  }

  private static writeCache(key: string, entry: CacheEntry): void {
    this.memoryCache.set(key, entry);
    // Placeholders stay in memory only — never persisted across a reload.
    if (entry.isFallback) return;
    try {
      sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
    } catch {
      /* quota — memory cache still serves back-navigation this session */
    }
  }

  /** Called on "Next Story", story rewrite, and end of session. */
  static clearSession(sessionId?: string): void {
    this.epoch++;
    if (!sessionId) {
      this.memoryCache.clear();
      this.inFlight.clear();
      this.told.clear();
    } else {
      this.told.delete(sessionId);
      for (const key of [...this.memoryCache.keys()]) {
        if (key.startsWith(`${sessionId}::`)) this.memoryCache.delete(key);
      }
      for (const key of [...this.inFlight.keys()]) {
        if (key.startsWith(`${sessionId}::`)) this.inFlight.delete(key);
      }
    }

    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const storageKey = sessionStorage.key(i);
        if (!storageKey?.startsWith(STORAGE_PREFIX)) continue;
        if (sessionId && !storageKey.startsWith(`${STORAGE_PREFIX}${sessionId}::`)) continue;
        sessionStorage.removeItem(storageKey);
      }
    } catch {
      /* ignore */
    }
  }

  /**
   * Real images produced for a session — used when saving a story.
   * Placeholders are excluded: a saved library story must never persist the
   * "images not working" artwork.
   */
  static getSessionImages(sessionId: string): Record<number, string> {
    const out: Record<number, string> = {};
    const take = (key: string, entry: CacheEntry) => {
      if (entry.isFallback || !entry.url) return;
      const pageNumber = Number(key.split('::')[1]);
      if (Number.isFinite(pageNumber)) out[pageNumber] = entry.url;
    };

    for (const [key, entry] of this.memoryCache.entries()) {
      if (!key.startsWith(`${sessionId}::`)) continue;
      take(key, entry);
    }

    // Survive a page reload: sessionStorage holds the same real images.
    try {
      for (let i = 0; i < sessionStorage.length; i++) {
        const storageKey = sessionStorage.key(i);
        if (!storageKey?.startsWith(`${STORAGE_PREFIX}${sessionId}::`)) continue;
        const raw = sessionStorage.getItem(storageKey);
        if (!raw) continue;
        take(storageKey.slice(STORAGE_PREFIX.length), JSON.parse(raw) as CacheEntry);
      }
    } catch {
      /* ignore */
    }

    return out;
  }

  // -------------------------------------------------------------------------
  // Generation
  // -------------------------------------------------------------------------

  /**
   * Get the illustration for one story page.
   * Never throws and never returns an empty url — a static fallback image is
   * returned when generation fails, so a child never sees a broken page.
   */
  static async generateStoryImage(
    pageText: string,
    userInfo: Record<string, unknown>,
    sessionId: string,
    pageNumber: number,
    earlierPages?: string[],
  ): Promise<StoryImageResult> {
    const key = this.key(sessionId, pageNumber);
    const page = this.mark(pageText);
    const heard = this.told.get(sessionId) ?? new Map<number, string>();
    this.told.set(sessionId, heard.set(pageNumber, pageText));
    const before = earlierPages
      ?? [...heard].filter(([n]) => n < pageNumber).sort(([a], [b]) => a - b).map(([, words]) => words);

    const cached = this.readCache(key);
    if (cached && cached.page === page) {
      return {
        success: true,
        url: cached.url,
        scene: cached.scene,
        isFallback: Boolean(cached.isFallback),
      };
    }

    const asked = `${key}::${page}`;
    const pending = this.inFlight.get(asked);
    if (pending) return pending;

    const started = this.epoch;
    const request = this.requestImage(pageText, userInfo, sessionId, pageNumber, before.join('\n'))
      .then(({ result, entry }) => {
        // The story ended while this was drawn: nothing is kept and no page gets it.
        if (this.epoch !== started) return { success: false, url: '', isFallback: false, error: 'stale' };
        if (entry) this.writeCache(key, { ...entry, page });
        return result;
      })
      .finally(() => this.inFlight.delete(asked));

    this.inFlight.set(asked, request);
    return request;
  }

  private static async requestImage(
    pageText: string,
    userInfo: Record<string, unknown>,
    sessionId: string,
    pageNumber: number,
    storySoFar: string,
  ): Promise<{ result: StoryImageResult; entry?: CacheEntry }> {
    // The previous page's scene gives the illustrator continuity.
    let previousScene: string | undefined;
    for (let n = pageNumber - 1; n > 0 && !previousScene; n--) previousScene = this.readCache(this.key(sessionId, n))?.scene;

    try {
      const { data, error } = await supabase.functions.invoke('runware-generate-image', {
        body: {
          pageText,
          sessionId,
          pageNumber,
          previousScene,
          storySoFar,
          userInfo: {
            name: userInfo?.name,
            age: userInfo?.age,
            grade: userInfo?.grade,
            nativeLanguage: userInfo?.nativeLanguage,
            avatar: userInfo?.avatar,
            favoriteColor: userInfo?.favoriteColor,
            favoriteAnimal: userInfo?.favoriteAnimal,
          },
        },
      });

      if (error) throw new Error(error.message);

      // A school or class-linked account is refused pictures by the server, and the reader is told why.
      // An account the server could not check (laneUnread) may be neither: it keeps the usual one.
      if (data?.skipped === 'school-privacy' && !data.laneUnread) {
        const url = ImageFallbackService.PICTURES_OFF_FOR_SCHOOLS;
        return { result: { success: true, url, isFallback: true }, entry: { url, isFallback: true, at: Date.now() } };
      }

      if (data?.success && data?.imageURL) {
        const entry: CacheEntry = { url: data.imageURL, scene: data.scene };
        return { result: { success: true, url: data.imageURL, scene: data.scene, isFallback: false }, entry };
      }

      return this.fallback(pageNumber, data?.error ?? 'Image generation unavailable');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Image generation failed';
      return this.fallback(pageNumber, message);
    }
  }

  /**
   * Final safety net: the static "images not working" illustrations.
   * Cached too, so back-navigation stays visually stable.
   */
  private static fallback(pageNumber: number, error: string): { result: StoryImageResult; entry: CacheEntry } {
    console.warn(`[StoryImageService] page ${pageNumber} fallback:`, error);
    const url = ImageFallbackService.generateStoryPlaceholder('', pageNumber);
    return { result: { success: true, url, isFallback: true, error }, entry: { url, isFallback: true, at: Date.now() } };
  }

  static isFallbackImage(url: string): boolean {
    return ImageFallbackService.isFallbackImage(url);
  }
}

export default StoryImageService;