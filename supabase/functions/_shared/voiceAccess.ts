// Who the server reading voice is for (docs/PRICING.md "Narration"): paid status, linked and
// school accounts, and the server's admins. Everyone else gets a plain
// refusal, which the app turns into the browser voice.
import type { PaidCaller } from "./paidCallGuard.ts";
import { adminUserIds } from "./paidCallGuardDeno.ts";
import { planIsPremium } from "./premiumPlan.ts";

export const SERVER_VOICE_CODE = "SERVER_VOICE_NOT_IN_PLAN";

/** null = go ahead; a Response = return it. */
export async function refuseServerVoice(caller: PaidCaller): Promise<Response | null> {
  if (caller.kind === "service") return null;
  if (caller.kind === "user" && (adminUserIds().includes(caller.id) || await planIsPremium(caller.id, "voice access"))) return null;
  return new Response(
    JSON.stringify({ success: false, useFallback: true, code: SERVER_VOICE_CODE, error: "The server reading voice is part of Premium." }),
    { status: 402, headers: { "Content-Type": "application/json" } },
  );
}
