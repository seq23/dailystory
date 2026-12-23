// elevenlabs-agent-signed-url writes its own refusals for the reader (account type not read,
// signed out, too many tries). supabase-js keeps a refusal's body on error.context.
const OWN_CODES = new Set(['LANE_UNKNOWN', 'SIGN_IN_REQUIRED', 'RATE_LIMITED', 'RATE_CHECK_UNAVAILABLE', 'VOICE_HELPER_OFF']);

/** The function's own words for a refusal, or null for any other failure. */
export async function voiceRefusalMessage(error: unknown): Promise<string | null> {
  try {
    const body = await (error as { context: Response }).context.clone().json();
    return OWN_CODES.has(body.code) && body.error ? body.error : null;
  } catch {
    return null;
  }
}
