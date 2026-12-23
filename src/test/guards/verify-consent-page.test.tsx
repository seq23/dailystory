// The page a consent email opens: loading it asks for nothing to be recorded, the button does, and
// it says "recorded" only when the function said so.
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VerifyConsent from "@/pages/VerifyConsent";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

const TOKEN = "11111111-2222-4333-8444-555555555555";
const open = (query = `?token=${TOKEN}`) =>
  render(
    <MemoryRouter initialEntries={[`/verify-consent${query}`]}>
      <VerifyConsent />
    </MemoryRouter>,
  );
const button = () => screen.queryByRole("button", { name: "I consent" });

beforeEach(() => { invoke.mockReset(); });
afterEach(cleanup);

describe("consent page", () => {
  it.each(["/verify-consent", "/confirm-consent"])("is what %s opens", (path) => {
    expect(readFileSync("src/App.tsx", "utf8")).toContain(`path="${path}" element={<VerifyConsent />}`);
  });

  it("records nothing until the button is pressed", async () => {
    open();
    await new Promise((r) => setTimeout(r, 20));
    expect(invoke).not.toHaveBeenCalled();
    expect(button()).toBeEnabled();
    expect(screen.getByText(/Nothing is recorded until you press the button/)).toBeInTheDocument();
  });

  it("sends the link's token once, however often it is pressed", async () => {
    invoke.mockReturnValue(new Promise(() => {}));
    open();
    const pressed = button()!;
    fireEvent.click(pressed);
    fireEvent.click(pressed);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("confirm-parental-consent", { body: { token: TOKEN } });
    expect(pressed).toBeDisabled();
  });

  it.each([
    ["recorded", "Consent recorded", "Go to Time-2-Read"],
    ["already", "Already Verified", "Go to Time-2-Read"],
    ["expired", "Link Expired", "Back to Home"],
    ["invalid", "This link does not work", "Back to Home"],
  ])("shows the %s answer and a way on", async (consent, title, next) => {
    invoke.mockResolvedValue({ data: { consent }, error: null });
    open();
    fireEvent.click(button()!);
    await screen.findByText(title);
    expect(screen.getByRole("link", { name: next })).toHaveAttribute("href", "/");
    expect(button()).not.toBeInTheDocument();
  });

  it.each([
    ["the function answers an error", () => invoke.mockResolvedValue({ data: null, error: new Error("503") })],
    ["an error arrives beside data", () => invoke.mockResolvedValue({ data: { consent: "recorded" }, error: new Error("503") })],
    ["the answer is not one it knows", () => invoke.mockResolvedValue({ data: "<html>ok</html>", error: null })],
    ["the answer is empty", () => invoke.mockResolvedValue({ data: {}, error: null })],
    ["the call throws", () => invoke.mockRejectedValue(new Error("offline"))],
  ])("claims nothing when %s, and can be pressed again", async (_name, arrange) => {
    arrange();
    open();
    fireEvent.click(button()!);
    await screen.findByText("Not confirmed yet");
    expect(screen.queryByText("Consent recorded")).not.toBeInTheDocument();
    invoke.mockReset().mockResolvedValue({ data: { consent: "recorded" }, error: null });
    await waitFor(() => expect(button()).toBeEnabled());
    fireEvent.click(button()!);
    await screen.findByText("Consent recorded");
  });

  it.each(["", "?token="])("says the link does not work when there is no token (%s)", (query) => {
    open(query);
    expect(screen.getByText("This link does not work")).toBeInTheDocument();
    expect(button()).not.toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  });
});
