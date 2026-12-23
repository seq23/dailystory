/**
 * Lovable's generated previewAuthStorage.ts (13 Dec 2026) can hand a sign-in session to the Lovable editor.
 * That is for the editor's preview only: on our own site a parent's session stays in the parent's browser,
 * even when another page frames ours. /subprocessors relies on this.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { brokeredPreviewStorage } from "@/integrations/supabase/previewAuthStorage";

const at = (hostname: string, framed: boolean) => {
  const post = vi.fn();
  vi.stubGlobal("location", { hostname, ancestorOrigins: ["https://lovable.dev"] });
  Object.defineProperty(window, "parent", { configurable: true, value: framed ? { postMessage: post } : window });
  return post;
};
const realParent = window.parent;
afterEach(() => { vi.unstubAllGlobals(); Object.defineProperty(window, "parent", { configurable: true, value: realParent }); });

describe("a sign-in session leaves the browser only inside the Lovable editor", () => {
  it.each(["time-2-read.com", "www.time-2-read.com", "time2read.lovable.app"])("%s keeps it in localStorage, framed or not", (host) => {
    for (const framed of [true, false]) {
      const post = at(host, framed);
      expect(brokeredPreviewStorage()).toBe(localStorage);
      expect(post).not.toHaveBeenCalled();
    }
  });

  it("the editor's preview host, framed, does use the editor (so the checks above can fail)", () => {
    const post = at("id-preview--0a1b2c3d-0000-4000-8000-000000000000.lovable.app", true);
    const storage = brokeredPreviewStorage();
    expect(storage).not.toBe(localStorage);
    void storage?.setItem("k", "v");
    expect(post).toHaveBeenCalled();
  });
});
