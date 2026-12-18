/**
 * The strip stack over the report's footer: every message the report has to say at once — the
 * past version on view, a key image being added, the case edited in another tab, a save that failed
 * or waits for the network, a transient notice, the check status — as rows of one strip, in the
 * order `stripOrder` of `modules/report/config.yaml` gives (top to bottom, the last row nearest the
 * footer); the strip component keeps rows already on screen in place and adds new ones at the
 * bottom. Each row carries its copy key, tone, params, the action buttons it offers, the side
 * panel a click on its text opens, and a signature: a row the reader dismissed stays hidden until
 * its signature changes (a new check result, another version on view). Pure code.
 */
import { formatDateTime } from "@/modules/datetime";
import type {
  ReportPanel,
  ReportSaveState,
  ReportStripMessage,
} from "@/modules/report/reducer";

/** The rows the stack can hold; `stripOrder` in the config lists each once. */
export const STRIP_ROW_IDS = [
  "version",
  "checks",
  "lock",
  "save",
  "capture",
  "notice",
] as const;

/** One kind of row. */
export type StripRowId = (typeof STRIP_ROW_IDS)[number];

/** A button a row offers beside its text. */
export type StripAction =
  | "backToLatest"
  | "restore"
  | "takeOver"
  | "applyAll"
  | "dismissAll"
  | "review";

/** Check status keys that carry a count of open checks: their row offers Dismiss all and Review, and Fix all while a check has one clear edit. */
const CHECKS_WITH_COUNT = ["checksFound", "checksOpen", "checksFailedFound"];

/** One row of the stack. */
export interface StripEntry extends ReportStripMessage {
  id: StripRowId;
  /** Buttons after the text, in this order. */
  actions: StripAction[];
  /** The side panel a click on the text opens, or `null` when the text is plain. */
  opens: ReportPanel | null;
  /** What the row says; a dismissed row comes back once this changes. */
  signature: string;
}

/** What the stack is derived from. */
export interface StripStackInput {
  /** When the version on view was saved, or `null` when the live report is shown. */
  versionAt: string | null;
  /** Whether the version on view is a record only (signed, reopened): it can't be restored. */
  versionViewOnly: boolean;
  /** Whether a key image is being added. */
  capturing: boolean;
  /** The transient notice (`report.ui.strip`). */
  notice: ReportStripMessage | null;
  save: ReportSaveState;
  saveReason: string | null;
  /** Whether another tab edits the case, so this one is read-only. */
  shadowed: boolean;
  caseId: string | null;
  /** The check status (`modules/report/checkStatus.ts`). */
  checks: ReportStripMessage | null;
  /** How many open checks carry one clear edit: Fix all is offered only when there is one. */
  fixable?: number;
}

/**
 * @param input - {@link StripStackInput}.
 * @param order - Row ids top to bottom (`stripOrder` in the config).
 * @param dismissed - Signatures the reader dismissed, by row id.
 * @returns The rows to show, in `order`; a row whose signature equals its dismissed one is left
 *   out. The save row offers no action (the journal resends a transient failure by itself, a
 *   refused text is settled for the reader); the lock row offers "Edit here
 *   instead" when a case is open; the version row offers Restore (not for a signed or reopened
 *   version, a record only) and Back to the latest and opens History; the check row opens Checks
 *   and, while it counts open checks, offers Dismiss all and Review (opens Checks, as a click on
 *   the text does), and Fix all only while a check has one clear edit; with one open check the
 *   actions read Fix and Dismiss.
 */
export const stripStackOf = (
  input: StripStackInput,
  order: readonly StripRowId[],
  dismissed: Partial<Record<StripRowId, string>> = {},
): StripEntry[] => {
  const rows: Partial<Record<StripRowId, Omit<StripEntry, "signature">>> = {};
  const row = (
    id: StripRowId,
    message: ReportStripMessage,
    actions: StripAction[] = [],
    opens: ReportPanel | null = null,
  ) => (rows[id] = { ...message, id, actions, opens });
  if (input.versionAt)
    row(
      "version",
      {
        key: "pastVersion",
        tone: "warn",
        params: { time: formatDateTime(input.versionAt, "clock") },
      },
      input.versionViewOnly ? ["backToLatest"] : ["restore", "backToLatest"],
      "history",
    );
  if (input.checks)
    row(
      "checks",
      input.checks,
      CHECKS_WITH_COUNT.includes(input.checks.key)
        ? [
            ...((input.fixable ?? 0) > 0 ? (["applyAll"] as const) : []),
            "dismissAll",
            "review",
          ]
        : [],
      "checks",
    );
  if (input.shadowed)
    row(
      "lock",
      { key: "otherTab", tone: "default" },
      input.caseId ? ["takeOver"] : [],
    );
  const { save, saveReason } = input;
  if (save === "failed" && saveReason === "locked")
    row("save", { key: "locked", tone: "error" });
  // No Retry: a transient failure is sent again on its own, a refused text is settled for the reader.
  else if (save === "failed")
    row("save", {
      key: "failed",
      tone: "error",
      params: { reasonKey: saveReason ?? "unknown" },
    });
  else if (save === "offline") row("save", { key: "offline", tone: "default" });
  else if (save === "conflict") row("save", { key: "conflict", tone: "error" });
  if (input.capturing) row("capture", { key: "capturing", tone: "busy" });
  if (input.notice) row("notice", input.notice);
  return order.flatMap((id) => {
    const entry = rows[id];
    if (!entry) return [];
    const signature = JSON.stringify([entry.key, entry.params ?? null]);
    return dismissed[id] === signature ? [] : [{ ...entry, signature }];
  });
};

/**
 * Picks the reason copy of a save row for where the reader is: a reason that points to the Sync
 * panel ("held") reads without "Open Sync" while the panel is open.
 *
 * @param reasonKey - The row's reason key.
 * @param syncOpen - Whether the Sync panel is open.
 * @returns The key of the reason copy to show.
 */
export const reasonKeyOf = (reasonKey: string, syncOpen: boolean): string =>
  reasonKey === "held" && syncOpen ? "heldInSync" : reasonKey;

/** Version kinds that are records only: viewing one offers no Restore. */
export const VIEW_ONLY_VERSION_KINDS: readonly string[] = [
  "signed",
  "reopened",
];
