/**
 * @file Date and time formats: a study date reads the same in every timezone, a moment follows the
 * zone it is printed in, and a value with no date prints nothing rather than "Invalid Date".
 */
import { formatDateTime, readCalendarDate } from "@/modules/datetime";

describe("formatDateTime", () => {
  /** A study date shifted by the reader's offset would show the day before in America. */
  it("prints a calendar date as written", () => {
    expect(formatDateTime("2025-07-09", "studyDate")).toBe("9 Jul 2025");
    expect(formatDateTime("2025-07-09T00:00:00Z", "birthDate")).toBe(
      "9 Jul 2025",
    );
    expect(formatDateTime("2025-07-09", "studyHeaderDate")).toBe("07/09/2025");
  });

  /** The PDF prints the signing time in the signer's zone, with its name. */
  it("prints an instant in the named zone", () => {
    const moment = new Date("2026-12-16T12:05:00Z");
    expect(formatDateTime(moment, "clock", { timeZone: "Europe/Berlin" })).toBe(
      "13:05",
    );
    expect(
      formatDateTime(moment, "pdfTime", { timeZone: "Europe/Berlin" }),
    ).toMatch(/^13:05 (CET|GMT\+1)$/);
  });

  /** A broken value must leave the caller's empty state, never "Invalid Date". */
  it("prints nothing for a value with no date", () => {
    expect(formatDateTime("", "studyDate")).toBe("");
    expect(formatDateTime("2026-02-30", "studyDate")).toBe("");
    expect(formatDateTime("soon", "clock")).toBe("");
    expect(readCalendarDate("20230118")).toEqual({
      year: 2023,
      month: 1,
      day: 18,
    });
  });

  /** A typo in a format name must fail where it is made. */
  it("throws on an undeclared format", () => {
    expect(() => formatDateTime("2025-07-09", "nope")).toThrow(/nope/);
  });
});
