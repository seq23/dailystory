#!/usr/bin/env node
// Counts saved read-aloud audio that no account owns (docs/privacy/saved-audio.md):
//  - audio/<hash>.mp3: written before audio was kept per account. It can say a child's name
//    and cannot be traced to anyone.
//  - users/<account id>/: left behind by an account that no longer exists.
// Counting is the default. REMOVAL IS SWITCHED OFF: turning REMOVAL_ENABLED on is the owner's
// decision, and it then still takes --execute.
//
//   SUPABASE_URL=https://<ref>.supabase.co node scripts/privacy/saved-audio-sweep.mjs
//   (the service role key is read from DAILYSTORY_SUPABASE_SERVICE_ROLE_KEY)
import { pathToFileURL } from "node:url";

export const REMOVAL_ENABLED = false;
const BUCKET = "tts-cache";
const PAGE = 1000;
const SAVED_FILE = /^[0-9a-f]{64}\.mp3$/;
const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Everything directly inside a folder. A listing that fails stops the run: a count of an
// unreadable folder is not zero.
async function listAll(bucket, folder) {
  const all = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await bucket.list(folder, { limit: PAGE, offset });
    if (error || !data) throw new Error(`could not list ${folder}: ${error?.message ?? "no answer"}`);
    all.push(...data);
    if (data.length < PAGE) return all;
  }
}

export async function sweep(sb, { execute = false, enabled = REMOVAL_ENABLED } = {}) {
  const bucket = sb.storage.from(BUCKET);
  const shared = await listAll(bucket, "audio");
  const old = shared.filter((f) => SAVED_FILE.test(f.name)).map((f) => `audio/${f.name}`);
  const report = { old: old.length, unrecognised: shared.length - old.length, orphanAccounts: 0, orphanFiles: 0, unchecked: 0, removed: 0 };

  const orphans = [];
  for (const entry of await listAll(bucket, "users")) {
    if (!ACCOUNT_ID.test(entry.name)) {
      report.unrecognised++;
      continue;
    }
    const { data, error } = await sb.auth.admin.getUserById(entry.name);
    if (data?.user) continue;
    // Only a clear "no such account" counts. Any other answer keeps the files.
    if (error?.status !== 404) {
      report.unchecked++;
      continue;
    }
    const files = (await listAll(bucket, `users/${entry.name}`)).filter((f) => SAVED_FILE.test(f.name));
    report.orphanAccounts++;
    report.orphanFiles += files.length;
    orphans.push(...files.map((f) => `users/${entry.name}/${f.name}`));
  }

  if (!execute || !enabled) return report;
  const doomed = [...old, ...orphans];
  for (let i = 0; i < doomed.length; i += PAGE) {
    const { data, error } = await bucket.remove(doomed.slice(i, i + PAGE));
    if (error) throw new Error(`removal stopped after ${report.removed} files: ${error.message}`);
    report.removed += data?.length ?? 0;
  }
  if (report.removed < doomed.length) throw new Error(`only ${report.removed} of ${doomed.length} files were removed`);
  return report;
}

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.DAILYSTORY_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and DAILYSTORY_SUPABASE_SERVICE_ROLE_KEY are needed");
  const { createClient } = await import("@supabase/supabase-js");
  const execute = process.argv.includes("--execute");
  const report = await sweep(createClient(url, key, { auth: { persistSession: false } }), { execute });
  console.log(JSON.stringify(report));
  if (!REMOVAL_ENABLED) console.log("Counted only: removal is switched off.");
  else if (!execute) console.log("Counted only: add --execute to remove.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`NAMED STOP [AUDIO_NOT_COUNTED] ${error.message}`);
    process.exit(1);
  });
}
