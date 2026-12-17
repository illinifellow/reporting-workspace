"use client";
/**
 * @file SegmentTabs: the row of segment tabs a list is filtered by.
 *
 * A `tablist` of tone chips, each a dot (or a glyph) in its tone, a label and an optional count;
 * the chosen tab takes a border in its tone (or, in the calm variant, a quiet plate, with the tone
 * left to the dot). The row keeps no state: tabs, chosen keys and the
 * select handler come from the consumer, which may keep one key or several chosen.
 *
 * A tab explains itself through the status-bar dwell hint and never a native `title`, which would
 * float over the list, could not be dismissed and would repeat what the status bar says. The
 * visible label stays the tab's accessible name.
 *
 * The chips are inline boxes in block flow, so they wrap around a control cluster the host floats
 * beside them; the host must be the size container its narrow-width steps query.
 */
import classnames from "classnames";
import { type ReactNode } from "react";
import { type IconType } from "react-icons";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/segmentTabs/index.module.scss";

/** Tone of a tab, the same roles status chips use. */
export type SegmentTabAccent =
  "progress" | "success" | "failure" | "info" | "neutral";

/** One tab. */
export interface SegmentTab {
  /** Identity handed to `onSelect`. */
  key: string;
  /** Visible label, also the accessible name. */
  label: ReactNode;
  /** Tone of the dot, the glyph, the text and the chosen border. */
  accent: SegmentTabAccent;
  /** Glyph drawn in place of the dot; absent, the dot. */
  Icon?: IconType;
  /** Extra class on the tab. */
  className?: string;
  /** Count after the label; `null` draws none (a count the data cannot back is never shown). */
  count: number | null;
  /** Inert and dimmed, in place. */
  disabled?: boolean;
  /** Dwell hint on what the tab shows; absent, none. */
  hint?: string;
}

/** Props of {@link SegmentTabs}. */
interface SegmentTabsProps {
  /** The tabs, in order. */
  segments: SegmentTab[];
  /** Keys of the chosen tabs. */
  activeKeys: string[];
  /** Called with the key of a pressed tab. */
  onSelect: (key: string) => void;
  /**
   * `tone` (default): tinted uppercase chips, the chosen one edged in its tone. `calm`: plain
   * sentence-case text with no edge or tint, the chosen tab on a quiet plate, counts muted; the
   * tone shows only in the dot. For a row of many tabs where the tone chips would shout.
   */
  variant?: "tone" | "calm";
}

/**
 * One tab; its own component so the dwell hook runs once per tab.
 *
 * @param props - The tab, whether it is chosen, and the select handler.
 * @returns The `role="tab"` button.
 */
const SegmentTabButton = ({
  tab: { key, label, accent, count, hint, Icon, className, disabled },
  isActive,
  onSelect,
}: {
  tab: SegmentTab;
  isActive: boolean;
  onSelect: (key: string) => void;
}) => {
  const hintHandlers = useHoverHint(hint);
  return (
    <button
      type={"button"}
      role={"tab"}
      aria-selected={isActive}
      disabled={disabled}
      className={classnames(styles.tab, styles[`_${accent}`], className, {
        [styles._active]: isActive,
        [styles._disabled]: !!disabled,
      })}
      onClick={() => onSelect(key)}
      {...hintHandlers}
    >
      <span className={classnames(styles.label, { [styles._icon]: !!Icon })}>
        {Icon && <Icon className={styles.icon} />}
        <span className={styles.labelText}>{label}</span>
      </span>
      {count !== null && <span className={styles.count}>{count}</span>}
    </button>
  );
};

/**
 * Renders the tab row.
 *
 * @param props - {@link SegmentTabsProps}.
 * @returns The `tablist`.
 */
const SegmentTabs = ({
  segments,
  activeKeys,
  onSelect,
  variant = "tone",
}: SegmentTabsProps) => (
  <div
    role={"tablist"}
    className={classnames(styles.segmentTabs, {
      [styles._calm]: variant === "calm",
    })}
    data-testid={"segment-tabs"}
  >
    {segments.map((tab) => (
      <SegmentTabButton
        key={tab.key}
        tab={tab}
        isActive={activeKeys.includes(tab.key)}
        onSelect={onSelect}
      />
    ))}
  </div>
);

export default SegmentTabs;
