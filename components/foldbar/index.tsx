"use client";
/**
 * @file FoldingBar: a row of controls that hands what it cannot hold to a three-dot menu.
 *
 * A control never shrinks to fit. When the row runs out of width its controls move into an
 * overflow menu, least important first, and the menu exists only while something is in it (or
 * the caller gives it entries of its own). A control marked `pinned` stays in the row at every
 * width.
 *
 * Pinned controls stand at one end (the trailing end by default, a footer's main action; the
 * leading end on request, a toolbar's search field) and foldable ones at the other, with the free
 * space between the two groups whatever order the caller lists them in.
 *
 * The bar knows nothing about its controls: they arrive as data, each with the rank at which it
 * leaves the row, so a pane toolbar, a pane footer and any other action row are call sites of one
 * component. A control marked `data-shrinkable` (a select that can narrow) gives up width first,
 * down to its own floor, and folds only after that. Controls that only make sense together are one
 * entry and move as one: all in the row, or all in the menu as several rows.
 *
 * Measured in JavaScript: the menu is portalled outside the row, where no container query reaches,
 * and one measurement must decide both what the row drops and what the menu lists.
 */
import classnames from "classnames";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import Menu, { type MenuItem } from "@/components/menu";
import styles from "@/components/foldbar/index.module.scss";

/**
 * Width, px, the row must gain beyond the width that forced a fold before it takes that control
 * back; without it a drag at the exact width where a control half fits would fold and unfold on
 * every sub-pixel.
 */
const REGAIN_MARGIN = 6;
/** Sub-pixel slack, px, so rounded layout is not read as overflow. */
const EDGE_TOLERANCE = 0.5;

/**
 * The boxes that take part in the row's layout: its children, and the children of a child that
 * draws no box of its own (`display: contents`, a pinned group). A hidden child (`display: none`)
 * has no box and reports a rectangle at the page origin, so it is left out.
 *
 * @param element - The row, or a boxless group in it.
 * @returns The laid-out elements, in order.
 */
const laidOutChildren = (element: HTMLElement): HTMLElement[] =>
  [...element.children].flatMap((child) => {
    if (!(child instanceof HTMLElement)) return [];
    const { display } = getComputedStyle(child);
    return display === "contents"
      ? laidOutChildren(child)
      : display === "none"
        ? []
        : [child];
  });

/**
 * Whether any control crosses the row's content edges. Read from the controls' own boxes, since
 * the row must stay unclipped (a pane bar's cast is drawn outside its box) and `scrollWidth` of an
 * unclipped box does not report overflow reliably; both edges are checked, because an
 * end-justified row spills to the left.
 *
 * @param row - The row.
 * @returns `true` when a control sticks out; `false` when all fit or the row is empty.
 */
const spillsOut = (row: HTMLElement) => {
  const { left, right } = row.getBoundingClientRect();
  const { paddingLeft, paddingRight } = getComputedStyle(row);
  const contentLeft = left + (parseFloat(paddingLeft) || 0) - EDGE_TOLERANCE;
  const contentRight = right - (parseFloat(paddingRight) || 0) + EDGE_TOLERANCE;
  return laidOutChildren(row).some((control) => {
    const box = control.getBoundingClientRect();
    return box.left < contentLeft || box.right > contentRight;
  });
};

/**
 * How many of a row's foldable controls do not fit. Exported for a loading sketch, which must fold
 * at the same widths without drawing real controls; everything else uses {@link FoldingBar}.
 *
 * It settles over a frame or two: each fold changes the layout and the row is measured again until
 * it fits. A widening row takes controls back one at a time, each only once the row is wider than
 * the width that pushed it out.
 *
 * @param rowRef - The row; it must not wrap and its controls must not shrink. A detached ref counts 0.
 * @param foldableCount - How many controls may leave; 0 turns folding off.
 * @returns How many controls, counted from the least important, go to the menu; at most `foldableCount`.
 */
export const useFoldCount = (
  rowRef: RefObject<HTMLElement | null>,
  foldableCount: number,
) => {
  const [foldCount, setFoldCount] = useState(0);
  /** The row width at which each fold depth became necessary. */
  const [widthsThatFolded] = useState<number[]>(() => []);
  /** Bumped on every resize so the measuring effect runs again. */
  const [resizes, setResizes] = useState(0);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const width = row.clientWidth;
    if (foldCount > foldableCount) return setFoldCount(foldableCount);
    if (spillsOut(row)) {
      if (foldCount >= foldableCount) return;
      widthsThatFolded[foldCount + 1] = width;
      return setFoldCount(foldCount + 1);
    }
    if (foldCount && width > (widthsThatFolded[foldCount] ?? 0) + REGAIN_MARGIN)
      setFoldCount(foldCount - 1);
  }, [rowRef, foldCount, foldableCount, resizes, widthsThatFolded]);
  useEffect(() => {
    const row = rowRef.current;
    if (!row || typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(() => setResizes((count) => count + 1));
    watcher.observe(row);
    return () => watcher.disconnect();
  }, [rowRef]);
  return Math.min(foldCount, foldableCount);
};

/** A control the row keeps at every width; the flag is all the bar is told about why. */
export interface PinnedControl {
  /** Stable key. */
  id: string;
  /** The control as drawn in the row. */
  node: ReactNode;
  /** Never folds. */
  pinned: true;
  /** End of the row it stands at; the bar's `pinnedSide` when absent. */
  side?: "start" | "end";
}

