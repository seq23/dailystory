/**
 * The voice-to-text handler (supabase/functions/voice-to-text/index.ts wires the live parts):
 * the sign-in guard, the free read-aloud count (./readAloudAllowance.ts), then Whisper.
 * Every account's clip is heard by Workers AI (./workersSpeech.ts) and by nothing else: there
 * is no second provider and no switch, so a failure is "try again".
 * Plain TypeScript with injected parts, so vitest runs the real handler
 * (src/test/guards/read-aloud-server-limit.test.ts).
 */
import type { CostEntry } from "./costLogger.ts";
import {
  HEARING_UNAVAILABLE_CODE, HEARING_UNAVAILABLE_MESSAGE, checkReadAloud, type ReadAloudDeps,
} from "./readAloudAllowance.ts";
import { spokenCommandOnly } from "./storyVoiceCommands.ts";
import { VOICE_COMMAND_PROMPTS, commandTranscript, voiceCommandLanguage } from "./voiceCommandPrompt.ts";
import { STT_MODEL, STT_USD_PER_MINUTE, type SpeechClip, type SpeechTranscript } from "./workersSpeech.ts";

export interface VoiceToTextDeps {
  /** guardCallWithCors(req, 'voice-to-text', …) in production. */
  guard(req: Request): Promise<{ caller: { kind: string; id?: string } | null; refused: Response | null }>;
  /** The free read-aloud count's parts, built per request. */
  readAloud(): ReadAloudDeps;
  /** Workers AI speech to text (./workersSpeech.ts), the only place a clip is sent. */
  transcribe(clip: SpeechClip): Promise<SpeechTranscript>;
  logCost(entry: CostEntry): void;
}

// The clip's size in bytes, decoded in chunks to keep memory down. Bad base64 throws.
function clipBytes(base64String: string, chunkSize = 32768): number {
  let bytes = 0;
  for (let position = 0; position < base64String.length; position += chunkSize) {
    bytes += atob(base64String.slice(position, position + chunkSize)).length;
  }
  return bytes;
}

export async function handleVoiceToText(req: Request, deps: VoiceToTextDeps, cors: Record<string, string>): Promise<Response> {
  const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", ...extra } });

  // Paid call. Signed-in accounts only; a guest pass is refused (./paidCallGuard.ts).
  const { caller, refused } = await deps.guard(req);
  if (refused) return refused;

  try {
    const body = await req.json();
    const { audio, mode, language, sentence, timeZone } = body;
    // The story page's spoken commands (storyVoiceCommands.ts): a short clip in the child's
    // UI language and a prompt with no command word in it (Whisper echoes its prompt on
    // silence).
    const isCommand = mode === "command";
    const commandLanguage = isCommand ? voiceCommandLanguage(language) : null;
    const commandPrompt = isCommand ? VOICE_COMMAND_PROMPTS[commandLanguage ?? "en"] : "";

    if (!audio) throw new Error("No audio data provided");

    // Read-aloud practice (every clip that is not a story-page command) from a signed-in
    // account: counted here before the paid call. Premium is read from subscribers, never
    // from the request. The count's used/limit go back with the transcript.
    let practice: { used: number; limit: number } | null = null;
    if (!isCommand && caller?.kind === "user" && caller.id) {
      const decision = await checkReadAloud(caller.id, sentence, timeZone, deps.readAloud());
      if (decision.allowed === false) {
        return json(decision.body, decision.status, decision.status === 503 ? { "Retry-After": "60" } : {});
      }
      practice = (decision as Extract<typeof decision, { allowed: true }>).practice;
    }

    // Audio length is estimated from its size (~16KB/sec for webm), for the cost record.
    const estimatedMinutes = Math.max(0.1, (clipBytes(audio) / (1024 * 1024)) * 4);

    let heard: SpeechTranscript;
    try {
      heard = await deps.transcribe({
        audio,
        ...(isCommand && { language: commandLanguage, prompt: commandPrompt }),
      });
    } catch (error) {
      // The status only: never the clip or the words.
      console.warn(`[voice-to-text] ${HEARING_UNAVAILABLE_CODE}: ${(error as Error).message}`);
      return json({ error: HEARING_UNAVAILABLE_MESSAGE, code: HEARING_UNAVAILABLE_CODE }, 503, { "Retry-After": "60" });
    }
    deps.logCost({
      sessionId: "voice-to-text",
      provider: "workers-ai",
      operationType: "speech_to_text",
      modelUsed: STT_MODEL,
      cost: estimatedMinutes * STT_USD_PER_MINUTE,
      apiEndpoint: `/ai/run/${STT_MODEL}`,
      pricingModel: "per_minute",
      quantityUsed: Math.round(estimatedMinutes * 100) / 100,
      unitCost: STT_USD_PER_MINUTE,
    });

    // A command clip that only echoes the prompt is nothing said; a command clip answers
    // with a command or nothing, never a free transcript.
    const text = isCommand ? spokenCommandOnly(commandTranscript(heard.text, commandPrompt)) : heard.text;
    const logprob = heard.segments?.[0]?.avg_logprob;
    return json({
      text, originalText: text, practice,
      ...(!isCommand && { segments: heard.segments, confidence: logprob ? Math.exp(logprob) : 0.8 }),
    });
  } catch (error) {
    return json({ error: (error as Error).message }, 500);
  }
}
