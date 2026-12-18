/**
 * A side panel inside the report pane (History, Checks): a column flush with the pane's right inner
 * edge, parted from the text by a hairline, square at every corner. A narrow report pane places it
 * across the full width at the foot, under the text. A seam on its inner edge (left beside the text,
 * top at the foot) resizes it. Impersonal: title, close label and content come from the caller.
 *
 * Every panel lays its content out with the same parts, so History and Checks read as one family:
 * {@link SidePanelGroup} (a titled group of rows), {@link SidePanelEmpty} (the muted empty line) and
 * the row classes of {@link SIDE_PANEL_ROW} (`row` with `data-current`, `data-selected`,
 * `data-tone="error"`; `rowLine`, `rowTitle`, `rowMeta`, `rowBody` inside).
 */
import type {
  ComponentType,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import { Presence } from "@/components/presence";
import { LuX } from "react-icons/lu";
import Button from "@/components/button";
import styles from "@/modules/report/components/sidePanel/index.module.scss";
import Scroller from "@/components/scroller";

/** Props of {@link SidePanel}. */
export interface SidePanelProps {
  title: string;
  /** Short count or note beside the title, or omitted. */
  badge?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  /** Pinned under the scrolling content (a legend, an action). */
  footer?: ReactNode;
  /** The footer's title, written on its parting line (the line stops before it and starts after). */
  footerTitle?: string;
  /** The caller's {@link Presence} of the panel: it slides in when mounted and out while leaving. */
  presence?: SidePanelPresence;
  /**
   * Called while the reader drags the panel's seam: the axis the seam moves on (`x` beside the
   * text, `y` below it, as the host's layout sets `--sidePanelSeamAxis`) and the panel's new size
   * on it in pixels. Omitted, the seam is not drawn.
   */
  onResize?: (axis: "x" | "y", size: number) => void;
}

/**
 * Follows a drag of the seam until the pointer is released, reporting the panel's size.
 *
 * @param event - The pointer press on the seam.
 * @param onResize - Receives the axis and the size.
 */
const dragSeam = (
  event: ReactPointerEvent<HTMLDivElement>,
  onResize: (axis: "x" | "y", size: number) => void,
) => {
  const seam = event.currentTarget;
  const panel = seam.parentElement;
  if (!panel) return;
  event.preventDefault();
  const axis =
    getComputedStyle(seam).getPropertyValue("--sidePanelSeamAxis").trim() ===
    "y"
      ? "y"
      : "x";
  const box = panel.getBoundingClientRect();
  seam.setPointerCapture(event.pointerId);
  seam.dataset.dragging = "true";
  const move = (moved: PointerEvent) =>
    onResize(
      axis,
      Math.round(
        axis === "x" ? box.right - moved.clientX : box.bottom - moved.clientY,
      ),
    );
  const end = () => {
    delete seam.dataset.dragging;
    seam.removeEventListener("pointermove", move);
    seam.removeEventListener("pointerup", end);
    seam.removeEventListener("pointercancel", end);
  };
  seam.addEventListener("pointermove", move);
  seam.addEventListener("pointerup", end);
  seam.addEventListener("pointercancel", end);
};

/** The part of a {@link Presence} a side panel carries: the ref and `data-exiting` while it leaves. */
export type SidePanelPresence = Pick<
  Presence<HTMLElement>,
  "ref" | "exitProps"
>;

/**
 * @param props - {@link SidePanelProps}.
 * @returns The panel.
 */
export const SidePanel = ({
  title,
  badge,
  closeLabel,
  onClose,
  children,
  footer,
  footerTitle,
  presence,
  onResize,
}: SidePanelProps) => (
  <aside
    ref={presence?.ref}
    className={styles.panel}
    aria-label={title}
    {...presence?.exitProps}
  >
    {onResize ? (
      <div
        className={styles.seam}
        aria-hidden={"true"}
        onPointerDown={(event) => dragSeam(event, onResize)}
      />
    ) : null}
    <header className={styles.header}>
      <span className={styles.title}>{title}</span>
      <Presence<HTMLSpanElement, typeof badge> value={badge}>
        {({ ref, exitProps }, shownBadge) => (
          <span ref={ref} {...exitProps} className={styles.badge}>
            {shownBadge}
          </span>
        )}
      </Presence>
      <Button
        variant={"icon"}
        size={"small"}
        Icon={LuX}
        aria-label={closeLabel}
        data-hint={closeLabel}
        onClick={onClose}
      />
    </header>
    <Scroller className={styles.body} casts>
      {children}
    </Scroller>
    {footer ? (
      <div
        className={styles.footer}
        data-titled={footerTitle ? true : undefined}
      >
        {footerTitle ? (
          <p className={styles.footerTitle}>{footerTitle}</p>
        ) : null}
        {footer}
      </div>
    ) : null}
  </aside>
);

/** Class names of a side panel row and its parts (see the stylesheet for the states). */
export const SIDE_PANEL_ROW = {
  list: styles.list,
  row: styles.row,
  rowLine: styles.rowLine,
  rowTitle: styles.rowTitle,
  rowMeta: styles.rowMeta,
  rowBody: styles.rowBody,
} as const;

/**
 * @param props.title - The group's title, or omitted for none (a lone group carries no heading).
 * @param props.children - Its rows.
 * @returns A group of rows.
 */
export const SidePanelGroup = ({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) => (
  <section className={styles.group}>
    {title ? <h3 className={styles.groupTitle}>{title}</h3> : null}
    {children}
  </section>
);

/**
 * @param props.children - What the panel says when it has nothing to list.
 * @param props.Icon - Optional glyph before the line, on its first line's centre.
 * @param props.tone - `done` when the empty list is good news: the glyph takes the positive colour.
 * @returns The muted empty line.
 */
export const SidePanelEmpty = ({
  children,
  Icon,
  tone,
}: {
  children: ReactNode;
  Icon?: ComponentType<{ className?: string; "aria-hidden"?: "true" }>;
  tone?: "done";
}) => (
  <p className={styles.empty} data-tone={tone}>
    {Icon ? <Icon className={styles.emptyIcon} aria-hidden={"true"} /> : null}
    {children}
  </p>
);

export default SidePanel;
