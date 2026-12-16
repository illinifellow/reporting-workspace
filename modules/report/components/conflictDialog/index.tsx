/**
 * The choice when another window saved the report and the two texts cannot be merged: keep the text
 * in this window, or use the version saved elsewhere. Each option says when it was written and how
 * much it holds; Compare shows both side by side with their differences. Whatever is not chosen
 * stays in the report history.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { LuFileText } from "react-icons/lu";
import Button from "@/components/button";
import { formatUiString, useStrings } from "@/modules/i18n";
import styles from "@/modules/report/components/conflictDialog/index.module.scss";
import { getEditorDocument } from "@/modules/report/editor/bridge";
import { compareTexts, plainTextOf, wordCountOf } from "@/modules/report/merge";
import { reportActions } from "@/modules/report/reducer";
import { selectReport } from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * Formats a clock time.
 *
 * @param at - Milliseconds or an ISO time.
 * @returns "14:41".
 */
const clock = (at: number | string): string =>
  new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** @returns The dialog (open while `report.ui.conflictDialog`). */
export const ConflictDialog = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const report = useAppSelector(selectReport);
  const [choice, setChoice] = useState<"ours" | "theirs">("ours");
  const [comparing, setComparing] = useState(false);
  const { conflict, savedDocument } = report.data;
  const open = report.ui.conflictDialog && Boolean(conflict);
  const ours =
    (open && (getEditorDocument() ?? report.data.unsavedDocument)) || null;
  const oursText = ours ? plainTextOf(ours) : "";
  const theirsText = conflict ? plainTextOf(conflict.document) : "";
  const changes =
    ours && savedDocument
      ? compareTexts(plainTextOf(savedDocument), oursText).filter(
          (run) => run.kind !== "equal",
        ).length
      : 0;
  const runs = comparing ? compareTexts(theirsText, oursText) : [];
  return (
    <Dialog.Root open={open}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content
          className={styles.dialog}
          data-comparing={comparing || undefined}
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <div className={styles.head}>
            <span className={styles.icon} aria-hidden={"true"}>
              <LuFileText />
            </span>
            <div>
              <Dialog.Title className={styles.title}>
                {strings.conflict.title}
              </Dialog.Title>
              <Dialog.Description className={styles.body}>
                {strings.conflict.body}
              </Dialog.Description>
            </div>
          </div>
          <div className={styles.options} role={"radiogroup"}>
            <label
              className={styles.option}
              data-checked={choice === "ours" || undefined}
            >
              <input
                type={"radio"}
                name={"conflict-choice"}
                checked={choice === "ours"}
                onChange={() => setChoice("ours")}
              />
              <span>
                <span className={styles.optionTitle}>
                  {strings.conflict.ours}
                </span>
                <span className={styles.optionDetail}>
                  {formatUiString(strings.conflict.oursDetail, {
                    time: clock(Date.now()),
                    count: Math.max(1, changes),
                  })}
                </span>
              </span>
            </label>
            <label
              className={styles.option}
              data-checked={choice === "theirs" || undefined}
            >
              <input
                type={"radio"}
                name={"conflict-choice"}
                checked={choice === "theirs"}
                onChange={() => setChoice("theirs")}
              />
              <span>
                <span className={styles.optionTitle}>
                  {formatUiString(strings.conflict.theirs, {
                    time: conflict ? clock(conflict.createdAt) : "",
                  })}
                </span>
                <span className={styles.optionDetail}>
                  {formatUiString(strings.conflict.theirsDetail, {
                    words: conflict ? wordCountOf(conflict.document) : 0,
                  })}
                </span>
              </span>
            </label>
          </div>
          {comparing ? (
            <div className={styles.compare}>
              <div className={styles.side}>
                <h3 className={styles.sideTitle}>
                  {strings.conflict.thisWindow}
                </h3>
                <p className={styles.text}>
                  {runs
                    .filter((run) => run.kind !== "removed")
                    .map((run, index) => (
                      <span key={index} data-run={run.kind}>
                        {run.text}
                      </span>
                    ))}
                </p>
              </div>
              <div className={styles.side}>
                <h3 className={styles.sideTitle}>
                  {strings.conflict.otherWindow}
                </h3>
                <p className={styles.text}>
                  {runs
                    .filter((run) => run.kind !== "added")
                    .map((run, index) => (
                      <span key={index} data-run={run.kind}>
                        {run.text}
                      </span>
                    ))}
                </p>
              </div>
            </div>
          ) : null}
          <div className={styles.actions}>
            <Button
              variant={"secondary"}
              onClick={() => setComparing(!comparing)}
            >
              {comparing
                ? strings.conflict.hideCompare
                : strings.conflict.compare}
            </Button>
            <Button
              variant={"primary"}
              className={styles.continue}
              onClick={() =>
                dispatch(reportActions.RESOLVE_CONFLICT({ choice }))
              }
            >
              {strings.conflict.continue}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export default ConflictDialog;
