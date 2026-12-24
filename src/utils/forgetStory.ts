import { guestSession } from "@/utils/guestSession";

/**
 * The parent ended the session: nothing may bring that story back, not a reload,
 * not Back, not a return to the home page. This drops everything that resumes a
 * story in this tab. What the session-ended page quizzes on is not a resume source
 * and stays.
 */
export function forgetStory(): void {
  guestSession.clearAll();
  try {
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith("time2read_story_session_") || key.startsWith("premium.timer."))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // Storage refused (private mode): then nothing was kept either.
  }
}
