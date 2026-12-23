// When a paid call is refused (the usage counter is down, or the allowance is used up),
// a child reads "try again", never the server's error.
import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }), toast }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: "en", changeLanguage: async () => {} } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn(async () => ({ data: null, error: { message: "Edge Function returned a non-2xx status code" } })) } },
}));
vi.mock("@/services/enhancedAudioService", () => ({
  EnhancedAudioService: class { speakWord = vi.fn(async () => {}); speakText = vi.fn(async () => {}); stop = vi.fn(); isPlaying = () => false; },
}));

import { InteractiveWord } from "@/components/InteractiveWord";
import { practiceRefusal } from "@/components/ReadAloudCoach";

describe("a refused paid call, as a child sees it", () => {
  it("translating a word says try again soon, not the error", async () => {
    const view = render(<span><InteractiveWord word="lantern" userInfo={{ name: "Zephyrine", nativeLanguage: "es" } as never} /></span>);
    fireEvent.click(view.getByText("lantern"));
    fireEvent.click(await waitFor(() => view.getByText("Trans").closest("button")!));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const said = JSON.stringify(toast.mock.calls);
    expect(said).toContain("Try again soon");
    expect(said).not.toContain("non-2xx");
  });

  it.each(["RATE_CHECK_UNAVAILABLE", "RATE_LIMITED", "READ_ALOUD_CHECK_UNAVAILABLE"])("read-aloud practice refused with %s asks to try again", async (code) => {
    const error = { context: new Response(JSON.stringify({ code }), { status: 503 }) };
    expect(await practiceRefusal(error)).toMatchObject({ kind: "unavailable" });
  });
});
