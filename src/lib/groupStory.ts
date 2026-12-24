// "Read to a group" (/schools/read), the browser side. The request carries a topic id, a grade and a
// random retry id, and nothing about any person. The answer is kept in this tab only, so Back and
// refresh do not lose the room's story; it is never written to a child, profile, session or quiz.
import { supabase } from "@/integrations/supabase/client";
import { GRADES, type Grade } from "@/lib/grades";
import {
  GROUP_DEFAULT_GRADE,
  GROUP_TOPIC_IDS,
  type GroupTopic,
} from "../../supabase/functions/_shared/groupTopics";

export { GROUP_TOPIC_IDS, type GroupTopic };

export const GROUP_PATH = "/schools/read";
/** After this the backup story is shown: the leader has a room waiting. */
export const GROUP_WAIT_MS = 45_000;
const STORAGE_KEY = "t2r_group_reading";

export interface GroupStory {
  title: string;
  pages: string[];
  backup?: boolean;
}

export interface GroupReading {
  topic: GroupTopic;
  level: Grade;
  /** Sent again after a failure or a refresh, so one story is not counted twice. */
  retryId?: string;
  story?: GroupStory;
  /** 0 is the title card, 1 to pages.length the story, pages.length + 1 the ending. */
  page: number;
}

const isStory = (value: unknown): value is GroupStory => {
  const story = value as GroupStory | null;
  return (
    !!story &&
    typeof story.title === "string" &&
    Array.isArray(story.pages) &&
    story.pages.length >= 6 &&
    story.pages.length <= 10 &&
    story.pages.every((page) => typeof page === "string" && page.trim().length > 0)
  );
};

/** The whole story, or null for any failure: refused, slow, offline or half an answer. */
export async function fetchGroupStory(topic: GroupTopic, level: Grade, retryId: string): Promise<GroupStory | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      supabase.functions.invoke("generate-adaptive-story", {
        body: { group: { topic, level }, config: { sessionId: retryId }, userName: "x" },
      }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), GROUP_WAIT_MS * 100);
      }),
    ]);
    const data = answer && !answer.error ? answer.data : null;
    return data?.success === true && isStory(data) ? { title: data.title, pages: data.pages } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function readGroupReading(): GroupReading {
  const fresh: GroupReading = { topic: GROUP_TOPIC_IDS[0], level: GROUP_DEFAULT_GRADE, page: 0 };
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null") as Partial<GroupReading> | null;
    if (!saved) return fresh;
    const story = saved.story as GroupStory | undefined;
    const page = story && Number.isInteger(saved.page) ? Math.min(Math.max(saved.page!, 0), story.pages.length + 1) : 0;
    return {
      topic: GROUP_TOPIC_IDS.includes(saved.topic as GroupTopic) ? (saved.topic as GroupTopic) : fresh.topic,
      level: (GRADES as readonly string[]).includes(saved.level as string) ? (saved.level as Grade) : fresh.level,
      retryId: typeof saved.retryId === "string" ? saved.retryId : undefined,
      story,
      page,
    };
  } catch {
    return fresh;
  }
}

export function saveGroupReading(reading: GroupReading): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(reading));
  } catch {
    // Private mode or a full store: the story still reads, it just does not survive a refresh.
  }
}
