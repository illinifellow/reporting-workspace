/**
 * One card of the Checks panel: a toned title, an explanation and up to two actions (Fix or Apply,
 * then Dismiss). Pointing at the card shows its place in the text (`onReveal`) and rings the card.
 * Impersonal: every word and handler comes from the caller.
 */
import { LuInfo, LuSparkles, LuTriangleAlert } from "react-icons/lu";
import Button from "@/components/button";
import styles from "@/modules/report/components/checks/index.module.scss";
import { SIDE_PANEL_ROW } from "@/modules/report/components/sidePanel";

/** An action of a card. */
export interface CheckCardAction {
  label: string;
  /** Hover hint (what the fix does), or omitted. */
  hint?: string;
  onPress: () => void;
}

/** Props of {@link CheckCard}. */
export interface CheckCardProps {
  /** Highlight id of the remark (a click on the phrase in the text focuses the card). */
  id?: string;
  focused?: boolean;
  /** `error` blocks signing; `warning`, `info`, `suggestion` do not. */
  tone: "error" | "warning" | "info" | "suggestion";
  title: string;
  body?: string;
  /** Shows the card's place in the text; called when the pointer comes onto the card. */
  onReveal?: () => void;
  primary?: CheckCardAction;
  dismiss?: CheckCardAction;
}

/** Glyph per tone. */
const ICONS = {
  error: LuTriangleAlert,
  warning: LuTriangleAlert,
  info: LuInfo,
  suggestion: LuSparkles,
} as const;

/**
 * @param props - {@link CheckCardProps}.
 * @returns The card.
 */
export const CheckCard = ({
  id,
  focused,
  tone,
  title,
  body,
  onReveal,
  primary,
  dismiss,
}: CheckCardProps) => {
  const Icon = ICONS[tone];
  return (
    <article
      className={`${SIDE_PANEL_ROW.row} ${styles.card}`}
      data-tone={tone}
      data-check-id={id}
      data-selected={focused || undefined}
      data-reveals={onReveal ? true : undefined}
      onPointerEnter={onReveal}
    >
      <h4 className={SIDE_PANEL_ROW.rowLine}>
        <Icon className={styles.cardIcon} aria-hidden={"true"} />
        <span className={SIDE_PANEL_ROW.rowTitle}>{title}</span>
      </h4>
      {body ? <p className={SIDE_PANEL_ROW.rowBody}>{body}</p> : null}
      {primary || dismiss ? (
        <div className={styles.cardActions}>
          {primary ? (
            <Button
              variant={"secondary"}
              size={"small"}
              title={primary.hint}
              onClick={primary.onPress}
            >
              {primary.label}
            </Button>
          ) : null}
          {dismiss ? (
            <Button variant={"ghost"} size={"small"} onClick={dismiss.onPress}>
              {dismiss.label}
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
};

export default CheckCard;
