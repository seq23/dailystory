// TEMPORARY: mutation proof on a runner. Removed by the next commit.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const EDGE = "src/test/edge/voice-to-text-lane.test.ts";
const UNIT = "src/test/guards/read-aloud-server-limit.test.ts";
const COACH = "src/test/guards/read-aloud-coach-voice.test.tsx";
const HANDLER = "supabase/functions/_shared/voiceToText.ts";
const INDEX = "supabase/functions/voice-to-text/index.ts";
const SPEECH = "supabase/functions/_shared/schoolSpeech.ts";
const UI = "src/components/ReadAloudCoach.tsx";
const SUBS = "src/test/guards/subprocessors-page.test.tsx";
const DATA = "src/data/subprocessors.ts";
const CMDS = "src/test/guards/story-voice-commands.test.tsx";
const PHRASES = "supabase/functions/_shared/storyVoiceCommands.ts";

const vitest = (file) => spawnSync("npx", ["vitest", "run", file], { encoding: "utf8", maxBuffer: 1 << 26 });
const tally = (r) => ((r.stdout + r.stderr).replace(/\u001b\[[0-9;]*m/g, "").match(/Tests\s+.*/g) ?? []).join("; ");

let bad = 0;
const check = (label, r, wantRed) => {
  const red = r.status !== 0;
  if (red !== wantRed) bad += 1;
  if (red && !wantRed) console.log((r.stdout + r.stderr).replace(/\u001b\[[0-9;]*m/g, "").split("\n").filter((l) => /FAIL |Error/.test(l)).slice(0, 30).join("\n"));
  console.log(`MUTATION | ${label} | ${red ? "RED" : "green"} | ${tally(r)}`);
};

check("baseline edge", vitest(EDGE), false);
check("baseline unit", vitest(UNIT), false);
check("baseline coach", vitest(COACH), false);
check("baseline subprocessors", vitest(SUBS), false);
check("baseline voice commands", vitest(CMDS), false);

const mutate = (label, file, from, to, test) => {
  const before = readFileSync(file, "utf8");
  if (before.split(from).length !== 2) throw new Error(`${label}: text not found exactly once`);
  writeFileSync(file, before.replace(from, () => to));
  try {
    check(label, vitest(test), true);
  } finally {
    writeFileSync(file, before);
  }
};

const branch = 'catch(() => "school")) !== "family") {';
mutate("school accounts go to OpenAI again", HANDLER, branch, 'catch(() => "school")) === "never") {', EDGE);
mutate("a failed lane check counts as family", HANDLER, branch, 'catch(() => "family")) !== "family") {', UNIT);
mutate("a failed school hearing falls back to OpenAI", HANDLER,
  'return json({ error: HEARING_UNAVAILABLE_MESSAGE, code: HEARING_UNAVAILABLE_CODE }, 503, { "Retry-After": "60" });', "", EDGE);
mutate("the live function calls every account family", INDEX, "lane: privacyLaneForRequest,", 'lane: async () => "family",', EDGE);
// Guests have two locks (both older than this change): the function's allowGuests and the
// guard's empty guest allowance. Both come off for the test to go red.
{
  const GUARD = "supabase/functions/_shared/paidCallGuard.ts";
  const before = readFileSync(GUARD, "utf8");
  const lock = 'caller.kind === "guest" && L.guest.length === 0';
  if (before.split(lock).length !== 2) throw new Error("guest lock: text not found exactly once");
  writeFileSync(GUARD, before.replace(lock, "false"));
  try {
    mutate("guests are let in (both locks off)", INDEX, "allowGuests: false", "allowGuests: true", EDGE);
  } finally {
    writeFileSync(GUARD, before);
  }
}
mutate("family accounts moved to Workers AI too", HANDLER, branch, 'catch(() => "school")) !== "never") {', EDGE);
mutate("an answer with no transcript counts as heard", SPEECH,
  'if (body?.success === false || typeof body?.result?.text !== "string") throw new Error("Workers AI gave no transcript");\n  return {\n    text: body.result.text.trim(),\n    segments: Array.isArray(body.result.segments)',
  'return {\n    text: String(body?.result?.text ?? "").trim(),\n    segments: Array.isArray(body?.result?.segments)', EDGE);
mutate("the coach ignores the could-not-hear answer", UI,
  'if (body?.code === HEARING_UNAVAILABLE_CODE) return { kind: "hearing", count: null };', "", COACH);

mutate("the OpenAI line stops saying which accounts", DATA, "Voice clips (home accounts only, never linked or school accounts)", "Voice clips", SUBS);
mutate("the Workers AI line stops saying the clip never goes to OpenAI", DATA, "and the clip is not sent to OpenAI", "", SUBS);
mutate("the Urdu next-page forms speech-to-text writes are dropped again", PHRASES, "'آگے', 'اگلے صفحہ', 'اگلے صفحے',", "'آگے',", CMDS);
mutate("the Urdu previous-page forms are dropped again", PHRASES, "'واپس', 'پچھلے صفحہ', 'پچھلے صفحے',", "'واپس',", CMDS);
console.log(`MUTATION | unexpected results: ${bad}`);
process.exit(bad ? 1 : 0);
