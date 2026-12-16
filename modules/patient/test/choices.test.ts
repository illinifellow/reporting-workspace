/**
 * @file The sheet's stored choices and its slice.
 *
 * Fails when a malformed stored value breaks the sheet, a toggle flips the wrong flag, or a
 * failed read leaves the case pending.
 */
import {
  DEFAULT_CHOICES,
  patientActions,
  patientSlice,
} from "@/modules/patient/reducer";
import { parseChoices } from "@/modules/patient/sagas";

describe("parseChoices", () => {
  /** Garbage falls back to the defaults field by field. */
  it("keeps well-formed fields and defaults the rest", () => {
    expect(parseChoices(null)).toEqual(DEFAULT_CHOICES);
    expect(
      parseChoices({ shown: false, open: { history: false, studies: "x" } }),
    ).toEqual({
      shown: false,
      open: { ...DEFAULT_CHOICES.open, history: false },
    });
  });
});

describe("patientSlice", () => {
  const reduce = patientSlice.reducer;

  /** A section toggle touches that section alone; the sheet toggle the sheet alone. */
  it("toggles the sheet and one section", () => {
    const state = reduce(
      reduce(undefined, patientActions.TOGGLE_SECTION("studies")),
      patientActions.TOGGLE_SHOWN(),
    );
    expect(state.ui.shown).toBe(!DEFAULT_CHOICES.shown);
    expect(state.ui.open).toEqual({
      ...DEFAULT_CHOICES.open,
      studies: !DEFAULT_CHOICES.open.studies,
    });
  });

  /** A failed read is recorded per case, so the sheet offers a retry instead of a sketch forever. */
  it("records a failed read per case", () => {
    const state = reduce(
      reduce(undefined, patientActions.GET_INFO({ caseId: "a" })),
      patientActions.GET_INFO_FAILURE({ caseId: "a", error: "NETWORK" }),
    );
    expect(state.requests).toEqual({ a: "failure" });
    expect(state.errors).toEqual({ a: "NETWORK" });
  });
});
