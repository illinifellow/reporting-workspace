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
import { useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { useIsomorphicLayoutEffect } from "@/components/layouteffect";

/** What {@link usePresence} returns. */
export interface Presence<T extends Element> {
  /** Whether the element is rendered: open, or still leaving. */
  mounted: boolean;
  /** Whether it is leaving: closed, its exit motion still playing. */
  exiting: boolean;
  /** Goes on the element whose animations the unmount waits for; a caller merging it with a ref
   * of its own may set it. */
  ref: MutableRefObject<T | null>;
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
  const ref = useRef<T | null>(null);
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

/** Props of {@link Presence}. */
export interface PresenceProps<T extends Element, V> {
  /** Whether the element should show. Default: whether `value` is present. */
  open?: boolean;
  /**
   * What the element shows. It counts as present unless undefined, null, false or empty; while
   * the element leaves, `children` keeps getting the last present value.
   */
  value?: V | null | false;
  /** Draws the element from the presence state (`ref` and `exitProps` go on its root) and value. */
  children: (presence: Presence<T>, value: NonNullable<V>) => ReactNode;
}

/**
 * {@link usePresence} as a component, for an element drawn inside a loop or beside others whose
 * render cannot hold a hook of its own (a section's body, a status bar slot), or one whose
 * content is gone by the time it closes (an error message cleared).
 *
 * @param props - {@link PresenceProps}.
 * @returns What `children` draws while the element is mounted, nothing once it has left.
 */
export const Presence = <T extends Element = HTMLElement, V = undefined>({
  open,
  value,
  children,
}: PresenceProps<T, V>): ReactNode => {
  const shown =
    open ??
    (value !== undefined && value !== null && value !== false && value !== "");
  const lastValue = useRef(value);
  if (shown && value !== undefined && value !== null) lastValue.current = value;
  const presence = usePresence<T>(shown);
  return presence.mounted
    ? children(presence, lastValue.current as NonNullable<V>)
    : null;
};
