/**
 * @file When the floating scrollbar's thumb is shown.
 *
 * Fails when the thumb never appears on scroll, lingers after the box rests, fades from under a
 * hand dragging it, appears on a mere hover of a pane edge, or calls back after unmount.
 */
import { createThumbPresence } from "@/components/scrollbar/presence";

/**
 * A presence on a fake clock.
 *
 * @returns The presence, the log of reported states and a function moving the clock forward.
 */
const presenceOnFakeClock = () => {
  const reported: boolean[] = [];
  const timers = new Map<number, { callback: () => void; dueAt: number }>();
  let clock = 0;
  let lastTimerId = 0;
  const presence = createThumbPresence({
    fadeDelay: 900,
    onPresenceChange: (shown) => reported.push(shown),
    startTimer: (callback, milliseconds) => {
      timers.set(++lastTimerId, { callback, dueAt: clock + milliseconds });
      return lastTimerId;
    },
    stopTimer: (timerId) => void timers.delete(timerId),
  });
  const passTime = (milliseconds: number) => {
    clock += milliseconds;
    [...timers].forEach(([timerId, { callback, dueAt }]) => {
      if (dueAt > clock) return;
      timers.delete(timerId);
      callback();
    });
  };
  return { presence, reported, passTime };
};

describe("createThumbPresence", () => {
  /** Scroll shows the thumb and rest hides it after the delay; fails when it stays or never shows. */
  it("shows on scroll and hides once the fade delay has passed", () => {
    const { presence, reported, passTime } = presenceOnFakeClock();
    presence.noteScroll();
    expect(presence.isShown()).toBe(true);
    passTime(899);
    expect(presence.isShown()).toBe(true);
    passTime(2);
    expect(presence.isShown()).toBe(false);
    expect(reported).toEqual([true, false]);
  });

  /** Each scroll restarts the delay; fails when the thumb fades in the middle of a scroll. */
  it("restarts the fade delay on every scroll", () => {
    const { presence, passTime } = presenceOnFakeClock();
    presence.noteScroll();
    passTime(800);
    presence.noteScroll();
    passTime(800);
    expect(presence.isShown()).toBe(true);
    passTime(200);
    expect(presence.isShown()).toBe(false);
  });

  /** The pointer keeps a shown thumb up and its departure hides it at once; fails otherwise. */
  it("keeps a shown thumb up while the pointer is on the rail", () => {
    const { presence, passTime } = presenceOnFakeClock();
    presence.noteScroll();
    presence.holdByPointer(true);
    passTime(2000);
    expect(presence.isShown()).toBe(true);
    presence.holdByPointer(false);
    expect(presence.isShown()).toBe(false);
  });

  /** Hover alone raises nothing, now or later; fails when a hidden thumb appears under the pointer. */
  it("never raises a hidden thumb on hover", () => {
    const { presence, reported, passTime } = presenceOnFakeClock();
    presence.holdByPointer(true);
    expect(presence.isShown()).toBe(false);
    passTime(2000);
    presence.noteScroll();
    passTime(1000);
    expect(presence.isShown()).toBe(false);
    expect(reported).toEqual([true, false]);
  });

  /** A drag keeps the thumb up past the delay; fails when it fades under the dragging hand. */
  it("stays shown for the whole drag", () => {
    const { presence, passTime } = presenceOnFakeClock();
    presence.holdByDrag(true);
    presence.noteScroll();
    passTime(2000);
    expect(presence.isShown()).toBe(true);
    presence.holdByDrag(false);
    expect(presence.isShown()).toBe(false);
  });

  /** Only flips are reported; fails when the class would be rewritten for nothing. */
  it("reports only real changes", () => {
    const { presence, reported } = presenceOnFakeClock();
    presence.noteScroll();
    presence.holdByPointer(true);
    presence.holdByDrag(true);
    presence.noteScroll();
    expect(reported).toEqual([true]);
  });

  /** Release stops the pending fade; fails when a callback reaches an unmounted scrollbar. */
  it("stops the pending fade on release", () => {
    const { presence, reported, passTime } = presenceOnFakeClock();
    presence.noteScroll();
    presence.release();
    passTime(2000);
    expect(reported).toEqual([true]);
  });
});
