/**
 * @file dock/motion — the dock's move window. Pane boxes tween their rects only while an
 * explicit move runs (the arrangement changed, a carried pane lands); a resize of the dock itself
 * (the window resizing) relayouts in place, so no edge chases a size that keeps changing under it.
 * A move the host announces (the side bar opening or closing) glides every box from its old rect
 * to its new one ({@link glide}).
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

/** The token naming how long one move lasts. */
const MOVE_DURATION_TOKEN = "--durationBase";
/** The token naming the curve one move follows. */
const MOVE_EASING_TOKEN = "--easeStandard";

/**
 * @param value - A CSS time (`200ms`, `0.2s`).
 * @returns Milliseconds.
 * @throws When the value is not a CSS time.
 */
export const parseCssTime = (value: string): number => {
  const match = /^\s*(-?[\d.]+)(ms|s)\s*$/.exec(value);
  if (!match)
    throw new Error(
      `dock motion: expected a CSS time in ${MOVE_DURATION_TOKEN}, received "${value}"`,
    );
  return Number(match[1]) * (match[2] === "s" ? 1000 : 1);
};

/**
 * @param rootRef - The dock's root, where the duration token is read.
 * @returns `moving` (a move is running) and `startMove`, which opens the window for one move's
 *   duration (a new move restarts it).
 */
export const useMoveWindow = (rootRef: RefObject<HTMLElement | null>) => {
  const [moving, setMoving] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startMove = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    setMoving(true);
    timerRef.current = setTimeout(
      () => {
        timerRef.current = null;
        setMoving(false);
      },
      parseCssTime(
        getComputedStyle(root).getPropertyValue(MOVE_DURATION_TOKEN),
      ),
    );
  }, [rootRef]);
  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );
  return { moving, startMove };
};

/**
 * @param active - A state that is on for a while (a pane being carried).
 * @returns `true` on the one render where it went from on to off.
 */
export const useJustEnded = (active: boolean): boolean => {
  const previousRef = useRef(active);
  const ended = previousRef.current && !active;
  useEffect(() => {
    previousRef.current = active;
  });
  return ended;
};

/** An element's rect in the dock's own space (offsets from the dock's top-left corner). */
export interface GlideRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** One element of a glide: where it stood before the move and where it stands now. */
export interface Glide {
  element: HTMLElement;
  from: GlideRect;
  to: GlideRect;
}

/**
 * Glides each element from its old rect to its new one, its whole rect in ONE animation, so
 * all four edges of a box move together and every box shares one clock and one curve: the
 * shared edges of neighbours stay shared and no box leaves the hull of its two rects. The
 * elements already stand at `to`; the animation only overrides them while it runs, so nothing
 * jumps when it ends.
 *
 * @param glides - The elements and their rects; an element that did not move is skipped.
 * @param root - The dock's root, where the duration and easing tokens are read.
 * @returns A promise settled when every glide has ended (finished or cancelled).
 * @throws When the duration token is not a CSS time.
 */
export const glide = (glides: Glide[], root: HTMLElement): Promise<void> => {
  const style = getComputedStyle(root);
  const duration = parseCssTime(style.getPropertyValue(MOVE_DURATION_TOKEN));
  const easing = style.getPropertyValue(MOVE_EASING_TOKEN).trim();
  const toFrame = ({ top, left, width, height }: GlideRect): Keyframe => ({
    top: `${top}px`,
    left: `${left}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  const animations = glides
    .filter(({ from, to }) =>
      (["top", "left", "width", "height"] as const).some(
        (edge) => Math.abs(from[edge] - to[edge]) >= 0.5,
      ),
    )
    .map(({ element, from, to }) =>
      element.animate([toFrame(from), toFrame(to)], { duration, easing }),
    );
  return Promise.allSettled(
    animations.map((animation) => animation.finished),
  ).then(() => undefined);
};
