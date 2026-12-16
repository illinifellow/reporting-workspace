/**
 * A side panel inside the report pane (History, Checks): attached flush to the pane's right inner
 * edge like a tab, its top-right and bottom-right corners drawn outside as concave fillets that blend
 * into the pane edge; the left corners are plainly rounded. A narrow report pane lays it over the
 * text. Impersonal: title, close label and content come from the caller.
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

export default SidePanel;
