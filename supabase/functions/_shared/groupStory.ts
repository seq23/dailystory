// "Read to a group" (/schools/read): one story for a whole room, with no account and no names.
// The browser sends a topic id, a grade and a random retry id. Nothing else it sends is read: the
// hero, the prompt and the lane are decided here. The story is written on the school privacy lane
// (./storyTextProvider.ts) and saved to no child, profile, session or quiz.
// Guard: src/test/guards/group-story-server.test.ts.

import { GRADES, promptReadingLevelForGrade, GRADE_PROFILES, type Grade } from "./grades.ts";
import { GROUP_TOPICS, type GroupTopic } from "./groupTopics.ts";
import { completePagesOf, storyTextProblem, stripPageMarkers } from "./storyOutputCheck.ts";
import { chatCompletionWithFallback } from "./storyTextProvider.ts";

export const GROUP_PAGES = 8;
const MIN_PAGES = 6;
const MAX_PAGES = 10;
/** A page longer than this does not fit a projector at 40 px type, so it is not used. */
export const GROUP_MAX_PAGE_WORDS = 90;
/** The browser gives up at 45 s. */
export const GROUP_BUDGET_MS = 40_000;

/** Words a page, sized for large type on one screen. */
export function groupPageWords(grade: Grade): [number, number] {
  if (grade === "PreK" || grade === "K") return [12, 25];
  if (grade === "1") return [20, 35];
  if (grade === "2" || grade === "3") return [35, 55];
  if (grade === "4" || grade === "5") return [45, 65];
  return [55, 75];
}

/** The only two things read from the request. Anything off the lists is refused. */
export function parseGroupRequest(group: unknown): { topic: GroupTopic; level: Grade } | null {
  const { topic, level } = (group ?? {}) as { topic?: unknown; level?: unknown };
  if (typeof topic !== "string" || !Object.prototype.hasOwnProperty.call(GROUP_TOPICS, topic)) return null;
  if (typeof level !== "string" || !(GRADES as readonly string[]).includes(level)) return null;
  return { topic: topic as GroupTopic, level: level as Grade };
}

export function groupStoryBody(topic: GroupTopic, level: Grade): Record<string, unknown> {
  const [min, max] = groupPageWords(level);
  return {
    messages: [
      {
        role: "system",
        content:
          "You write stories that a grown-up reads aloud from a shared screen to a room of children of mixed ages. " +
          "Every story is gentle, kind and safe for a school or a library: no violence, death, injury, frightening " +
          "scenes, romance, politics, religion, brands, or real people.",
      },
      {
        role: "user",
        content:
          `Write one complete story about ${GROUP_TOPICS[topic]}.\n` +
          `Reading level: ${promptReadingLevelForGrade(level)}. Sentences: ${GRADE_PROFILES[level].sentenceComplexity}.\n` +
          "The heroes are the Reading Crew, a group of friends who work things out together. " +
          "Do not give any crew member a personal name; write \"one of the crew\" or describe them.\n" +
          `Write exactly ${GROUP_PAGES} pages of ${min} to ${max} words each.\n` +
          "The first line is TITLE: followed by a short title. Then the pages, separated by a line that holds only ***. " +
          "No page numbers, headings or notes. Each page ends with a finished sentence. " +
          "End the last page at a calm moment that leaves the listeners wondering what happens next. Do not write \"The End\".",
      },
    ],
    max_completion_tokens: 3000,
  };
}

const wordsIn = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Title and pages from an answer; null when the answer has no usable set of pages. */
export function parseGroupStory(content: string, finishReason?: string | null): { title: string; pages: string[] } | null {
  let text = content ?? "";
  if (finishReason === "length") {
    const kept = completePagesOf(text, MIN_PAGES);
    if (!kept) return null;
    text = kept;
  } else if (storyTextProblem(stripPageMarkers(text), finishReason)) {
    return null;
  }
  let title = "";
  const titled = text.match(/^\s*\*{0,2}\s*TITLE\s*:\s*\*{0,2}\s*(.+?)\s*\*{0,2}\s*$/im);
  if (titled) {
    title = titled[1].slice(0, 80);
    text = text.replace(titled[0], "");
  }
  const pages = stripPageMarkers(text).split(/\s*\*{3}\s*/).map((p) => p.trim()).filter(Boolean);
  if (pages.length < MIN_PAGES || pages.length > MAX_PAGES) return null;
  if (pages.some((p) => wordsIn(p) > GROUP_MAX_PAGE_WORDS)) return null;
  return { title, pages };
}

export interface GroupStoryDeps {
  /** The account's own story allowance (./freeStoryAllowance.ts), asked with a body built here. */
  allowance: (body: { config: { sessionId: string } }) => Promise<{ allowed: boolean }>;
  /** The allowance's own refusal. */
  refuse: (allowance: { allowed: boolean }) => Response;
  /** Runs the writing, so a page is counted only when one comes out. */
  write?: (allowance: { allowed: boolean }, run: () => Promise<Response>) => Promise<Response>;
  generate?: typeof chatCompletionWithFallback;
  now?: () => number;
}

const RETRY_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Called only after the paid-call guard (./paidCallGuard.ts) has let the caller through. */
export async function groupStoryResponse(
  requestBody: { group?: unknown; config?: { sessionId?: unknown } },
  headers: Record<string, string>,
  deps: GroupStoryDeps,
): Promise<Response> {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });

  const asked = parseGroupRequest(requestBody.group);
  if (!asked) return json(400, { success: false, error: "Unknown topic or level" });

  // Only the retry id is read from the client's config: a session type or an existing story sent
  // by the client would otherwise stop the story counting toward a free account's allowance.
  const sent = requestBody.config?.sessionId;
  const sessionId = typeof sent === "string" && RETRY_ID.test(sent) ? sent : crypto.randomUUID();
  const allowance = await deps.allowance({ config: { sessionId } });
  if (!allowance.allowed) return deps.refuse(allowance);

  const run = async () => {
    const now = deps.now ?? Date.now;
    try {
      const result = await (deps.generate ?? chatCompletionWithFallback)(groupStoryBody(asked.topic, asked.level), {
        lane: "school",
        deadline: now() + GROUP_BUDGET_MS,
        accept: (content, finishReason) => (parseGroupStory(content, finishReason) ? null : "not a whole group story"),
      });
      if (result.response.ok) {
        const choice = (await result.response.json())?.choices?.[0];
        const story = parseGroupStory(String(choice?.message?.content ?? ""), choice?.finish_reason);
        if (story) return json(200, { success: true, ...story });
      }
    } catch (error) {
      console.error("Group story failed:", error instanceof Error ? error.name : "error");
    }
    return json(503, { success: false, error: "No story could be written just now" });
  };
  return deps.write ? deps.write(allowance, run) : run();
}
