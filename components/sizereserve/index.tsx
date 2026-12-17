"use client";
/**
 * @file Size reserve — a box that takes the width of the widest thing that may stand in it.
 *
 * Handed every alternative a slot can hold and the current one, it shows the current
 * one and lays the others out invisibly in the same grid cell, so the slot is the widest
 * alternative's width from the first paint and stays it while they swap.
 *
 * A control that changes its own label changes width with it, and on a row where it sits at
 * the trailing edge that moves the control under the pointer mid-press and reflows the text
 * beside it. THE ALTERNATIVES ARE RENDERED RATHER THAN MEASURED because the obvious fix — a
 * hard-coded minimum width — is wrong the day the copy is reworded or translated, and
 * nothing fails when it goes stale; the control simply starts moving again.
 *
 * The invisible copies are `visibility: hidden` inside an `aria-hidden` wrapper, so they are
 * absent from the accessibility tree and unreachable by keyboard. They are laid out and
 * nothing else.
 *
 * Impersonal by construction: it holds no copy, knows nothing about what the slot is for,
 * and takes every visual deviation through `className`.
 */
import classnames from "classnames";
import type { ReactNode } from "react";
import styles from "@/components/sizereserve/index.module.scss";

/**
 * Props for {@link SizeReserve}.
 *
 * @typeParam StateKey - The union of state names the slot can be in. Inferred from
 *   {@link SizeReserveProps.states}, so a key that is not a state is a compile
 *   error at the call site rather than a silently empty box.
 */
export interface SizeReserveProps<StateKey extends string> {
  /**
   * Every alternative the slot can hold, by state name. Required, and expected to be
   * TOTAL over the states the caller can reach — an alternative left out is a width
   * that was not reserved, which is the defect this component exists to prevent.
   * An empty object renders an empty box rather than throwing.
   */
  states: Record<StateKey, ReactNode>;
  /**
   * Which alternative is current. Required. It is the only one rendered visibly;
   * every other entry of {@link SizeReserveProps.states} is laid out invisibly. A
   * key with no entry renders nothing visible while still reserving the others'
   * width — a caller's bug, made visible rather than crashed on.
   */
  activeKey: StateKey;
  /**
   * Optional extra class merged onto the box, for call-site concerns the component
   * has no opinion about — how the contents align inside the reserved width, or
   * whether the box grows with its row. Absent means the module's own class alone.
   */
  className?: string;
}

/**
 * Renders one of several alternatives in a box sized to the widest of them.
 *
 * The active alternative is stretched to the reserved width, which is the point: the
 * control itself is the same size in every state, rather than a smaller control
 * floating inside a larger box. Nothing here throws and it never returns `null`.
 *
 * @typeParam StateKey - See {@link SizeReserveProps}.
 * @param props - See {@link SizeReserveProps}.
 * @returns The reserved box holding the active alternative, with the rest laid out
 *   invisibly behind it.
 */
export const SizeReserve = <StateKey extends string>({
  states,
  activeKey,
  className,
}: SizeReserveProps<StateKey>) => (
  <div className={classnames(styles.sizereserve, className)}>
    {(Object.keys(states) as StateKey[]).map((stateKey) =>
      stateKey === activeKey ? (
        <div key={stateKey} className={styles.active}>
          {states[stateKey]}
        </div>
      ) : (
        <div key={stateKey} className={styles.reserved} aria-hidden={true}>
          {states[stateKey]}
        </div>
      ),
    )}
  </div>
);

export default SizeReserve;
