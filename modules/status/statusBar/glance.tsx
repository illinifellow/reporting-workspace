/**
 * The status bar's at-a-glance fragments on the right: plain text with mono numbers, nothing boxed,
 * joined by " · " in the bar. Each returns null while it has nothing to say.
 *
 * - `TodayWork`: cases signed today and their median read time, from the day's pace figures the
 *   stats already hold (refreshed after each sign);
 * - `HoldLeft`: the countdown of the open case's hold after a sign.
 */
import { formatUiString, useStrings } from "@/modules/i18n";
import {
  formatHoldLeft,
  holdStateOf,
  selectReport,
} from "@/modules/report/selectors";
import { resolveStatusStrings } from "@/modules/status/strings";
import styles from "@/modules/status/statusBar/index.module.scss";
import { useNow } from "@/modules/worklist/useNow";
import { useAppSelector } from "@/store/hooks";

/**
 * @param ms - A read time, ms.
 * @param template - The copy, `{minutes}` and `{seconds}`.
 * @returns E.g. `6m 12s`.
 */
export const formatReadTime = (ms: number, template: string): string => {
  const seconds = Math.round(Math.max(0, ms) / 1000);
  return formatUiString(template, {
    minutes: Math.floor(seconds / 60),
    seconds: seconds % 60,
  });
};

/** @returns Today's signed count and median read time, or null until the pace is loaded. */
export const TodayWork = () => {
  const strings = useStrings(resolveStatusStrings);
  const pace = useAppSelector((state) => state.stats.data.pace?.value ?? null);
  if (!pace) return null;
  const { cases, medianActiveMs } = pace.figures;
  return (
    <span className={styles.fragment} data-fragment={"today"}>
      {formatUiString(
        cases > 0 ? strings.glance.today : strings.glance.todayNone,
        {
          count: cases,
          median: formatReadTime(medianActiveMs, strings.glance.readTime),
        },
      )}
    </span>
  );
};

/** @returns The hold's countdown while the open case is on hold, else null. */
export const HoldLeft = () => {
  const strings = useStrings(resolveStatusStrings);
  const report = useAppSelector(selectReport);
  const { caseStatus, holdUntil } = report.data;
  const now = useNow(caseStatus === "on_hold");
  const hold = holdStateOf(caseStatus, holdUntil, now);
  if (hold.kind !== "hold") return null;
  return (
    <span className={styles.fragment} data-fragment={"hold"}>
      {formatUiString(strings.glance.hold, {
        left: formatHoldLeft(hold.leftMs),
      })}
    </span>
  );
};
