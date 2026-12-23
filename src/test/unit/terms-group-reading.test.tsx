import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import Terms from "@/pages/Terms";

const termsText = () => {
  const { container } = render(
    <MemoryRouter>
      <Terms />
    </MemoryRouter>,
  );
  return (container.textContent ?? "").replace(/\s+/g, " ");
};

describe("Terms of Service", () => {
  afterEach(() => vi.useRealTimers());

  it("lets teachers, librarians and group leaders read to a group in person, free", () => {
    const text = termsText();
    const permission = text.match(/Teachers, librarians, and group leaders[^.]*\./)?.[0] ?? "";
    expect(permission).toMatch(/in person/);
    expect(permission).toMatch(/free of charge/);
    expect(permission).toMatch(/not recorded/);
    expect(permission).toMatch(/not resold/);
    // The licence rule for everything else still stands.
    expect(text).toMatch(/institutional deployment/);
  });

  it("shows a fixed effective date that does not move with the calendar", () => {
    const now = termsText().match(/Effective date: ([A-Z][a-z]+ \d+, \d{4})/)?.[1];
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    const later = termsText().match(/Effective date: ([A-Z][a-z]+ \d+, \d{4})/)?.[1];
    expect(now).toBeTruthy();
    expect(later).toBe(now);
  });
});
