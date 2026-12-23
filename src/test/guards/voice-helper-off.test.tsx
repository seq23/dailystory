// The live voice helper is switched off (23 Dec 2026, src/config/voiceHelper.ts): ElevenLabs does
// not allow a live voice agent for under-18s on any plan. No screen offers it, nothing is asked of
// the server, the microphone is not opened, and the other buttons stay. The server's own refusal is
// proven in src/test/edge/voice-session.test.ts. All names are invented.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";

const startSession = vi.fn();
vi.mock("@11labs/react", () => ({
  useConversation: () => ({ status: "disconnected", isSpeaking: false, startSession, endSession: vi.fn() }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn(async () => ({ data: { signed_url: "wss://voice.test" }, error: null })) } },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }) }));

import { useVoiceIntegration } from "@/hooks/useVoiceIntegration";
import { MobileActionDock } from "@/components/MobileActionDock";
import { supabase } from "@/integrations/supabase/client";
import { VOICE_HELPER_AVAILABLE } from "@/config/voiceHelper";

const getUserMedia = vi.fn(async () => ({ getTracks: () => [] }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
});

describe("the voice helper is not offered", () => {
  it("is switched off", () => expect(VOICE_HELPER_AVAILABLE).toBe(false));

  it("asking for it opens no microphone, asks the server nothing and starts no session", async () => {
    const { result } = renderHook(() => useVoiceIntegration());
    await act(async () => {
      await result.current.handleVoiceToggle();
    });
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
    expect(startSession).not.toHaveBeenCalled();
  });

  it("the phone reading bar keeps Read to me and has no Buddy button", () => {
    render(<MobileActionDock isPremium onPlayAudio={() => {}} onCoach={() => {}} onSave={() => {}} onEnd={() => {}} />);
    expect(screen.getByRole("button", { name: "Read to me" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /buddy/i })).toBeNull();
    expect(screen.queryByText("Buddy")).toBeNull();
  });
});

// The reading screen and the timer are too large to mount here: every Buddy control in them must
// sit behind the switch.
describe("every Buddy button is behind the switch", () => {
  const files = import.meta.glob(
    ["/src/components/CleanStoryDisplay.tsx", "/src/components/CollapsibleFloatingTimer.tsx", "/src/components/MobileActionDock.tsx"],
    { query: "?raw", import: "default", eager: true },
  ) as Record<string, string>;

  it.each([
    ["/src/components/CleanStoryDisplay.tsx", "{VOICE_HELPER_AVAILABLE && (", 'uiText("Talk to Buddy")'],
    ["/src/components/CollapsibleFloatingTimer.tsx", "{isPremium && VOICE_HELPER_AVAILABLE && (", "quizWithBuddy"],
  ])("%s", (file, gate, label) => {
    const src = files[file];
    const at = src.indexOf(label);
    expect(at).toBeGreaterThan(0);
    const opened = src.lastIndexOf(gate, at);
    expect(opened).toBeGreaterThan(0);
    // Nothing closes the switched-off block (a ")}" at the gate's own indentation) before the label.
    const indent = src.slice(src.lastIndexOf("\n", opened) + 1, opened);
    expect(indent.trim()).toBe("");
    expect(src.slice(opened, at).split("\n")).not.toContain(`${indent})}`);
  });
});
