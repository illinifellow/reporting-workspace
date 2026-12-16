"use client";
/**
 * @file Segment tab bar for the generic {@link Collection}.
 *
 * Part of the shared component library. Renders a horizontal row of pill tabs —
 * one per pre-computed segment plus an optional trailing "all" tab — that scope
 * the collection to a single group of items. Each pill shows an accent dot, a
 * label and a live count badge; the active pill is filled with its accent
 * colour. The component is purely presentational: the segment list, counts,
 * active key and selection handler are all owned by {@link Collection}, which in
 * turn derives them from consumer-supplied config.
 *
 * Key dependencies: `classnames` and the component CSS module.
 */
import classnames from "classnames";
import { type ReactNode } from "react";
import { type IconType } from "react-icons";
import { useHoverHint } from "@/components/hoverHint";
import styles from "@/components/segmentTabs/index.module.scss";

/**
 * Visual accent variant for a segment tab, mirroring the status chip kinds so a
 * group of `IN_PROGRESS`/`SUCCESS`/`FAILURE` statuses reads with the same colour
 * language as the individual status badges.
 */
export type CollectionSegmentAccent =
  "progress" | "success" | "failure" | "info" | "neutral";

/**
 * A single tab descriptor with its resolved label, accent and current count.
 */
export interface CollectionSegmentTab {
  /** Stable tab key (matches the value {@link Collection} groups items by). */
  key: string;
  /** Pre-resolved (already localized) tab label. */
  label: ReactNode;
  /** Accent variant driving the dot colour and the active fill. */
  accent: CollectionSegmentAccent;
  /**
   * Optional glyph drawn in place of the accent dot. A dot says only "a group"; a
   * chip that means something other than one group of the same kind can say what it
   * means instead. Absent leaves the dot.
   */
  Icon?: IconType;
  /** Optional extra class on the chip, for a call site's own accent colour. */
  className?: string;
  /**
   * Number of items in this segment, shown as a badge. `null` when the count cannot be
   * answered from what the collection holds — then no badge is drawn at all, because a
   * number the data does not support is a lie about the list.
   */
  count: number | null;
  /**
   * Whether the tab is inert: rendered in place, at the dimmed opacity, ignoring clicks.
   * A tab whose condition cannot be answered is disabled rather than removed, so the
   * reader sees the filter exists and learns it is unavailable here.
   */
  disabled?: boolean;
  /**
   * Optional explanation surfaced in the status bar on hover-dwell (e.g. what the
   * group means / that selecting it filters the list). Supplied by the consumer
   * via {@link CollectionSegment}.
   */
  hint?: string;
}

/**
 * {@link SegmentTabs} props.
 */
interface SegmentTabsProps {
  /** Ordered tab descriptors, including any trailing "all" tab. */
  segments: CollectionSegmentTab[];
  /**
   * Every currently active tab key. More than one because the bar can carry chips
   * from independent filters — a group chip and a standalone condition chip are on
   * at once when both are chosen.
   */
  activeKeys: string[];
  /** Invoked with the tab key when a tab is selected. */
  onSelect: (key: string) => void;
}

/**
 * Renders one segment pill.
 *
 * A component (not a bare render fn) so it may call {@link useHoverHint}; when the
 * tab carries a `hint` the hover-dwell handlers surface it in the status bar. No
 * native `title` is emitted — the tab's visible label is its accessible name, and
 * any richer explanation is the status-bar hint, so the two never double up.
 *
 * @param props - The tab descriptor plus the active key and selection handler.
 * @returns The tab button element.
 */
const SegmentTab = ({
  tab: { key, label, accent, count, hint, Icon, className, disabled },
  isActive,
  onSelect,
}: {
  tab: CollectionSegmentTab;
  isActive: boolean;
  onSelect: (key: string) => void;
}) => {
  /** Hover-dwell handlers for the tab; a no-op object when no hint is set. */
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
 * Renders the segment pill row.
 *
 * Each tab is a real `button` in a `tablist` so keyboard/AT users can operate it;
 * the active tab carries `aria-selected` and the accent fill. Selection is
 * delegated upward — this component holds no state of its own.
 *
 * @param props - Segment tabs props.
 * @returns JSX pill row.
 */
const SegmentTabs = ({ segments, activeKeys, onSelect }: SegmentTabsProps) => (
  <div
    role={"tablist"}
    className={styles.segmentTabs}
    data-testid={"collection-segment-tabs"}
  >
    {segments.map((tab) => (
      <SegmentTab
        key={tab.key}
        tab={tab}
        isActive={activeKeys.includes(tab.key)}
        onSelect={onSelect}
      />
    ))}
  </div>
);

export default SegmentTabs;
