/**
 * What closing the tab would leave behind. Breaks if the tab closes without asking while typed text
 * has not reached the outbound journal or the open case waits for the reader's Sign, or if it asks
 * about a case that is signed, queued for signing, or not the one open.
 */
import { readLeaveReasons } from "@/modules/leave/work";
import { createStore } from "@/store/configureStore";
import type { RootState } from "@/store/state";

const stateWith = (
  report: Partial<RootState["report"]["data"]>,
  save: RootState["report"]["ui"]["save"],
  openId: string | null = "case-1",
): RootState => {
  const state = createStore().getState();
  return {
    ...state,
    case: { ...state.case, data: { ...state.case.data, openId } },
    report: {
      ...state.report,
      data: { ...state.report.data, caseId: "case-1", ...report },
      ui: { ...state.report.ui, save },
    },
  };
};

describe("readLeaveReasons", () => {
  it("asks while typed text waits for its save and while a draft waits for Sign", () =>
    expect(
      readLeaveReasons(stateWith({ caseStatus: "draft" }, "pending")),
    ).toEqual(["unsaved", "sign"]));

  it("lets a saved, signed or sign-queued case go", () => {
    expect(
      readLeaveReasons(stateWith({ caseStatus: "on_hold" }, "saved")),
    ).toEqual([]);
    expect(
      readLeaveReasons(
        stateWith({ caseStatus: "draft", signQueued: true }, "saved"),
      ),
    ).toEqual([]);
    expect(
      readLeaveReasons(stateWith({ caseStatus: "unread" }, "prefilled")),
    ).toEqual([]);
  });

  it("ignores a report that is not the open case's", () =>
    expect(
      readLeaveReasons(stateWith({ caseStatus: "draft" }, "pending", "case-2")),
    ).toEqual([]));
});
