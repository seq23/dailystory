// End-of-story comprehension quiz (26 Oct 2026).
//
// Before: one call to a gateway model banned for children's services, the child's
// name sent as is, no check of what came back, and a 500 when the gateway was down.
// Now: the same route as the story pages (../_shared/storyTextProvider.ts: Workers AI,
// then the paid OpenAI API, each called directly), names masked before they leave, every question checked against the story
// (../_shared/quiz.ts), and a quiz written from the story text itself when no model
// gives a usable one. A Premium reader always gets a quiz; the answer says where it came
// from. Quizzes are part of Premium, decided here from the signed-in account: a free
// account or a guest is refused before the story is sent to any model.
// Guard: src/test/guards/story-quiz.test.ts.
import { serve } from "../_shared/serve.ts";
import { chatCompletionWithFallback, STORY_TEXT_MODEL } from "../_shared/storyTextProvider.ts";
import { privacyLaneForRequest } from "../_shared/privacyLane.ts";
import { adminUserIds, chargeCall, identifyCaller } from "../_shared/paidCallGuardDeno.ts";
import { planStanding } from "../_shared/premiumPlan.ts";
import {
  buildQuizMessages,
  finalizeQuiz,
  parseQuizJson,
  quizShapeForGrade,
  storySeed,
  quizAnswerProblem,
  QUIZ_STORY_MAX_CHARS,
} from "../_shared/quiz.ts";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-t2r-guest",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const withCors = (res: Response) => {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Paid call: a signed-in user or a guest pass, never the anon key alone (../_shared/paidCallGuard.ts).
  const caller = await identifyCaller(req, { signInFor: 'to play the story quiz' });
  if (caller instanceof Response) return withCors(caller);

  // Premium only, from the account itself: nothing the browser says about its plan is read.
  const standing = caller.kind === "service" || (caller.kind === "user" && adminUserIds().includes(caller.id))
    ? "premium"
    : caller.kind === "user" ? await planStanding(caller.id, "story quiz") : "free";
  if (standing === "free") return json({ error: "Quizzes are part of Premium.", code: "QUIZ_NOT_IN_PLAN" }, 402);
  if (standing === "unknown") {
    return json({ error: "We could not check your plan. Please try again.", code: "PLAN_UNKNOWN" }, 503);
  }
  const limited = await chargeCall(caller, 'generate-quiz');
  if (limited) return withCors(limited);

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const storyText = typeof body.storyText === "string" ? body.storyText.replace(/\s+/g, " ").trim() : "";
  if (storyText.length < 20) return json({ error: "Invalid story text" }, 400);

  const story = storyText.slice(0, QUIZ_STORY_MAX_CHARS);
  const practiceWords = Array.isArray(body.practiceWords) ? (body.practiceWords as unknown[]).filter((w): w is string => typeof w === "string") : [];
  const shape = quizShapeForGrade(body.grade, body.age, storySeed(story), practiceWords);
  const privateNames = [body.childName, body.displayName]
    .filter((n): n is string => typeof n === "string" && n.trim().length >= 2)
    .slice(0, 4);

  // School children: no-training/no-retention routes only; none answering → the story-text quiz.
  const lane = await privacyLaneForRequest(req, body);
  let raw: unknown = null;
  let provider = "none";
  try {
    const { response, provider: p, attempts } = await chatCompletionWithFallback(
      {
        model: STORY_TEXT_MODEL,
        messages: buildQuizMessages(story, shape),
        max_tokens: 1800,
        temperature: 0.4,
      },
      // Output check: planning, cut-off or non-quiz JSON → one more try, then the story-text quiz (../_shared/quiz.ts).
      { privateNames, lane, accept: (content, finishReason) => quizAnswerProblem(content, finishReason) },
    );
    console.log("generate-quiz provider", { provider: p, attempts: attempts.map((a) => `${a.provider} ${a.model ?? ""} ${a.status ?? "-"}`) });
    if (response.ok) {
      const data = await response.json();
      raw = parseQuizJson(data?.choices?.[0]?.message?.content ?? "");
      provider = p;
    }
  } catch (e) {
    console.error("generate-quiz: text chain failed", e instanceof Error ? e.message : String(e));
  }

  const { questions, source } = finalizeQuiz(raw, story, shape);
  if (!questions.length) return json({ error: "Story too short for a quiz", questions: [], source }, 422);
  return json({ questions, source, provider: source === "fallback" ? "story-text" : provider, grade: shape.grade });
});
