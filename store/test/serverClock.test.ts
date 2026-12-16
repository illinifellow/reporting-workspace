/**
 * @file Server clock: a hold countdown follows the server's time read from the `Date` header of API
 * answers, so a browser clock that runs fast or slow neither ends Reopen early nor keeps it too long.
 */
import { apiRequest } from "@/modules/http";
import {
  noteServerDate,
  readServerNow,
  resetServerClock,
} from "@/store/serverClock";

afterEach(resetServerClock);

describe("server clock", () => {
  /** A browser running two minutes fast must still count to the server's deadline. */
  it("counts against the server's time", () => {
    const browserNow = Date.parse("2026-12-16T12:02:00.000Z");
    noteServerDate("Wed, 16 Dec 2026 12:00:00 GMT", browserNow);
    expect(readServerNow(browserNow)).toBe(
      Date.parse("2026-12-16T12:00:00.500Z"),
    );
  });

  /** A missing or broken header must not throw the clock off. */
  it("ignores an absent or unreadable header", () => {
    noteServerDate(null, 1000);
    noteServerDate("not a date", 1000);
    expect(readServerNow(1000)).toBe(1000);
  });

  /** The offset comes from every API answer without any caller doing anything. */
  it("is set by API answers", async () => {
    const serverDate = new Date(Date.now() - 60_000).toUTCString();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => "{}",
      headers: new Headers({ Date: serverDate }),
    });
    await apiRequest("/api/me");
    expect(readServerNow() - Date.now()).toBeLessThan(-58_000);
  });
});
