import { guestSession } from "@/utils/guestSession";

/**
 * Set when a session ends and cleared when a story is asked for. The router keeps a
 * history entry that says "reading", so Back or a reload can land on it after the end:
 * a reading screen then shows the screen before it, never a reader (which would write
 * a new story that nobody asked for).
 */
const ENDED_KEY = "t2r.storyEnded";
let endedInMemory = false; // storage refused (private mode)

function setEnded(ended: boolean): void {
  endedInMemory = ended;
  try {
    if (ended) sessionStorage.setItem(ENDED_KEY, "1");
    else sessionStorage.removeItem(ENDED_KEY);
  } catch {
    // Kept in memory above.
  }
}

export function storyEnded(): boolean {
  try {
    return sessionStorage.getItem(ENDED_KEY) === "1";
  } catch {
    return endedInMemory;
  }
}

/** A grown-up or child asked for a story: the reading screen may open again. */
export function storyAskedFor(): void {
  setEnded(false);
}

/**
 * The parent ended the session: nothing may bring that story back, not a reload,
 * not Back, not a return to the home page. This drops everything that resumes a
 * story in this tab. What the session-ended page quizzes on is not a resume source
 * and stays.
 */
export function forgetStory(): void {
  setEnded(true);
  guestSession.clearAll();
  try {
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith("time2read_story_session_") || key.startsWith("premium.timer."))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // Storage refused (private mode): then nothing was kept either.
  }
}
