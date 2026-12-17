/**
 * The hover explanation of a "please re-check" phrase in the report: once the pointer rests on the
 * phrase for `timings.highlightHoverMs`, a note under the pointer says what is wrong there (the
 * remark's title and explanation), what is proposed (each fix or suggested wording) and, quietly,
 * that a click opens the remark in the Checks panel. The highlight carries only its id; the note's
 * copy is resolved from the store, so a remark closed meanwhile shows nothing.
 */
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Popover, type PopoverPoint } from "@/components/popover";
import { useStrings } from "@/modules/i18n";
import { resolveLateralityStrings } from "@/modules/laterality/strings";
import styles from "@/modules/report/components/explainer/index.module.scss";
import { REPORT_CONFIG } from "@/modules/report/config";
import {
  explainHighlight,
  selectHighlightSource,
} from "@/modules/report/explain";
import { resolveReportStrings } from "@/modules/report/strings";
import { useAppSelector } from "@/store/hooks";

/** The highlight under the pointer and where the note hangs from. */
export interface HoveredHighlight {
  id: string;
  point: PopoverPoint;
}

/** What {@link useHighlightHover} returns. */
export interface HighlightHover {
  /** The highlight whose note shows, or `null`. */
  hovered: HoveredHighlight | null;
  /** Handlers for the element that holds the highlighted text. */
  handlers: {
    onPointerMove: (event: PointerEvent<HTMLElement>) => void;
    onPointerLeave: () => void;
  };
}

/**
 * Follows the pointer over highlighted text: the note of a highlight (`[data-highlight-id]`) opens
 * where the pointer rested for `timings.highlightHoverMs` and stays put while it moves within the
 * same highlight; leaving the highlight closes it, entering another one re-arms the wait.
 *
 * @returns The hovered highlight and the handlers to spread on the text's container.
 */
export const useHighlightHover = (): HighlightHover => {
  const [hovered, setHovered] = useState<HoveredHighlight | null>(null);
  const target = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);
  const leave = () => {
    cancel();
    target.current = null;
    setHovered(null);
  };
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const marked = (event.target as HTMLElement).closest("[data-highlight-id]");
    const id = marked?.getAttribute("data-highlight-id") ?? null;
    if (!id) {
      if (target.current) leave();
      return;
    }
    const point = { x: event.clientX, y: event.clientY };
    if (id === target.current) {
      // Still waiting: the note opens where the pointer finally rests.
      if (timer.current) {
        cancel();
        timer.current = setTimeout(() => {
          timer.current = null;
          setHovered({ id, point });
        }, REPORT_CONFIG.timings.highlightHoverMs);
      }
      return;
    }
    cancel();
    target.current = id;
    setHovered(null);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHovered({ id, point });
    }, REPORT_CONFIG.timings.highlightHoverMs);
  };
  return { hovered, handlers: { onPointerMove, onPointerLeave: leave } };
};

/**
 * @param props.hovered - The highlight under the pointer, or `null`.
 * @returns The note explaining that highlight's remark (nothing for a highlight without one).
 */
export const HighlightExplainer = ({
  hovered,
}: {
  hovered: HoveredHighlight | null;
}) => {
  const report = useStrings(resolveReportStrings);
  const laterality = useStrings(resolveLateralityStrings);
  const source = useAppSelector((state) =>
    selectHighlightSource(state, hovered?.id ?? null),
  );
  const explanation = source
    ? explainHighlight(source, { report, laterality })
    : null;
  return (
    <Popover
      point={explanation && hovered ? hovered.point : null}
      className={styles.explainer}
    >
      {explanation ? (
        <>
          {explanation.proposals.map((proposal) => (
            <p key={proposal} className={styles.proposal}>
              {proposal}
            </p>
          ))}
          <span className={styles.title}>{explanation.title}</span>
          {explanation.body ? (
            <p className={styles.body}>{explanation.body}</p>
          ) : null}
          <p className={styles.open}>{report.panels.openInChecks}</p>
        </>
      ) : null}
    </Popover>
  );
};

export default HighlightExplainer;
