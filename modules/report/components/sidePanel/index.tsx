/**
 * A side panel inside the report pane (History, Checks): attached flush to the pane's right inner
 * edge like a tab, its top-right and bottom-right corners drawn outside as concave fillets that blend
 * into the pane edge; the left corners are plainly rounded. A narrow report pane lays it over the
 * text. Impersonal: title, close label and content come from the caller.
 *
 * Every panel lays its content out with the same parts, so History and Checks read as one family:
 * {@link SidePanelGroup} (a titled group of rows), {@link SidePanelEmpty} (the muted empty line) and
 * the row classes of {@link SIDE_PANEL_ROW} (`row` with `data-current`, `data-selected`,
 * `data-tone="error"`; `rowLine`, `rowTitle`, `rowMeta`, `rowBody` inside).
 */
import type { ReactNode } from "react";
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
}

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
}: SidePanelProps) => (
  <aside className={styles.panel} aria-label={title}>
    <header className={styles.header}>
      <span className={styles.title}>{title}</span>
      {badge !== undefined ? (
        <span className={styles.badge}>{badge}</span>
      ) : null}
      <Button
        variant={"icon"}
        size={"small"}
        Icon={LuX}
        aria-label={closeLabel}
        title={closeLabel}
        onClick={onClose}
      />
    </header>
    <Scroller className={styles.body} casts>
      {children}
    </Scroller>
    {footer ? <div className={styles.footer}>{footer}</div> : null}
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
 * @returns The muted empty line.
 */
export const SidePanelEmpty = ({ children }: { children: ReactNode }) => (
  <p className={styles.empty}>{children}</p>
);

export default SidePanel;
