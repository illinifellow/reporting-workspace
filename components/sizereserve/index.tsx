"use client";
/**
 * @file SizeReserve: a slot as wide as the widest thing it can hold.
 *
 * It shows the current alternative and lays every other one out invisibly in the same grid cell,
 * so the slot has the width of the widest alternative from the first paint and keeps it while they
 * swap. A control whose label changes (Reset → Resetting… → Done) then never moves under the
 * pointer or pushes the text beside it. The alternatives are rendered, never measured or given a
 * fixed width, so a reworded or translated label is reserved too.
 *
 * The hidden copies are `visibility: hidden` inside an `aria-hidden` wrapper: laid out, absent from
 * the accessibility tree, out of keyboard reach. Impersonal: no copy, no store; alignment and
 * stretching come through `className`.
 */
import classnames from "classnames";
import type { ReactNode } from "react";
import styles from "@/components/sizereserve/index.module.scss";

/** Props of {@link SizeReserve}. */
export interface SizeReserveProps<Key extends string> {
  /** Every alternative the slot can show, by name; one left out is a width not reserved. */
  alternatives: Record<Key, ReactNode>;
  /** The alternative shown; the others only take room. */
  shown: NoInfer<Key>;
  /** Extra class: alignment of the contents, growth with the row. */
  className?: string;
}

/**
 * @param props - {@link SizeReserveProps}.
 * @returns The slot with the shown alternative stretched to the reserved width.
 */
export const SizeReserve = <Key extends string>({
  alternatives,
  shown,
  className,
}: SizeReserveProps<Key>) => (
  <span className={classnames(styles.sizereserve, className)}>
    {(Object.keys(alternatives) as Key[]).map((key) => (
      <span
        key={key}
        className={key === shown ? styles.shown : styles.reserved}
        aria-hidden={key === shown ? undefined : true}
        data-alternative={key}
      >
        {alternatives[key]}
      </span>
    ))}
  </span>
);

export default SizeReserve;
