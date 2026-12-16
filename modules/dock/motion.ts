/**
 * @file dock/motion — the dock's move window. Pane boxes tween their rects only while an
 * explicit move runs (the arrangement changed, a carried pane lands); a resize of the dock itself
 * (the side bar opening, the window resizing) relayouts in place, so no edge chases a size that
 * keeps changing under it.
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
