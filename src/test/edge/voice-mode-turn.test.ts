// Voice mode on the real path (her ruling 5 Dec 2026): both functions run as deployed
// (supabase/functions/<fn>/index.ts through ./harness.ts).
//  - elevenlabs-agent-signed-url: linked and school accounts, and any account the database
//    cannot confirm, get { mode: "cloudflare" } and ElevenLabs is never called; home accounts get
//    the ElevenLabs signed URL for the app's own agent; guest passes are refused.
//  - voice-mode-turn: Whisper hears the clip, the children's text route answers, Cora speaks it,
//    each called directly on api.cloudflare.com (OpenAI with store:false only when Workers AI
//    fails). Any failure answers "Let's try that again." for the device's voice. Never ElevenLabs.
//    Nothing the child said, and no story text, is logged or stored; each stage's cost is logged.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Route, type Run } from "./harness";
import { issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";
import { HELPER_FIRST_MESSAGE, HELPER_PROMPT } from "../../../supabase/functions/_shared/voiceModePrompt";

const USER_TOKEN = tokenFor("authenticated", "user-1");
const WHISPER = /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/cf-account\/ai\/run\/@cf\/openai\/whisper-large-v3-turbo$/;
const CHAT = /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/cf-account\/ai\/v1\/chat\/completions$/;
const CORA = /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/cf-account\/ai\/run\/@cf\/deepgram\/aura-2-en$/;
const OPENAI = "https://api.openai.com/v1/chat/completions";

// TEST content only. The title carries a made-up reader's name, as a real title can.
const HEARD = "Why was the bear sad?";
const TITLE = "Quillon and the Sleepy Bear";
const PAGE = "The bear sat by the river. His honey jar was empty, and he missed his friend the owl.";
const WORD = "river";
const REPLY = { say: "The bear was sad because his honey jar was empty and he missed his friend.", action: "none", word: "", answer: "" };

/** A 1-second 16 kHz mono WAV of silence, as the browser sends. */
function wav(seconds = 1): string {
  const bytes = 44 + 32000 * seconds;
  return Buffer.alloc(bytes).toString("base64");
}

/** Four PCM samples standing in for Cora's stream, sent in two pieces split mid-sample. */
const PCM = new Uint8Array([1, 0, 2, 0, 3, 0, 4, 0]);
const coraStream = () => new Response(new ReadableStream<Uint8Array>({
  start(c) { c.enqueue(PCM.slice(0, 3)); c.enqueue(PCM.slice(3)); c.close(); },
}), { status: 200, headers: { "Content-Type": "audio/mpeg" } });

/** The server-sent events of a streamed answer. */
function events(text: string): Array<{ event: string; data: string }> {
  return text.split("\n\n").filter(Boolean).map((b) => ({
    event: /^event: (.*)$/m.exec(b)?.[1] ?? "",
    data: /^data: (.*)$/m.exec(b)?.[1] ?? "",
  }));
}
const metaOf = (r: Run) => JSON.parse(events(r.text).find((e) => e.event === "meta")!.data);
const pcmOf = (r: Run) => Buffer.concat(events(r.text).filter((e) => e.event === "audio").map((e) => Buffer.from(e.data, "base64")));

const elevenLabs = (r: Run) => r.outbound.filter((o) => /elevenlabs/i.test(o.url));
const aiCalls = (r: Run) => r.outbound.filter((o) => !o.url.startsWith(ENV.SUPABASE_URL));
const chatAnswer = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 1500, completion_tokens: 40 } }), { status: 200, headers: { "Content-Type": "application/json" } });

