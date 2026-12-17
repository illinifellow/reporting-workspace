/**
 * A character counter plate: `used/limit` in a small pill that warns as the text nears its limit.
 *
 * Past two thirds of the limit the plate takes the warning tint, at the limit the error tint; the
 * level is also exposed as `data-level` (`normal`, `warn`, `error`) so a consumer can reveal the
 * plate by itself in the critical zone while it shows it only on hover or focus otherwise. It holds
 * no words: `label` names it for screen readers.
 */
import classnames from "classnames";
import styles from "@/components/charcounter/index.module.scss";

/** Share of the limit past which the counter warns. */
const WARN_SHARE = 2 / 3;

/** Level of a count against its limit. */
export type CharCounterLevel = "normal" | "warn" | "error";

/**
 * @param count - Characters used.
 * @param limit - Characters allowed.
 * @returns `error` at or past the limit, `warn` past two thirds of it, else `normal`.
 */
export const charCounterLevel = (
  count: number,
  limit: number,
): CharCounterLevel =>
  count >= limit ? "error" : count > limit * WARN_SHARE ? "warn" : "normal";

/** Props of {@link CharCounter}. */
export interface CharCounterProps {
  count: number;
  limit: number;
  /** What a screen reader says ("1200 of 5000 characters"). */
  label: string;
  className?: string;
}

/**
 * @param props - {@link CharCounterProps}.
 * @returns The plate.
 */
export const CharCounter = ({
  count,
  limit,
  label,
  className,
}: CharCounterProps) => {
  const level = charCounterLevel(count, limit);
  return (
    <span
      className={classnames(styles.charcounter, styles[`_${level}`], className)}
      data-level={level}
      role={"status"}
      aria-label={label}
    >
      {count}/{limit}
    </span>
  );
};

export default CharCounter;
