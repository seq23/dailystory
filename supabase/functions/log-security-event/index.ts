// Clean Deploy: 2025-01-30T12:00:00Z - Force GitHub refresh
import { serve } from "../_shared/serve.ts";
import { clientIp } from "../_shared/paidCallGuard.ts";
// The real SDK, pinned and bundled at deploy. The loader's stand-in client has no `auth`,
// so getUser() threw and every signed-in caller was refused.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4?target=deno";

import { handleHealthAndCors } from "../_shared/healthCors.ts";
import { eventDetails } from "../_shared/incidentFields.ts";


const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '600',
  'Content-Type': 'application/json',
  'Vary': 'Origin, Access-Control-Request-Headers',
};

interface SecurityEventRequest {
  eventType?: unknown;
  details?: unknown;
}

interface AuthenticatedUser {
  id: string;
  email?: string;
}

// Helper function to get client IP
function getClientIP(req: Request): string {
  return clientIp(req);
}

function serviceClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );
}

// Helper function to validate JWT and get user
async function validateAuth(req: Request): Promise<AuthenticatedUser | null> {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return null;
    }

    const token = authHeader.replace('Bearer ', '');

    const { data: { user }, error } = await serviceClient().auth.getUser(token);
    if (error || !user) {
      return null;
    }

    return { id: user.id, email: user.email };
  } catch (error) {
    console.error('Auth validation error:', error);
    return null;
  }
}

const handler = async (req: Request): Promise<Response> => {
  // Handle CORS and health checks
  const healthResponse = handleHealthAndCors(req);
  if (healthResponse) return healthResponse;

  // Only allow POST requests
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed' }),
      { status: 405, headers: corsHeaders }
    );
  }
  
  try {
    // Validate authentication - this is a security-critical function
    const user = await validateAuth(req);
    if (!user) {
      return new Response(
        JSON.stringify({ error: 'Authentication required' }),
        { status: 401, headers: corsHeaders }
      );
    }

    // A parse error quotes the body it could not read, so it is not passed on.
    const body: SecurityEventRequest | null = await req.json().catch(() => null);
    const eventType = body?.eventType;

    // Validate event type
    const allowedEventTypes = [
      'validation_failure',
      'incident_logging_failure', 
      'incident_logging_error',
      'auth_failure',
      'rate_limit_exceeded',
      'security_violation',
      'csp_violation',
      'suspicious_activity',
      'function_access',
      'premium_required'
    ];

    if (typeof eventType !== 'string' || !allowedEventTypes.includes(eventType)) {
      throw new Error('Invalid event type');
    }

    // Enhanced details with server-side information
    const enhancedDetails = {
      // Only listed words, numbers and times from the browser: never its text.
      ...eventDetails(body?.details),
      server_timestamp: new Date().toISOString(),
      ip_address: getClientIP(req),
      user_agent: req.headers.get('User-Agent'),
      referer: req.headers.get('Referer'),
      origin: req.headers.get('Origin')
    };

// Log the security event to the database
const { data: logEntry, error: insertError } = await serviceClient()
  .from('security_audit_log')
  .insert({
    event_type: eventType,
    user_id: user.id,
    details: enhancedDetails,
    ip_address: getClientIP(req),
    user_agent: req.headers.get('User-Agent'),
    created_at: new Date().toISOString()
  })
  .select()
  .single();

    if (insertError) {
      console.error("Security event insert failed:", insertError.code);
      throw new Error('Failed to log security event');
    }

    // For critical events, also log to console for immediate attention
    if (['security_violation', 'auth_failure', 'suspicious_activity'].includes(eventType)) {
      console.warn(`CRITICAL SECURITY EVENT: ${eventType}`, {
        userId: user.id,
        details: enhancedDetails,
        logId: logEntry.id
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        logId: logEntry.id,
        timestamp: logEntry.created_at
      }),
      { status: 200, headers: corsHeaders }
    );

  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Failed to log security event';
    console.error("Error in log-security-event function:", reason);
    return new Response(
      JSON.stringify({ error: reason }),
      { status: 500, headers: corsHeaders }
    );
  }
};

// Serve the handler directly (no middleware wrapper to avoid circular dependency)
serve(handler);