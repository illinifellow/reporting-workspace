/**
 * The strip stack over the report's footer: several messages at once in the configured order, each
 * with its own actions and the side panel its text opens, and a closed row that stays closed only
 * until what it says changes. Catches a message hiding another, rows out of order, a lost action,
 * a click opening the wrong panel and a dismissal that outlives a new result.
 */
import { REPORT_CONFIG } from "@/modules/report/config";
import { reportActions, reportSlice } from "@/modules/report/reducer";
import {
  stripStackOf,
  type StripStackInput,
  VIEW_ONLY_VERSION_KINDS,
} from "@/modules/report/stripStack";

const ORDER = REPORT_CONFIG.stripOrder;
const QUIET: StripStackInput = {
  versionAt: null,
  versionViewOnly: false,
  capturing: false,
  notice: null,
  save: "idle",
  saveReason: null,
  shadowed: false,
  caseId: "case-1",
  checks: null,
};
const CHECKS = {
  key: "checksFound",
  tone: "warn" as const,
  params: { count: 3, time: "19:05" },
};

describe("stripStackOf", () => {
  /** Nothing to say: no rows. */
  it("is empty when nothing happens", () => {
    expect(stripStackOf(QUIET, ORDER)).toEqual([]);
  });

  /** A past version on view and the check result show together, the version above the checks. */
  it("stacks the past version and the checks in the configured order", () => {
    const rows = stripStackOf(
      {
        ...QUIET,
        versionAt: "2026-12-17T15:37:00.000Z",
        checks: CHECKS,
        fixable: 2,
      },
      ORDER,
    );
    expect(rows.map((row) => row.id)).toEqual(["version", "checks"]);
    expect(rows[0]).toMatchObject({
      key: "pastVersion",
      actions: ["restore", "backToLatest"],
      opens: "history",
    });
    expect(rows[1]).toMatchObject({
      key: "checksFound",
      opens: "checks",
      actions: ["applyAll", "dismissAll", "review"],
    });
  });

  /** Fix all, Dismiss all and Review ride only on a row that counts open checks. */
  it("offers the bulk actions only while checks are open", () => {
    const [clean] = stripStackOf(
      { ...QUIET, checks: { key: "checksClean", tone: "done" } },
      ORDER,
    );
    expect(clean.actions).toEqual([]);
  });

  /** Fix all is offered only while an open check has one clear edit; Dismiss all and Review stay. */
  it("offers Fix all only when a check can be fixed", () => {
    const actionsWith = (fixable?: number) =>
      stripStackOf({ ...QUIET, checks: CHECKS, fixable }, ORDER)[0].actions;
    expect(actionsWith(0)).toEqual(["dismissAll", "review"]);
    expect(actionsWith(undefined)).toEqual(["dismissAll", "review"]);
    expect(actionsWith(1)).toEqual(["applyAll", "dismissAll", "review"]);
    expect(actionsWith(3)).toEqual(["applyAll", "dismissAll", "review"]);
  });

  /** Every message coexists; a transient notice no longer hides the save failure or the lock. */
  it("keeps every message, each with its own action, in config order", () => {
    const rows = stripStackOf(
      {
        ...QUIET,
        versionAt: "2026-12-17T15:37:00.000Z",
        capturing: true,
        notice: { key: "reviewClean", tone: "default" },
        save: "failed",
        saveReason: "network",
        shadowed: true,
        checks: CHECKS,
      },
      ORDER,
    );
    expect(rows.map((row) => row.id)).toEqual([...ORDER]);
    expect(rows.find((row) => row.id === "save")?.actions).toEqual([]);
    expect(rows.find((row) => row.id === "lock")?.actions).toEqual([
      "takeOver",
    ]);
    expect(rows.find((row) => row.id === "notice")?.opens).toBeNull();
  });

  /** A save refused because the report is signed offers no Retry. */
  it("offers no retry for a locked report", () => {
    const [row] = stripStackOf(
      { ...QUIET, save: "failed", saveReason: "locked" },
      ORDER,
    );
    expect(row).toMatchObject({ key: "locked", actions: [] });
  });

  /** The order comes from the config: a reversed order reverses the rows. */
  it("follows the given order", () => {
    const rows = stripStackOf(
      { ...QUIET, versionAt: "2026-12-17T15:37:00.000Z", checks: CHECKS },
      [...ORDER].reverse(),
    );
    expect(rows.map((row) => row.id)).toEqual(["checks", "version"]);
  });

  /** A signed or reopened version is a record: viewing it offers only the way back. */
  it("offers no Restore for a view-only version", () => {
    const at = "2026-12-17T15:37:00.000Z";
    const [editable] = stripStackOf({ ...QUIET, versionAt: at }, ORDER);
    expect(editable.actions).toEqual(["restore", "backToLatest"]);
    const [record] = stripStackOf(
      { ...QUIET, versionAt: at, versionViewOnly: true },
      ORDER,
    );
    expect(record.actions).toEqual(["backToLatest"]);
    expect(VIEW_ONLY_VERSION_KINDS).toEqual(["signed", "reopened"]);
  });
});

describe("strip dismissal", () => {
  /** A closed row stays closed while it says the same, the others stay; a new result shows again. */
  it("hides a dismissed row until what it says changes", () => {
    const input = {
      ...QUIET,
      versionAt: "2026-12-17T15:37:00.000Z",
      checks: CHECKS,
    };
    const [, checks] = stripStackOf(input, ORDER);
    const state = reportSlice.reducer(
      undefined,
      reportActions.DISMISS_STRIP({
        id: checks.id,
        signature: checks.signature,
      }),
    );
    const dismissed = state.ui.stripDismissed;
    expect(stripStackOf(input, ORDER, dismissed).map((row) => row.id)).toEqual([
      "version",
    ]);
    const newer = {
      ...input,
      checks: { ...CHECKS, params: { count: 2, time: "19:12" } },
    };
    expect(stripStackOf(newer, ORDER, dismissed).map((row) => row.id)).toEqual([
      "version",
      "checks",
    ]);
  });
});
