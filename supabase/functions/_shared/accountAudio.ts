// Saved read-aloud audio can say a child's name, so it is only ever kept under the account
// that asked for it: tts-cache/users/<account id>/<hash>.mp3. The account id is the one
// identifyCaller verified from the sign-in token, never anything the browser sends. Two
// families never share a file, so deleting one folder cannot take another family's audio.
// A call with no account (the server's own key) has nothing to delete, so nothing is kept.
// delete-user-account empties the folder. Files under the old audio/ folder have no
// account: nothing reads or writes them any more (docs/privacy/saved-audio.md).

export const AUDIO_BUCKET = "tts-cache";
const PAGE = 1000; // the most one list or remove call takes

export function accountAudioFolder(userId: string): string {
  // An empty or path-like id would widen the sweep to other people's files.
  if (!userId || userId.includes("/") || userId.includes(".")) throw new Error("refusing an unsafe account id");
  return `users/${userId}`;
}

// The parts of the Supabase client used here.
// deno-lint-ignore no-explicit-any
type Client = any;

async function serviceClient(): Promise<Client> {
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.57.4");
  return createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
}

/** The account's own saved audio for this text, or null (also when there is no account). */
export async function readSavedAudio(owner: string | null, hash: string): Promise<Uint8Array | null> {
  if (!owner) return null;
  try {
    const sb = await serviceClient();
    const { data, error } = await sb.storage.from(AUDIO_BUCKET).download(`${accountAudioFolder(owner)}/${hash}.mp3`);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  } catch {
    return null;
  }
}

async function store(owner: string, hash: string, audio: ArrayBuffer): Promise<void> {
  try {
    const sb = await serviceClient();
    const bucket = sb.storage.from(AUDIO_BUCKET);
    const path = `${accountAudioFolder(owner)}/${hash}.mp3`;
    const { error } = await bucket.upload(path, audio, { contentType: "audio/mpeg", upsert: true });
    if (error) console.warn("Saved audio write failed:", error.message);
    // The account may have been deleted while this file was being written. Unless the
    // account is shown to exist, the file does not stay.
    let exists = false;
    try {
      const { data, error: lookup } = await sb.auth.admin.getUserById(owner);
      exists = !lookup && Boolean(data?.user);
    } catch {
      exists = false;
    }
    if (exists) return;
    const { error: removal } = await bucket.remove([path]);
    if (removal) console.error(`Saved audio left behind for account ${owner}:`, removal.message);
  } catch (e) {
    console.warn("Saved audio write failed:", e);
  }
}

/** Keep new audio for a signed-in account, without making the reader wait where the runtime allows. */
export async function keepSavedAudio(owner: string | null, hash: string, audio: ArrayBuffer): Promise<void> {
  if (!owner) return;
  const work = store(owner, hash, audio);
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(work);
  else await work;
}

/**
 * Remove every file in one account's folder of a bucket. True only when a listing shows the
 * folder is empty: a list or remove that fails is retried, and after three failures the
 * answer is false.
 */
export async function eraseFolder(sb: Client, bucketName: string, folder: string): Promise<boolean> {
  const bucket = sb.storage.from(bucketName);
  for (let round = 0, failures = 0; round < 500 && failures < 3; round++) {
    try {
      const { data, error } = await bucket.list(folder, { limit: PAGE });
      if (error || !data) throw new Error(error?.message ?? "list returned nothing");
      if (data.length === 0) return true;
      const removed = await bucket.remove(data.map((file: { name: string }) => `${folder}/${file.name}`));
      if (removed.error || !removed.data?.length) throw new Error(removed.error?.message ?? "nothing was removed");
    } catch (e) {
      failures++;
      console.error(`Files in ${bucketName}/${folder} not yet removed:`, e instanceof Error ? e.message : e);
      await new Promise((resolve) => setTimeout(resolve, 200 * failures));
    }
  }
  return false;
}

export function eraseAccountAudio(sb: Client, userId: string): Promise<boolean> {
  return eraseFolder(sb, AUDIO_BUCKET, accountAudioFolder(userId));
}
