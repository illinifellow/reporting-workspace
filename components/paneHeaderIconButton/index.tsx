"use client";
/**
 * @file workstation/components/paneHeaderIconButton — the shared presentational icon button
 * used across every dock pane-header control (reload, pop-out, return-to-dock).
 *
 * These controls were three byte-identical button skeletons + identical CSS that
 * differed ONLY in their glyph and their store wiring. This component owns the
 * common chrome — a flat, square, header-height icon button with the shared hover
 * /disabled styling and an optional in-flight spinner — so each concrete control
 * (`PaneReloadButton`, `PanePopoutButton`, `PaneReturnToDockButton`) is reduced to
 * its store logic plus a single `<PaneHeaderIconButton>` render. It holds NO state
 * and dispatches nothing itself; it is purely visual.
 *
 * Key dependencies: React, the shared {@link Button} (icon variant supplies the
 * borderless bare-glyph chrome and the in-flight spinner), the {@link useDwellHint}
 * engine, the component CSS module.
 */
import type { ReactNode } from "react";
import Button from "@/components/button";
import { useDwellHint } from "@/components/dwellhint";
import styles from "@/components/paneHeaderIconButton/index.module.scss";

/**
 * Props for {@link PaneHeaderIconButton}.
 */
export interface PaneHeaderIconButtonProps {
  /** Icon glyph rendered when not busy (e.g. `<MdRefresh />`). */
  icon: ReactNode;
  /** Accessible label describing the action / current state (always applied). */
  label: string;
  /** Click handler; the concrete control dispatches its own store action here. */
  onClick: () => void;
  /** Disables the button (non-actionable); also implied while `busy`. */
  disabled?: boolean;
  /**
   * In-flight state: shows the shared spinner instead of the icon, marks the
   * button `aria-busy`, and disables it so the action cannot be re-triggered.
   */
  busy?: boolean;
  /**
   * Richer explanation surfaced in the status bar on hover-dwell. Required and
   * supplied by the consuming control: no native `title` tooltip is ever emitted
   * (the accessible `label` carries the name), so the hint is the sole
   * explanation and the two never double up.
   */
  hint: string;
}

/**
 * Flat bare-glyph icon button for a dock pane header, built on the shared
 * {@link Button} `icon` variant so it shares the app-wide icon-button chrome and
 * spinner. Shows the Button spinner while `busy` (via `state="loading"`), the
 * supplied glyph otherwise; disabled while `busy` or explicitly `disabled`. All
 * behaviour beyond presentation lives in the calling control.
 *
 * @param props - {@link PaneHeaderIconButtonProps}.
 * @returns The icon button element.
 */
export const PaneHeaderIconButton = ({
  icon,
  label,
  onClick,
  disabled = false,
  busy = false,
  hint,
}: PaneHeaderIconButtonProps) => {
  const hintHandlers = useDwellHint(hint);
  return (
    <Button
      variant={"icon"}
      className={styles.paneHeaderIconButton}
      disabled={disabled || busy}
      state={busy ? "loading" : null}
      aria-label={label}
      aria-busy={busy}
      onClick={onClick}
      {...hintHandlers}
    >
      {busy ? null : icon}
    </Button>
  );
};

export default PaneHeaderIconButton;
