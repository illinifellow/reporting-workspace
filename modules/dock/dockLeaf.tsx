"use client";
/**
 * @file workstation/dock/dockLeaf — the skeleton renderer for a {@link DockLeaf}.
 *
 * A leaf renders as an EMPTY slot div that establishes geometry only: it carries
 * a `data-leaf-id` and registers its element for measurement, but never holds any
 * panel content. Panel bodies live in the dock root's separate absolutely-
 * positioned content layer, each box positioned to its leaf slot's measured
 * rectangle — this is what keeps an embedded iframe from ever being reparented (and
 * thus reloaded) when panels move.
 *
 * Key dependencies: React, the dock type vocabulary, the dock CSS module.
 */
import type { DockLeaf } from "@/modules/dock/types";
import styles from "@/modules/dock/index.module.scss";

/**
 * Props for {@link DockLeafSlot}.
 */
export interface DockLeafSlotProps {
  /** The leaf whose geometry this slot represents. */
  leaf: DockLeaf;
  /** Registers (or clears) the slot element for rect measurement by leaf id. */
  registerSlot: (leafId: string, element: HTMLDivElement | null) => void;
  /**
   * Whether this leaf currently holds mounted content. Content slots paint a pane
   * background as a fallback surface under the z-indexed content layer so the pane
   * and dividers are visible before measurement positions the panel box. Idle
   * (contentless) leaves stay unpainted so the empty canvas remains one seamless
   * region.
   */
  hasContent?: boolean;
  /**
   * Whether this leaf is collapsed (rendered as a rail). A collapsed slot paints the
   * RAIL surface instead of the pane surface, so the sub-pixel seam between the
   * absolutely-positioned rail box and this flex slot is invisible (they share a
   * colour) — otherwise a fractional sliver of the pane background reads as a stray
   * border beside the divider, most visibly on rail hover.
   */
  collapsed?: boolean;
}

/**
 * Measured geometry slot for one dock leaf.
 *
 * Fills its flex parent; the content layer reads its rectangle to position the
 * matching panel box. Renders no children by design; when the leaf has content it
 * carries the pane background as an underlay so the surface shows from the first
 * paint without covering mounted panel content.
 *
 * The ref callback has a STATEMENT body and must keep one. React treats whatever a ref
 * callback returns as the ref's cleanup function, so an expression body would hand React
 * whatever `registerSlot` happens to return; the day that stops being `undefined`, React
 * would call the returned value on unmount instead of invoking the callback with `null`,
 * and the slot would never be unregistered — silently, with no compile error and no
 * failing test.
 *
 * @param props - {@link DockLeafSlotProps}.
 * @returns The slot element.
 */
export const DockLeafSlot = ({
  leaf,
  registerSlot,
  hasContent = false,
  collapsed = false,
}: DockLeafSlotProps) => (
  <div
    className={[
      styles.leafSlot,
      hasContent ? styles._content : "",
      collapsed ? styles._collapsed : "",
    ]
      .filter(Boolean)
      .join(" ")}
    data-leaf-id={leaf.id}
    ref={(element) => {
      registerSlot(leaf.id, element);
    }}
  />
);

export default DockLeafSlot;
