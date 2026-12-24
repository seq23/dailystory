/**
 * "Read to a group" at /schools/read, the screen itself: two choices, one request with nothing about
 * anyone in it, the whole story before page 1, and a kept story when the call fails.
 * The built app (no menus, prices or writes; phone and projector sizes) is walked in e2e/group-read.spec.ts.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GroupRead from "@/pages/GroupRead";
import en from "@/i18n/locales/en.json";
import { GROUP_BACKUP_STORY } from "@/data/groupBackupStory";
import { GROUP_WAIT_MS } from "@/lib/groupStory";
import { browserTTSService } from "@/services/BrowserTTSService";

const db = vi.hoisted(() => ({ invoke: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: db.invoke }, from: db.from, rpc: db.rpc },
}));

const words = en.groupRead;
const PAGES = Array.from({ length: 8 }, (_, i) => `Story page ${i + 1} begins here. The crew looked around.`);
const made = { data: { success: true, title: "The Blue Shell", pages: PAGES }, error: null };

const show = () =>
  render(
    <MemoryRouter initialEntries={["/schools/read"]}>
      <Routes>
        <Route path="/schools/read" element={<GroupRead />} />
        <Route path="/schools" element={<p>Schools front</p>} />
      </Routes>
    </MemoryRouter>,
  );
const press = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};
const key = (k: string) => act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: k }));
const buttons = () => screen.queryAllByRole("button").map((b) => b.textContent);
const saved = () => JSON.parse(sessionStorage.getItem("t2r_group_reading") ?? "null");
const shown = () => document.querySelector("main")!.textContent ?? "";

let speak: ReturnType<typeof vi.spyOn>;
let stop: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  sessionStorage.clear();
  db.invoke.mockReset().mockResolvedValue(made);
  db.from.mockReset();
  db.rpc.mockReset();
  speak = vi.spyOn(browserTTSService, "speak").mockImplementation(() => new Promise(() => {}));
  stop = vi.spyOn(browserTTSService, "stop").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function openStory() {
  const view = show();
  await press(words.start);
  await press(words.startReading);
  return view;
}

describe("two choices, then Start", () => {
  it("has a topic list and a level with the mixed-ages hint, and nothing to type", () => {
    show();
    expect(screen.getAllByRole("radio")).toHaveLength(Object.keys(words.topics).length);
    expect(screen.getByRole("combobox")).toHaveAccessibleDescription(words.levelHint);
    expect(document.querySelectorAll('input:not([type="radio"]), textarea')).toHaveLength(0);
    expect(buttons()).toEqual([words.start]);
  });

  it("sends a topic, a level and a random retry id, and nothing else", async () => {
    localStorage.setItem("childName", "Zelda Quist");
    show();
    fireEvent.click(screen.getByRole("radio", { name: words.topics.ocean }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "5" } });
    await press(words.start);
    expect(db.invoke.mock.calls).toStrictEqual([
      [
        "generate-adaptive-story",
        { body: { group: { topic: "ocean", level: "5" }, config: { sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/) } } },
      ],
    ]);
    localStorage.removeItem("childName");
  });

  it("asks once when Start is pressed twice", async () => {
    db.invoke.mockReturnValue(new Promise(() => {}));
    show();
    const form = document.querySelector("form")!;
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(db.invoke).toHaveBeenCalledTimes(1);
  });

  it("the second click of a double press does nothing on the screen that replaced Start", async () => {
    show();
    await press(words.start);
    const done = () => screen.getByRole("button", { name: words.done });
    fireEvent.click(done(), { detail: 2 });
    expect(shown()).toContain(made.data.title);
    fireEvent.click(done(), { detail: 1 });
    expect(screen.getByText("Schools front")).toBeTruthy();
  });
});

describe("the story", () => {
  it("waits on a title card, then shows one page at a time to a calm ending", async () => {
    show();
    await press(words.start);
    expect(screen.getByRole("heading", { name: "The Blue Shell" })).toBeVisible();
    expect(shown()).not.toContain("Story page 1");
    expect(buttons()).toEqual([words.done, words.readAloud, words.startReading]);

    await press(words.startReading);
    expect(shown()).toContain(PAGES[0]);
    expect(shown()).not.toContain("Story page 2");
    expect(buttons()).toEqual([words.done, words.previous, words.readAloud, words.next]);

    for (let i = 1; i < 8; i++) await press(words.next);
    expect(shown()).toContain("Page 8 of 8");
    await press(words.next);
    expect(screen.getByRole("heading", { name: words.end })).toBeVisible();
    expect(buttons()).toEqual([words.another, words.done]);
    expect(db.invoke).toHaveBeenCalledTimes(1);
  });

  it("turns with the arrows and a clicker's page keys, and never past either end", async () => {
    await openStory();
    await key("ArrowRight");
    expect(shown()).toContain("Page 2 of 8");
    await key("PageDown");
    expect(shown()).toContain("Page 3 of 8");
    await key("PageUp");
    await key("ArrowLeft");
    await key("ArrowLeft");
    await key("ArrowLeft");
    expect(shown()).toContain("The Blue Shell");
    expect(saved().page).toBe(0);
    for (let i = 0; i < 20; i++) await key("ArrowRight");
    expect(saved().page).toBe(9);
  });

  it("comes back to the same page after a refresh, without asking for another story", async () => {
    const first = await openStory();
    await press(words.next);
    first.unmount();
    show();
    expect(shown()).toContain("Page 2 of 8");
    expect(db.invoke).toHaveBeenCalledTimes(1);
  });

  // The last three parse and would render: only the shape check keeps them off the screen.
  it.each([
    [{ title: 1 }],
    [{ title: "T", pages: [] }],
    [{ title: "T", pages: ["one page is not a story"] }],
    [{ title: "T", pages: ["a", "b", "c", "d", "e", ""] }],
  ])("a damaged or edited saved story opens the choices, not a broken screen: %j", (story) => {
    sessionStorage.setItem("t2r_group_reading", JSON.stringify({ topic: "x", level: "99", story, page: 7 }));
    show();
    expect(buttons()).toEqual([words.start]);
    expect(screen.getByRole("combobox")).toHaveValue("2");
  });

  it("Another story goes back to the two choices and a new request gets a new id", async () => {
    await openStory();
    for (let i = 0; i < 8; i++) await press(words.next);
    await press(words.another);
    await press(words.start);
    const ids = db.invoke.mock.calls.map((c) => c[1].body.config.sessionId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("Done leaves for /schools and the next room starts with the choices", async () => {
    await openStory();
    await press(words.done);
    expect(screen.getByText("Schools front")).toBeVisible();
    expect(saved().story).toBeUndefined();
  });

  it("writes nothing to the database, and nothing outside this tab", async () => {
    const before = { ...localStorage };
    await openStory();
    for (let i = 0; i < 8; i++) await press(words.next);
    await press(words.done);
    expect(db.from).not.toHaveBeenCalled();
    expect(db.rpc).not.toHaveBeenCalled();
    expect({ ...localStorage }).toEqual(before);
  });
});

describe("when the story call fails", () => {
  it.each([
    ["is refused", () => Promise.resolve({ data: null, error: { message: "402" } })],
    ["throws", () => Promise.reject(new Error("offline"))],
    ["answers half a story", () => Promise.resolve({ data: { success: true, title: "Half", pages: ["One."] }, error: null })],
    ["says it failed", () => Promise.resolve({ data: { success: false }, error: null })],
  ])("and %s, the kept Reading Crew story opens with no error or sales words", async (_name, answer) => {
    db.invoke.mockImplementation(answer);
    show();
    await press(words.start);
    expect(screen.getByRole("heading", { name: GROUP_BACKUP_STORY.title })).toBeVisible();
    expect(screen.getByText(words.keptReady)).toBeVisible();
    expect(shown()).not.toMatch(/error|sorry|premium|upgrade|\$|limit/i);
    await press(words.startReading);
    expect(shown()).toContain(GROUP_BACKUP_STORY.pages[0]);
  });

  it("is not waited for past the limit", async () => {
    vi.useFakeTimers();
    db.invoke.mockReturnValue(new Promise(() => {}));
    show();
    await press(words.start);
    expect(screen.getByRole("status")).toHaveTextContent(words.writing);
    await act(async () => void (await vi.advanceTimersByTimeAsync(GROUP_WAIT_MS - 1)));
    expect(screen.getByRole("status")).toHaveTextContent(words.writing);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
    expect(screen.getByRole("heading", { name: GROUP_BACKUP_STORY.title })).toBeVisible();
  });

  it("asks again under the same id, so one story is not counted twice", async () => {
    db.invoke.mockResolvedValue({ data: null, error: { message: "503" } });
    show();
    await press(words.start);
    await press(words.done);
    cleanup();
    show();
    await press(words.start);
    const ids = db.invoke.mock.calls.map((c) => c[1].body.config.sessionId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it("an answer that lands after the leader left is not kept", async () => {
    let answer: (value: unknown) => void = () => {};
    db.invoke.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const view = show();
    await press(words.start);
    view.unmount();
    await act(async () => answer(made));
    expect(saved().story).toBeUndefined();
  });
});

describe("read aloud", () => {
  it("is off until pressed, reads the page a sentence at a time, and stops when pressed again", async () => {
    await openStory();
    expect(speak).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: words.readAloud })).toHaveAttribute("aria-pressed", "false");
    await press(words.readAloud);
    expect(speak.mock.calls[0][0]).toMatchObject({ text: "Story page 1 begins here.", language: "en" });
    expect(screen.getByRole("button", { name: words.pause })).toHaveAttribute("aria-pressed", "true");
    stop.mockClear();
    await press(words.pause);
    expect(stop).toHaveBeenCalled();
    expect(document.querySelector(".is-sentence")).toBeNull();
  });

  it("marks the sentence, and the word when the voice says where it is", async () => {
    speak.mockImplementation((options: { onBoundary?: (at: number) => void }) => {
      options.onBoundary?.("Story ".length);
      return new Promise(() => {});
    });
    await openStory();
    await press(words.readAloud);
    expect(document.querySelector(".is-word")).toHaveTextContent("page");
    expect([...document.querySelectorAll(".is-sentence, .is-word")].map((e) => e.textContent).join(" ")).toBe(
      "Story page 1 begins here.",
    );
  });

  it("Space starts and pauses it from the page, not while a button has the key", async () => {
    await openStory();
    (document.querySelector(".group-text") as HTMLElement).focus();
    await key(" ");
    expect(speak).toHaveBeenCalledTimes(1);
    await key(" ");
    expect(screen.getByRole("button", { name: words.readAloud })).toBeVisible();
    screen.getByRole("button", { name: words.next }).focus();
    await key(" ");
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it("stops when the screen is left", async () => {
    await openStory();
    await press(words.readAloud);
    stop.mockClear();
    await press(words.done);
    expect(stop).toHaveBeenCalled();
  });
});
