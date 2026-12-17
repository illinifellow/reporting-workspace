/**
 * The strip over the report's footer: it slides up while there is something to say — a key image
 * being added, a save that failed or waits for the network (with Retry), a conflict with another
 * window, the case edited in another tab (with "Edit here instead"), a sign, review or conclusion
 * step, the Latin-only hint — and slides away otherwise. Errors are reddish. In a narrow pane the
 * text ends with an ellipsis and the full text is in the tooltip.
 */
import classnames from "classnames";
import { useEffect } from "react";
import {
  LuLoaderCircle,
  LuPencil,
  LuRotateCcw,
  LuTriangleAlert,
  LuInfo,
} from "react-icons/lu";
import { formatUiString, useStrings } from "@/modules/i18n";
import { selectPendingCaptures } from "@/modules/keyimage/selectors";
import styles from "@/modules/report/components/strip/index.module.scss";
import {
  reportActions,
  type ReportStripMessage,
} from "@/modules/report/reducer";
import { selectReport } from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { REPORT_CONFIG } from "@/modules/report/config";

/** How long a transient message stays, in milliseconds. */
const TRANSIENT_MS = REPORT_CONFIG.timings.stripTransientMs;

/** @returns The strip. */
export const ReportStrip = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const report = useAppSelector(selectReport);
  const capturing =
    Object.keys(useAppSelector(selectPendingCaptures)).length > 0;
  const { save, saveReason, strip } = report.ui;
  useEffect(() => {
    if (!strip || strip.tone === "busy") return;
    const timer = setTimeout(
      () => dispatch(reportActions.SET_STRIP(null)),
      TRANSIENT_MS,
    );
    return () => clearTimeout(timer);
  }, [dispatch, strip]);
  const saveMessage: ReportStripMessage | null =
    save === "failed"
      ? saveReason === "locked"
        ? { key: "locked", tone: "error" }
        : {
            key: "failed",
            tone: "error",
            params: {
              reason:
                strings.reasons[saveReason ?? "unknown"] ??
                strings.reasons.unknown,
            },
          }
      : save === "offline"
        ? { key: "offline", tone: "default" }
        : save === "conflict"
          ? { key: "conflict", tone: "error" }
          : null;
  // Another tab edits the case: said for as long as this tab stays read-only.
  const lockMessage: ReportStripMessage | null =
    report.ui.lock === "shadowed" ? { key: "otherTab", tone: "default" } : null;
  const message: ReportStripMessage | null = capturing
    ? { key: "capturing", tone: "busy" }
    : (strip ?? lockMessage ?? saveMessage);
  const params: Record<string, string | number> = { ...message?.params };
  if (typeof params.reasonKey === "string")
    params.reason =
      strings.reasons[params.reasonKey] ?? strings.reasons.unknown;
  const text = message
    ? formatUiString(strings.strip[message.key], params)
    : "";
  const retry =
    !capturing &&
    !strip &&
    (save === "failed" || save === "offline") &&
    saveReason !== "locked";
  const caseId = report.data.caseId;
  const takeOver = Boolean(lockMessage && message === lockMessage && caseId);
  const Icon =
    message?.tone === "busy"
      ? LuLoaderCircle
      : message?.tone === "error"
        ? LuTriangleAlert
        : LuInfo;
  return (
    <div
      className={classnames(styles.strip, {
        [styles._shown]: Boolean(message),
      })}
      data-tone={message?.tone}
      role={"status"}
      aria-live={"polite"}
      aria-hidden={!message}
    >
      <Icon
        className={styles.icon}
        aria-hidden={"true"}
        data-busy={message?.tone === "busy"}
      />
      <span className={`${styles.text} truncate`} title={text}>
        {text}
      </span>
      {retry ? (
        <button
          type={"button"}
          className={styles.retry}
          onClick={() => dispatch(reportActions.RETRY_SAVE())}
        >
          <LuRotateCcw aria-hidden={"true"} />
          {strings.strip.retry}
        </button>
      ) : null}
      {takeOver ? (
        <button
          type={"button"}
          className={styles.retry}
          onClick={() =>
            caseId && dispatch(reportActions.TAKE_LOCK({ caseId }))
          }
        >
          <LuPencil aria-hidden={"true"} />
          {strings.strip.takeOver}
        </button>
      ) : null}
    </div>
  );
};

export default ReportStrip;
