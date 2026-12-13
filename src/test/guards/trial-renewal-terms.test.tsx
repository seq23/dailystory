// Guard (12 Dec 2026, risk row R-SUB-01; federal ROSCA and state auto-renewal laws): every
// "Start free trial" button that opens Stripe checkout has, right beside it, the price per
// period, that the plan renews automatically until cancelled, where to cancel, and that
// starting the trial is consent. Asserts meaning (price, renewal, cancel place, consent),
// not today's wording.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "@/i18n/config";
import { uiText } from "@/i18n/uiText";
import { PLAN_PRICES, TRIAL_DAYS } from "@/lib/freeStoryAllowance";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: { access_token: "tok" } } })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      getUser: vi.fn(async () => ({ data: { user: null } })),
    },
    functions: { invoke: vi.fn(async () => ({ data: null, error: null })) },
    from: vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: vi.fn(async () => ({ data: null })) })) })) })),
  },
}));

const read = (rel: string) => readFileSync(join(__dirname, "../../..", rel), "utf8");
const PERIOD = { monthly: /month/i, annual: /year/i } as const;
const words = (lng: string) => {
  const t = i18n.getFixedT(lng);
  return { renew: t("ui.days_days_free_then_price_a_month_renews_automatically_every_month_until_you_cancel", { days: TRIAL_DAYS, price: "$" }) };
};

/** The place the parent actually cancels: the heading of the account screen. */
const cancelPlace = () => uiText("Grown-up settings");

function expectFullTerms(text: string, plan: "monthly" | "annual") {
  expect(text, "price for the plan").toContain(PLAN_PRICES[plan].label);
  expect(text, "period").toMatch(PERIOD[plan]);
  expect(text, "trial length").toContain(String(TRIAL_DAYS));
  expect(text, "renews automatically").toMatch(/renews? automatically/i);
  expect(text, "until cancelled").toMatch(/until you cancel/i);
  expect(text, "where to cancel").toContain(cancelPlace());
  expect(text, "consent to renewal").toMatch(/you agree/i);
  expect(text, "free if cancelled in the trial").toMatch(/before the trial ends/i);
}

afterEach(async () => { cleanup(); await i18n.changeLanguage("en"); });

describe("trial renewal terms (R-SUB-01)", () => {
  it("the cancel place named in the terms is the real account screen's heading", () => {
    expect(read("src/components/MyAccount.tsx")).toContain('<h1 className="text-2xl font-bold text-foreground">{uiText("Grown-up settings")}</h1>');
    expect(read("src/components/MyAccount.tsx")).toMatch(/<SubscriptionManager /);
  });

  it("the in-app paywall shows the full terms inside each plan's card, beside its trial button", async () => {
    const { StoryPaywall } = await import("@/components/StoryPaywall");
    render(<MemoryRouter><StoryPaywall /></MemoryRouter>);
    const buttons = screen.getAllByRole("button", { name: new RegExp(`${TRIAL_DAYS}-day free trial`) });
    expect(buttons).toHaveLength(2);
    for (const [i, plan] of (["monthly", "annual"] as const).entries()) {
      const card = screen.getByTestId(`paywall-plan-${plan}`);
      expect(card.contains(buttons[i]), "the button is in this plan's card").toBe(true);
      const terms = within(card).getByTestId("trial-terms");
      expectFullTerms(terms.textContent ?? "", plan);
      // The other plan's price is not in this card's terms: each button carries its own price.
      const other = plan === "monthly" ? "annual" : "monthly";
      expect(terms.textContent).not.toContain(PLAN_PRICES[other].label);
    }
  });

  it("the Pricing page shows the full terms right under its trial buttons (signed in: they open checkout)", async () => {
    const { default: PricingSection } = await import("@/components/PricingSection");
    render(<MemoryRouter><PricingSection /></MemoryRouter>);
    const block = await screen.findByTestId("pricing-trial-signed-in");
    await waitFor(() => expect(within(block).getAllByRole("button", { name: new RegExp(`${TRIAL_DAYS}-day free trial`) })).toHaveLength(2));
    // Directly after the trial buttons, inside the same Premium card.
    const terms = block.nextElementSibling as HTMLElement;
    expect(terms.dataset.testid).toBe("trial-terms");
    expectFullTerms(terms.textContent ?? "", "monthly");
    expectFullTerms(terms.textContent ?? "", "annual");
  });

  it("every language says the plan renews, with the price and trial length filled in", () => {
    const english = words("en").renew;
    for (const lng of ["es", "fr", "ar", "hi", "pt", "ur", "zh"]) {
      const text = words(lng).renew;
      expect(text, lng).not.toBe(english);
      expect(text, lng).toContain("$");
      expect(text, lng).toContain(String(TRIAL_DAYS));
    }
  });

  it("the paywall translates its trial button and keeps no English-only template", () => {
    const s = read("src/components/StoryPaywall.tsx");
    expect(s).not.toMatch(/`Start \$\{TRIAL_DAYS\}-day free trial`/);
    expect(s).not.toMatch(/won't be charged/);
  });
});
