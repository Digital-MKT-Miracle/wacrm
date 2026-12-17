import { describe, expect, it } from "vitest";
import { formatMinutes } from "./report-format";

describe("formatMinutes", () => {
  it("picks a readable unit", () => {
    expect(formatMinutes(null)).toBe("—");
    expect(formatMinutes(0.75)).toBe("45s");
    expect(formatMinutes(4.2)).toBe("4m");
    expect(formatMinutes(60)).toBe("1h");
    expect(formatMinutes(90)).toBe("1h 30m");
    expect(formatMinutes(51 * 60)).toBe("2d 3h");
  });
});