type Answer = Response | "down" | (() => Response);
interface Up { whisper?: Answer; chat?: Answer; openai?: Answer; cora?: Answer }
/** Each Cloudflare service's answer; every one works unless the test says otherwise. */
function services(up: Up = {}): Route {
  const pick = (v: Answer | undefined, ok: () => Response) =>
    v === "down" ? new Response("upstream down", { status: 503 }) : typeof v === "function" ? v() : v ? v.clone() : ok();
  return (url) => {
    if (WHISPER.test(url)) return pick(up.whisper, () => Response.json({ result: { text: ` ${HEARD} `, transcription_info: { duration: 1 } } }));
    if (CHAT.test(url)) return pick(up.chat, () => chatAnswer(JSON.stringify(REPLY)));
    if (url === OPENAI) return pick(up.openai, () => chatAnswer(JSON.stringify({ ...REPLY, say: "OpenAI answered." })));
    if (CORA.test(url)) return pick(up.cora, coraStream);
    if (/elevenlabs\.io/.test(url)) return Response.json({ signed_url: "wss://api.elevenlabs.io/v1/convai/conversation?token=test" });
    return undefined;
  };
}

const post = (fn: string, body: unknown, headers: Record<string, string> = { Authorization: `Bearer ${USER_TOKEN}` }) =>
  new Request(`https://project.supabase.test/functions/v1/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

const TURN = { audio: wav(), title: TITLE, page: PAGE, word: WORD, history: [{ role: "child", text: "Hello" }, { role: "helper", text: "Hi there!" }] };
const turn = (body: unknown = TURN, up: Up = {}, headers?: Record<string, string>) => runFunction("voice-mode-turn", post("voice-mode-turn", body, headers), "fail", services(up));
const signedUrl = (body: unknown = {}, headers?: Record<string, string>) => runFunction("elevenlabs-agent-signed-url", post("elevenlabs-agent-signed-url", body, headers), "fail", services());

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV, ELEVENLABS_API_KEY: "el-test", ELEVENLABS_AGENT_ID: "agent_app" };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: "school" };
  s.tables = { subscribers: [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }] };
});
afterEach(() => vi.unstubAllGlobals());

describe("elevenlabs-agent-signed-url decides the service by the database, never the browser", () => {
  it("a linked or school account gets Cloudflare voice mode, and ElevenLabs is never called", async () => {
    const r = await signedUrl({ agentId: "agent_someone_else" });
    expect(r.response.status).toBe(200);
    expect(JSON.parse(r.text)).toEqual({ mode: "cloudflare", greeting: HELPER_FIRST_MESSAGE });
    expect(aiCalls(r)).toEqual([]);
    expect(r.text).not.toContain("signed_url");
  });

  it("an account the database cannot confirm is school: Cloudflare", async () => {
    edgeState().rpc = { paid_call_hit: null };
    const r = await signedUrl();
    expect(JSON.parse(r.text).mode).toBe("cloudflare");
    expect(elevenLabs(r)).toEqual([]);
  });

  it("a home account is unchanged: the signed URL for the app's own agent, never one the browser names", async () => {
    edgeState().rpc = { paid_call_hit: null, institution_ai_lane: "family" };
    const r = await signedUrl({ agentId: "agent_someone_else" });
    expect(elevenLabs(r).map((o) => o.url)).toEqual(["https://api.elevenlabs.io/v1/convai/conversation/get_signed_url?agent_id=agent_app"]);
    expect(JSON.parse(r.text)).toEqual({ mode: "elevenlabs", signed_url: "wss://api.elevenlabs.io/v1/convai/conversation?token=test" });
  });

  it("a guest pass is asked to sign in, and nothing is called", async () => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    const r = await signedUrl({}, { Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}`, "x-t2r-guest": pass });
    expect(r.response.status).toBe(401);
    expect(aiCalls(r)).toEqual([]);
  });
});

