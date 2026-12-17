/**
 * @file components/noticePlate — one notice on a plate: a glyph, a title, an optional body, optional
 * actions and an optional close.
 *
 * WHAT IT IS. The single shape every inline notice of the workspace takes: a row over the report,
 * a risk on a veil card, a conflict in a settings view. The plate is opaque, carries a hairline
 * edge and a low lift, so it reads apart from the text it floats over.
 *
 * THE TONE. `neutral`, `info`, `success`, `warn` or `error`. The tone tints the plate barely (the
 * tone colour mixed into the card colour at the theme's `--noticeTintShare`), draws the edge in the
 * same colour at `--noticeEdgeShare`, and colours the glyph; the text stays in the theme's text
 * colour. Green (`success`) is for positive outcomes only. The tokens live under every theme
 * selector in `pages/styles.scss`, and the mix is taken on the plate itself, so a plate inside a
 * pane with its own theme wears that pane's colours.
 *
 * IT KNOWS NOTHING OF ITS HOST. The consumer chooses the tone, passes the copy, the action buttons
 * and the close handler; the plate draws them the same way for every host.
 *
 * Key dependencies: `react-icons/lu` and the component's own stylesheet.
 */
import type { HTMLAttributes, ReactNode } from "react";
import type { IconType } from "react-icons";
import { LuCheck, LuInfo, LuTriangleAlert, LuX } from "react-icons/lu";
import styles from "@/components/noticePlate/index.module.scss";

/** The tones a plate takes. */
export const NOTICE_TONES = [
  "neutral",
  "info",
  "success",
  "warn",
  "error",
] as const;

/** One tone: the tint of the plate and edge, and the colour of the glyph. */
export type NoticeTone = (typeof NOTICE_TONES)[number];

/** The glyph each tone shows when the consumer passes none. */
const TONE_ICONS: Record<NoticeTone, IconType> = {
  neutral: LuInfo,
  info: LuInfo,
  success: LuCheck,
  warn: LuTriangleAlert,
  error: LuTriangleAlert,
};

/** Props of {@link NoticePlate}; any other attribute lands on the plate's root element. */
export interface NoticePlateProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  "title"
> {
  /** The tone; omitted, `neutral`. */
  tone?: NoticeTone;
  /**
   * The glyph on the first line; omitted, the tone's own glyph (info, check, triangle); `null`
   * draws none.
   */
  Icon?: IconType | null;
  /** Turns the glyph, for a notice about work in progress; omitted, it stands still. */
  spin?: boolean;
  /** The message: plain text, or the consumer's own element (a button opening a panel). */
  title: ReactNode;
  /** A second paragraph under the title; omitted, none. */
  body?: ReactNode;
  /** Action buttons, drawn on a line under the text from its edge; omitted, none. */
  actions?: ReactNode;
  /** Called when the reader closes the plate; omitted, no close glyph is drawn. */
  onDismiss?: () => void;
  /** The close glyph's accessible name and hover hint; required with `onDismiss`. */
  dismissLabel?: string;
}

/**
 * Renders one notice plate.
 *
 * @param props - See {@link NoticePlateProps}.
 * @returns The plate: a `div` with `data-tone`, the glyph, the text column and the close glyph
 *   when `onDismiss` is given.
 */
export const NoticePlate = ({
  tone = "neutral",
  Icon,
  spin = false,
  title,
  body,
  actions,
  onDismiss,
  dismissLabel,
  className,
  ...rest
}: NoticePlateProps) => {
  const Glyph = Icon === undefined ? TONE_ICONS[tone] : Icon;
  return (
    <div
      {...rest}
      className={
        className ? `${styles.noticePlate} ${className}` : styles.noticePlate
      }
      data-tone={tone}
    >
      {Glyph ? (
        <Glyph className={styles.icon} aria-hidden={"true"} data-spin={spin} />
      ) : null}
      <span className={styles.content}>
        {title}
        {body ? <span className={styles.body}>{body}</span> : null}
        {actions ? <span className={styles.actions}>{actions}</span> : null}
      </span>
      {onDismiss ? (
        <button
          type={"button"}
          className={styles.dismiss}
          aria-label={dismissLabel}
          data-hint={dismissLabel}
          onClick={onDismiss}
        >
          <LuX aria-hidden={"true"} />
        </button>
      ) : null}
    </div>
  );
};

export default NoticePlate;
