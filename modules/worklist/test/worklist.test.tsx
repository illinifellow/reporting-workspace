/**
 * The worklist: the visible list (tabs, search, sort, the pinned open case), the counts, the
 * keyboard cursor and opening a case, the hold countdown, and the pane's two forms. Breaks if a
 * tab shows another status, if ↑ ↓ Enter stop opening cases, if opening stops announcing
 * `case/OPENED`, or if a status chip loses its word.
 */
import { fireEvent, screen } from "@testing-library/react";
import { commandActions } from "@/modules/command/reducer";
import { workstationActions } from "@/modules/workstation/reducer";
import { StatusChip } from "@/modules/worklist/components/statusChip";
import { Worklist } from "@/modules/worklist";
import { formatHoldLeft, formatUpdated } from "@/modules/worklist/format";
import { worklistActions } from "@/modules/worklist/reducer";
import { parseView, DEFAULT_VIEW } from "@/modules/worklist/sagas";
import {
  compareCases,
  selectFirstUnreadId,
  selectTabCounts,
  selectVisibleCases,
} from "@/modules/worklist/selectors";
import type { WorklistCase } from "@/modules/worklist/types";
import { createStore } from "@/store/configureStore";
import { renderWithStore } from "@/test/renderWithStore";

const makeCase = (
  id: string,
  patch: Partial<WorklistCase> = {},
): WorklistCase => ({
  id,
  status: "unread",
  holdUntil: null,
  signedAt: null,
  updatedAt: "2026-12-16T10:00:00.000Z",
  latestSeq: 1,
  patientName: `Patient ${id}`,
  sex: "F",
  ageYears: 50,
  accession: `ACC${id}`,
  studyDate: "2026-12-10",
  region: "lumbar",
  description: "MRI lumbar spine",
  priorsCount: 1,
  ...patch,
});

const CASES = [
  makeCase("a", {
    patientName: "Jane Doe",
    status: "draft",
    updatedAt: "2026-12-16T11:00:00.000Z",
  }),
  makeCase("b", {
    patientName: "Tom Cruise",
    status: "unread",
    updatedAt: "2026-12-16T09:00:00.000Z",
  }),
  makeCase("c", {
    patientName: "Emma Stone",
    status: "on_hold",
    holdUntil: "2026-12-16T12:10:00.000Z",
  }),
  makeCase("d", {
    patientName: "Keanu Reeves",
    status: "signed",
    accession: "XYZ77",
  }),
];

const loaded = () => {
  const store = createStore();
  store.dispatch(
    worklistActions.GET_CASES_SUCCESS({ cases: CASES, at: Date.now() }),
  );
  return store;
};

describe("worklist selectors", () => {
  it("shows a tab's statuses only, and counts every tab", () => {
    const store = loaded();
    store.dispatch(worklistActions.SET_TAB("drafts"));
    expect(selectVisibleCases(store.getState()).map((item) => item.id)).toEqual(
      ["a"],
    );
    expect(selectTabCounts(store.getState())).toEqual({
      today: 4,
      drafts: 1,
      hold: 1,
      signed: 1,
    });
  });

  it("finds a case by every word of the search, in name or accession", () => {
    const store = loaded();
    store.dispatch(worklistActions.SET_QUERY("xyz7"));
    expect(selectVisibleCases(store.getState()).map((item) => item.id)).toEqual(
      ["d"],
    );
    store.dispatch(worklistActions.SET_QUERY("jane doe"));
    expect(selectVisibleCases(store.getState()).map((item) => item.id)).toEqual(
      ["a"],
    );
  });

  it("sorts by a column and flips on a second press", () => {
    const store = loaded();
    store.dispatch(worklistActions.SORT_BY("patientName"));
    expect(selectVisibleCases(store.getState())[0].patientName).toBe(
      "Emma Stone",
    );
    store.dispatch(worklistActions.SORT_BY("patientName"));
    expect(selectVisibleCases(store.getState())[0].patientName).toBe(
      "Tom Cruise",
    );
  });

  it("puts what needs work first when sorting by status", () => {
    const sorted = [...CASES].sort(
      compareCases({ key: "status", direction: "asc" }),
    );
    expect(sorted.map((item) => item.status)).toEqual([
      "unread",
      "draft",
      "on_hold",
      "signed",
    ]);
  });

  it("finds the first unread case", () => {
    expect(selectFirstUnreadId(loaded().getState())).toBe("b");
  });

  it("keeps a usable stored view and the default for junk", () => {
    expect(
      parseView({ tab: "hold", sort: { key: "studyDate", direction: "asc" } }),
    ).toEqual({
      tab: "hold",
      sort: { key: "studyDate", direction: "asc" },
    });
    expect(parseView({ tab: "nowhere", sort: { key: "x" } })).toEqual(
      DEFAULT_VIEW,
    );
  });
});

