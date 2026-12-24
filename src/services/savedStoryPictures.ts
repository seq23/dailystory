// The pictures of a saved story, on the reader's side. The server (story-pictures) copies them
// into private storage and hands back links; this file says which pictures a story has and
// asks the server. No picture is ever drawn from here.
import { supabase } from '@/integrations/supabase/client';
import { DebugLogger } from '@/services/DebugLogger';

export type PagePictures = Record<number, string>;

/** A real picture has a web address; a stand-in drawn in the browser does not. */
const isLink = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value);

/** The pictures a saved story carries itself. Later sources win: the story's own pages last. */
export function picturesInStory(story: any, extra?: unknown): PagePictures {
  const found: PagePictures = {};
  for (const source of [story?.cachedImages, story?.imageCacheMetadata, extra]) {
    if (source && typeof source === 'object') {
      for (const [page, url] of Object.entries(source)) if (isLink(url)) found[Number(page)] = url;
    }
  }
  if (Array.isArray(story?.segments)) {
    story.segments.forEach((segment: { illustration?: unknown }, page: number) => {
      if (isLink(segment?.illustration)) found[page] = segment.illustration as string;
    });
  }
  return found;
}

/** The saved copy of the story on screen. `asked` holds the links already sent to be kept. */
export type SavedCopy = { id: string; pages: string[]; asked: Set<string> };

/**
 * Pictures that arrived after the story was saved: only a picture of the words that were saved
 * (another story, or the page rewritten at another level, is left alone), and each only once.
 */
export function latePictures(copy: SavedCopy, story: string[], shown: unknown): PagePictures {
  const late: PagePictures = {};
  for (const [page, url] of Object.entries(picturesInStory(null, shown))) {
    const index = Number(page);
    if (copy.pages[index] === undefined || story[index] !== copy.pages[index] || copy.asked.has(url)) continue;
    late[index] = url;
  }
  return late;
}

/** How many of the story's pictures are now kept, out of how many it has. */
export async function keepStoryPictures(storyId: string, pictures: PagePictures): Promise<{ kept: number; wanted: number }> {
  const asked = Object.entries(pictures).map(([page, url]) => ({ page: Number(page), url }));
  if (!asked.length) return { kept: 0, wanted: 0 };
  try {
    const { data, error } = await supabase.functions.invoke('story-pictures', {
      body: { action: 'keep', storyId, pictures: asked },
    });
    const kept: unknown = (data as { kept?: unknown } | null)?.kept;
    if (error || !Array.isArray(kept)) throw new Error(error?.message ?? 'no answer');
    return { kept: asked.filter((a) => kept.includes(a.page)).length, wanted: asked.length };
  } catch (e) {
    DebugLogger.warn('story', 'The pictures of the saved story were not kept', e);
    return { kept: 0, wanted: asked.length };
  }
}

/** Links to the stored pictures. Empty when there are none or they cannot be read. */
export async function openStoryPictures(storyId: string, waitMs = 8000): Promise<PagePictures> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      supabase.functions.invoke('story-pictures', { body: { action: 'open', storyId } }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), waitMs);
      }),
    ]);
    const list: unknown = (answer.data as { pictures?: unknown } | null)?.pictures;
    if (answer.error || !Array.isArray(list)) throw new Error(answer.error?.message ?? 'no answer');
    const found: PagePictures = {};
    for (const item of list as { page: number; url: string }[]) if (isLink(item?.url)) found[item.page] = item.url;
    return found;
  } catch (e) {
    DebugLogger.warn('story', 'Stored pictures not readable', e);
    return {};
  } finally {
    clearTimeout(timer);
  }
}

/** Delete a saved story with its pictures. Throws when it could not be done. */
export async function deleteStoryAndPictures(storyId: string): Promise<void> {
  const { error } = await supabase.functions.invoke('story-pictures', { body: { action: 'delete', storyId } });
  if (error) throw new Error(error.message);
}