/** What every control that may fold carries. */
interface FoldableCommon {
  /** Stable key, also the menu entry's id. */
  id: string;
  /** The control as drawn in the row; several elements (a fragment) move together. */
  node: ReactNode;
  /** Not pinned; omit or `false`. */
  pinned?: false;
  /** Rank at which it leaves the row, 1 first; ranks may have gaps. */
  foldRank: number;
}

/**
 * A single control that becomes one menu entry when folded. Described twice because it is drawn
 * twice: `node` in the row, the rest as the menu entry, in the same state (an inert control is
 * listed inert, its hint saying why).
 */
export interface FoldableAction extends FoldableCommon {
  menuEntries?: undefined;
  /** Name in the menu. */
  label: string;
  /** Hover explanation in the menu. */
  hint?: string;
  /** Glyph in the menu. */
  icon?: ReactNode;
  /** Listed inert rather than dropped. */
  disabled?: boolean;
  /** What pressing it does. */
  onSelect: () => void;
}

/** Controls that stand and fold as one, listed in the menu as `menuEntries` (a choice opens a side sheet). */
export interface FoldableGroup extends FoldableCommon {
  menuEntries: MenuItem[];
}

/** A control that may fold: a single action or a group. */
export type FoldableControl = FoldableAction | FoldableGroup;

/** One control of a {@link FoldingBar}. */
export type BarControl = PinnedControl | FoldableControl;

/** Props of {@link FoldingBar}. */
export interface FoldingBarProps {
  /** The row's own class: the surface decides the look. */
  className?: string;
  /** Controls in drawing order; foldable ones lead, pinned ones trail (or lead, per `side`). */
  controls: BarControl[];
  /** Accessible name of the overflow trigger. */
  menuLabel: string;
  /** Hover explanation of the overflow trigger. */
  menuHint: string;
  /** End of the foldable run the trigger stands at, and the side its sheet aligns to; `end` by default. */
  menuSide?: "start" | "end";
  /** End the pinned controls stand at unless one states its own; `end` by default. */
  pinnedSide?: "start" | "end";
  /** Extra class on the overflow trigger. */
  menuClassName?: string;
  /** Entries the menu carries at every width (the surface's secondary actions); none by default. */
  menuEntries?: MenuItem[];
  /**
   * Inert mark drawn in the trigger's place while something is folded, instead of the live menu (a
   * loading sketch of the bar); absent by default.
   */
  menuMark?: ReactNode;
  /** ARIA role of the row (`toolbar`). */
  role?: string;
  /** Accessible name of the row. */
  "aria-label"?: string;
  /** Marks the row as a pane toolbar for the dock's chrome rules. */
  "data-pane-toolbar"?: boolean;
  /** Marks the row as a pane footer for the dock's chrome rules. */
  "data-pane-footer"?: boolean;
  /** Called on a mouse press anywhere in the row (an editor toolbar keeps the selection). */
  onMouseDown?: (event: MouseEvent<HTMLDivElement>) => void;
}

/**
 * Renders a control row that folds what it cannot hold.
 *
 * @param props - See {@link FoldingBarProps}.
 * @returns The row: pinned groups, the controls that fit, and the overflow menu while it has entries
 *   (with `menuMark`, that mark while something is folded).
 */
export const FoldingBar = ({
  className,
  controls,
  menuLabel,
  menuHint,
  menuSide = "end",
  pinnedSide = "end",
  menuClassName,
  menuEntries = [],
  menuMark,
  ...rowAttributes
}: FoldingBarProps) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const foldable = controls.filter(
    (control): control is FoldableControl => !control.pinned,
  );
  const pinned = controls.filter(
    (control): control is PinnedControl => !!control.pinned,
  );
  const foldCount = useFoldCount(rowRef, foldable.length);
  const folded = new Set(
    [...foldable]
      .sort((left, right) => left.foldRank - right.foldRank)
      .slice(0, foldCount)
      .map(({ id }) => id),
  );
  const entries = [
    ...menuEntries,
    ...foldable
      .filter(({ id }) => folded.has(id))
      .flatMap(
        (control): MenuItem[] =>
          control.menuEntries ?? [
            {
              id: control.id,
              label: control.label,
              hint: control.hint,
              icon: control.icon,
              disabled: control.disabled,
              onSelect: control.onSelect,
            },
          ],
      ),
  ];
  const menu = menuMark
    ? folded.size > 0 && menuMark
    : entries.length > 0 && (
        <Menu
          className={menuClassName}
          align={menuSide}
          ariaLabel={menuLabel}
          hint={menuHint}
          emptyHint={menuHint}
          items={entries}
        />
      );
  const pinnedGroup = (side: "start" | "end") => {
    const group = pinned.filter(
      (control) => (control.side ?? pinnedSide) === side,
    );
    return (
      group.length > 0 && (
        <div className={classnames(styles.pinned, styles[`_${side}`])}>
          {group.map(({ id, node }) => (
            <Fragment key={id}>{node}</Fragment>
          ))}
        </div>
      )
    );
  };
  return (
    <div
      ref={rowRef}
      className={classnames(styles.bar, className)}
      {...rowAttributes}
    >
      {pinnedGroup("start")}
      {menuSide === "start" && menu}
      {foldable
        .filter(({ id }) => !folded.has(id))
        .map(({ id, node }) => (
          <Fragment key={id}>{node}</Fragment>
        ))}
      {menuSide === "end" && menu}
      {pinnedGroup("end")}
    </div>
  );
};

export default FoldingBar;
