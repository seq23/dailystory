// Model measurement for the children's text chain, run by hand only (it calls real models
// and costs a few cents): it skips unless LIVE_TEXT_MEASURE is set. Each real edge function
// runs through ./harness.ts in "live" mode on the same TEST children, and the app's own checks
// (livePageProblem, quizAnswerProblem, storyTextProblem, inside each function) decide what
// is accepted. Results go to LIVE_TEXT_MEASURE (a JSON file) for reading.
//   OpenAI candidate:  LIVE_TEXT_MEASURE=out.json LIVE_OPENAI_MODEL=<id> [LIVE_OPENAI_EXTRA='{"reasoning_effort":"none"}'] vitest run src/test/edge/text-model-measure.test.ts
//   Workers AI:        LIVE_TEXT_MEASURE=out.json LIVE_WORKERS_AI=1 vitest run src/test/edge/text-model-measure.test.ts
// Keys come from the environment (OPENAI_API_KEY, or CLOUDFLARE_WORKERS_AI_TOKEN + CLOUDFLARE_ACCOUNT_ID).
import { describe, it } from "vitest";
import { writeFileSync } from "node:fs";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor } from "./harness";

const OUT = process.env.LIVE_TEXT_MEASURE;
const USER_TOKEN = tokenFor("authenticated", "user-1");
const post = (fn: string, body: unknown) =>
  new Request(`https://project.supabase.test/functions/v1/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${USER_TOKEN}` },
    body: JSON.stringify(body),
  });

const story = (name: string, age: number, gender: string, grade: number, ask: string) => ({
  bundle: {
    sessionId: `measure-${name}`,
    storyContent: `Write page 1. Character Info: ${JSON.stringify({ name, age, gender })}\nSpecial request: ${ask}`,
    avatarData: {},
    systemSettings: { gradeLevel: grade, complianceTarget: 90 },
  },
  config: { sessionType: "premium", pageNumber: 1, sessionId: `measure-${name}` },
});

/** TEST children only: invented names, no real child. */
const CASES: Array<{ label: string; fn: string; body: unknown }> = [
  { label: "story 1 (TEST Zephyrine, 7, dragon egg)", fn: "generate-adaptive-story", body: story("Zephyrine", 7, "girl", 1, "a story where Zephyrine finds a dragon egg") },
  { label: "story 2 (TEST Quillon, 9, firefly)", fn: "generate-adaptive-story", body: story("Quillon", 9, "boy", 3, "Quillon meets a firefly who lost its light") },
  { label: "story 3 (TEST Marisol, 6, kitten)", fn: "generate-adaptive-story", body: story("Marisol", 6, "girl", 1, "Marisol helps a lost kitten find home in the rain") },
  { label: "story 4 (TEST Dashiell, 8, robot)", fn: "generate-adaptive-story", body: story("Dashiell", 8, "boy", 2, "Dashiell teaches a robot to dance") },
  { label: "quiz", fn: "generate-quiz", body: { storyText: "Zephyrine and her brother Quillon found a shiny dragon egg under the old oak tree. They carried it home in a blanket. That night the egg began to glow, and a tiny dragon peeked out and sneezed a puff of warm smoke.", grade: 1, childName: "Zephyrine" } },
  { label: "spelling", fn: "correct-spelling", body: { text: "Zephyrine and her brothr Quillon went to the parc and saw a dragun", gradeLevel: "2" } },
  { label: "translate", fn: "translate-universal", body: { text: "Zephyrine quiere un cuento sobre Quillon y un dragón que vive en la luna", targetLanguage: "en", mode: "to-english" } },
  { label: "define", fn: "word-dictionary", body: { word: "enormous", userLevel: "easy", userLanguage: "en" } },
];


describe.skipIf(!OUT)("text model measurement (live, by hand)", () => {
  it("runs every case once and writes the results", async () => {
    const model = process.env.LIVE_OPENAI_MODEL;
    const extra = JSON.parse(process.env.LIVE_OPENAI_EXTRA || "{}");
    const wai = !!process.env.LIVE_WORKERS_AI;
    const results = [];
    for (const c of CASES) {
      const s = edgeState();
      s.env = {
        ...ENV,
        CLOUDFLARE_WORKERS_AI_TOKEN: wai ? process.env.CLOUDFLARE_WORKERS_AI_TOKEN ?? "" : "",
        CLOUDFLARE_ACCOUNT_ID: wai ? process.env.CLOUDFLARE_ACCOUNT_ID ?? "" : "",
        OPENAI_API_KEY: wai ? "" : process.env.OPENAI_API_KEY ?? "",
      };
      s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
      s.rpc = { paid_call_hit: null, institution_ai_lane: "family" };
      s.tables = { subscribers: [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }] };
      const t0 = Date.now();
      const run = await runFunction(c.fn, post(c.fn, c.body), "live", undefined, (url, body) => {
        if (!model || new URL(url).host !== "api.openai.com") return body;
        return JSON.stringify({ ...JSON.parse(body), model, ...extra });
      });
      results.push({
        label: c.label,
        ms: Date.now() - t0,
        status: run.response.status,
        modelCalls: run.outbound.filter((o) => /api\.(openai|cloudflare)\.com/.test(o.url)).map((o) => JSON.parse(o.body).model),
        rejected: run.logs.filter((l) => /Model answer rejected/.test(l)).map((l) => l.slice(0, 300)),
        errors: run.logs.filter((l) => /^(error|warn)/.test(l)).map((l) => l.slice(0, 300)),
        text: run.text.slice(0, 2500),
      });
    }
    writeFileSync(OUT as string, JSON.stringify({ model: wai ? "workers-ai" : model, extra, results }, null, 2));
  }, 600_000);
});
