"use client";
/**
 * @file RankList: a numbered list the reader rearranges: drag a row by its handle, move it up or
 * down, remove it, or append one in the slot numbered next. The consumer draws each row's content,
 * makes new entries and names the buttons; every change returns the whole list.
 */
import {
  type DragEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { FiArrowDown, FiArrowUp, FiPlus, FiX } from "react-icons/fi";
import { MdDragIndicator } from "react-icons/md";
import classnames from "classnames";
import Button, { COMPACT } from "@/components/button";
import styles from "@/components/ranklist/index.module.scss";

/** Accessible names of the list's own controls. */
export type RankListLabels = Record<
  "drag" | "moveUp" | "moveDown" | "remove" | "add",
  string
>;

/** Props of {@link RankList}. */
export interface RankListProps<Entry> {
  /** Entries, first to last. */
  entries: readonly Entry[];
  /** Receives the whole list after any move, removal, addition or entry edit. */
  onUpdate: (entries: Entry[]) => void;
  /**
   * Draws a row's content between its number and its buttons.
   *
   * @param entry - The row's entry.
   * @param position - Its index, from 0.
   * @param replace - Puts an edited entry in its place and reports the list.
   */
  renderEntry: (
    entry: Entry,
    position: number,
    replace: (edited: Entry) => void,
  ) => ReactNode;
  /** Makes the entry the add slot appends; `null` disables the slot. */
  makeEntry: () => Entry | null;
  /** Names of the drag handle, the move, remove and add buttons. */
  labels: RankListLabels;
  /** Extra class on the list. */
  className?: string;
  /** Stable identity of an entry; with it, rows keep their state across moves and slide. */
  entryKey?: (entry: Entry) => string;
}

/** @returns The product transition time (`--time`) of an element, in ms. */
const transitionMs = (element: Element) => {
  const time = getComputedStyle(element).getPropertyValue("--time").trim();
  return time.endsWith("ms") ? parseFloat(time) : parseFloat(time) * 1000 || 0;
};

/**
 * Animates keyed rows from their last position (relative to the list's top) to the new one, and
 * fades in rows that are new; runs only when the key order changes, not on the first paint.
 *
 * @param list - The list element.
 * @param order - The keys joined in order; `null` when the list has no keys.
 */
const useRowSlide = (list: HTMLOListElement | null, order: string | null) => {
  const lastTops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    if (!list || order === null) return;
    const rows = [
      ...list.querySelectorAll<HTMLLIElement>(":scope > li[data-key]"),
    ];
    const origin = list.getBoundingClientRect().top;
    const tops = new Map(
      rows.map((row) => [
        row.dataset.key ?? "",
        row.getBoundingClientRect().top - origin,
      ]),
    );
    const firstPaint = lastTops.current.size === 0;
    for (const row of rows) {
      const was = lastTops.current.get(row.dataset.key ?? "");
      const timing = { duration: transitionMs(row), easing: "ease-out" };
      if (was === undefined) {
        if (!firstPaint)
          row.animate(
            [
              { opacity: 0, transform: "translateY(-0.25rem)" },
              { opacity: 1, transform: "none" },
            ],
            timing,
          );
        continue;
      }
      const offset = was - (tops.get(row.dataset.key ?? "") ?? was);
      if (offset)
        row.animate(
          [
            { transform: `translateY(${offset}px)` },
            { transform: "translateY(0)" },
          ],
          timing,
        );
    }
    lastTops.current = tops;
  }, [list, order]);
};

/**
 * @param props - {@link RankListProps}.
 * @returns An `<ol>`: one row per entry (number, handle, content, up, down, remove) and the add
 *   slot last; the first row's up and the last row's down are disabled.
 */
export const RankList = <Entry,>({
  entries,
  onUpdate,
  renderEntry,
  makeEntry,
  labels,
  className,
  entryKey,
}: RankListProps<Entry>) => {
  const [list, setList] = useState<HTMLOListElement | null>(null);
  const keys = entryKey ? entries.map(entryKey) : null;
  useRowSlide(list, keys ? keys.join("\n") : null);
  const relocate = (from: number, to: number) => {
    if (from === to) return;
    const next = [...entries];
    next.splice(to, 0, ...next.splice(from, 1));
    onUpdate(next);
  };
  const [grabbed, setGrabbed] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const release = () => {
    setGrabbed(null);
    setHovered(null);
  };
  const grab = (event: DragEvent<HTMLElement>, position: number) => {
    event.dataTransfer.effectAllowed = "move";
    const row = event.currentTarget.closest("li");
    if (row) event.dataTransfer.setDragImage(row, 0, row.offsetHeight / 2);
    setGrabbed(position);
  };
  const dropZone = (position: number) => ({
    onDragOver: (event: DragEvent<HTMLLIElement>) => {
      if (grabbed === null) return;
      event.preventDefault();
      setHovered(position);
    },
    onDrop: (event: DragEvent<HTMLLIElement>) => {
      event.preventDefault();
      if (grabbed !== null) relocate(grabbed, position);
      release();
    },
  });
  const fresh = makeEntry();
  const iconButton = (
    Icon: typeof FiX,
    label: string,
    onClick: () => void,
    disabled = false,
  ) => (
    <Button
      variant={"icon"}
      size={COMPACT}
      Icon={Icon}
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      data-hint={label}
    />
  );
  return (
    <ol ref={setList} className={classnames(styles.ranklist, className)}>
      {entries.map((entry, position) => (
        <li
          key={keys ? keys[position] : position}
          data-key={keys?.[position]}
          {...dropZone(position)}
          data-dragged={grabbed === position || undefined}
          data-drop-target={
            grabbed !== null && hovered === position && grabbed !== position
              ? grabbed < position
                ? "after"
                : "before"
              : undefined
          }
        >
          <span
            className={styles.handle}
            draggable={true}
            onDragStart={(event) => grab(event, position)}
            onDragEnd={release}
            role={"button"}
            aria-label={labels.drag}
            data-hint={labels.drag}
          >
            <MdDragIndicator aria-hidden={"true"} />
          </span>
          {renderEntry(entry, position, (edited) =>
            onUpdate(
              entries.map((other, at) => (at === position ? edited : other)),
            ),
          )}
          {iconButton(
            FiArrowUp,
            labels.moveUp,
            () => relocate(position, position - 1),
            position === 0,
          )}
          {iconButton(
            FiArrowDown,
            labels.moveDown,
            () => relocate(position, position + 1),
            position === entries.length - 1,
          )}
          {iconButton(FiX, labels.remove, () =>
            onUpdate(entries.filter((_entry, at) => at !== position)),
          )}
        </li>
      ))}
      <li>
        <Button
          variant={"dashed"}
          size={COMPACT}
          Icon={FiPlus}
          disabled={fresh === null}
          onClick={() => fresh !== null && onUpdate([...entries, fresh])}
        >
          {labels.add}
        </Button>
      </li>
    </ol>
  );
};

export default RankList;
