/**
 * The sample class at /schools/sample: invented children, labelled on every view,
 * and no way from the page to the database or the school API.
 * The network log in the built app is checked in e2e/sample-class.spec.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import SampleClass from "@/pages/SampleClass";
import en from "@/i18n/locales/en.json";
import { SAMPLE_ASSESSMENTS, SAMPLE_STUDENTS } from "@/data/sampleClass";

const SRC = resolve(__dirname, "../..");

/** Every local file the page pulls in, and every package name it asks for. */
function importsOf(entry: string) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const walk = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    if (!/\.tsx?$/.test(file)) return;
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(
      /^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gm,
    )) {
      const spec = match[1] ?? match[2];
      if (!spec.startsWith(".") && !spec.startsWith("@/")) {
        packages.add(spec);
        continue;
      }
      const base = spec.startsWith("@/")
        ? join(SRC, spec.slice(2))
        : resolve(dirname(file), spec);
      const found = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find(
        (path) => existsSync(path) && /\.\w+$/.test(path),
      );
      if (!found) throw new Error(`Cannot follow ${spec} from ${file}`);
      walk(found);
    }
  };
  walk(join(SRC, entry));
  return { files: [...files], packages: [...packages] };
}

const show = (path = "/schools/sample") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <SampleClass />
    </MemoryRouter>,
  );
const page = () => screen.getByRole("main");
const words = en.sampleClass;

afterEach(cleanup);

describe("sample class", () => {
  it("imports neither the database client nor the school API, at any depth", () => {
    const { files, packages } = importsOf("pages/SampleClass.tsx");
    // The walk has to have followed the page's own imports, or it proves nothing.
    expect(files.some((f) => f.endsWith("data/sampleClass.ts"))).toBe(true);
    expect(files.some((f) => f.endsWith("lib/institutions/report.ts"))).toBe(true);
    expect(files.filter((f) => /integrations\/supabase|institutions\/api/.test(f))).toEqual([]);
    expect(packages.filter((p) => p.startsWith("@supabase"))).toEqual([]);
    for (const file of files.filter((f) => /\.tsx?$/.test(f))) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon/);
    }
  });

  it("holds eight invented children, each with a single check per source", () => {
    expect(SAMPLE_STUDENTS).toHaveLength(8);
    const perChild = SAMPLE_ASSESSMENTS.map((a) => `${a.student_id}:${a.source}`);
    expect(new Set(perChild).size).toBe(perChild.length);
  });

  it.each(["/schools/sample", "/schools/sample?child=pip", "/schools/sample?child=fern"])(
    "says the children are invented, and what a school sees, on %s",
    (path) => {
      show(path);
      expect(screen.getByText(words.banner)).toHaveClass("sample-banner");
      expect(screen.getByText(words.label)).toBeInTheDocument();
      // Nobody can start a class yet, so the page says nothing about one.
      expect(page().textContent).not.toMatch(/classes you start/i);
      expect(page().textContent).not.toMatch(
        /growth|improv|gain|since the start|levels? up|compliant|certified|approved/i,
      );
    },
  );

  it("shows the whole class with teacher and app records kept apart", () => {
    show();
    const students = screen.getByRole("table", { name: words.pick });
    expect(within(students).getAllByRole("link").map((a) => a.textContent)).toEqual(
      SAMPLE_STUDENTS.map((s) => s.display_name),
    );
    expect(page()).toHaveTextContent("Teacher recorded · stories completed: 13 · minutes: 189");
    expect(page()).toHaveTextContent("From the app · stories completed: 3 · minutes: 33");
    expect(screen.getByRole("table", { name: words.teacherQuiz })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: words.appQuiz })).toBeInTheDocument();
  });

  it("opens one child, moves focus to the name, and goes back to the class", () => {
    show();
    fireEvent.click(screen.getByRole("link", { name: "Bramble Kite" }));
    const name = screen.getByRole("heading", { level: 1, name: "Bramble Kite" });
    expect(name).toHaveFocus();
    expect(page()).toHaveTextContent("Teacher recorded · stories completed: 1 · minutes: 21");
    expect(page()).toHaveTextContent("From the app · stories completed: 1 · minutes: 11");
    expect(screen.queryByText("Juniper Moonbeam")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: words.toClass }));
    expect(screen.getByRole("link", { name: "Juniper Moonbeam" })).toBeInTheDocument();
  });

  it("does not show app results for a child with no linked profile", () => {
    show("/schools/sample?child=juniper");
    expect(screen.getByText(words.noApp)).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: words.appQuiz })).not.toBeInTheDocument();
  });

  it("has a way out to the real thing on the class and on a child", () => {
    for (const path of ["/schools/sample", "/schools/sample?child=pip"]) {
      show(path);
      expect(screen.getByRole("link", { name: "privacy@time-2-read.com" })).toHaveAttribute(
        "href",
        "mailto:privacy@time-2-read.com",
      );
      expect(screen.getByRole("link", { name: en.schoolDoors.signIn })).toHaveAttribute("href", "/auth");
      expect(screen.getAllByRole("link", { name: words.leave })[0]).toHaveAttribute("href", "/schools");
      cleanup();
    }
  });
});
