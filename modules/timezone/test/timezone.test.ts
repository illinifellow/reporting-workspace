/**
 * The reader's zone sent with a sign or reopen. Breaks if an unknown or empty zone name is passed
 * on to the server, or a known zone is dropped from the body.
 */
import {
  isKnownTimezone,
  readClientTimezone,
  zoneBody,
} from "@/modules/timezone";

describe("timezone", () => {
  it("accepts IANA names the runtime knows and nothing else", () => {
    expect(isKnownTimezone("Europe/Berlin")).toBe(true);
    expect(isKnownTimezone("Mars/Olympus_Mons")).toBe(false);
    expect(isKnownTimezone("  ")).toBe(false);
    expect(isKnownTimezone(42)).toBe(false);
  });

  it("reads the runtime's own zone as a known name", () => {
    expect(isKnownTimezone(readClientTimezone())).toBe(true);
  });

  it("carries a known zone in the body and leaves the body empty without one", () => {
    expect(zoneBody("Asia/Tokyo")).toEqual({ clientTimezone: "Asia/Tokyo" });
    expect(zoneBody(null)).toEqual({});
  });
});
