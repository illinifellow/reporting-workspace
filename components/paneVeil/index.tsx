/**
 * @file components/paneVeil — the curtain over a pane's body.
 *
 * WHAT IT IS. A full-bleed veil over a pane's content and one card on it. The content behind
 * is blurred, desaturated and darkened towards the edges, the pointer stops at the veil, and
 * the card says why the pane is closed and what the reader can do. Part of the workstation
 * pane-chrome family, beside the loading overlay, the status bullet and the pane state body.
 *
 * IT KNOWS NOTHING OF ITS HOST. Whether a pane is closed, and what the card says, is the
 * business of the module showing something in the pane. The host passes a flag, a title, a
 * body, an optional warning and up to two actions; this component draws them the same way
 * for every host, for instance the single-editor lock that marks a window which lost the case.
 *
 * IT WITHHOLDS REACH, NOT THE PANE. The content stays mounted underneath and comes back
 * untouched when the flag drops. The veil swallows pointer input and shows a `not-allowed`
 * cursor; it is not a security boundary, the store refuses what must be refused.
 *
 * WHAT IT IS PART OF. The dock draws it from a pane descriptor's `blur` and `notice`
 * (`modules/dock/types`); a detached pane window (`pages/pane`) renders it directly.
 *
 * THE CARD. A neutral glyph tile and the title in the text colour; the body in the muted
 * colour; an optional warning on a warn-toned notice plate (`components/noticePlate`); the actions in one row
 * on the right, the last one the main act. Buttons are `components/button` variants only.
 *
 * Key dependencies: `components/button`, `react-icons/lu` and the module's own stylesheet.
 */
import type { ReactNode } from "react";
import { LuLock } from "react-icons/lu";
import Button from "@/components/button";
import NoticePlate from "@/components/noticePlate";
import styles from "@/components/paneVeil/index.module.scss";

/**
 * One button on the card: an act the reader may take about the state the card describes.
 */
export interface PaneVeilAction {
  /** The button's label, from the host's strings. Plain text. */
  label: string;
  /**
   * Runs the act. The host lowers the veil once the act took effect; the veil itself
   * changes nothing on a press.
   */
  onSelect: () => void;
  /**
   * The `components/button` variant. Omitted, `"primary"` (the filled main act). A risky
   * act takes an outlined variant such as `"secondary-error"`.
   */
  variant?: string;
}

/**
 * The warning the card may carry: a risk the reader takes with one of the actions.
 */
export interface PaneVeilWarning {
  /** The risk in one sentence, drawn bold. */
  lead: string;
  /** What the risk means, drawn plain after the lead; omitted, only the lead is drawn. */
  body?: string;
}

/**
 * What the card says. Owned by the host, which holds the copy; this component supplies no
 * default text and never inspects it. Plain text, never HTML.
 */
export interface PaneVeilNotice {
  /** The state in a few words, the card's heading. */
  title: string;
  /** What the state means for the reader, in the muted colour; omitted, no body line. */
  body?: string;
  /** A risk tied to an action, on a warning-tinted plate; omitted, no plate. */
  warning?: PaneVeilWarning;
  /**
   * The acts, drawn in one row on the right in the given order; put the main act last.
   * Up to two read well; an empty array or omitted leaves the card without buttons.
   */
  actions?: readonly PaneVeilAction[];
  /**
   * The glyph in the tile left of the title, `aria-hidden` by the tile. Omitted, a padlock.
   */
  icon?: ReactNode;
}

/**
 * Props for {@link PaneVeil}.
 */
export interface PaneVeilProps {
  /**
   * Whether the curtain is drawn. `false` renders nothing: no wrapper, no hidden node, no
   * interception of pointer events.
   */
  active: boolean;
  /** What the card says; absent, nothing is drawn even while `active`. */
  notice?: PaneVeilNotice;
  /**
   * Optional class merged onto the veil root, for a host that adjusts stacking or inset.
   * Absent, only the module's own class applies.
   */
  className?: string;
}

/**
 * Renders the curtain over a pane, or nothing.
 *
 * Announced as `role="status"` with `aria-live="polite"`, so a screen reader hears why the pane
 * stopped answering. The buttons are the only things on the curtain that take the pointer.
 *
 * @param props - See {@link PaneVeilProps}.
 * @returns The curtain element when `active` with a `notice`, otherwise `null`.
 */
export const PaneVeil = ({ active, notice, className }: PaneVeilProps) => {
  if (!active || !notice) return null;
  const { title, body, warning, actions, icon } = notice;
  return (
    <div
      className={
        className ? `${styles.paneVeil} ${className}` : styles.paneVeil
      }
      role={"status"}
      aria-live={"polite"}
      data-pane-veil={true}
    >
      <div className={styles.card}>
        <div className={styles.head}>
          <span className={styles.glyph} aria-hidden={true}>
            {icon ?? <LuLock />}
          </span>
          <strong className={styles.title}>{title}</strong>
        </div>
        {body && <p className={styles.body}>{body}</p>}
        {warning && (
          <NoticePlate
            className={styles.warning}
            tone={"warn"}
            title={
              <span>
                <strong>{warning.lead}</strong>
                {warning.body && <> {warning.body}</>}
              </span>
            }
          />
        )}
        {actions && actions.length > 0 && (
          <div className={styles.actions}>
            {actions.map((action) => (
              <Button
                key={action.label}
                variant={action.variant ?? "primary"}
                onClick={action.onSelect}
              >
                {action.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default PaneVeil;
