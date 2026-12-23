// src/test/lib/softLimit.ts (her rule no-petty-tests): a soft limit warns within 10% of its number or past it,
// never throws, and warns when the value cannot be measured.
import { afterEach, describe, expect, it, vi } from "vitest";
import { softMax, softMin } from "../lib/softLimit";

describe("soft limits warn, never fail", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  afterEach(() => warn.mockClear());

  it("softMax: quiet under 90%, warns from 90% and past the limit", () => {
    expect(softMax(89, 100, "max")).toBe(false);
    expect(softMax(90, 100, "max")).toBe(true);
    expect(softMax(100, 100, "max")).toBe(true);
    expect(() => softMax(101, 100, "max")).not.toThrow();
    expect(softMax(101, 100, "max")).toBe(true);
    expect(warn).toHaveBeenCalledTimes(4);
  });

  it("softMin: quiet over 110%, warns from 110% and under the floor", () => {
    expect(softMin(111, 100, "min")).toBe(false);
    expect(softMin(110, 100, "min")).toBe(true);
    expect(softMin(100, 100, "min")).toBe(true);
    expect(() => softMin(99, 100, "min")).not.toThrow();
    expect(softMin(99, 100, "min")).toBe(true);
    expect(warn).toHaveBeenCalledTimes(4);
  });

  it("a value that cannot be measured warns, never passes quietly", () => {
    for (const v of [NaN, undefined, null, "12"]) {
      expect(softMax(v, 100, "unmeasured")).toBe(true);
      expect(softMin(v, 100, "unmeasured")).toBe(true);
    }
    expect(warn).toHaveBeenCalledTimes(8);
    expect(warn.mock.calls.every(([line]) => String(line).startsWith("SOFT LIMIT unmeasured"))).toBe(true);
  });
});
