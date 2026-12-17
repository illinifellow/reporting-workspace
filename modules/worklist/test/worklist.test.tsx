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
import { formatEdited, formatHoldLeft } from "@/modules/worklist/format";
import { worklistActions } from "@/modules/worklist/reducer";
import { casesPath, parseView, DEFAULT_VIEW } from "@/modules/worklist/sagas";
import { listKey, WORKLIST_INITIAL_STATE } from "@/modules/worklist/reducer";
import {
  selectPlaceholderCount,
  selectTabCounts,
  selectVisibleCases,
} from "@/modules/worklist/selectors";
import type { StatusTotals, WorklistCase } from "@/modules/worklist/types";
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
  receivedAt: "2026-12-16T08:00:00.000Z",
  priorsCount: 1,
  lastPriorDate: "2020-05-22",
  keyImagesCount: 0,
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

const TOTALS: StatusTotals = { unread: 1, draft: 1, on_hold: 1, signed: 1 };

/** A store holding one received list of `cases` for the default view and a blank search. */
const loaded = (
  cases: WorklistCase[] = CASES,
  nextCursor: string | null = null,
  totals: StatusTotals = TOTALS,
) => {
  const store = createStore();
  store.dispatch(
    worklistActions.GET_CASES_SUCCESS({
      key: listKey(WORKLIST_INITIAL_STATE.ui, ""),
      query: "",
      cases,
      nextCursor,
      totals,
      unfilteredTotals: totals,
      datasetEpoch: 1,
      refresh: true,
      at: Date.now(),
    }),
  );
  return store;
};

