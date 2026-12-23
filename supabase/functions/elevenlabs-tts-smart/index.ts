// Enhanced ElevenLabs TTS Smart — Flash v2.5 + persistent cache + latency optimization
import { serve } from "../_shared/serve.ts";
import { UniversalLKGCache } from '../_shared/UniversalLKGCache.ts';
import { identifyCaller, chargeCall } from '../_shared/paidCallGuardDeno.ts';
import { TTS_MAX_CHARACTERS } from '../_shared/languageVoiceMap.ts';
import { sameSecret } from "../_shared/callerCheck.ts";
import { privacyLaneForRequest } from "../_shared/privacyLane.ts";
import { SCHOOL_VOICE, SCHOOL_VOICE_USD_PER_CHAR, VOICE_ROUTE, speakForSchool, toBase64, voiceFetch } from "../_shared/readAloudVoice.ts";

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-t2r-guest',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, HEAD',
  'Access-Control-Max-Age': '600',
  'Vary': 'Origin, Access-Control-Request-Headers',
};

// --- Persistent TTS Cache helpers ---
async function getSupabaseClient() {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.57.4');
  return createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  );
}

async function hashText(text: string, voice: string, model: string): Promise<string> {
  const data = new TextEncoder().encode(`${text}|${voice}|${model}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

async function getCachedAudio(hash: string): Promise<string | null> {
  try {
    const sb = await getSupabaseClient();
    const path = `audio/${hash}.mp3`;
    const { data, error } = await sb.storage.from('tts-cache').download(path);
    if (error || !data) return null;
    
    const buffer = await data.arrayBuffer();
    const uint8 = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 32768;
    for (let i = 0; i < uint8.length; i += chunkSize) {
      const chunk = uint8.slice(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, Array.from(chunk));
    }
    return btoa(binary);
  } catch {
    return null;
  }
}

async function setCachedAudio(hash: string, audioBuffer: ArrayBuffer): Promise<void> {
  try {
    const sb = await getSupabaseClient();
    const path = `audio/${hash}.mp3`;
    await sb.storage.from('tts-cache').upload(path, audioBuffer, {
      contentType: 'audio/mpeg',
      upsert: true,
    });
    console.log(`💾 Cached audio: ${path}`);
  } catch (e) {
    console.warn('Cache write failed (non-blocking):', e);
  }
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  
  try {
    const response = await handle(req);
    const headers = new Headers(response.headers);
    Object.entries(corsHeaders).forEach(([key, value]) => {
      if (!headers.has(key)) headers.set(key, value);
    });
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  } catch (error) {
    console.error("Error in elevenlabs-tts-smart:", error);
    return new Response(
      JSON.stringify({ 
        success: false,
        useFallback: true,
        error: error instanceof Error ? error.message : 'TTS unavailable' 
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  
  if (url.pathname === "/" || url.pathname === "/health") {
    return new Response(JSON.stringify({ ok: true, service: "elevenlabs-tts-smart" }), {
      status: 200, headers: { "Content-Type": "application/json" }
    });
  }

  // Read-only credit check for .github/workflows/tts-usage-report.yml: what the
  // ElevenLabs account behind ELEVENLABS_API_KEY reports about its own credits.
  // Answers only the service-role key; returns counts, never the key.
  if (url.pathname.endsWith("/usage")) {
    const auth = (req.headers.get("Authorization") || "").replace("Bearer ", "").trim();
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!sameSecret(auth, serviceKey)) {
      return new Response(JSON.stringify({ success: false, error: "Unauthorized" }), {
        status: 401, headers: { "Content-Type": "application/json" }
      });
    }
    const key = Deno.env.get("ELEVENLABS_API_KEY");
    if (!key) {
      return new Response(JSON.stringify({ success: true, usage: { key_present: false } }), {
        status: 200, headers: { "Content-Type": "application/json" }
      });
    }
    const r = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
      headers: { "xi-api-key": key },
      signal: AbortSignal.timeout(15000),
    });
    const sub = r.ok ? await r.json() : null;
    const usage = sub
      ? {
          key_present: true,
          http_status: r.status,
          tier: sub.tier,
          status: sub.status,
          character_count: sub.character_count,
          character_limit: sub.character_limit,
          next_reset: sub.next_character_count_reset_unix
            ? new Date(sub.next_character_count_reset_unix * 1000).toISOString()
            : null,
        }
      : { key_present: true, http_status: r.status, note: "key cannot read its subscription (missing user_read permission, or refused)" };
    return new Response(JSON.stringify({ success: true, usage }), {
      status: 200, headers: { "Content-Type": "application/json" }
    });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ success: false, error: "Method not allowed" }), {
      status: 405, headers: { "Content-Type": "application/json" }
    });
  }

  // Paid call: a signed-in user or a guest pass, never the anon key alone.
  const caller = await identifyCaller(req, { signInFor: 'to hear the reading voice' });
  if (caller instanceof Response) return caller;

  try {
    const body = await req.json();
    const { text: rawText, voice_id, model_id, voice_settings, session_id: clientSessionId } = body ?? {};
    
    if (!rawText) throw new Error("Text is required");
    // Cost guardrail, as in elevenlabs-tts: hard cap characters per request.
    const text = String(rawText).slice(0, TTS_MAX_CHARACTERS);

    // Every account hears Cora on Workers AI (../_shared/readAloudVoice.ts): VOICE_ROUTE says
    // workers-ai for both lanes, so the ElevenLabs branch below is retired and unreachable.
    // A voice or model the browser sends is ignored.
    const lane = await privacyLaneForRequest(req, body);
    const school = VOICE_ROUTE[lane] === "workers-ai";

    const elevenLabsApiKey = school ? "" : (Deno.env.get("ELEVENLABS_API_KEY") ?? "");
    if (!school && !elevenLabsApiKey) throw new Error("ElevenLabs API key not configured");

    const voiceId = school ? SCHOOL_VOICE.speaker : (voice_id || "21m00Tcm4TlvDq8ikWAM");
    // Default to Flash v2.5 — 50% cheaper than previous default
    const modelId = school ? SCHOOL_VOICE.model : (model_id || "eleven_flash_v2_5");

    // --- TIER 1: Persistent Supabase Storage cache ---
    const cacheHash = await hashText(text, voiceId, modelId);
    const persistentCached = await getCachedAudio(cacheHash);
    
    if (persistentCached) {
      console.log(`♻️ [PERSISTENT] Cache HIT for ${cacheHash.substring(0, 12)}... (${text.length} chars)`);
      return new Response(
        JSON.stringify({ 
          success: true, 
          audio_base64: persistentCached,
          voice_id: voiceId,
          model_id: modelId,
          fromCache: true
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }

    // --- TIER 2: In-memory LKG cache ---
    // Keyed by the persistent hash (whole text, voice, model): createRequestHash reads only the
    // first 200 characters of what it is given, so two pages that start alike would share audio.
    const requestHash = UniversalLKGCache.createRequestHash({
      pageText: cacheHash,
      userInfo: { voiceId, modelId },
      sessionId: clientSessionId || 'tts-unknown',
      pageNumber: 1
    });
    
    const cachedAudio = UniversalLKGCache.getLKG(requestHash, 'elevenlabs-tts-smart');
    if (cachedAudio && cachedAudio.audio_base64) {
      console.log('♻️ [LKG] Cache HIT — returning in-memory cached audio');
      return new Response(
        JSON.stringify({ 
          success: true, 
          audio_base64: cachedAudio.audio_base64,
          voice_id: cachedAudio.voice_id || voiceId,
          model_id: cachedAudio.model_id || modelId,
          fromLKG: true
        }),
        { headers: { "Content-Type": "application/json" } }
      );
    }
    
    console.log(`🔄 Cache MISS — generating via ${school ? 'Workers AI (Cora)' : 'ElevenLabs Flash v2.5'}`);

    // Only a cache miss spends money, so only a miss is charged. Over the limit the
    // client reads the page in the browser voice (useFallback), as on any refusal.
    const limited = await chargeCall(caller, 'elevenlabs-tts-smart', { useFallback: true });
    if (limited) return limited;

    if (school) {
      const spoken = await speakForSchool(text, { env: (n) => Deno.env.get(n) });
      if (!spoken.ok) {
        await logRefusal(clientSessionId, text.length, spoken.reason, "cloudflare-workers-ai", SCHOOL_VOICE.model);
        return new Response(JSON.stringify({ success: false, useFallback: true, error: "Reading voice unavailable" }), {
          status: 200, headers: { "Content-Type": "application/json" },
        });
      }
      const base64Audio = toBase64(spoken.audio);
      setCachedAudio(cacheHash, spoken.audio.buffer as ArrayBuffer);
      UniversalLKGCache.warmFromSuccess(requestHash, { audio_base64: base64Audio, voice_id: voiceId, model_id: modelId }, 'WORKERS_AI_TTS', 'elevenlabs-tts-smart');
      await trackCost(clientSessionId, spoken.characters, SCHOOL_VOICE_USD_PER_CHAR, modelId, 'cloudflare-workers-ai', `ai/run/${modelId}?speaker=${voiceId}`);
      return new Response(JSON.stringify({ success: true, audio_base64: base64Audio, voice_id: voiceId, model_id: modelId }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    // A refusal (out of credits or quota, 401/402/429) or a slow answer comes back
    // as { success: false, useFallback: true }; the client then reads the page once
    // in the browser voice (src/services/narrationRouter.ts). Each refusal is logged
    // as a zero-cost cost_tracking row, operation_type 'tts_refused', so it can be
    // counted (.github/workflows/tts-usage-report.yml). The deadline is under the
    // client's 15s adaptive timeout, so the server answers first.
    let response: Response;
    try {
      response = await voiceFetch(lane, `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: "POST",
      signal: AbortSignal.timeout(ELEVENLABS_DEADLINE_MS),
      headers: {
        "Accept": "audio/mpeg",
        "Content-Type": "application/json",
        "xi-api-key": elevenLabsApiKey,
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: voice_settings || {
          stability: 0.7,        // Steadier, clearer delivery for ESL learners
          similarity_boost: 0.5,
        },
        optimize_streaming_latency: 3,  // Reduce compute overhead ~10-20%
      }),
    });
    } catch (e) {
      await logRefusal(clientSessionId, text.length, "timeout");
      throw new Error(`ElevenLabs API timeout or network error: ${e instanceof Error ? e.message : e}`);
    }

    if (!response.ok) {
      await logRefusal(clientSessionId, text.length, `status:${response.status}`);
      throw new Error(`ElevenLabs API error: ${response.status}`);
    }

    const audioBuffer = await response.arrayBuffer();
    const uint8Array = new Uint8Array(audioBuffer);
    let binaryString = '';
    const chunkSize = 32768;
    for (let i = 0; i < uint8Array.length; i += chunkSize) {
      const chunk = uint8Array.slice(i, i + chunkSize);
      binaryString += String.fromCharCode.apply(null, Array.from(chunk));
    }
    const base64Audio = btoa(binaryString);

    // Warm both caches (fire-and-forget for persistent)
    setCachedAudio(cacheHash, audioBuffer);
    
    UniversalLKGCache.warmFromSuccess(
      requestHash,
      { audio_base64: base64Audio, voice_id: voiceId, model_id: modelId },
      'ELEVENLABS_TTS',
      'elevenlabs-tts-smart'
    );
    console.log('💾 Both caches warmed');

    // Track cost — Flash v2.5 is ~$0.11/1K chars
    await trackCost(clientSessionId, text.length, 0.11 / 1000, modelId, 'elevenlabs', `text-to-speech/${voiceId}`);

    return new Response(
      JSON.stringify({ 
        success: true, 
        audio_base64: base64Audio,
        voice_id: voiceId,
        model_id: modelId
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error in elevenlabs-tts-smart:", error);
    throw error;
  }
}

const ELEVENLABS_DEADLINE_MS = 12000;

async function trackCost(sessionId: string | undefined, characters: number, unitCost: number, model: string, provider: string, endpoint: string): Promise<void> {
  try {
    const cost = characters * unitCost;
    const sb = await getSupabaseClient();
    await sb.from('cost_tracking').insert({
      session_id: sessionId || `${provider}-unknown`,
      user_id: null,
      input_tokens: 0,
      output_tokens: 0,
      cost,
      model_used: model,
      operation_type: 'audio_generation',
      provider,
      api_endpoint: endpoint,
      pricing_model: 'characters',
      quantity_used: characters,
      unit_cost: unitCost,
    });
    console.log(`💰 Cost tracked: $${cost.toFixed(6)} for ${characters} chars (${provider})`);
  } catch (error) {
    console.warn('Failed to track cost:', error);
  }
}

async function logRefusal(sessionId: string | undefined, characters: number, reason: string, provider = 'elevenlabs', model = 'eleven_flash_v2_5'): Promise<void> {
  try {
    const sb = await getSupabaseClient();
    await sb.from('cost_tracking').insert({
      session_id: sessionId || `${provider}-unknown`,
      user_id: null,
      input_tokens: 0,
      output_tokens: 0,
      cost: 0,
      model_used: model,
      operation_type: 'tts_refused',
      provider,
      api_endpoint: reason,
      pricing_model: 'characters',
      quantity_used: characters,
      unit_cost: 0,
    });
    console.warn(`🔇 ${provider} refused (${reason}); client falls back to the browser voice`);
  } catch (e) {
    console.warn('Failed to log TTS refusal:', e);
  }
}
