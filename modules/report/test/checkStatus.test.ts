/**
 * The one check status of the report strip: running, things to check, nothing to check, a review
 * that could not finish, and a signed report. Catches two statuses that disagree again — a count
 * other than the Checks panel's, a "clean" line while the panel holds items, or a status on a report
 * that can no longer change.
 */
import type { AutoCheckState } from "@/modules/assist/reducer";
import { formatDateTime } from "@/modules/datetime";
import { checkStatusOf } from "@/modules/report/checkStatus";

const AT = "2026-12-17T15:43:00.000Z";
const done = (count: number): AutoCheckState => ({
  status: "done",
  count,
  at: AT,
});

describe("checkStatusOf", () => {
  /** While the review runs the strip says so, whatever the panel holds. */
  it("says the report is being checked while the review runs", () => {
    expect(
      checkStatusOf({
        auto: { status: "running", count: 0, at: null },
        count: 3,
        blocking: false,
        draft: true,
      }),
    ).toEqual({ key: "checking", tone: "busy" });
  });

  /** The count is the panel's, not the review's own: rule checks and AI remarks are one list. */
  it("names the panel's count and the time once the review is done", () => {
    expect(
      checkStatusOf({ auto: done(0), count: 2, blocking: false, draft: true }),
    ).toEqual({
      key: "checksFound",
      tone: "warn",
      params: { count: 2, time: formatDateTime(AT, "clock") },
    });
  });

  /** A blocking item makes the status an error, as the Sign button is blocked too. */
  it("turns red when an item blocks Sign", () => {
    expect(
      checkStatusOf({ auto: done(1), count: 1, blocking: true, draft: true })
        ?.tone,
    ).toBe("error");
  });

  /** "Nothing to check" only when the panel is empty, even if the review found something before. */
  it("says nothing to check only when the panel is empty", () => {
    expect(
      checkStatusOf({ auto: done(2), count: 0, blocking: false, draft: true }),
    ).toEqual({
      key: "checksClean",
      tone: "done",
      params: { time: formatDateTime(AT, "clock") },
    });
  });

  /** A failed review keeps the panel's count and never claims the report is clean. */
  it("keeps the count when the review could not finish", () => {
    const failed: AutoCheckState = { status: "failed", count: 0, at: AT };
    expect(
      checkStatusOf({ auto: failed, count: 1, blocking: false, draft: true })
        ?.key,
    ).toBe("checksFailedFound");
    expect(
      checkStatusOf({ auto: failed, count: 0, blocking: false, draft: true })
        ?.key,
    ).toBe("checksFailed");
  });

  /** Before any review the rule checks still show their count; an empty panel shows nothing. */
  it("shows the rule checks before any review and stays silent when empty", () => {
    const idle: AutoCheckState = { status: "idle", count: 0, at: null };
    expect(
      checkStatusOf({ auto: idle, count: 1, blocking: false, draft: true }),
    ).toEqual({ key: "checksOpen", tone: "warn", params: { count: 1 } });
    expect(
      checkStatusOf({ auto: idle, count: 0, blocking: false, draft: true }),
    ).toBeNull();
  });

  /** A signed or held report can't change, so it carries no check status. */
  it("shows nothing on a report that is not a draft", () => {
    expect(
      checkStatusOf({ auto: done(2), count: 2, blocking: false, draft: false }),
    ).toBeNull();
  });
});
