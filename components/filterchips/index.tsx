"use client";
/**
 * @file FilterChips: a wrapping row of selectable chips (a `tablist`), each a tone mark or glyph,
 * a text and an optional count. The row keeps no state: the chips, the chosen keys and the pick
 * handler come from the consumer. A chip explains itself through the hover hint, never a native
 * `title`.
 */
import classnames from "classnames";
import { type ReactNode } from "react";
import { type IconType } from "react-icons";
import { useDwellHint } from "@/components/dwellhint";
import styles from "@/components/filterchips/index.module.scss";

/** Colour role of a chip's mark, the same roles status chips use. */
export type FilterChipTone =
  "progress" | "success" | "failure" | "info" | "neutral";

/** One chip. */
export interface FilterChip {
  /** Identity, handed to `onPick`. */
  key: string;
  /** Visible text, also the accessible name. */
  text: ReactNode;
  /** Colour role of the mark. */
  tone: FilterChipTone;
  /** Glyph drawn instead of the tone mark; absent: the mark. */
  glyph?: IconType;
  /** Extra class on the chip. */
  className?: string;
  /** Count after the text; `null` draws none (a count the data cannot back is never shown). */
  count: number | null;
  /** Keeps the chip in place, dimmed and inert. */
  disabled?: boolean;
  /** Hover hint (what the chip means, or why it is disabled). */
  hint?: string;
}

/** Props of {@link FilterChips}. */
export interface FilterChipsProps {
  /** Chips in display order. */
  chips: FilterChip[];
  /** Keys of the chosen chips (several when independent filters share the row). */
  selectedKeys: string[];
  /** Called with a chip's key when it is pressed. */
  onPick: (key: string) => void;
}

/**
 * One chip; a component of its own so it can hold the hover-hint hook.
 *
 * @param props.chip - The chip.
 * @param props.selected - Whether it is chosen (`aria-selected`, filled).
 * @param props.onPick - Press handler.
 * @returns The chip button.
 */
const Chip = ({
  chip: { key, text, tone, count, hint, glyph: Glyph, className, disabled },
  selected,
  onPick,
}: {
  chip: FilterChip;
  selected: boolean;
  onPick: (key: string) => void;
}) => (
  <button
    type={"button"}
    role={"tab"}
    aria-selected={selected}
    disabled={disabled}
    className={classnames(styles.chip, styles[`_${tone}`], className, {
      [styles._selected]: selected,
      [styles._disabled]: !!disabled,
    })}
    onClick={() => onPick(key)}
    {...useDwellHint(hint)}
  >
    <span className={classnames(styles.caption, { [styles._glyph]: !!Glyph })}>
      {Glyph && <Glyph className={styles.glyph} />}
      <span className={styles.text}>{text}</span>
    </span>
    {count !== null && <span className={styles.count}>{count}</span>}
  </button>
);

/**
 * @param props - {@link FilterChipsProps}.
 * @returns The `tablist` row.
 */
export const FilterChips = ({
  chips,
  selectedKeys,
  onPick,
}: FilterChipsProps) => (
  <div role={"tablist"} className={styles.filterchips}>
    {chips.map((chip) => (
      <Chip
        key={chip.key}
        chip={chip}
        selected={selectedKeys.includes(chip.key)}
        onPick={onPick}
      />
    ))}
  </div>
);

export default FilterChips;
