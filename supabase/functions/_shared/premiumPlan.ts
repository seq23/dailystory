// Does this account have Premium? Paid status, a Premium override (linked accounts) or a
// school account. One answer for everything Premium includes: the server reading voice,
// quizzes and saved pictures.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4?target=deno";
import { hasPaidAccess } from "./readAloudAllowance.ts";

/** "unknown": a lookup could not be read, so this is neither a yes nor a confirmed no. */
export type PlanStanding = "premium" | "free" | "unknown";

export async function planStanding(userId: string, what: string): Promise<PlanStanding> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    console.error(`${what}: database settings missing`);
    return "unknown";
  }
  const db = createClient(url, key, { auth: { persistSession: false } });
  let unread = false;
  try {
    const { data, error } = await db.from("subscribers")
      .select("subscribed, subscription_end, override_premium, override_end")
      .eq("user_id", userId).maybeSingle();
    if (error) throw new Error(error.message);
    if (hasPaidAccess(data)) return "premium";
  } catch (e) {
    unread = true;
    console.error(`${what}: paid status not readable`, (e as Error)?.message ?? String(e));
  }
  try {
    // p_child stays null: the account's own standing, never a child the browser names.
    const { data, error } = await db.rpc("institution_ai_lane", { p_user: userId, p_child: null });
    if (error) throw new Error(error.message);
    if (data === "school") return "premium";
  } catch (e) {
    unread = true;
    console.error(`${what}: school status not readable`, (e as Error)?.message ?? String(e));
  }
  return unread ? "unknown" : "free";
}

/** A lookup that cannot be read is not a yes; it is logged and the answer is no. */
export async function planIsPremium(userId: string, what: string): Promise<boolean> {
  return (await planStanding(userId, what)) === "premium";
}
