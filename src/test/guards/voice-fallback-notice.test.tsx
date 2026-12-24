// Guard: the voice fallback notice (src/components/AudioFallbackNotification.tsx) draws
// nothing for an event with no message, which is what src/services/narrationRouter.ts sends.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AudioFallbackNotification } from "@/components/AudioFallbackNotification";
import { narrate } from "@/services/narrationRouter";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let page: HTMLDivElement;

beforeEach(async () => {
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  await act(async () => root.render(<AudioFallbackNotification />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  page.remove();
});

describe("the voice fallback notice", () => {
  it("when the server voice cannot read, the browser voice reads and nothing is drawn", async () => {
    let browserRead = false;
    await act(async () => {
      await narrate({
        label: "story page",
        provider: "elevenlabs",
        premium: () => Promise.reject(new Error("Smart TTS failed")),
        browser: async () => { browserRead = true; },
        stopPremium: () => {},
      });
    });
    expect(browserRead).toBe(true);
    expect(page.innerHTML).toBe("");
  });

  it("an event that has a message still shows it", async () => {
    await act(async () => {
      window.dispatchEvent(new CustomEvent("audio:fallback", { detail: { message: "Using the device voice" } }));
    });
    expect(page.textContent).toContain("Using the device voice");
  });
});
