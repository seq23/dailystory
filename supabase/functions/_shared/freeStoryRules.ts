// Pure rules for the free-story paywall (no imports, so vitest can load it).
// Used by _shared/freeStoryAllowance.ts; pinned by src/test/guards/free-story-paywall.test.ts.
export const FREE_STORY_LIMIT = 3;
export const FREE_LIMIT_CODE = "FREE_LIMIT_REACHED";

// Requests that work on an existing story (hints, repairs, rewrites) are never a new story.
const NON_STORY_SESSION_TYPES = new Set(["repair", "live", "netflix", "guest", "rewrite", "hint", "continuation"]);

export function isNewStoryRequest(body: any): boolean {
  const config = body?.config ?? {};
  const pageNumber = Number(config.pageNumber ?? body?.pageNumber ?? 1);
  const sessionType = String(config.sessionType ?? "");
  if (pageNumber !== 1) return false;
  if (config.existingStory) return false;
  return !NON_STORY_SESSION_TYPES.has(sessionType);
}

/** How often one story can be asked for again (a failed or repeated first page). */
export const FREE_STORY_TRIES = 6;
/** Story-writing calls a day for a free account: three 20-page stories, retries and repairs. */
export const FREE_ACCOUNT_CALLS_PER_DAY = 80;
/** A safety ceiling on written pages, far above any ordinary story: per counted story, and in all. */
export const FREE_PAGES_PER_STORY = 60;
export const FREE_PAGES_PER_ACCOUNT = FREE_PAGES_PER_STORY * FREE_STORY_LIMIT;
