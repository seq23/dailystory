// A parent confirming consent from the emailed link.
//
// Opening a link records nothing: mail scanners, link previews and prefetching open links on
// their own, so consent is recorded only by the POST that the button on the site's page sends.
// GET and HEAD only send the reader to that page (this keeps links to this function working).
// Supabase serves HTML from its own domain as plain text, so no page is built here.
// The link token is the proof of the request; it reaches a person only through the email.
// Guard: src/test/edge/parental-consent-confirm.test.ts.
import { serve } from "../_shared/serve.ts";
import { clientIpOrNull } from "../_shared/paidCallGuard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 1024;
// A second route to the same page: a website published before this change has no such route, so
// its old /verify-consent page (which sends the reader here) cannot bounce back and forth.
const PAGE_PATH = "/confirm-consent";

/** unknown = we could not read or write, so nothing is claimed either way. */
type Consent = "recorded" | "already" | "expired" | "invalid" | "unknown";

interface ConsentRow {
  id: string;
  child_profile_id: string | null;
  consent_status: string;
  token_expires_at: string | null;
  revoked_at: string | null;
}

function answer(status: number, consent: Consent): Response {
  return new Response(JSON.stringify({ consent }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** What the row already answers, or null when this press may record it. */
function settled(row: ConsentRow | null): Consent | null {
  if (!row || row.revoked_at) return "invalid";
  if (row.consent_status === "verified") return "already";
  if (row.consent_status !== "pending") return "invalid";
  // Only an expiry still ahead passes; a missing or unreadable one does not.
  if (!(Date.parse(row.token_expires_at ?? "") > Date.now())) return "expired";
  return null;
}

async function confirm(req: Request): Promise<Response> {
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return answer(413, "invalid");
  let token: unknown;
  try {
    token = JSON.parse(raw)?.token;
  } catch {
    return answer(200, "invalid");
  }
  if (typeof token !== "string" || !UUID.test(token)) return answer(200, "invalid");

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const find = () =>
    db.from("parental_consents")
      .select("id, child_profile_id, consent_status, token_expires_at, revoked_at")
      .eq("consent_token", token)
      .maybeSingle();

  const { data: row, error: readError } = await find();
  if (readError) {
    console.error("[confirm-parental-consent] CONSENT_READ_FAILED:", readError.message);
    return answer(503, "unknown");
  }
  const before = settled(row as ConsentRow | null);
  if (before) return answer(200, before);
  const record = row as ConsentRow;

  const verifiedAt = new Date().toISOString();
  const ip = clientIpOrNull(req);
  const userAgent = req.headers.get("user-agent");
  // Conditional: a second press or a withdrawal that got there first is not overwritten.
  const { data: changed, error: updateError } = await db.from("parental_consents")
    .update({ consent_status: "verified", verified_at: verifiedAt, ip_address: ip, user_agent: userAgent })
    .eq("id", record.id)
    .eq("consent_status", "pending")
    .is("revoked_at", null)
    .select("id");
  if (updateError) {
    console.error("[confirm-parental-consent] CONSENT_UPDATE_FAILED:", updateError.message);
    return answer(503, "unknown");
  }
  if (!changed?.length) {
    const { data: now, error } = await find();
    const after = error ? null : settled(now as ConsentRow | null);
    return after ? answer(200, after) : answer(503, "unknown");
  }

  // The consent is recorded; a failed audit line is logged, never reported as a failed consent.
  const { error: auditError } = await db.from("security_audit_log").insert({
    event_type: "parental_consent_verified",
    details: { consent_record_id: record.id, child_profile_id: record.child_profile_id, verified_at: verifiedAt },
    ip_address: ip,
    user_agent: userAgent,
  });
  if (auditError) console.error("[confirm-parental-consent] AUDIT_FAILED:", auditError.message);
  return answer(200, "recorded");
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method === "GET" || req.method === "HEAD") {
    // The target is our own site, never anything the request says.
    const page = new URL(PAGE_PATH, Deno.env.get("SITE_URL") || "https://time-2-read.com");
    const token = new URL(req.url).searchParams.get("token") ?? "";
    if (UUID.test(token)) page.searchParams.set("token", token);
    return new Response(null, { status: 303, headers: { Location: page.toString(), "Cache-Control": "no-store" } });
  }
  if (req.method !== "POST") return answer(405, "invalid");
  try {
    return await confirm(req);
  } catch (error) {
    console.error("[confirm-parental-consent] CONFIRM_FAILED:", error instanceof Error ? error.message : error);
    return answer(503, "unknown");
  }
});
