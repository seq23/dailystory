// Removes one child. A parent's browser may not delete from the audio bucket, so the removal runs
// here: the saved read-aloud audio goes first, then the profile row. Audio is kept per account, not
// per child, and can say a child's name, so all of the account's saved audio is cleared; what the
// other children replay is made again.
import { serve } from "../_shared/serve.ts";
import { eraseAccountAudio } from "../_shared/accountAudio.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Parents are shown a 200 answer's sentence; an error status shows them a code instead.
const notRemoved = () => reply(200, { success: false, error: "We couldn't remove that child just now. Please try again." });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return reply(401, { success: false, error: "No authorization header" });

    const url = Deno.env.get("SUPABASE_URL")!;
    const asParent = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    // The token is passed by hand: this client holds no session.
    const { data: { user }, error: userError } = await asParent.auth.getUser(authHeader.replace(/^Bearer\s+/i, ""));
    if (userError || !user) return reply(401, { success: false, error: "Unauthorized" });

    const body = await req.json().catch(() => null);
    const childId = body?.child_id;
    if (typeof childId !== "string" || !UUID.test(childId)) return reply(400, { success: false, error: "Which child?" });

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Only the signed-in parent's own child: the id in the request is never trusted alone.
    const own = await admin.from("child_profiles").select("id").eq("id", childId).eq("parent_user_id", user.id).maybeSingle();
    if (own.error) {
      console.error(`Child not read for account ${user.id}:`, own.error.message);
      return notRemoved();
    }
    if (!own.data) return reply(404, { success: false, error: "No such child" });

    // The audio goes before the record: if it cannot be removed, the child stays so the parent can
    // try again.
    if (!(await eraseAccountAudio(admin, user.id))) return notRemoved();

    const removed = await admin.from("child_profiles").delete().eq("id", childId).eq("parent_user_id", user.id).select("id");
    if (removed.error || !removed.data?.length) {
      console.error(`Child not removed for account ${user.id}:`, removed.error?.message ?? "no row deleted");
      return notRemoved();
    }

    // A read-aloud that was being made while the first sweep ran may have saved since.
    if (!(await eraseAccountAudio(admin, user.id))) console.error(`Second audio sweep failed for account ${user.id}`);
    return reply(200, { success: true });
  } catch (error) {
    console.error("delete-child failed:", error instanceof Error ? error.message : String(error));
    return notRemoved();
  }
});
