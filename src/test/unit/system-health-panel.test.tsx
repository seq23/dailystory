// The admin health panel showed "pass" for any reply with a key present. A reply that says
// pictures are failing must show as failed, with the reason.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const reply = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: async (name: string) =>
        name === "runware-generate-image" ? { data: reply.value, error: null } : { data: null, error: new Error("not this test") },
    },
    auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }) },
    from: () => ({ select: () => ({ limit: async () => ({ data: [], error: null }) }) }),
  },
}));

import { SystemHealthPanel } from "@/components/testing/SystemHealthPanel";

const imageRow = async (value: Record<string, unknown>) => {
  reply.value = value;
  const view = render(<SystemHealthPanel />);
  fireEvent.click(screen.getByRole("button", { name: /run health checks/i }));
  const text = await screen.findByText(/· Runware /);
  return { text: text.textContent ?? "", row: text.parentElement!.outerHTML, view };
};

describe("system health panel, image service", () => {
  it("shows a failing picture service as failed and names why", async () => {
    const bad = await imageRow({ status: "unhealthy", success: false, provider: "bad-key", hasRunwareApiKey: true });
    expect(bad.text).toContain("unhealthy · Runware bad-key");
    expect(bad.row).toContain("text-destructive");
    bad.view.unmount();

    const good = await imageRow({ status: "healthy", success: true, provider: "ok", hasRunwareApiKey: true });
    expect(good.row).toContain("text-green-600");
    expect(good.row).not.toContain("text-destructive");
  });
});
