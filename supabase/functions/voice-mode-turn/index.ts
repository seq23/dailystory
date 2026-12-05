// Voice mode on Cloudflare, one turn per request: the handler and its rules are in
// ../_shared/voiceMode.ts. This file wires the live parts. Signed-in readers only (a child's
// voice clip, as voice-to-text); the app sends linked and school accounts here, never to
// ElevenLabs (../elevenlabs-agent-signed-url answers them { mode: "cloudflare" }).
import { serve } from "../_shared/serve.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { logCost } from "../_shared/costLogger.ts";
import { guardCallWithCors, chargeCall } from "../_shared/paidCallGuardDeno.ts";
import { handleVoiceModeTurn, VOICE_MODE_MAX_BODY_BYTES } from "../_shared/voiceMode.ts";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-t2r-guest",
  "Access-Control-Allow-Methods": "POST, OPTIONS, HEAD",
  "Access-Control-Max-Age": "600",
  "Vary": "Origin, Access-Control-Request-Headers",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method === "HEAD" && new URL(req.url).pathname.endsWith("/health")) {
    return new Response(null, { status: 200, headers: { ...corsHeaders, "x-health": "true", "Cache-Control": "no-store" } });
  }
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return handleVoiceModeTurn(req, {
    guard: (r) => guardCallWithCors(r, "voice-mode-turn", corsHeaders, { allowGuests: false, maxBodyBytes: VOICE_MODE_MAX_BODY_BYTES, signInFor: "to talk with your reading helper" }),
    charge: (caller) => chargeCall(caller, "voice-mode-turn"),
    readBody: (r) => r.json(),
    env: (n) => Deno.env.get(n),
    logCost: (entry) => logCost(sb, entry),
    cors: corsHeaders,
  });
});
