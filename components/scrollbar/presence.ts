/**
 * @file When the scrollbar thumb is on screen.
 *
 * Part of the floating scrollbar (`components/scrollbar`). Two things bring the thumb up: scrolling
 * the box and dragging the thumb. A pointer over the rail only keeps up a thumb that is already
 * shown, so running the pointer along a pane's edge never draws a bar that looks like the
 * platform's own. No DOM and injectable timers, so the timing is testable with fake clocks; the
 * engine binds the reported flag to a class on the scrollbar.
 */

/** Settings of {@link createThumbPresence}. */
export interface ThumbPresenceOptions {
  /** Milliseconds after the last scroll before the thumb fades. */
  fadeDelay: number;
  /** Starts a timer; `window.setTimeout` when absent. */
  startTimer?: (callback: () => void, milliseconds: number) => number;
  /** Stops a timer started by `startTimer`; `window.clearTimeout` when absent. */
  stopTimer?: (timerId: number) => void;
  /** Called with the new state each time the thumb is shown or hidden. */
  onPresenceChange: (shown: boolean) => void;
}

/**
 * Three holds on the thumb: recent scrolling, the pointer on the rail, a drag. The thumb is shown
 * while any hold is on and fades once all are off.
 */
export interface ThumbPresence {
  /** The box scrolled: show now and restart the fade timer. */
  noteScroll: () => void;
  /** The pointer entered (`true`) or left the rail; holds up a shown thumb, never raises a hidden one. */
  holdByPointer: (over: boolean) => void;
  /** A thumb drag started (`true`) or ended; keeps the thumb shown for its whole length. */
  holdByDrag: (dragging: boolean) => void;
  /** Whether the thumb is shown now. */
  isShown: () => boolean;
  /** Stops the fade timer and drops every hold; call on unmount. */
  release: () => void;
}

/**
 * Builds the presence of one thumb.
 *
 * @param options - See {@link ThumbPresenceOptions}. A drag overrides the fade timer entirely; the
 *   pointer overrides it only when the thumb was shown as the pointer arrived.
 * @returns The presence. `onPresenceChange` fires only when the shown state flips.
 */
export const createThumbPresence = ({
  fadeDelay,
  startTimer = (callback, milliseconds) =>
    window.setTimeout(callback, milliseconds),
  stopTimer = (timerId) => window.clearTimeout(timerId),
  onPresenceChange,
}: ThumbPresenceOptions): ThumbPresence => {
  const holds = { scrolling: false, pointer: false, drag: false };
  let shown = false;
  let fadeTimer: number | null = null;
  const report = () => {
    const next = holds.scrolling || holds.pointer || holds.drag;
    if (next === shown) return;
    shown = next;
    onPresenceChange(shown);
  };
  const stopFadeTimer = () => {
    if (fadeTimer === null) return;
    stopTimer(fadeTimer);
    fadeTimer = null;
  };
  return {
    noteScroll: () => {
      holds.scrolling = true;
      stopFadeTimer();
      fadeTimer = startTimer(() => {
        fadeTimer = null;
        holds.scrolling = false;
        report();
      }, fadeDelay);
      report();
    },
    // The pointer holds only a thumb it can see: taking the hold on a hidden thumb would turn
    // every pane edge into a trigger for a bar the reader never asked for.
    holdByPointer: (over) => {
      holds.pointer = over && shown;
      report();
    },
    holdByDrag: (dragging) => {
      holds.drag = dragging;
      report();
    },
    isShown: () => shown,
    release: () => {
      stopFadeTimer();
      Object.assign(holds, { scrolling: false, pointer: false, drag: false });
    },
  };
};
