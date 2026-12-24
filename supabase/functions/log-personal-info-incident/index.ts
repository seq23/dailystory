// Clean Deploy: 2025-01-30T12:00:00Z - Force GitHub refresh
import { serve } from "../_shared/serve.ts";
import { withSecurity, SecurityMiddleware } from "../_shared/security.ts";
import type { AuthenticatedUser } from "../_shared/security.ts";
import { incidentField, incidentKinds, incidentPlaceholder } from "../_shared/incidentFields.ts";
// The real SDK, pinned and bundled at deploy. The loader's stand-in client has no `auth`,
// so getUser() threw and every signed-in caller was refused.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4?target=deno";

console.log("[log-personal-info-incident] Function loaded successfully");

const serviceClient = () =>
  createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

// The request's text is never read: a page may still send `detectedContent` (an old cached
// one does), and it is ignored.
interface IncidentLogRequest {
  childProfileId?: unknown;
  violationType?: unknown;
  contextField?: unknown;
}

/** Messages that may leave this function. Any other error could quote what was sent. */
class Refused extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const handler = async (req: Request, user?: AuthenticatedUser): Promise<Response> => {
  const security = new SecurityMiddleware();

  try {
    const supabase = serviceClient();
    // A parse error quotes the body it could not read, so it is not passed on.
    const body: IncidentLogRequest = await req.json().catch(() => {
      throw new Refused('Invalid request body');
    });
    const childProfileId = body?.childProfileId;
    const kinds = incidentKinds(body?.violationType);
    const violationType = kinds.join(', ');
    const contextField = incidentField(body?.contextField);

    // Use authenticated user ID instead of accepting it from request
    const userId = user?.id;
    if (!userId) {
      throw new Refused('User authentication required');
    }

    // Validate that child profile belongs to authenticated user
    if (childProfileId) {
      // Only an id goes into the database query, never whatever else was sent here.
      if (typeof childProfileId !== 'string' || !UUID.test(childProfileId)) {
        throw new Refused('Child profile access denied');
      }
      const { data: childProfile, error: childError } = await supabase
        .from('child_profiles')
        .select('id')
        .eq('id', childProfileId)
        .eq('parent_user_id', userId)
        .single();

      if (childError || !childProfile) {
        throw new Refused('Child profile access denied');
      }
    }

    console.log("Logging personal info incident:", {
      userId,
      violationType,
      contextField
    });

    // Log the incident to the database with server-extracted data
    const { data: incident, error: insertError } = await supabase
      .from('personal_info_incidents')
      .insert({
        user_id: userId,
        child_profile_id: childProfileId || null,
        violation_type: violationType,
        detected_content: incidentPlaceholder(kinds),
        context_field: contextField,
        ip_address: security.getClientIP(req),
        user_agent: req.headers.get('User-Agent'),
        email_notification_sent: false
      })
      .select()
      .single();

    if (insertError) {
      console.error("Incident insert failed:", insertError.code);
      throw new Refused('Failed to log incident');
    }

    // Check if we should trigger email notifications
    // Count recent incidents for this user
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentIncidents, error: countError } = await supabase
      .from('personal_info_incidents')
      .select('id, violation_type, created_at')
      .eq('user_id', userId)
      .gte('created_at', oneDayAgo)
      .order('created_at', { ascending: false });

    if (countError) {
      console.error("Error counting recent incidents:", countError.code);
    }

    const incidentCount = recentIncidents?.length || 1;
    let shouldTriggerEmail = false;

    // Trigger immediate email for severe violations or multiple incidents.
    // A kind nobody told us is treated as severe.
    const severe = ['phone_number', 'address', 'email', 'contact', 'personal_info'];
    if (kinds.some((kind) => severe.includes(kind)) || incidentCount >= 3) {
      shouldTriggerEmail = true;
    }

    console.log("Incident logged successfully:", {
      incidentId: incident.id,
      shouldTriggerEmail,
      recentIncidentCount: incidentCount
    });

    return security.createSecureResponse({
      success: true,
      incidentId: incident.id,
      shouldTriggerEmail,
      recentIncidentCount: incidentCount,
      recentIncidents: recentIncidents?.slice(0, 5) // Return last 5 incidents for context
    });
  } catch (error) {
    const reason = error instanceof Refused ? error.message : 'Failed to log incident';
    console.error("Error in log-personal-info-incident function:", reason);
    return security.createErrorResponse(reason, 500);
  }
};

// Apply security middleware with authentication required
serve(await withSecurity(handler, {
  requireAuth: true,
  client: serviceClient,
  rateLimit: {
    requests: 10, // Max 10 incident reports per hour per user
    windowMs: 60 * 60 * 1000 // 1 hour
  },
  auditLog: true
}));