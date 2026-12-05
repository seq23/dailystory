// Voice mode's front door: which service a reader talks to (her ruling 5 Dec 2026, time-2-read
// brain: voice mode stays on for every account; linked and school accounts move off ElevenLabs).
//  - Home accounts (the database says "family" for a signed-in user): ElevenLabs Conversational
//    AI, as before: a signed URL for the app's one configured agent.
//  - Linked and school accounts, and any account the database cannot confirm:
//    { mode: "cloudflare" }. ElevenLabs is not called and its key is not read; the app runs
//    voice mode on Cloudflare (../voice-mode-turn).
//  - Guest passes: "Please sign in" (401). A guest has no account to check, and a child's voice
//    clip needs a signed-in account (voice-to-text, R-KID-02; no voice commands for signed-out
//    readers, her ruling 22 Nov 2026). The app does not offer voice mode to them either.
// The ElevenLabs request passes the route door (../_shared/readAloudVoice.ts assertVoiceRoute),
// which refuses ElevenLabs on any lane but family. Guards: src/test/guards/voice-mode.test.ts,
// src/test/edge/voice-mode-turn.test.ts.
import { serve } from "../_shared/serve.ts";
import { handleHealthAndCors } from "../_shared/healthCors.ts";
import { guardCallWithCors } from "../_shared/paidCallGuardDeno.ts";
import { privacyLaneForRequest, type PrivacyLane } from "../_shared/privacyLane.ts";
import { VOICE_MODE_ROUTE, voiceFetch } from "../_shared/readAloudVoice.ts";
import { HELPER_FIRST_MESSAGE } from "../_shared/voiceModePrompt.ts";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-t2r-guest",
  "Access-Control-Max-Age": "600",
  "Vary": "Origin, Access-Control-Request-Headers",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

serve(async (req) => {
  const healthResponse = handleHealthAndCors(req);
  if (healthResponse) return healthResponse;

  // Signed-in accounts only: a guest pass or the anon key is refused (../_shared/paidCallGuard.ts).
  const { caller, refused } = await guardCallWithCors(req, "elevenlabs-agent-signed-url", corsHeaders, { allowGuests: false, signInFor: "to talk with your reading helper" });
  if (refused) return refused;

  // Only a signed-in account the database confirms as a home account is "family"; the lookup
  // fails closed to school. The service key is school.
  const lane: PrivacyLane = caller.kind === "user" ? await privacyLaneForRequest(req, {}) : "school";
  if (VOICE_MODE_ROUTE[lane] !== "elevenlabs") {
    return json(200, { mode: "cloudflare", greeting: HELPER_FIRST_MESSAGE });
  }

  try {
    const apiKey = Deno.env.get("ELEVENLABS_API_KEY");
    // Only the app's own agent: an agent id from the browser is ignored.
    const agentId = (Deno.env.get("ELEVENLABS_AGENT_ID") || "").trim();
    if (!apiKey || !agentId) throw new Error("voice mode is not configured");
    const endpoint = `https://api.elevenlabs.io/v1/convai/conversation/get_signed_url?agent_id=${encodeURIComponent(agentId)}`;
    const resp = await voiceFetch(lane, endpoint, { method: "GET", headers: { "xi-api-key": apiKey } });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || typeof data?.signed_url !== "string") {
      console.error("ElevenLabs signed URL refused", resp.status);
      throw new Error(`Failed to get signed URL (${resp.status})`);
    }
    return json(200, { mode: "elevenlabs", signed_url: data.signed_url });
  } catch (error) {
    return json(500, { error: (error as Error).message });
  }
});
