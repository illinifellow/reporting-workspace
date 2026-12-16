"use client";
/**
 * @file Confirm: the question asked before an act the reader cannot take back.
 *
 * Impersonal: every word comes from the caller. A title, an optional lead sentence, optional facts
 * (what exactly will change) and an optional warning in the error colour, then the actions: an
 * optional cancel, an optional second way out, and the confirming button (red by default). Drawn by
 * the shared dialog, so Escape or a press outside cancels.
 */
import type { ComponentType, ReactNode, SVGProps } from "react";
import { LuTriangleAlert } from "react-icons/lu";
import Button from "@/components/button";
import Dialog from "@/components/dialog";
import styles from "@/components/confirm/index.module.scss";

/** Props of {@link Confirm}. */
export interface ConfirmProps {
  /** Whether the question is on screen. */
  open: boolean;
  /** The reader backed out (cancel, Escape, a press outside). */
  onCancel: () => void;
  /** The reader confirmed. */
  onConfirm: () => void;
  /** The question; also the dialog's accessible name. */
  title: string;
  /** One sentence under the title. */
  lead?: string;
  /** What will change, in the caller's own markup. */
  facts?: ReactNode;
  /** What cannot be undone, in the error colour. */
  warning?: string;
  /** Label of the cancel button; no cancel button without it (Escape still cancels). */
  cancelLabel?: string;
  /** A second way out, between cancel and confirm. */
  alternative?: { label: string; onSelect: () => void };
  /** Label of the confirming button. */
  confirmLabel: string;
  /** Glyph of the confirming button. */
  confirmIcon?: ComponentType<SVGProps<SVGSVGElement>>;
  /** Button variant of the confirming button; `danger` by default. */
  confirmVariant?: string;
  /** Spinner on the confirming button while the act runs. */
  busy?: boolean;
}

/**
 * Renders the question.
 *
 * @param props - See {@link ConfirmProps}.
 * @returns The dialog while open.
 */
export const Confirm = ({
  open,
  onCancel,
  onConfirm,
  title,
  lead,
  facts,
  warning,
  cancelLabel,
  alternative,
  confirmLabel,
  confirmIcon,
  confirmVariant = "danger",
  busy = false,
}: ConfirmProps) => (
  <Dialog
    open={open}
    onClose={onCancel}
    className={styles.confirm}
    aria-label={title}
    footer={
      <div className={styles.actions}>
        {cancelLabel && (
          <Button variant={"secondary"} onClick={onCancel}>
            {cancelLabel}
          </Button>
        )}
        {alternative && (
          <Button variant={"secondary"} onClick={alternative.onSelect}>
            {alternative.label}
          </Button>
        )}
        <Button
          variant={confirmVariant}
          Icon={confirmIcon}
          state={busy ? "loading" : null}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    }
  >
    <h2 className={styles.title}>{title}</h2>
    {lead && <p className={styles.lead}>{lead}</p>}
    {facts}
    {warning && (
      <p className={styles.warning}>
        <LuTriangleAlert aria-hidden={true} />
        <span>{warning}</span>
      </p>
    )}
  </Dialog>
);

export default Confirm;
