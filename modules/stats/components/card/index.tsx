/**
 * A chart tile: title, a short note in plain words, an optional legend, and the chart once its
 * answer is in; a skeleton plate of the chart's own height (or the chart's own sketch) while it loads, a sentence when it
 * failed or the period has nothing to draw. The plate and the chart share the height, and the
 * legend stands above the plate as it will above the chart, so nothing jumps when the chart
 * replaces it.
 */
import classnames from "classnames";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/skeleton";
import styles from "@/modules/stats/components/card/index.module.scss";

/** What a card has to draw: the value, or why there is none yet. */
export type CardView<TValue> =
  | { status: "ready"; value: TValue }
  | { status: "loading" }
  | { status: "failed" };

/** Props of {@link Card}. */
export interface CardProps<TValue> {
  title: string;
  note?: ReactNode;
  /** Key of the chart, drawn while it loads and once it is in; hidden when the answer failed. */
  legend?: ReactNode;
  /** The answer the chart draws. */
  view: CardView<TValue>;
  /** Height of the chart (and of its skeleton) as a CSS length. */
  height: string;
  /** Drawn while the answer loads in place of the plate, when the chart has a sketch of its own. */
  sketch?: ReactNode;
  /** Whether the answer has nothing to draw. */
  isEmpty?: (value: TValue) => boolean;
  /** Draws the chart. */
  render: (value: TValue) => ReactNode;
  /** Text when the answer failed. */
  failedText: string;
  /** Text when there is nothing to draw. */
  emptyText: string;
  className?: string;
}

/**
 * @param props - {@link CardProps}.
 * @returns The tile.
 */
export const Card = <TValue,>({
  title,
  note,
  legend,
  view,
  height,
  sketch,
  isEmpty,
  render,
  failedText,
  emptyText,
  className,
}: CardProps<TValue>) => {
  const body = (() => {
    if (view.status === "loading")
      return (
        sketch ?? <Skeleton shape={"plate"} width={"100%"} height={height} />
      );
    if (view.status === "failed")
      return <p className={styles.message}>{failedText}</p>;
    if (isEmpty?.(view.value))
      return <p className={styles.message}>{emptyText}</p>;
    return render(view.value);
  })();
  return (
    <section className={classnames(styles.card, className)}>
      <header className={styles.header}>
        <h2 className={styles.title}>{title}</h2>
        {note ? <span className={styles.note}>{note}</span> : null}
      </header>
      {legend && view.status !== "failed" ? (
        <div className={styles.legend}>{legend}</div>
      ) : null}
      <div className={styles.body} style={{ minHeight: height }}>
        {body}
      </div>
    </section>
  );
};
