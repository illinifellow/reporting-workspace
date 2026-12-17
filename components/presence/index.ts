/**
 * @file Presence: keeps a closing element mounted until its exit motion has played.
 *
 * An overlay, sheet or toast that renders only while open would vanish in one frame. With
 * {@link usePresence} the caller renders while `mounted`, puts `ref` on the element and spreads
 * `exitProps` on it: once `open` turns false the element carries `data-exiting` for as long as its
 * own CSS animations and transitions take, then unmounts. The stylesheet says what leaving looks
 * like (`&[data-exiting]`, on the `--motionExit` token); the hook knows no duration, it waits for
 * the animations the element itself runs (endless ones, such as a spinner's, are ignored). An
 * element with no exit motion unmounts at once. Reopening while it leaves keeps it and drops the
 * mark, so the stylesheet carries it back.
 */
import { useRef, useState, type RefObject } from "react";
import { useIsomorphicLayoutEffect } from "@/components/layouteffect";

/** What {@link usePresence} returns. */
export interface Presence<T extends Element> {
  /** Whether the element is rendered: open, or still leaving. */
  mounted: boolean;
  /** Whether it is leaving: closed, its exit motion still playing. */
  exiting: boolean;
  /** Goes on the element whose animations the unmount waits for. */
  ref: RefObject<T>;
  /** Spread on that element: `data-exiting` while it leaves, nothing otherwise. */
  exitProps: { "data-exiting"?: true };
}

/**
 * Keeps an element mounted while its exit motion plays.
 *
 * @param open - Whether the element should show.
 * @returns Whether to render, whether it is leaving, the ref and the attributes for the element.
 */
export const usePresence = <T extends Element = HTMLElement>(
  open: boolean,
): Presence<T> => {
  const ref = useRef<T>(null);
  const [mounted, setMounted] = useState(open);
  const exiting = mounted && !open;
  useIsomorphicLayoutEffect(() => {
    if (open) setMounted(true);
  }, [open]);
  useIsomorphicLayoutEffect(() => {
    if (!exiting) return;
    // Reading the animations flushes styles, so the exit transition `data-exiting` starts is there.
    const animations = (ref.current?.getAnimations?.() ?? []).filter(
      (animation) =>
        animation.effect?.getComputedTiming().iterations !== Infinity,
    );
    let live = true;
    void Promise.allSettled(
      animations.map((animation) => animation.finished),
    ).then(() => live && setMounted(false));
    return () => {
      live = false;
    };
  }, [exiting]);
  return {
    mounted: mounted || open,
    exiting,
    ref,
    exitProps: exiting ? { "data-exiting": true } : {},
  };
};
