// Who the server reading voice is for (docs/PRICING.md "Narration"): paid status, linked and
// school accounts, and the server's admins. Everyone else gets a plain
// refusal, which the app turns into the browser voice.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4?target=deno";
import type { PaidCaller } from "./paidCallGuard.ts";
import { adminUserIds } from "./paidCallGuardDeno.ts";
import { hasPaidAccess } from "./readAloudAllowance.ts";

export const SERVER_VOICE_CODE = "SERVER_VOICE_NOT_IN_PLAN";

/** A lookup that cannot be read is not a yes; it is logged and the reader hears the browser voice. */
async function planIncludesVoice(userId: string): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    console.error("voice access: database settings missing");
    return false;
  }
  const db = createClient(url, key, { auth: { persistSession: false } });
  try {
    const { data, error } = await db.from("subscribers")
      .select("subscribed, subscription_end, override_premium, override_end")
      .eq("user_id", userId).maybeSingle();
    if (error) throw new Error(error.message);
    if (hasPaidAccess(data)) return true;
  } catch (e) {
    console.error("voice access: paid status not readable", (e as Error)?.message ?? String(e));
  }
  try {
    // p_child stays null: the account's own standing, never a child the browser names.
    const { data, error } = await db.rpc("institution_ai_lane", { p_user: userId, p_child: null });
    if (error) throw new Error(error.message);
    return data === "school";
  } catch (e) {
    console.error("voice access: school status not readable", (e as Error)?.message ?? String(e));
    return false;
  }
}

/** null = go ahead; a Response = return it. */
export async function refuseServerVoice(caller: PaidCaller): Promise<Response | null> {
  if (caller.kind === "service") return null;
  if (caller.kind === "user" && (adminUserIds().includes(caller.id) || await planIncludesVoice(caller.id))) return null;
  return new Response(
    JSON.stringify({ success: false, useFallback: true, code: SERVER_VOICE_CODE, error: "The server reading voice is part of Premium." }),
    { status: 402, headers: { "Content-Type": "application/json" } },
  );
}
