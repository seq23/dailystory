// Quizzes are part of Premium: a free reader sees one plain line and the plan button, both on
// the closing screen and if the server refuses the quiz itself (owner, 24 Dec 2026).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n/config";
import SessionEnded from "@/pages/SessionEnded";
import { ComprehensionQuiz } from "@/components/ComprehensionQuiz";
import type { UserInfo } from "@/types";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) }, auth: { getUser: vi.fn() }, from: vi.fn() },
}));

const STORY = "Mina found a small red kite under the old oak tree. She carried it up the hill and the wind lifted it over the pond.";
const LINE = "Quizzes are part of Premium.";

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  invoke.mockReset();
  await i18n.changeLanguage("en");
});
afterEach(cleanup);

describe("a free reader", () => {
  it("sees one plain line about quizzes on the closing screen, with the plan button", () => {
    const onUpgrade = vi.fn();
    render(
      <MemoryRouter>
        <SessionEnded onHome={() => {}} onNewStory={() => {}} onUpgrade={onUpgrade} />
      </MemoryRouter>,
    );
    const card = screen.getByText(LINE).parentElement!;
    const button = card.querySelector("button")!;
    expect(button.textContent).toBe("Upgrade to Premium");
    fireEvent.click(button);
    expect(onUpgrade).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Start Quiz" })).toBeNull();
  });

  it("sees the same line and the plan button, and no question, when the server refuses the quiz", async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response("{}", { status: 402 }) } });
    const onUpgrade = vi.fn();
    render(<ComprehensionQuiz userInfo={{ age: 7 } as UserInfo} storyText={STORY} isVisible onComplete={() => {}} onClose={() => {}} onUpgrade={onUpgrade} />);
    await screen.findByText(LINE);
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Upgrade to Premium" }));
    expect(onUpgrade).toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it("is told the plan could not be checked, not sold to, when the server could not read it", async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(JSON.stringify({ code: "PLAN_UNKNOWN" }), { status: 503 }) } });
    render(<ComprehensionQuiz userInfo={{ age: 7 } as UserInfo} storyText={STORY} isVisible onComplete={() => {}} onClose={() => {}} />);
    await screen.findByText("We could not check your plan. Please try again.");
    expect(screen.queryByText(LINE)).toBeNull();
  });
});
