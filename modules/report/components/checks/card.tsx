/**
 * One card of the Checks panel, calm and scannable: a head line naming where the check points (a
 * small mono chip, "Findings · C2-3") and what kind of check it is (a short label and a glyph of
 * the kind, in the kind's colour when given — the colour of the check's mark in the text — else by
 * severity); then the change itself as a diff in the report face (the quoted
 * text struck through, the replacement added), or the suggested wording of a remark; then the
 * explanation, quieter and always whole; and the
 * actions on one line at the end: the main one in the positive green, Dismiss quiet, two choices
 * (keep left, keep right) as one segmented pair. Pointing at the card shows its place in the text
 * (`onReveal`) and rings the card.
 * Impersonal: every word, glyph and handler comes from the caller.
 */
import type { CSSProperties } from "react";
import type { IconType } from "react-icons";
import { IoIosArrowRoundForward } from "react-icons/io";
import Button, { MINI } from "@/components/button";
import { Chip } from "@/components/chip";
import styles from "@/modules/report/components/checks/index.module.scss";
import { SIDE_PANEL_ROW } from "@/modules/report/components/sidePanel";

/** An action of a card. */
export interface CheckCardAction {
  label: string;
  /** Hover hint (what the fix does), or omitted. */
  hint?: string;
  onPress: () => void;
}

/** The edit a card proposes, shown as a diff. */
export interface CheckCardChange {
  /** The text the edit takes out (struck through), or omitted. */
  removed?: string;
  /** The text it puts in (marked added), or omitted. */
  added?: string;
}

/** Props of {@link CheckCard}. */
export interface CheckCardProps {
  /** Highlight id of the remark (a click on the phrase in the text focuses the card). */
  id?: string;
  focused?: boolean;
  /** `error` blocks signing; `warning`, `info`, `suggestion` do not. Colours the glyph only. */
  tone: "error" | "warning" | "info" | "suggestion";
  /** Glyph of the check's kind. */
  Icon: IconType;
  /** CSS colour of the glyph (the kind's colour), or omitted for the tone's. */
  iconColor?: string;
  /** Where the check points ("Findings · C2-3"), or omitted. */
  where?: string | null;
  /** What kind of check it is, a few words. */
  label: string;
  /** The proposed edit as a diff, or omitted. */
  change?: CheckCardChange | null;
  /** A remark's suggested wording (plain text, no diff), or omitted. */
  wording?: string;
  /** The explanation, shown whole. */
  body?: string;
  /** Shows the card's place in the text; called when the pointer comes onto the card. */
  onReveal?: () => void;
  /** Proposed actions, at most two, in order; the first is the main one. */
  actions?: CheckCardAction[];
  /** Whether the two actions are alternatives (a segmented pair) rather than a main and a second. */
  choices?: boolean;
  dismiss?: CheckCardAction;
}

/**
 * @param props - {@link CheckCardProps}.
 * @returns The card.
 */
export const CheckCard = ({
  id,
  focused,
  tone,
  Icon,
  iconColor,
  where,
  label,
  change,
  wording,
  body,
  onReveal,
  actions = [],
  choices = false,
  dismiss,
}: CheckCardProps) => {
  const shown = actions.slice(0, 2);
  const segmented = choices && shown.length === 2;
  return (
    <article
      className={`${SIDE_PANEL_ROW.row} ${styles.card}`}
      data-tone={tone}
      style={
        iconColor
          ? ({ "--cardIconColor": iconColor } as CSSProperties)
          : undefined
      }
      data-check-id={id}
      data-selected={focused || undefined}
      data-reveals={onReveal ? true : undefined}
      onPointerEnter={onReveal}
    >
      <h4 className={styles.head}>
        <Icon className={styles.cardIcon} aria-hidden={"true"} />
        <span className={styles.label}>{label}</span>
        {where ? (
          <Chip className={styles.where} data-hint={where} data-hint-clipped>
            {where}
          </Chip>
        ) : null}
      </h4>
      {change && (change.removed || change.added) ? (
        <p className={styles.change}>
          {change.removed ? (
            <del className={styles.removed}>{change.removed}</del>
          ) : null}
          {change.removed && change.added ? (
            <IoIosArrowRoundForward
              className={styles.arrow}
              aria-hidden={"true"}
            />
          ) : null}
          {change.added ? (
            <ins className={styles.added}>{change.added}</ins>
          ) : null}
        </p>
      ) : null}
      {wording ? <p className={styles.wording}>{wording}</p> : null}
      {body ? <p className={styles.explain}>{body}</p> : null}
      {shown.length || dismiss ? (
        <div className={styles.cardActions}>
          {segmented ? (
            <span className={styles.choices} role={"group"}>
              {shown.map((action) => (
                <Button
                  key={action.label}
                  variant={"secondary"}
                  size={MINI}
                  data-hint={action.hint}
                  onClick={action.onPress}
                >
                  {action.label}
                </Button>
              ))}
            </span>
          ) : (
            shown.map((action, index) => (
              <Button
                key={action.label}
                variant={index === 0 ? "positive" : "secondary"}
                size={MINI}
                data-hint={action.hint}
                onClick={action.onPress}
              >
                {action.label}
              </Button>
            ))
          )}
          {dismiss ? (
            <Button
              className={styles.dismiss}
              variant={"ghost"}
              size={MINI}
              onClick={dismiss.onPress}
            >
              {dismiss.label}
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
};

export default CheckCard;
