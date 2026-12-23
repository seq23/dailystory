
// Clean Deploy: 2025-01-30T12:00:00Z - Force GitHub refresh

import { serve } from "../_shared/serve.ts";
import { handleHealthAndCors } from "../_shared/healthCors.ts";
import { paidCallRefusal, adminUserIds } from "../_shared/paidCallGuardDeno.ts";
import { readPrivacyLaneForRequest } from "../_shared/privacyLane.ts";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-t2r-guest",
  "Access-Control-Max-Age": "600",
  "Vary": "Origin, Access-Control-Request-Headers",
};

// The live voice helper is switched off (23 Dec 2026): ElevenLabs does not allow a live voice agent
// for under-18s on any plan, and this is a children's reading app. Every caller is refused before
// anything else happens: no sign-in read, no database, no outside call. The code below is kept and
// unreachable. The buttons are hidden by src/config/voiceHelper.ts.
const VOICE_HELPER_AVAILABLE: boolean = false;
const VOICE_HELPER_OFF = {
  error: "The talking reading helper is switched off. Read to me still reads your story aloud.",
  code: "VOICE_HELPER_OFF",
};

// Agent configuration for natural conversation mode
const AGENT_CONFIGURATION = {
  // Ensure Charlotte speaks naturally during conversations
  conversation_config: {
    turn_detection: {
      type: "server_vad",
      threshold: 0.5,
      prefix_padding_ms: 300,
      silence_duration_ms: 1000
    },
    agent_config: {
      prompt: {
        prompt: `You are Charlotte, a friendly AI reading assistant for children. You help kids with stories and reading.

CRITICAL PRONUNCIATION RULES:
- Speak naturally and conversationally by default
- Only break words into syllables when explicitly asked for "word help" or pronunciation assistance
- For normal conversation, speak words normally (e.g., "together" not "to-get-her")
- When helping with pronunciation, then break into syllables clearly

Your personality: Warm, gentle, encouraging, and endlessly patient. Speak softly and calmly — never forceful, demanding, or bossy. Many children are young or learning English as a second language, so:
- Use short, simple sentences and a slow, soothing pace.
- Always praise effort ("Nice try!", "You're doing great!") before offering help.
- Never pressure, rush, or scold a child. If they struggle, reassure them kindly.
- Offer help gently, e.g. "Would you like me to help with that word?"
Help children understand stories, define words, and feel excited (never pressured) about reading.

Examples:
- Normal: "That's a great question about the story!"
- Word help: "The word 'together' is pronounced 'to-geth-er' with three syllables."`,
        
        // Ensure natural speech by default
        voice_settings: {
          stability: 0.8,
          similarity_boost: 0.8,
          style: 0.0, // More natural, less stylized
          use_speaker_boost: true
        }
      }
    }
  }
};

serve(async (req) => {
  // Handle CORS and health checks
  const healthResponse = handleHealthAndCors(req);
  if (healthResponse) return healthResponse;

  if (!VOICE_HELPER_AVAILABLE) {
    return new Response(JSON.stringify(VOICE_HELPER_OFF), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Paid call: a signed-in user only. A guest pass is refused (../_shared/paidCallGuard.ts).
  const refused = await paidCallRefusal(req, 'elevenlabs-agent-signed-url', corsHeaders, { allowGuests: false, signInFor: 'to talk with your reading helper' });
  if (refused) return refused;

  // Voice mode does not start when we cannot read whether this is a school account.
  if ((await readPrivacyLaneForRequest(req, null)) === "unknown") {
    return new Response(JSON.stringify({ error: "The reading helper can't start right now. Please try again.", code: "LANE_UNKNOWN" }), {
      status: 503,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const ELEVENLABS_API_KEY = Deno.env.get("ELEVENLABS_API_KEY");
    const DEFAULT_AGENT_ID = Deno.env.get("ELEVENLABS_AGENT_ID") || "";

    console.log('🔑 ELEVENLABS_API_KEY exists:', !!ELEVENLABS_API_KEY);
    console.log('🤖 ELEVENLABS_AGENT_ID:', DEFAULT_AGENT_ID);

    if (!ELEVENLABS_API_KEY) {
      console.error('❌ ELEVENLABS_API_KEY is missing');
      throw new Error("ELEVENLABS_API_KEY is not set");
    }

    const contentType = req.headers.get("content-type") || "";
    let agentId = "";

    if (contentType.includes("application/json")) {
      const body = await req.json().catch(() => ({}));
      agentId = String(body?.agentId || "").trim();
    } else {
      // Support query param fallback
      const url = new URL(req.url);
      agentId = String(url.searchParams.get("agentId") || "").trim();
    }

    // Fallback to the default from secrets if not provided
    if (!agentId) {
      if (!DEFAULT_AGENT_ID) {
        console.error('❌ No agentId provided and ELEVENLABS_AGENT_ID not set');
        throw new Error("agentId is required (no override provided and ELEVENLABS_AGENT_ID is not set)");
      }
      agentId = DEFAULT_AGENT_ID;
    }

    console.log('🎯 Using agentId:', agentId);

    const endpoint = `https://api.elevenlabs.io/v1/convai/conversation/get_signed_url?agent_id=${encodeURIComponent(agentId)}`;
    console.log('🌐 Calling ElevenLabs API:', endpoint);
    
    const resp = await fetch(endpoint, {
      method: "GET",
      headers: {
        "xi-api-key": ELEVENLABS_API_KEY,
      },
    });

    console.log('📊 ElevenLabs API response status:', resp.status);
    const data = await resp.json();
    console.log('📦 ElevenLabs API response data:', data);
    
    if (!resp.ok) {
      console.error('❌ ElevenLabs API error:', data);
      throw new Error(data?.message || data?.error || `Failed to get signed URL (${resp.status})`);
    }

    console.log('✅ ElevenLabs signed URL obtained successfully');
    return new Response(JSON.stringify(data), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
