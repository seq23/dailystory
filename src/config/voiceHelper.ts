/**
 * "Talk to Buddy", the spoken voice helper (and the voice quiz that runs on it), is
 * switched off (23 Dec 2026). The provider behind it, ElevenLabs, does not allow a live
 * voice agent for under-18s. The code is kept, unreachable: the server function refuses
 * too (supabase/functions/elevenlabs-agent-signed-url), so this only hides the buttons.
 * Story voice commands on the reading page are a different feature and are not affected.
 */
export const VOICE_HELPER_AVAILABLE: boolean = false;
