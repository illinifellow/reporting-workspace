/**
 * @file Orderable: an impersonal numbered list a reader edits — every item can be dragged by its
 * handle to another place, moved up or down, or removed, and the next number offers to add one more.
 *
 * Part of the shared component library. It knows nothing about what it lists: the items, what a
 * row shows (`renderItem`), how a new item is made (`createItem`) and every word on its buttons
 * arrive as props, and every change goes back whole through `onChange`. The row content is the
 * consumer's; the number, the moves, the removal and the add slot are this component's.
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
import styles from "@/components/orderable/index.module.scss";

/** Props of {@link Orderable}. */
export interface OrderableProps<Item> {
  /** The items, first to last. */
  items: readonly Item[];
  /** Receives the whole list after a move, a removal, an addition or an item's own change. */
  onChange: (items: Item[]) => void;
  /**
   * Draws the content of one row (the controls between the number and the moves).
   *
   * @param item - The row's item.
   * @param index - Its place, from 0.
   * @param change - Replaces this item and reports the whole list.
   */
  renderItem: (
    item: Item,
    index: number,
    change: (next: Item) => void,
  ) => ReactNode;
  /** Makes the item the add slot appends, or `null` when there is nothing left to add (the slot is disabled). */
  createItem: () => Item | null;
  /** Accessible names: `drag` (the handle), `moveUp`, `moveDown`, `remove`, and the add slot's label `add`. */
  strings: Record<"drag" | "moveUp" | "moveDown" | "remove" | "add", string>;
  /** Extra class on the list. */
  className?: string;
  /**
   * A stable identity per item. With it a row keeps its controls across a move and slides from
   * its old place to its new one; without it rows are matched by position and simply redraw.
   */
  itemKey?: (item: Item) => string;
}

/** The product's one transition time (`--time`, e.g. `0.11s`), in milliseconds. */
const readTransitionMs = (element: Element) => {
  const time = getComputedStyle(element).getPropertyValue("--time").trim();
  return time.endsWith("ms") ? parseFloat(time) : parseFloat(time) * 1000 || 0;
};

/**
 * Slides each keyed row from where it stood before the last render to where it stands now, and
 * fades in a row that was not there: the FLIP step (measure, invert, play), the one part of the
 * motion no stylesheet can express. Runs only when the keys or their order changed (a move, an
 * addition, a removal, a reset).
 *
 * @param list - The list element.
 * @param order - The rows' keys joined in their current order; `null` without keys.
 */
const useSlideOnMove = (
  list: HTMLOListElement | null,
  order: string | null,
) => {
  const previous = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    if (!list || order === null) return;
    const rows = [
      ...list.querySelectorAll<HTMLLIElement>(":scope > li[data-key]"),
    ];
    // Measured from the list's own top, so a list that moved as a whole (the pane scrolled or
    // reflowed) slides nothing.
    const listTop = list.getBoundingClientRect().top;
    const tops = new Map(
      rows.map((row) => [
        row.dataset.key ?? "",
        row.getBoundingClientRect().top - listTop,
      ]),
    );
    const isFirstPaint = previous.current.size === 0;
    for (const row of rows) {
      const before = previous.current.get(row.dataset.key ?? "");
      const duration = readTransitionMs(row);
      // A row that was not there before (added, or put back by a reset) fades in where it lands.
      if (before === undefined) {
        if (!isFirstPaint)
          row.animate(
            [
              { opacity: 0, transform: "translateY(-0.25rem)" },
              { opacity: 1, transform: "none" },
            ],
            { duration, easing: "ease-out" },
          );
        continue;
      }
      const shift = before - (tops.get(row.dataset.key ?? "") ?? before);
      if (shift)
        row.animate(
          [
            { transform: `translateY(${shift}px)` },
            { transform: "translateY(0)" },
          ],
          { duration, easing: "ease-out" },
        );
    }
    previous.current = tops;
  }, [list, order]);
};

/**
 * Renders the numbered list with its add slot as the next number.
 *
 * @param props - See {@link OrderableProps}.
 * @returns The list.
 */
export const Orderable = <Item,>({
  items,
  onChange,
  renderItem,
  createItem,
  strings,
  className,
  itemKey,
}: OrderableProps<Item>) => {
  const [list, setList] = useState<HTMLOListElement | null>(null);
  const keys = itemKey ? items.map(itemKey) : null;
  useSlideOnMove(list, keys ? keys.join("\n") : null);
  const without = (index: number) => items.filter((_item, at) => at !== index);
  /** Moves the item at `from` to `to`, the others closing up around it. */
  const move = (from: number, to: number) => {
    if (from === to) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };
  // The row being dragged and the row it would land on, while a drag is under way.
  const [dragged, setDragged] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const endDrag = () => {
    setDragged(null);
    setTarget(null);
  };
  const startDrag = (event: DragEvent<HTMLElement>, index: number) => {
    event.dataTransfer.effectAllowed = "move";
    // The whole row follows the pointer, not just the handle.
    const row = event.currentTarget.closest("li");
    if (row) event.dataTransfer.setDragImage(row, 0, row.offsetHeight / 2);
    setDragged(index);
  };
  const dropOn = (index: number) => ({
    onDragOver: (event: DragEvent<HTMLLIElement>) => {
      if (dragged === null) return;
      event.preventDefault();
      setTarget(index);
    },
    onDrop: (event: DragEvent<HTMLLIElement>) => {
      event.preventDefault();
      if (dragged !== null) move(dragged, index);
      endDrag();
    },
  });
  const created = createItem();
  return (
    <ol ref={setList} className={classnames(styles.orderable, className)}>
      {items.map((item, index) => (
        <li
          key={keys ? keys[index] : index}
          data-key={keys?.[index]}
          {...dropOn(index)}
          data-dragged={dragged === index || undefined}
          data-drop-target={
            dragged !== null && target === index && dragged !== index
              ? dragged < index
                ? "after"
                : "before"
              : undefined
          }
        >
          <span
            className={styles.handle}
            draggable={true}
            onDragStart={(event) => startDrag(event, index)}
            onDragEnd={endDrag}
            role={"button"}
            aria-label={strings.drag}
            title={strings.drag}
          >
            <MdDragIndicator aria-hidden={"true"} />
          </span>
          {renderItem(item, index, (next) =>
            onChange(items.map((other, at) => (at === index ? next : other))),
          )}
          <Button
            variant={"icon"}
            size={COMPACT}
            Icon={FiArrowUp}
            disabled={index === 0}
            onClick={() => move(index, index - 1)}
            aria-label={strings.moveUp}
            title={strings.moveUp}
          />
          <Button
            variant={"icon"}
            size={COMPACT}
            Icon={FiArrowDown}
            disabled={index === items.length - 1}
            onClick={() => move(index, index + 1)}
            aria-label={strings.moveDown}
            title={strings.moveDown}
          />
          <Button
            variant={"icon"}
            size={COMPACT}
            Icon={FiX}
            onClick={() => onChange(without(index))}
            aria-label={strings.remove}
            title={strings.remove}
          />
        </li>
      ))}
      <li>
        <Button
          variant={"dashed"}
          size={COMPACT}
          Icon={FiPlus}
          disabled={created === null}
          onClick={() => created !== null && onChange([...items, created])}
        >
          {strings.add}
        </Button>
      </li>
    </ol>
  );
};

export default Orderable;