describe("worklist selectors", () => {
  it("counts every tab from the totals and shows the list in server order", () => {
    const store = loaded();
    expect(selectVisibleCases(store.getState()).map((item) => item.id)).toEqual(
      ["a", "b", "c", "d"],
    );
    expect(selectTabCounts(store.getState())).toEqual({
      today: 4,
      drafts: 1,
      hold: 1,
      signed: 1,
    });
  });

  it("stands placeholders in for exactly the cases the next batch brings", () => {
    const totals = { unread: 13, draft: 0, on_hold: 0, signed: 0 };
    const store = loaded(CASES.slice(0, 1), "next", totals);
    expect(selectPlaceholderCount(store.getState())).toBe(0);
    store.dispatch(worklistActions.GET_MORE_CASES_STARTED());
    expect(selectPlaceholderCount(store.getState())).toBe(10);
    const nearEnd = loaded(CASES, "next", totals);
    nearEnd.dispatch(worklistActions.GET_MORE_CASES_STARTED());
    expect(selectPlaceholderCount(nearEnd.getState())).toBe(9);
  });

  it("appends a batch without repeating a case and drops lists of an older dataset", () => {
    const store = loaded(CASES.slice(0, 2), "next");
    const key = listKey(WORKLIST_INITIAL_STATE.ui, "");
    store.dispatch(
      worklistActions.GET_MORE_CASES_SUCCESS({
        key,
        query: "",
        cases: CASES.slice(1),
        nextCursor: null,
        totals: TOTALS,
        unfilteredTotals: TOTALS,
        datasetEpoch: 1,
      }),
    );
    expect(store.getState().worklist.data.lists[key].ids).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    store.dispatch(
      worklistActions.GET_CASES_SUCCESS({
        key: "other",
        query: "",
        cases: [],
        nextCursor: null,
        totals: TOTALS,
        unfilteredTotals: TOTALS,
        datasetEpoch: 2,
        refresh: false,
        at: Date.now(),
      }),
    );
    expect(Object.keys(store.getState().worklist.data.lists)).toEqual([
      "other",
    ]);
  });

  it("keeps a usable stored view and the default for junk", () => {
    expect(
      parseView({
        tab: "hold",
        sort: { key: "waiting", direction: "asc" },
        columns: { accession: false, keyImagesCount: true, nowhere: true },
      }),
    ).toEqual({
      tab: "hold",
      sort: { key: "waiting", direction: "asc" },
      columns: { accession: false, keyImagesCount: true },
    });
    expect(parseView({ tab: "nowhere", sort: { key: "x" } })).toEqual(
      DEFAULT_VIEW,
    );
  });

  it("asks for every status of a tab, the search and the cursor", () => {
    expect(
      casesPath({
        statuses: ["draft", "on_hold"],
        query: "jane",
        sort: { key: "patientName", direction: "asc" },
        cursor: "abc",
        limit: 3,
      }),
    ).toBe(
      "/api/cases?status=draft&status=on_hold&q=jane&sort=patientName&order=asc&cursor=abc&limit=3",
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

  it("closes the open case back to the welcome when Enter is pressed on it again", () => {
    const store = loaded();
    store.dispatch(workstationActions.FOCUS_PANE("worklist"));
    store.dispatch(
      commandActions.INVOKE({ id: "worklist.next", source: "keyboard" }),
    );
    const enter = () =>
      store.dispatch(
        commandActions.INVOKE({ id: "worklist.open", source: "keyboard" }),
      );
    enter();
    expect(store.getState().case.data.openId).not.toBeNull();
    enter();
    expect(store.getState().case.data.openId).toBeNull();
  });

  it("opens the first unread case from anywhere, asking the server for it", async () => {
    const store = loaded();
    const body = JSON.stringify({
      cases: [CASES[1]],
      nextCursor: null,
      totals: TOTALS,
      unfilteredTotals: TOTALS,
      datasetEpoch: 1,
    });
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => body,
    });
    const original = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      store.dispatch(
        commandActions.INVOKE({
          id: "worklist.openFirstUnread",
          source: "keyboard",
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(String(fetchMock.mock.calls[0][0])).toContain("status=unread");
      expect(store.getState().case.data.openId).toBe("b");
    } finally {
      globalThis.fetch = original;
    }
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

  it("writes when a report was edited relative to now, in minutes, hours or days", () => {
    const strings = {
      justNow: "just now",
      minutesAgo: "{count} min ago",
      hoursAgo: "{count} h ago",
      yesterday: "yesterday",
      daysAgo: "{count} days ago",
    };
    const now = Date.parse("2026-12-16T12:00:00");
    expect(formatEdited("2026-12-16T11:59:40", now, strings)).toBe("just now");
    expect(formatEdited("2026-12-16T11:55:00", now, strings)).toBe("5 min ago");
    expect(formatEdited("2026-12-16T09:30:00", now, strings)).toBe("2 h ago");
    expect(formatEdited("2026-12-15T09:00:00", now, strings)).toBe("yesterday");
    expect(formatEdited("2026-12-12T09:00:00", now, strings)).toBe(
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

  // Without totals the sketch fills the pane; jsdom has no layout, so the fit draws its minimum.
  it("shows skeletons until the list arrives, and switches tabs", () => {
    const store = createStore();
    const { container } = renderWithStore(<Worklist />, store);
    expect(
      container.querySelectorAll("[data-placeholder]").length,
    ).toBeGreaterThan(0);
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

describe("holds", () => {
  it("ends a hold the moment it runs out: the case reads as signed and the counts move", async () => {
    const until = new Date(Date.now() + 80).toISOString();
    const store = loaded([
      { ...CASES[1], status: "on_hold", holdUntil: until },
    ]);
    const id = CASES[1].id;
    expect(store.getState().worklist.data.cases[id].status).toBe("on_hold");
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(store.getState().worklist.data.cases[id]).toMatchObject({
      status: "signed",
      signedAt: until,
      holdUntil: null,
    });
    expect(store.getState().worklist.data.unfilteredTotals).toMatchObject({
      on_hold: TOTALS.on_hold - 1,
      signed: TOTALS.signed + 1,
    });
  });
});
