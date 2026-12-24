// The pictures of a saved story (docs/OPERATIONS.md "Story pictures").
//
// A picture a reader has just seen lives at the drawing service, which keeps it only for a
// while. Saving a story copies each picture into our own private storage, so reopening it
// shows the same pictures and nothing is drawn, or paid for, a second time.
//
// One flat folder per account, story-pictures/<account id>/, so deleting an account or a
// story removes its files and no one else's. A file name is
// <saved story id>-<page>-<key of that page's words>: a picture is only ever shown beside
// the words it was saved with.

export const PICTURE_BUCKET = "story-pictures";
export const PICTURE_HOST = "im.runware.ai";
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
export const MAX_STORY_PAGES = 60;
const LINK_SECONDS = 24 * 60 * 60;
const TYPES = ["image/webp", "image/jpeg", "image/png"];
const PAGE = 1000; // the most one list call gives
const AT_ONCE = 4;

// The parts of the Supabase client used here.
// deno-lint-ignore no-explicit-any
type Client = any;

export function pictureFolder(userId: string): string {
  // An empty or path-like id would widen a sweep to other people's files.
  if (!userId || userId.includes("/") || userId.includes(".")) throw new Error("refusing an unsafe account id");
  return userId;
}

export const isStoryId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** The words of each page of a saved story, from the saved row (never from the browser). */
export function savedPageTexts(content: unknown): string[] {
  const segments = (content as { segments?: unknown })?.segments;
  if (!Array.isArray(segments)) return [];
  return segments.slice(0, MAX_STORY_PAGES).map((s) => String((s as { text?: unknown })?.text ?? ""));
}

async function fileName(storyId: string, page: number, text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text.trim())));
  const key = [...digest.slice(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${storyId}-${page}-${key}`;
}

/** Only the drawing service's own https links are ever fetched. */
export function fetchablePicture(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const plain = url.protocol === "https:" && url.hostname === PICTURE_HOST && !url.port && !url.username && !url.password;
    return plain ? url : null;
  } catch {
    return null;
  }
}

async function download(url: URL): Promise<{ bytes: Uint8Array; type: string } | null> {
  try {
    const res = await fetch(url.href, { redirect: "error", signal: AbortSignal.timeout(15_000) });
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!res.ok || !TYPES.includes(type) || Number(res.headers.get("content-length") ?? 0) > MAX_PICTURE_BYTES) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length > 0 && bytes.length <= MAX_PICTURE_BYTES ? { bytes, type } : null;
  } catch {
    return null;
  }
}

/** This story's files in the account's folder. Throws when storage cannot be read. */
async function storyFiles(sb: Client, userId: string, storyId: string): Promise<string[]> {
  const bucket = sb.storage.from(PICTURE_BUCKET);
  const names: string[] = [];
  for (let offset = 0; offset < 10 * PAGE; offset += PAGE) {
    const { data, error } = await bucket.list(pictureFolder(userId), { limit: PAGE, offset, search: storyId });
    if (error || !data) throw new Error(error?.message ?? "list returned nothing");
    for (const file of data as { name: string }[]) if (file.name.startsWith(`${storyId}-`)) names.push(file.name);
    if (data.length < PAGE) break;
  }
  return names;
}

/** The saved row, only when it is this account's. null: not theirs or gone. Throws when unreadable. */
export async function ownStory(sb: Client, userId: string, storyId: string): Promise<{ content: unknown } | null> {
  const { data, error } = await sb.from("saved_stories").select("id, content").eq("id", storyId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

export interface PictureAsked {
  page?: unknown;
  url?: unknown;
}

/**
 * Copy the pictures of a saved story into the account's folder. Answers the pages that have a
 * stored picture now; a page that is not listed has none, whatever was asked.
 * null: the story was deleted while we worked, and nothing of it was kept.
 */
export async function keepPictures(
  sb: Client,
  userId: string,
  storyId: string,
  content: unknown,
  asked: PictureAsked[],
): Promise<number[] | null> {
  const texts = savedPageTexts(content);
  const bucket = sb.storage.from(PICTURE_BUCKET);
  const have = new Set(await storyFiles(sb, userId, storyId));
  const wanted = new Map<number, unknown>();
  for (const picture of asked.slice(0, MAX_STORY_PAGES)) {
    const page = picture?.page;
    if (typeof page === "number" && Number.isInteger(page) && page >= 0 && page < texts.length) wanted.set(page, picture.url);
  }

  const kept: number[] = [];
  const written: string[] = [];
  const queue = [...wanted];
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [page, link] = next;
      const name = await fileName(storyId, page, texts[page]);
      const url = fetchablePicture(link);
      const picture = url ? await download(url) : null;
      if (picture) {
        const path = `${pictureFolder(userId)}/${name}`;
        const { error } = await bucket.upload(path, picture.bytes, { contentType: picture.type, upsert: true });
        if (!error) {
          written.push(path);
          kept.push(page);
          continue;
        }
        console.error("saved pictures: a picture could not be stored:", error.message);
      }
      // Already stored (a story saved again, shown from its stored pictures).
      if (have.has(name)) kept.push(page);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));

  // The story (or the account) may have been deleted while these were being written. Unless
  // the story is shown to exist, what was just written does not stay.
  let exists = false;
  try {
    exists = Boolean(await ownStory(sb, userId, storyId));
  } catch {
    exists = false;
  }
  if (!exists) {
    if (written.length) {
      const { error } = await bucket.remove(written);
      if (error) console.error(`saved pictures: files left behind for account ${userId}:`, error.message);
    }
    return null;
  }
  return kept.sort((a, b) => a - b);
}

/** Short-lived links to the stored pictures that belong to the story's words as they are now. */
export async function openPictures(
  sb: Client,
  userId: string,
  storyId: string,
  content: unknown,
): Promise<{ page: number; url: string }[]> {
  const have = new Set(await storyFiles(sb, userId, storyId));
  if (!have.size) return [];
  const found: { page: number; path: string }[] = [];
  for (const [page, text] of savedPageTexts(content).entries()) {
    const name = await fileName(storyId, page, text);
    if (have.has(name)) found.push({ page, path: `${pictureFolder(userId)}/${name}` });
  }
  if (!found.length) return [];
  const { data, error } = await sb.storage.from(PICTURE_BUCKET).createSignedUrls(found.map((f) => f.path), LINK_SECONDS);
  if (error || !data) throw new Error(error?.message ?? "no links");
  return found.flatMap((f, i) => (data[i]?.signedUrl ? [{ page: f.page, url: data[i].signedUrl as string }] : []));
}

/** Remove every stored picture of one story. True only when a listing shows none is left. */
export async function erasePictures(sb: Client, userId: string, storyId: string): Promise<boolean> {
  try {
    const names = await storyFiles(sb, userId, storyId);
    if (!names.length) return true;
    const { error } = await sb.storage.from(PICTURE_BUCKET).remove(names.map((n) => `${pictureFolder(userId)}/${n}`));
    if (error) throw new Error(error.message);
    return (await storyFiles(sb, userId, storyId)).length === 0;
  } catch (e) {
    console.error(`saved pictures: not yet removed for account ${userId}:`, e instanceof Error ? e.message : e);
    return false;
  }
}
