/**
 * One card of the Checks panel: a toned title, an explanation, "Show" (jump to the place) and up to
 * two actions (Fix or Apply, then Dismiss). Impersonal: every word and handler comes from the caller.
 */
import { LuInfo, LuSparkles, LuTriangleAlert } from "react-icons/lu";
import Button from "@/components/button";
import styles from "@/modules/report/components/checks/index.module.scss";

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
  showLabel: string;
  onShow?: () => void;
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
  showLabel,
  onShow,
  primary,
  dismiss,
}: CheckCardProps) => {
  const Icon = ICONS[tone];
  return (
    <article
      className={styles.card}
      data-tone={tone}
      data-check-id={id}
      data-focused={focused || undefined}
    >
      <h4 className={styles.cardTitle}>
        <Icon className={styles.cardIcon} aria-hidden={"true"} />
        {title}
      </h4>
      {body ? <p className={styles.cardBody}>{body}</p> : null}
      {onShow || primary || dismiss ? (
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
          {onShow ? (
            <Button
              variant={"ghost"}
              size={"small"}
              className={styles.show}
              onClick={onShow}
            >
              {showLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
};

export default CheckCard;
