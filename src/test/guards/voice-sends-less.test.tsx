// Every voice tool's reply is sent to ElevenLabs. None may carry the reader's first name, not
// in the story title and not as the word being asked about. All names are invented.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, renderHook, act, fireEvent } from "@testing-library/react";

const captured: { tools: Record<string, (args?: unknown) => string>; onMessage?: (m: unknown) => void } = { tools: {} };
vi.mock("@11labs/react", () => ({
  useConversation: (options: { clientTools: typeof captured.tools; onMessage?: (m: unknown) => void }) => {
    captured.tools = options.clientTools;
    captured.onMessage = options.onMessage;
    return { status: "disconnected", isSpeaking: false, startSession: vi.fn(), endSession: vi.fn() };
  },
}));
// The helper is switched off (src/config/voiceHelper.ts; voice-helper-off.test.tsx proves it).
// Its code is kept, so the promises below are still held with the switch on.
vi.mock("@/config/voiceHelper", () => ({ VOICE_HELPER_AVAILABLE: true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/services/CharlotteVoiceService", () => ({
  charlotteVoiceService: { charlotteReadStory: vi.fn(async () => {}), charlotteSyllableWord: vi.fn(), stop: vi.fn() },
}));

import { useVoiceIntegration } from "@/hooks/useVoiceIntegration";
import { SimpleVoiceCommands } from "@/components/SimpleVoiceCommands";
import { wordForHelper, WITHHELD } from "@/lib/voiceHelperText";
import { DebugLogger } from "@/services/DebugLogger";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const w = window as unknown as Record<string, unknown>;
const WORD_TOOLS = ["wordHelp", "hearWord", "explainWord", "syllableWord"];
const mount = {
  "the reading screen's tools": () => void renderHook(() => useVoiceIntegration()),
  "the voice test panel's tools": () => void render(<SimpleVoiceCommands />),
};

beforeEach(() => {
  captured.tools = {};
  w.__userName = "Zephyrine";
  w.__storyTitle = "Zephyrine's Adventure";
  w.__pageContentString = "Zephyrine ran home.";
  w.__hoveredWord = undefined;
  w.__lastSelectedWord = undefined;
});
afterEach(() => vi.useRealTimers());

describe.each(Object.entries(mount))("%s", (_name, mountIt) => {
  it("no reply to any tool carries the name or the title", () => {
    vi.useFakeTimers();
    mountIt();
    const names = Object.keys(captured.tools);
    expect(names.length).toBeGreaterThanOrEqual(5);
    for (const tool of names) {
      for (const args of [undefined, {}, { word: "Zephyrine's" }, { word: "ZEPHYRINE," }]) {
        expect(String(captured.tools[tool](args)), tool).not.toMatch(/zephyrine|adventure/i);
      }
    }
  });
});

describe("the reading screen's log lines", () => {
  afterEach(() => vi.restoreAllMocks());

  it("carry no name, word, tool argument or message text", () => {
    const logged = vi.spyOn(DebugLogger, "log");
    renderHook(() => useVoiceIntegration());
    w.__hoveredWord = "Zephyrine";
    w.__lastSelectedWord = "Zephyrine";
    for (const tool of Object.keys(captured.tools)) {
      captured.tools[tool]({ word: "Zephyrine", answer: "Zephyrine" });
      captured.tools[tool]({});
    }
    captured.onMessage!({ source: "ai", message: "Well done, Zephyrine!" });
    expect(logged.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/zephyrine/i);
  });
});

describe("a word the reader asks about", () => {
  beforeEach(() => void renderHook(() => useVoiceIntegration()));

  it.each(WORD_TOOLS)("%s names an ordinary word and not the name under the reader's finger", (tool) => {
    expect(captured.tools[tool]({ word: "lantern" })).toContain('"lantern"');
    w.__hoveredWord = "Zephyrine";
    const reply = captured.tools[tool]({});
    expect(reply).toContain(WITHHELD);
    expect(reply).not.toContain("Zephyrine");
  });

  it("still tells the screen which word it is", () => {
    const seen: string[] = [];
    const onWord = (e: Event) => seen.push((e as CustomEvent).detail.word);
    window.addEventListener("voice:wordHelp", onWord);
    captured.tools.wordHelp({ word: "Zephyrine" });
    window.removeEventListener("voice:wordHelp", onWord);
    expect(seen).toEqual(["Zephyrine"]);
  });
});

describe("when voice mode is refused", () => {
  const WHY = "The reading helper can't start right now. Please try again.";
  const refusal = (code: string) => ({
    message: "Edge Function returned a non-2xx status code",
    context: new Response(JSON.stringify({ error: WHY, code }), { status: 503 }),
  });
  const start = {
    "the reading screen": async () => {
      const { result } = renderHook(() => useVoiceIntegration());
      await act(async () => void (await result.current.handleVoiceToggle()));
    },
    "the voice test panel": async () => {
      const view = render(<SimpleVoiceCommands />);
      await act(async () => void fireEvent.click(view.getAllByRole("button")[0]));
    },
  };
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [] })) },
    });
  });

  it.each(Object.entries(start))("%s shows the server's own words", async (_name, press) => {
    vi.mocked(supabase.functions.invoke).mockResolvedValue({ data: null, error: refusal("LANE_UNKNOWN") });
    await press();
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(WHY));
  });

  it.each(Object.entries(start))("%s keeps the plain failure for any other error", async (_name, press) => {
    vi.mocked(supabase.functions.invoke).mockResolvedValue({ data: null, error: refusal("SOMETHING_ELSE") });
    await press();
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Voice connection failed: Edge Function returned a non-2xx status code"),
    );
  });
});

describe("which words are the name", () => {
  it.each([
    ["Mary Jane", "Jane"],
    ["Mary Jane", "Mary"],
    ["Anne-Marie", "Anne"],
    ["Anne-Marie", "Anne-Marie's"],
    ["Jo Smith", "Jo"],
    ["Zoë", "Zoë".normalize("NFD")],
    ["小明", "小明的"],
    ["지우", "지우가"],
    // accents dropped, either way round
    ["Zoë", "Zoe"],
    ["Zoe", "Zoë"],
    ["Søren", "Soren"],
    ["Łucja", "Lucja's"],
    ["Алёна", "Алена"],
    ["Маша", "Ма\u0301ша"],
    // joined names
    ["Mary Jane", "MaryJane"],
    ["Anne-Marie", "AnneMarie"],
    ["Mary Jo Smith", "MaryJo"],
    // Russian case endings
    ["Иван", "Ивана"],
    ["Маша", "Маши"],
    ["Маша", "Машей"],
    ["Андрей", "Андрею"],
    ["Мария", "Марии"],
    ["Дмитрий", "Дмитрию"],
    ["Игорь", "Игоря"],
  ])("name %s: %s is not said", (name, word) => {
    expect(wordForHelper(word, name)).toBe(WITHHELD);
  });

  it.each([
    ["Max", "maximum"],
    ["Al", "also"],
    ["Mary Jane", "marigold"],
    ["O'Brien", "open"],
    ["Zoë", "zoo"],
    ["Иван", "диван"],
    ["Иван", "ива"],
    ["Маша", "машина"],
    ["Мария", "марионетка"],
    ["Ия", "и"],
  ])("name %s: the ordinary word %s is said", (name, word) => {
    expect(wordForHelper(word, name)).toBe(`"${word}"`);
  });

  it.each([undefined, null, "", "  ", "K"])("says no word when the name is not known (%j)", (name) => {
    expect(wordForHelper("lantern", name)).toBe(WITHHELD);
  });
});
