/**
 * runware-generate-image — story page illustrations.
 *
 * ONE path:
 *   page text -> scene distiller -> prompt assembly -> Runware -> image URL
 *
 * There is no tier cascade. If this function fails, the client shows the
 * static "images not working" illustration (ImageFallbackService). That is the
 * only fallback, and it is deliberate: every former tier called the same
 * Runware endpoint with the same model, so they all failed together anyway.
 *
 * Contract
 *   POST { pageText, sessionId, pageNumber, userInfo, previousScene? }
 *   200  { success: true,  imageURL, scene, sceneSource, seed, prompt }
 *   200  { success: false, error }        <- client falls back to static image
 */

import {
  buildImagePrompt,
  type ImageUserInfo,
} from '../_shared/imagePrompt.ts';
import { privacyLaneForRequest } from '../_shared/privacyLane.ts';
import { paidCallDeps, guardCallWithCors, adminUserIds, identifyCaller, chargeCall } from "../_shared/paidCallGuardDeno.ts";
import { serve } from "../_shared/serve.ts";
import {
  RUNWARE_ENDPOINT,
  RunwareFailure,
  asRunwareFailure,
  checkRunware,
  readRunware,
} from '../_shared/runwareHealth.ts';

const corsHeaders = {
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-requested-with, x-t2r-guest',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const PROMPT_BUILD = 'ancestry-locks-v3-ur';
const RUNWARE_MODEL = 'runware:100@1';
const RUNWARE_TIMEOUT_MS = 25000;
const COST_PER_IMAGE_USD = 0.0013;

/**
 * The health URL is public, so one answer is reused for a short while. A failure is kept
 * for less than the monitor's 20s retry, so its next try asks Runware again.
 */
type PictureHealth = ({ ok: true; off?: boolean } | { ok: false; reason: string }) & { fixedScenes?: string };
let lastCheck: { at: number; health: PictureHealth } | null = null;

/**
 * The signal that a missing picture key is on purpose: pictures were switched off then. Set to
 * null in the change that turns them back on. A picture paid for after this time overrules it.
 */
const PICTURES_OFF_SINCE: string | null = '2026-12-23T02:57:37Z';

/** A request turned away while pictures were off says nothing about whether they work. */
const EXPECTED_FALLBACKS = ['pictures-off'];

const noPictureKey = () => !Deno.env.get('RUNWARE_API_KEY')?.trim();

/**
 * A good key is not enough: pictures also need the scene writer, the counter and our records.
 * Nothing here is paid for; anything that cannot be read is not healthy.
 */
async function pictureFault(): Promise<{ fault: string | null; fixedScenes?: string }> {
  if (!Deno.env.get('LOVABLE_API_KEY')) return { fault: 'no-scene-writer-key' };
  try {
    await paidCallDeps().hit(['health:pictures'], [60], [1000]);
  } catch {
    return { fault: 'counter-down' };
  }
  try {
    const client = await getServiceClient();
    if (!client) return { fault: 'records-unreadable' };

    // A refused insert would make the tries below look quiet, so write a row and take it away.
    const probe = await client
      .from('image_generation_debug')
      .insert({ session_id: 'health-check', page_number: 0, tier: 'health', status: 'health', edge_function: 'runware-generate-image' })
      .select('id');
    const probeId = probe.data?.[0]?.id;
    if (probe.error || !probeId) return { fault: 'records-not-written' };
    await client.from('image_generation_debug').delete().eq('id', probeId);

    const daysAgo = (days: number) => Date.now() - days * 24 * 60 * 60 * 1000;
    const tries = await client
      .from('image_generation_debug')
      .select('status, failure_reason, created_at, context')
      .neq('tier', 'health')
      .gte('created_at', new Date(daysAgo(14)).toISOString())
      .order('created_at', { ascending: false })
      .limit(50);
    const stories = await client
      .from('cost_tracking')
      .select('id')
      .eq('operation_type', 'story_generation')
      .gte('created_at', new Date(daysAgo(3)).toISOString())
      .limit(1);
    if (tries.error || stories.error || !Array.isArray(tries.data) || !Array.isArray(stories.data)) {
      return { fault: 'records-unreadable' };
    }

    type Try = { status?: string; failure_reason?: string | null; created_at: string; context?: { sceneSource?: string | null } | null };
    const all = tries.data as Try[];
    const since = (days: number) => (row: Try) => Date.parse(row.created_at) >= daysAgo(days);
    if (stories.data.length > 0 && !all.some(since(3))) return { fault: 'no-picture-records' };

    const judged = all.filter((row) => !EXPECTED_FALLBACKS.includes(row.failure_reason ?? ''));
    const failed = (row: Try) => row.status === 'failure';
    const today = judged.filter(since(1));
    const lastFive = judged.slice(0, 5);
    const allFailed = (today.length > 0 && today.every(failed)) || (lastFive.length >= 3 && lastFive.every(failed));
    if (allFailed) return { fault: 'recent-pictures-failed' };
    // How often the newest pictures used our own scene instead of the writer's. The child still
    // gets a picture, so a few are reported, not red. Normally under 1 in 10; more than half of
    // ten or more is not chance, the writer is failing.
    const made = judged.filter((row) => row.status === 'success').slice(0, 20);
    const fixed = made.filter((row) => row.context?.sceneSource === 'code').length;
    return {
      fault: made.length >= 10 && fixed * 2 > made.length ? 'scene-writer-failing' : null,
      fixedScenes: made.length ? `${fixed} of ${made.length}` : undefined,
    };
  } catch {
    return { fault: 'records-unreadable' };
  }
}

/**
 * No picture key: off on purpose only while PICTURES_OFF_SINCE says so and no picture has been
 * paid for since (the cost record is kept; the picture log is pruned). Otherwise the key was
 * lost. Records that cannot be read are never "off".
 */
async function offHealth(): Promise<PictureHealth> {
  if (!PICTURES_OFF_SINCE) return { ok: false, reason: 'no-key' };
  try {
    const client = await getServiceClient();
    if (!client) return { ok: false, reason: 'records-unreadable' };
    const paid = await client
      .from('cost_tracking')
      .select('id')
      .eq('operation_type', 'image_generation')
      .gte('created_at', PICTURES_OFF_SINCE)
      .limit(1);
    if (paid.error || !Array.isArray(paid.data)) return { ok: false, reason: 'records-unreadable' };
    return paid.data.length > 0 ? { ok: false, reason: 'no-key' } : { ok: true, off: true };
  } catch {
    return { ok: false, reason: 'records-unreadable' };
  }
}

async function providerHealth(): Promise<PictureHealth> {
  if (lastCheck && Date.now() - lastCheck.at < (lastCheck.health.ok ? 60_000 : 15_000)) {
    return lastCheck.health;
  }
  let health: PictureHealth = noPictureKey()
    ? await offHealth()
    : await checkRunware(Deno.env.get('RUNWARE_API_KEY'), { minBalanceUsd: COST_PER_IMAGE_USD });
  if (health.ok && !health.off) {
    const { fault, fixedScenes } = await pictureFault();
    health = fault ? { ok: false, reason: fault, fixedScenes } : { ok: true, fixedScenes };
  }
  lastCheck = { at: Date.now(), health };
  return health;
}

interface RequestPayload {
  pageText?: string;
  sessionId?: string;
  pageNumber?: number;
  userInfo?: ImageUserInfo;
  previousScene?: string;
}

// ---------------------------------------------------------------------------
// Runware
// ---------------------------------------------------------------------------

async function callRunware(
  positivePrompt: string,
  negativePrompt: string,
  seed: number,
): Promise<string> {
  const apiKey = Deno.env.get('RUNWARE_API_KEY');
  if (!apiKey) throw new RunwareFailure('no-key');

  // One retry. Anything beyond that is worse for the reader than a placeholder.
  let lastError = new RunwareFailure('provider-error');

  for (let attempt = 1; attempt <= 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RUNWARE_TIMEOUT_MS);

    try {
      const response = await fetch(RUNWARE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify([
          { taskType: 'authentication', apiKey: apiKey.trim() },
          {
            taskType: 'imageInference',
            taskUUID: crypto.randomUUID(),
            positivePrompt,
            negativePrompt,
            width: 1024,
            height: 1024,
            model: RUNWARE_MODEL,
            numberResults: 1,
            outputFormat: 'WEBP',
            steps: 25,
            CFGScale: 8,
            seed,
          },
        ]),
      });

      const result = await readRunware(response);
      const image = result?.data?.find(
        (item: { taskType?: string }) => item.taskType === 'imageInference',
      );

      if (!image?.imageURL) throw new RunwareFailure('provider-empty');

      return image.imageURL as string;
    } catch (error) {
      lastError = asRunwareFailure(error);
      console.warn(`Runware attempt ${attempt} failed: ${lastError.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError;
}

// ---------------------------------------------------------------------------
// Telemetry (best-effort, never blocks or fails the request)
// ---------------------------------------------------------------------------

async function getServiceClient(): Promise<any | null> {
  try {
    const { createClient } = await import(
      '../_vendor/supabase-js@2.57.4.bundle.mjs'
    );
    return createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    );
  } catch (error) {
    console.warn('Supabase client unavailable, skipping telemetry:', error);
    return null;
  }
}

/** Finds the same session again without keeping the ID: old IDs were built from the child's name. */
async function anonymousSessionId(sessionId: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionId));
  return `h-${[...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** A refused write comes back as `error`, not a throw, so it has to be read. */
function reportLost(table: string, error: { code?: string; message?: string } | null | undefined): void {
  if (error) console.error(`[image] ${table} row not written: ${error.code ?? 'no code'} ${error.message ?? ''}`);
}

async function logAttempt(entry: {
  sessionId: string;
  userId: string | null;
  pageNumber: number;
  success: boolean;
  failureReason?: string;
  processingTimeMs: number;
  sceneSource?: string;
  sceneFault?: string;
}): Promise<void> {
  try {
    const client = await getServiceClient();
    if (!client) return;

    // Neither row holds child data: a session ID can carry a name, so only its hash is kept.
    // The picture record holds no account either, since account deletion does not reach it.
    const sessionId = await anonymousSessionId(entry.sessionId);
    const debug = await client.from('image_generation_debug').insert({
      session_id: sessionId,
      page_number: entry.pageNumber,
      tier: 'single',
      status: entry.success ? 'success' : 'failure',
      edge_function: 'runware-generate-image',
      success: entry.success,
      failure_reason: entry.failureReason ?? null,
      processing_time_ms: entry.processingTimeMs,
      context: { sceneSource: entry.sceneSource ?? null, sceneFault: entry.sceneFault ?? null },
    });
    reportLost('image_generation_debug', debug?.error);

    if (entry.success) {
      const cost = await client.from('cost_tracking').insert({
        session_id: sessionId,
        user_id: entry.userId,
        input_tokens: 0,
        output_tokens: 0,
        cost: COST_PER_IMAGE_USD,
        model_used: RUNWARE_MODEL,
        operation_type: 'image_generation',
        provider: 'runware',
        api_endpoint: 'v1/imageInference',
        pricing_model: 'images',
        quantity_used: 1,
        unit_cost: COST_PER_IMAGE_USD,
      });
      reportLost('cost_tracking', cost?.error);
    }
  } catch (error) {
    console.warn('Telemetry write failed (non-fatal):', (error as Error)?.name);
  }
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const startedAt = Date.now();
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  // Health check: asks Runware whether the key works and there is credit. No generation,
  // no cost. Read by the daily monitor and the /prompt-testing console. Always HTTP 200;
  // `status`, `success` and `provider` carry the answer.
  if (req.method === 'GET') {
    const health = await providerHealth();
    return json({
      status: health.ok ? 'healthy' : 'unhealthy',
      success: health.ok,
      provider: health.ok ? (health.off ? 'off' : 'ok') : health.reason,
      ...(health.fixedScenes && { fixedScenes: health.fixedScenes }),
      contract: 'POST { pageText, sessionId, pageNumber, userInfo, previousScene? }',
      model: RUNWARE_MODEL,
      costPerImageUsd: COST_PER_IMAGE_USD,
      promptBuild: PROMPT_BUILD,
      hasRunwareApiKey: !!Deno.env.get('RUNWARE_API_KEY'),
      hasLovableApiKey: !!Deno.env.get('LOVABLE_API_KEY'),
      hasServiceRoleKey: !!Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
      timestamp: new Date().toISOString(),
    });
  }

  // Paid call: a signed-in user or a guest pass, never the anon key alone (../_shared/paidCallGuard.ts).
  const { caller, refused } = await guardCallWithCors(req, 'runware-generate-image', corsHeaders, { signInFor: 'to make pictures', failClosed: true });
  if (refused) return refused;
  // The verified account, for attribution. Guests and service calls have none.
  const userId = caller.kind === 'user' ? caller.id : null;

  let payload: RequestPayload;
  try {
    payload = await req.json();
  } catch {
    return json({ success: false, error: 'Invalid JSON body' });
  }

  const pageText = (payload.pageText ?? '').trim();
  const sessionId = payload.sessionId ?? 'unknown-session';
  const pageNumber = payload.pageNumber ?? 1;
  const user: ImageUserInfo = payload.userInfo ?? {};

  if (!pageText) {
    return json({ success: false, error: 'pageText is required' });
  }

  // School children get no generated pictures (31 Oct 2026). Runware never trains on API
  // data, but without its enterprise Zero Data Retention it keeps outputs for 7 days, and
  // the scene-writing step sends page text to the Lovable gateway (Gemini). Until both
  // are no-retention, a school child's page text never leaves here: the client shows its
  // static fallback picture. config/product_inference.json text_chain.school_lane.images.
  if ((await privacyLaneForRequest(req, payload)) === 'school') {
    return json({ success: false, skipped: 'school-privacy', error: 'Pictures are off for school accounts' });
  }

  // No picture key: stop here, so no page text is sent anywhere.
  if (noPictureKey()) {
    await logAttempt({ sessionId, userId, pageNumber, success: false, failureReason: 'pictures-off', processingTimeMs: Date.now() - startedAt });
    return json({ success: false, error: 'pictures-off' });
  }

  try {
    const built = await buildImagePrompt({
      pageText,
      previousScene: payload.previousScene,
      user,
      sessionId,
      lovableApiKey: Deno.env.get('LOVABLE_API_KEY'),
    });

    // The scene's length only: page text can hold a child's name (R-KID-01).
    console.log(`[image] page ${pageNumber} scene(${built.sceneSource}): ${built.scene.length} chars`);

    const imageURL = await callRunware(
      built.positivePrompt,
      built.negativePrompt,
      built.seed,
    );

    await logAttempt({
      sessionId,
      userId,
      pageNumber,
      success: true,
      processingTimeMs: Date.now() - startedAt,
      sceneSource: built.sceneSource,
      sceneFault: built.sceneFault,
    });

    return json({
      success: true,
      imageURL,
      scene: built.scene,
      sceneSource: built.sceneSource,
      seed: built.seed,
      prompt: built.positivePrompt,
      provider: 'runware',
      model: RUNWARE_MODEL,
      promptBuild: PROMPT_BUILD,
    });
  } catch (error) {
    // Fixed reason codes only: a raw message can quote the page text.
    const reason = error instanceof RunwareFailure
      ? error.message
      : 'prompt-build-failed';
    console.error(`[image] generation failed: ${reason}`);

    await logAttempt({
      sessionId,
      userId,
      pageNumber,
      success: false,
      failureReason: reason,
      processingTimeMs: Date.now() - startedAt,
    });

    // 200 with success:false — the client always has the static fallback and
    // must never surface an error page to a child mid-story.
    return json({ success: false, error: reason });
  }
});