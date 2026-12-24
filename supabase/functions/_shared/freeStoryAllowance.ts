// Free-story allowance: a signed-in account without an active subscription gets
// FREE_STORY_LIMIT new stories in total, then the paywall (7-day trial checkout).
//
// The count lives in the user's auth `app_metadata` (`free_story_keys`, one id per
// story, made here; `free_story_tries`, how often each was asked for). Only the
// service role can write app_metadata, so a client cannot reset it. A free account
// also has a daily cap on story-writing calls, and is refused when the count cannot
// be read or recorded. An account that pays, or may pay, is never refused here.
// Written pages also have a safety ceiling (public.free_story_pages).
//
// Mirrored by src/lib/freeStoryAllowance.ts and pinned by
// src/test/guards/free-story-paywall.test.ts, src/test/edge/paid-limits.test.ts
// and src/test/edge/story-pages.test.ts.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4?target=deno";

import { FREE_ACCOUNT_CALLS_PER_DAY, FREE_LIMIT_CODE, FREE_PAGES_PER_ACCOUNT, FREE_PAGES_PER_STORY, FREE_STORY_LIMIT, FREE_STORY_TRIES, isNewStoryRequest } from "./freeStoryRules.ts";
import { hasPaidAccess } from "./readAloudAllowance.ts";
import { sha256Short } from "./paidCallGuard.ts";

export { FREE_STORY_LIMIT, FREE_LIMIT_CODE, isNewStoryRequest };

const DAY = 86_400;
/** One new story is counted at a time, so calls sent together cannot all read the old count. */
const NEW_STORY_GAP_SECONDS = 10;

/** Takes one written page. Returns how to give it back, or null when none are left. */
type TakePage = () => Promise<(() => Promise<void>) | null>;

export type AllowanceResult =
  | { allowed: true; reason: "guest" | "paid" | "free" | "same-story" | "unchecked"; used?: number; limit: number; takePage?: TakePage }
  | { allowed: false; reason: "limit" | "daily" | "busy" | "unavailable"; used: number; limit: number };

export async function checkFreeStoryAllowance(req: Request, body: any): Promise<AllowanceResult> {
  const limit = FREE_STORY_LIMIT;

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  // Logged-out guests run the client-side sample (6 pages) and are not accounts.
  if (!token || token === anonKey) return { allowed: true, reason: "guest", limit, takePage: pageTaker(createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), "guest", []) };

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    console.warn("[free-story] service role missing; allowance unchecked");
    return { allowed: true, reason: "unchecked", limit };
  }

  let admin: any;
  let user: any;
  try {
    admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    user = userData?.user;
    // A non-user JWT (e.g. a service call) is not an account.
    if (userError || !user) return { allowed: true, reason: "guest", limit };

    const { data: sub, error: subError } = await admin
      .from("subscribers")
      .select("subscribed, subscription_end, override_premium, override_end")
      .eq("user_id", user.id)
      .maybeSingle();
    if (subError) throw new Error(subError.message);
    if (hasPaidAccess(sub)) return { allowed: true, reason: "paid", limit };
  } catch (err) {
    // Whether this account pays is unknown: never lock a paying family out; log it loudly.
    console.error("[free-story] could not tell whether the account pays; allowing", err instanceof Error ? err.message : err);
    return { allowed: true, reason: "unchecked", limit };
  }

  // From here the account is known to be free: anything that fails refuses.
  try {
    return await chargeFreeAccount(admin, user, body, limit);
  } catch (err) {
    console.error("[free-story] RATE_CHECK_UNAVAILABLE free account refused:", err instanceof Error ? err.message : err);
    return { allowed: false, reason: "unavailable", used: 0, limit };
  }
}

