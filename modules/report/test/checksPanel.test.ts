/**
 * The Checks panel closing by itself. Breaks if the panel stays open after the reader resolved the
 * last check, or if it closes when the reader opened it on an already empty list or switched case.
 */
import { shouldCloseChecks } from "@/modules/report/sagas/checksPanel";

const OPEN = { caseId: "case-1", panel: "checks" as const, count: 1 };

describe("checks panel auto close", () => {
  /** The last check applied or dismissed: nothing left to look at. */
  it("closes when the last open check is resolved", () => {
    expect(shouldCloseChecks(OPEN, { ...OPEN, count: 0 })).toBe(true);
  });

  /** Some checks still open. */
  it("stays while checks remain", () => {
    expect(
      shouldCloseChecks({ ...OPEN, count: 3 }, { ...OPEN, count: 2 }),
    ).toBe(false);
  });

  /** The reader opened the panel on an empty list: nothing fell to zero. */
  it("stays when opened on an empty list", () => {
    expect(
      shouldCloseChecks(
        { ...OPEN, panel: null, count: 0 },
        { ...OPEN, count: 0 },
      ),
    ).toBe(false);
    expect(
      shouldCloseChecks({ ...OPEN, count: 0 }, { ...OPEN, count: 0 }),
    ).toBe(false);
  });

  /** Another case opened: its count is not the reader resolving checks. */
  it("stays when the case changed", () => {
    expect(
      shouldCloseChecks(OPEN, { ...OPEN, caseId: "case-2", count: 0 }),
    ).toBe(false);
  });

  /** Another panel is open. */
  it("ignores other panels", () => {
    expect(
      shouldCloseChecks(
        { ...OPEN, panel: "history" as never },
        { ...OPEN, panel: "history" as never, count: 0 },
      ),
    ).toBe(false);
  });
});