describe("keyboard and opening", () => {
  it("moves the cursor and opens the case under it with Enter while the worklist has the focus", () => {
    const store = loaded();
    store.dispatch(workstationActions.FOCUS_PANE("worklist"));
    store.dispatch(
      commandActions.INVOKE({ id: "worklist.next", source: "keyboard" }),
    );
    store.dispatch(
      commandActions.INVOKE({ id: "worklist.next", source: "keyboard" }),
    );
    store.dispatch(
      commandActions.INVOKE({ id: "worklist.open", source: "keyboard" }),
    );
    const second = selectVisibleCases(loaded().getState())[1].id;
    expect(store.getState().case.data.openId).toBe(second);
    expect(store.getState().status.data.messages.at(-1)?.key).toBe(
      "caseOpened",
    );
  });

  it("opens the first unread case from anywhere", () => {
    const store = loaded();
    store.dispatch(
      commandActions.INVOKE({
        id: "worklist.openFirstUnread",
        source: "keyboard",
      }),
    );
    expect(store.getState().case.data.openId).toBe("b");
  });

  it("refuses Enter with no row under the cursor", () => {
    const store = loaded();
    store.dispatch(
      commandActions.INVOKE({ id: "worklist.open", source: "keyboard" }),
    );
    expect(store.getState().case.data.openId).toBeNull();
    expect(store.getState().command.data.last?.reason).toBe("noCursor");
  });
});

describe("formats", () => {
  it("counts a hold down in minutes and seconds, never below zero", () => {
    const end = "2026-12-16T12:10:00.000Z";
    expect(formatHoldLeft(end, Date.parse("2026-12-16T12:00:19.000Z"))).toBe(
      "9:41",
    );
    expect(formatHoldLeft(end, Date.parse("2026-12-16T13:00:00.000Z"))).toBe(
      "0:00",
    );
  });

  it("writes an update from an earlier day in words", () => {
    const strings = { yesterday: "yesterday", daysAgo: "{count} days ago" };
    const now = Date.parse("2026-12-16T12:00:00");
    expect(formatUpdated("2026-12-15T09:00:00", now, strings)).toBe(
      "yesterday",
    );
    expect(formatUpdated("2026-12-12T09:00:00", now, strings)).toBe(
      "4 days ago",
    );
  });
});

describe("worklist pane", () => {
  it("draws a word on every status chip, with the hold countdown", () => {
    renderWithStore(
      <StatusChip
        status={"on_hold"}
        holdUntil={"2026-12-16T12:10:00.000Z"}
        now={Date.parse("2026-12-16T12:00:19.000Z")}
      />,
    );
    expect(screen.getByText("On hold")).toBeInTheDocument();
    expect(screen.getByText("· 9:41")).toBeInTheDocument();
  });

  it("shows skeletons until the list arrives, and switches tabs", () => {
    const store = createStore();
    const { container } = renderWithStore(<Worklist />, store);
    expect(container.querySelector('[data-skeleton="grid"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Drafts/ }));
    expect(store.getState().worklist.ui.tab).toBe("drafts");
  });

  it("opens a case from its card", () => {
    const store = loaded();
    renderWithStore(<Worklist />, store);
    fireEvent.click(
      screen.getByRole("button", { name: "Open the case of Tom Cruise" }),
    );
    expect(store.getState().case.data.openId).toBe("b");
  });
});
