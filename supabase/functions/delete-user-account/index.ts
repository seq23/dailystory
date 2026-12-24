import { serve } from "../_shared/serve.ts";
import { eraseAccountAudio } from "../_shared/accountAudio.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Get the authorization header
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ success: false, error: "No authorization header" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Create Supabase client with user's token
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Client with user's token for getting user info
    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    // Service role client for deletion operations
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // Get the current user
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const userId = user.id;
    const userEmail = user.email;

    console.log(`Starting account deletion for user: ${userId}`);

    // Log the deletion request to security audit
    await supabaseAdmin.from("security_audit_log").insert({
      event_type: "account_deletion_request",
      user_id: userId,
      details: { email: userEmail, requested_at: new Date().toISOString() },
    });

    // Parents are shown a 200 answer's sentence; an error status shows them a code instead.
    const notDeleted = (error: string, details?: unknown) =>
      new Response(
        JSON.stringify({ success: false, error, details }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );

    // Saved read-aloud audio can say a child's name. It goes first: if it cannot be
    // removed, nothing else is touched and the account stays so the parent can try again.
    if (!(await eraseAccountAudio(supabaseAdmin, userId))) {
      return notDeleted(
        "We could not remove your saved story audio just now, so your account has not been deleted. Please try again in a few minutes."
      );
    }

    // Delete user data in order (respecting foreign key constraints)
    const deletionSteps: { table: string; column: string; anonymize?: boolean }[] = [
      // Delete reading sessions
      { table: "reading_sessions", column: "user_id" },
      // Delete quiz attempts
      { table: "quiz_attempts", column: "user_id" },
      // Delete game sessions
      { table: "game_sessions", column: "user_id" },
      // Delete vocabulary progress
      { table: "vocabulary_progress", column: "user_id" },
      // Delete saved stories
      { table: "saved_stories", column: "user_id" },
      // Delete story collections
      { table: "story_collections", column: "user_id" },
      // Delete child profiles
      { table: "child_profiles", column: "parent_user_id" },
      // Delete user preferences
      { table: "user_preferences", column: "user_id" },
      // Delete profiles
      { table: "profiles", column: "user_id" },
      // Delete character traits
      { table: "character_traits", column: "user_id" },
      // Delete visual details
      { table: "visual_details", column: "user_id" },
      // Delete personal info incidents
      { table: "personal_info_incidents", column: "user_id" },
      // Delete feedback
      { table: "feedback", column: "user_id" },
      // Delete user sessions
      { table: "user_sessions", column: "user_id" },
      // Delete records that can hold story text or a child's words
      { table: "ai_prompt_debug_log", column: "user_id" },
      { table: "image_generation_debug", column: "user_id" },
      { table: "read_aloud_practice", column: "user_id" },
      { table: "read_aloud_time_zone", column: "user_id" },
      { table: "user_content_signatures", column: "user_identifier" },
      // Keep analytics totals and billing records, with the account taken off them
      { table: "analytics_sessions", column: "user_id", anonymize: true },
      { table: "cost_tracking", column: "user_id", anonymize: true },
    ];

    const deletionResults: { table: string; deleted: number; error?: string }[] = [];

    for (const step of deletionSteps) {
      try {
        const table = supabaseAdmin.from(step.table);
        const change = step.anonymize ? table.update({ user_id: null }) : table.delete();
        // Not every table has an id column, so ask back for the column we filtered on.
        const { data, error } = await change.eq(step.column, userId).select(step.column);

        deletionResults.push({
          table: step.table,
          deleted: data?.length || 0,
          error: error?.message,
        });
      } catch (err) {
        console.error(`Error deleting from ${step.table}:`, err);
        deletionResults.push({
          table: step.table,
          deleted: 0,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }

    const failed = deletionResults.filter((result) => result.error !== undefined);
    if (failed.length > 0) {
      console.error(`Account deletion incomplete for user: ${userId}`, failed);
      await supabaseAdmin.from("security_audit_log").insert({
        event_type: "account_deletion_incomplete",
        user_id: userId,
        details: { deletion_results: deletionResults },
      });
      return notDeleted(
        "We could not remove all of your information, so your account is still open. Please try again in a few minutes, or contact support.",
        deletionResults
      );
    }

    // Log completion
    await supabaseAdmin.from("security_audit_log").insert({
      event_type: "account_deletion_completed",
      user_id: userId,
      details: {
        email: userEmail,
        completed_at: new Date().toISOString(),
        deletion_results: deletionResults,
      },
    });

    // Delete the user from auth (this should be last)
    const { error: deleteAuthError } = await supabaseAdmin.auth.admin.deleteUser(userId);

    if (deleteAuthError) {
      console.error("Error deleting auth user:", deleteAuthError);
      return new Response(
        JSON.stringify({
          success: false,
          error: "Failed to delete authentication record. Please contact support.",
          details: deletionResults,
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Audio still being written while we worked lands in the same folder: look again.
    if (!(await eraseAccountAudio(supabaseAdmin, userId))) {
      await supabaseAdmin.from("security_audit_log").insert({
        event_type: "account_deletion_files_left",
        user_id: userId,
        details: { folder: `users/${userId}` },
      });
      return notDeleted(
        "Your account is closed, but some saved story audio could not be removed yet. Please contact support so we can finish removing it.",
        deletionResults
      );
    }

    console.log(`Account deletion completed for user: ${userId}`);

    return new Response(
      JSON.stringify({
        success: true,
        message: "Account deleted successfully",
        details: deletionResults,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Account deletion error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : "An unexpected error occurred",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