async function chargeFreeAccount(admin: any, user: any, body: any, limit: number): Promise<AllowanceResult> {
  // One hit on public.paid_call_hit: false = that window is full.
  const hit = async (bucket: string, window: number, max: number) => {
    const { data, error } = await admin.rpc("paid_call_hit", { p_buckets: [`${bucket}|${window}`], p_windows: [window], p_limits: [max] });
    if (error) throw new Error(error.message);
    return data == null;
  };

  const meta = (user.app_metadata ?? {}) as Record<string, unknown>;
  const keys = Array.isArray(meta.free_story_keys) ? (meta.free_story_keys as string[]) : [];
  const used = keys.length;
  if (!(await hit(`freecalls:${user.id}`, DAY, FREE_ACCOUNT_CALLS_PER_DAY))) return { allowed: false, reason: "daily", used, limit };
  // Pages are counted on the newest counted story, so no id is needed from the app.
  if (!isNewStoryRequest(body)) return { allowed: true, reason: "same-story", used, limit, takePage: pageTaker(admin, user.id, keys) };

  // The app's session id only says "this is the same story again"; it is kept hashed.
  const clientId = String(body?.config?.sessionId || "").slice(0, 100);
  const retryKey = clientId ? await sha256Short(clientId) : "";
  const tries = { ...((meta.free_story_tries ?? {}) as Record<string, number>) };
  // Stories counted before this change were recorded under the app's session id.
  const soFar = retryKey ? tries[retryKey] ?? (keys.includes(clientId) ? 1 : 0) : 0;

  let next = keys;
  if (soFar > 0 && soFar < FREE_STORY_TRIES) {
    tries[retryKey] = soFar + 1;
  } else {
    if (used >= limit) return { allowed: false, reason: "limit", used, limit };
    if (!(await hit(`freenew:${user.id}`, NEW_STORY_GAP_SECONDS, 1))) return { allowed: false, reason: "busy", used, limit };
    next = [...keys, crypto.randomUUID()];
    if (retryKey) tries[retryKey] = 1;
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { ...meta, free_story_keys: next, free_story_tries: tries },
  });
  if (updateError) throw new Error(`could not record story: ${updateError.message}`);
  return { allowed: true, reason: next === keys ? "same-story" : "free", used: next.length, limit, takePage: pageTaker(admin, user.id, next) };
}

/** One atomic database step per page. School and linked accounts are outside the ceiling. */
function pageTaker(admin: any, userId: string, keys: string[]): TakePage {
  const page = { p_user: userId, p_story: keys[keys.length - 1] ?? "none" };
  return async () => {
    const lane = await admin.rpc("institution_ai_lane", { p_user: userId, p_child: null });
    if (lane.data === "school") return async () => {};
    const { data, error } = await admin.rpc("free_story_page_take", { ...page, p_story_max: FREE_PAGES_PER_STORY, p_total_max: FREE_PAGES_PER_ACCOUNT });
    if (error || typeof data !== "boolean") throw new Error(error?.message ?? "page count not answered");
    if (!data) return null;
    return async () => {
      const { error: backError } = await admin.rpc("free_story_page_give_back", page);
      if (backError) console.error("[free-story] page not given back:", backError.message);
    };
  };
}

/** Writes a story page. A free account uses up one of its pages only when a page comes out. */
export async function writeStoryPage(
  allowance: AllowanceResult,
  corsHeaders: Record<string, string>,
  write: () => Promise<Response>,
): Promise<Response> {
  if (!allowance.allowed) return freeLimitResponse(allowance, corsHeaders);
  if (!allowance.takePage) return write();

  const refuse = (reason: "limit" | "unavailable") =>
    freeLimitResponse({ allowed: false, reason, used: allowance.used ?? 0, limit: allowance.limit }, corsHeaders);
  let giveBack: (() => Promise<void>) | null;
  try {
    giveBack = await allowance.takePage();
  } catch (err) {
    console.error("[free-story] RATE_CHECK_UNAVAILABLE free account refused:", err instanceof Error ? err.message : err);
    return refuse("unavailable");
  }
  if (!giveBack) return refuse("limit");

  let written = false;
  try {
    const response = await write();
    const body = response.status === 200 ? await response.clone().json().catch(() => null) : null;
    written = body?.success === true;
    return response;
  } finally {
    if (!written) await giveBack();
  }
}

export function freeLimitResponse(result: Extract<AllowanceResult, { allowed: false }>, corsHeaders: Record<string, string>): Response {
  const [status, code, error] = {
    limit: [402, FREE_LIMIT_CODE, `You've read your ${result.limit} free stories. Start your 7-day free trial to keep reading.`],
    daily: [429, "RATE_LIMITED", "That is all the story writing a free account can do today. Please try again tomorrow."],
    busy: [429, "RATE_LIMITED", "One new story at a time, please. Try again in a few seconds."],
    unavailable: [503, "RATE_CHECK_UNAVAILABLE", "We could not check your free stories just now. Please try again in a few minutes."],
  }[result.reason] as [number, string, string];
  return new Response(
    JSON.stringify({ success: false, code, error, used: result.used, limit: result.limit }),
    { status, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}
