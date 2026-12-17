/**
 * The one status of checking the report, shown in the strip over the footer: the AI review that
 * runs by itself and the rule-based checks fill one list (the Checks panel), so one line names their
 * combined result — "Checking the report…" while the review runs, then how many things the panel
 * holds and when the report was checked. Pure code.
 */
import type { AutoCheckState } from "@/modules/assist/reducer";
import { formatDateTime } from "@/modules/datetime";
import type { ReportStripMessage } from "@/modules/report/reducer";

/** What the check status is derived from. */
export interface CheckStatusInput {
  /** The automatic AI review's state. */
  auto: AutoCheckState;
  /** Open items of the Checks panel (`selectOpenChecks`). */
  count: number;
  /** Whether any of them blocks Sign. */
  blocking: boolean;
  /** Whether the report is a draft editable here; a signed or held report shows no check status. */
  draft: boolean;
}

/**
 * @param input - {@link CheckStatusInput}.
 * @returns The strip message, or `null` when there is nothing to say: not a draft, or no review ran
 *   yet and the panel is empty. `checking` (busy) while the review runs; `checksFound` with the
 *   panel's count and the time of the check; `checksClean` with the time when the panel is empty;
 *   `checksFailed` / `checksFailedFound` when the review could not finish; `checksOpen` with the
 *   count before any review ran. Tone `error` when an item blocks Sign, `warn` for other items.
 */
export const checkStatusOf = ({
  auto,
  count,
  blocking,
  draft,
}: CheckStatusInput): ReportStripMessage | null => {
  if (!draft) return null;
  if (auto.status === "running") return { key: "checking", tone: "busy" };
  const tone = blocking ? "error" : "warn";
  if (auto.status === "idle")
    return count ? { key: "checksOpen", tone, params: { count } } : null;
  const time = formatDateTime(auto.at, "clock");
  if (auto.status === "failed")
    return count
      ? { key: "checksFailedFound", tone, params: { count, time } }
      : { key: "checksFailed", tone: "default", params: { time } };
  return count
    ? { key: "checksFound", tone, params: { count, time } }
    : { key: "checksClean", tone: "done", params: { time } };
};
