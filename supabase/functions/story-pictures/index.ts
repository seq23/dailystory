// A saved story's pictures: keep them, open them, delete them with the story.
// Every action is for a signed-in account, on that account's own saved story only; the
// account comes from the sign-in token, never from the request. Keeping is Premium.
import { serve } from "../_shared/serve.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { json, rateRefusal, signedInUser } from "../_shared/callerCheck.ts";
import { adminUserIds, paidCallDeps } from "../_shared/paidCallGuardDeno.ts";
import { planIsPremium } from "../_shared/premiumPlan.ts";
import { erasePictures, isStoryId, keepPictures, openPictures, ownStory } from "../_shared/savedPictures.ts";

const cors = { "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" }, cors);

  const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false },
  });
  const user = await signedInUser(req, async (token) => {
    const { data, error } = await db.auth.getUser(token);
    return error || !data?.user ? null : { id: data.user.id, email: data.user.email ?? null };
  }, cors);
  if (user instanceof Response) return user;

  let body: { action?: unknown; storyId?: unknown; pictures?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Bad request" }, cors);
  }
  const { action, storyId } = body ?? {};
  if (!isStoryId(storyId) || (action !== "keep" && action !== "open" && action !== "delete")) {
    return json(400, { error: "Bad request" }, cors);
  }

  try {
    const story = await ownStory(db, user.id, storyId);
    // Someone else's story and a story that is gone get the same answer.
    if (!story) return json(404, { error: "Story not found", code: "story_not_found" }, cors);

    if (action === "open") {
      return json(200, { pictures: await openPictures(db, user.id, storyId, story.content) }, cors);
    }

    if (action === "delete") {
      // Files first, then the record: a failure leaves the story there to delete again.
      if (!(await erasePictures(db, user.id, storyId))) {
        return json(503, { error: "We could not remove this story just now. Please try again.", code: "pictures_not_removed" }, cors);
      }
      const { error } = await db.from("saved_stories").delete().eq("id", storyId).eq("user_id", user.id);
      if (error) throw new Error(error.message);
      return json(200, { deleted: true }, cors);
    }

    if (!adminUserIds().includes(user.id) && !(await planIsPremium(user.id, "saved pictures"))) {
      return json(402, { error: "Saving pictures is part of Premium.", code: "PICTURES_NOT_IN_PLAN" }, cors);
    }
    const tooMany = await rateRefusal(
      (buckets, windows, limits) => paidCallDeps().hit(buckets, windows, limits),
      [{ bucket: `story-pictures:${user.id}`, window: 3600, max: 120 }],
      "story-pictures",
      cors,
    );
    if (tooMany) return tooMany;
    const kept = await keepPictures(db, user.id, storyId, story.content, Array.isArray(body.pictures) ? body.pictures : []);
    return kept ? json(200, { kept }, cors) : json(404, { error: "Story not found", code: "story_not_found" }, cors);
  } catch (e) {
    console.error(`story-pictures ${action} failed:`, e instanceof Error ? e.message : e);
    return json(503, { error: "Please try again in a moment.", code: "pictures_unavailable" }, cors);
  }
});
