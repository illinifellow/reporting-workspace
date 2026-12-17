/**
 * The leave question asked before the app switches or closes a case with work left behind. Breaks
 * if a case waiting for the reader's Sign is left without the question, if Stay lets the move run or
 * Leave drops it, if a newer move leaves the older one hanging, or if a case only looked at asks.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { LeaveConfirm } from "@/modules/leave/confirm";
import { requestLeave } from "@/modules/leave/hold";
import { readAbandonedWork } from "@/modules/leave/work";
import { createStore } from "@/store/configureStore";
import type { RootState } from "@/store/state";
import { renderWithStore } from "@/test/renderWithStore";

/** @returns A root state whose open case `case-1` has the given report status and save state. */
const stateWith = (
  caseStatus: RootState["report"]["data"]["caseStatus"],
  save: RootState["report"]["ui"]["save"],
): RootState => {
  const state = createStore().getState();
  return {
    ...state,
    case: { ...state.case, data: { ...state.case.data, openId: "case-1" } },
    report: {
      ...state.report,
      data: { ...state.report.data, caseId: "case-1", caseStatus },
      ui: { ...state.report.ui, save },
    },
  };
};

describe("readAbandonedWork", () => {
  it("names a case waiting for Sign before text still being saved", () => {
    expect(readAbandonedWork(stateWith("draft", "pending"))?.stage).toBe(
      "sign",
    );
    expect(readAbandonedWork(stateWith("on_hold", "pending"))?.stage).toBe(
      "task",
    );
  });

  it("names nothing for a case only looked at", () =>
    expect(readAbandonedWork(stateWith("unread", "prefilled"))).toBeNull());
});

describe("LeaveConfirm", () => {
  /** @returns The rendered dialog over a store whose open case waits for Sign. */
  const renderOverDraft = () =>
    renderWithStore(
      <LeaveConfirm />,
      createStore(stateWith("draft", "saved") as never),
    );

  it("asks about the Sign and drops the move on Stay", async () => {
    renderOverDraft();
    let answer: Promise<boolean> = Promise.resolve(true);
    act(() => {
      answer = requestLeave();
    });
    expect(screen.getByText("Leave without signing?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stay and sign" }));
    await expect(answer).resolves.toBe(false);
  });

  it("lets the move run on Leave", async () => {
    renderOverDraft();
    let answer: Promise<boolean> = Promise.resolve(false);
    act(() => {
      answer = requestLeave();
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Leave without signing" }),
    );
    await expect(answer).resolves.toBe(true);
  });

  it("drops an older held move when a newer one arrives", async () => {
    renderOverDraft();
    let older: Promise<boolean> = Promise.resolve(true);
    let newer: Promise<boolean> = Promise.resolve(false);
    act(() => {
      older = requestLeave();
      newer = requestLeave();
    });
    await expect(older).resolves.toBe(false);
    fireEvent.click(
      screen.getByRole("button", { name: "Leave without signing" }),
    );
    await expect(newer).resolves.toBe(true);
  });
});