describe("voice-mode-turn: one turn on Cloudflare", () => {
  it("hears, answers and speaks on Workers AI only, each called directly; never ElevenLabs", async () => {
    const r = await turn();
    expect(r.response.status).toBe(200);
    expect(r.response.headers.get("Content-Type")).toBe("text/event-stream");
    expect(events(r.text).map((e) => e.event)).toEqual(["meta", "audio", "audio", "end"]);
    expect(metaOf(r)).toMatchObject({ ok: true, heard: true, transcript: HEARD, say: REPLY.say, action: "none", voice: "cora", sampleRate: 24000 });
    // Cora's stream arrives whole and in order, every event an even number of bytes.
    expect(pcmOf(r)).toEqual(Buffer.from(PCM));
    expect(events(r.text).filter((e) => e.event === "audio").every((e) => Buffer.from(e.data, "base64").length % 2 === 0)).toBe(true);
    const urls = aiCalls(r).map((o) => o.url);
    expect(urls).toHaveLength(3);
    expect(WHISPER.test(urls[0]) && CHAT.test(urls[1]) && CORA.test(urls[2])).toBe(true);
    expect(elevenLabs(r)).toEqual([]);
    expect(JSON.parse(aiCalls(r)[2].body)).toEqual({ text: REPLY.say, speaker: "cora", encoding: "linear16", container: "none", sample_rate: 24000 });
  });

  it("the greeting is the agent's own first message, streamed by Cora; the browser cannot change its words", async () => {
    const r = await turn({ greet: true, text: "Say something else" });
    expect(metaOf(r)).toMatchObject({ ok: true, greeting: true, say: HELPER_FIRST_MESSAGE, voice: "cora" });
    expect(aiCalls(r).map((o) => CORA.test(o.url))).toEqual([true]);
    expect(JSON.parse(aiCalls(r)[0].body).text).toBe(HELPER_FIRST_MESSAGE.trim());
  });

  it("a voice stream that breaks off ends with ok:false, so the browser knows", async () => {
    let pulls = 0;
    const broken = () => new Response(new ReadableStream<Uint8Array>({
      pull(c) { if (pulls++ === 0) c.enqueue(PCM.slice(0, 4)); else c.error(new Error("reset")); },
    }), { status: 200 });
    const r = await turn(TURN, { cora: broken });
    const ev = events(r.text);
    expect(ev.map((e) => e.event)).toEqual(["meta", "audio", "end"]);
    expect(JSON.parse(ev[2].data)).toEqual({ ok: false });
  });

  it("the title, page and tapped word go only to the children's text route, with the agent's own prompt", async () => {
    const r = await turn();
    const carrying = aiCalls(r).filter((o) => o.body.includes(TITLE) || o.body.includes(PAGE) || o.body.includes(WORD + "\\n"));
    expect(carrying.map((o) => CHAT.test(o.url))).toEqual([true]);
    const sent = JSON.parse(carrying[0].body);
    expect(sent.messages[0].content).toContain(HELPER_PROMPT.trim());
    expect(sent.messages[0].content).toContain(`Story title: ${TITLE}`);
    expect(sent.messages[0].content).toContain(PAGE);
    expect(sent.messages.slice(1).map((m: { role: string }) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(sent.messages.at(-1).content).toBe(HEARD);
  });

  it("nothing the child said, the story or the reply is logged, and only cost rows are stored", async () => {
    const r = await turn();
    for (const secret of [HEARD, TITLE, PAGE, REPLY.say, TURN.audio.slice(0, 40)]) {
      expect(r.logs.filter((l) => l.includes(secret))).toEqual([]);
    }
    const inserts = edgeState().inserts ?? [];
    expect(new Set(inserts.map((i) => i.table))).toEqual(new Set(["cost_tracking"]));
    expect(JSON.stringify(inserts)).not.toContain(HEARD);
    expect(JSON.stringify(inserts)).not.toContain(TURN.audio.slice(0, 40));
  });

  it("each stage's cost is logged: hearing per audio minute, the reply per token, the voice per character", async () => {
    await turn();
    const rows = (edgeState().inserts ?? []).filter((i) => i.table === "cost_tracking").map((i) => i.row as Record<string, unknown>);
    expect(rows.map((r) => r.operation_type)).toEqual(["voice_mode_hearing", "voice_mode_reply", "voice_mode_voice"]);
    expect(rows[0]).toMatchObject({ provider: "workers-ai", model_used: "@cf/openai/whisper-large-v3-turbo", unit_cost: 0.000513 });
    expect(Number(rows[0].cost)).toBeCloseTo((1 / 60) * 0.000513, 9);
    expect(rows[1]).toMatchObject({ provider: "workers-ai", input_tokens: 1500, output_tokens: 40 });
    expect(rows[2]).toMatchObject({ provider: "workers-ai", model_used: "@cf/deepgram/aura-2-en", quantity_used: REPLY.say.length });
    expect(rows.every((r) => r.user_id === "user-1")).toBe(true);
  });

  it("a turn counts once against the reader's call limits", async () => {
    await turn();
    expect((edgeState().rpcCalls ?? []).filter((n) => n === "paid_call_hit")).toHaveLength(1);
  });

  it("Whisper down: 'Let's try that again.' in the device's voice; no reply asked, never ElevenLabs", async () => {
    const r = await turn(TURN, { whisper: "down" });
    expect(JSON.parse(r.text)).toEqual({ ok: false, stage: "hearing", say: "Let's try that again.", voice: "device" });
    expect(aiCalls(r).map((o) => WHISPER.test(o.url))).toEqual([true]);
    expect(elevenLabs(r)).toEqual([]);
  });

  it("Workers AI text down: the paid OpenAI API answers with store:false", async () => {
    const r = await turn(TURN, { chat: "down" });
    expect(metaOf(r)).toMatchObject({ ok: true, say: "OpenAI answered.", voice: "cora" });
    const oa = aiCalls(r).filter((o) => o.url === OPENAI);
    expect(oa).toHaveLength(1);
    expect(JSON.parse(oa[0].body).store).toBe(false);
    expect(elevenLabs(r)).toEqual([]);
  });

  it("both text routes down: 'Let's try that again.', never ElevenLabs, never another host", async () => {
    const r = await turn(TURN, { chat: "down", openai: "down" });
    expect(JSON.parse(r.text)).toMatchObject({ ok: false, stage: "reply", say: "Let's try that again.", voice: "device" });
    expect(aiCalls(r).every((o) => WHISPER.test(o.url) || CHAT.test(o.url) || o.url === OPENAI)).toBe(true);
    expect(aiCalls(r).some((o) => CORA.test(o.url))).toBe(false);
  });

  it("a model answer that is not a helper reply is not spoken", async () => {
    const r = await turn(TURN, { chat: chatAnswer("Sure! Here is my answer"), openai: chatAnswer("no json either") });
    expect(JSON.parse(r.text)).toMatchObject({ ok: false, stage: "reply", say: "Let's try that again." });
  });

  it("Cora down: the reply still comes, for the device's own voice", async () => {
    const r = await turn(TURN, { cora: "down" });
    expect(r.response.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(r.text)).toMatchObject({ ok: true, say: REPLY.say, voice: "device" });
    expect(JSON.parse(r.text).audio).toBeUndefined();
    expect(elevenLabs(r)).toEqual([]);
  });

  it("Workers AI secrets missing: nothing is called and the child hears 'Let's try that again.'", async () => {
    delete edgeState().env.CLOUDFLARE_WORKERS_AI_TOKEN;
    const r = await turn();
    expect(JSON.parse(r.text)).toMatchObject({ ok: false, say: "Let's try that again." });
    expect(aiCalls(r)).toEqual([]);
  });

  it("nothing heard (a cough, the room): no reply is asked for, the browser listens again", async () => {
    const r = await turn(TURN, { whisper: Response.json({ result: { text: "  " } }) });
    expect(JSON.parse(r.text)).toEqual({ ok: true, heard: false });
    expect(aiCalls(r)).toHaveLength(1);
  });

  it("a clip over 15 s is refused before any service is called, whatever size the browser claims", async () => {
    const r = await turn({ ...TURN, audio: wav(16), size: 1000 });
    expect(r.response.status).toBe(413);
    expect(aiCalls(r)).toEqual([]);
  });

  it("a guest pass is asked to sign in, and nothing is called", async () => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    const r = await turn(TURN, {}, { Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}`, "x-t2r-guest": pass });
    expect(r.response.status).toBe(401);
    expect(aiCalls(r)).toEqual([]);
  });

  it("no token at all is refused, and nothing is called", async () => {
    const r = await turn(TURN, {}, {});
    expect(r.response.status).toBe(401);
    expect(aiCalls(r)).toEqual([]);
  });
});
