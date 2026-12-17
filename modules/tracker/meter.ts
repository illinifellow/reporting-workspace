/**
 * The activity meter: turns ticks and input into intervals of active reading per case.
 *
 * Time counts as active while a case is open, the tab is visible, the window has the focus and the
 * last input is younger than `idleMs`. An interval runs from the first active tick to the last; it
 * closes when the reader goes idle or away, when the case changes, or once it spans
 * `maxIntervalMs`. Pure code: the caller supplies the clock and the ids.
 */
import type { TrackerConfig } from "@/modules/tracker/config";

/** A finished interval, as `POST /api/reading-intervals` takes it. */
export interface ReadingInterval {
  id: string;
  caseId: string;
  /** ISO time. */
  startedAt: string;
  endedAt: string;
  activeMs: number;
}

/** What the meter knows about the page. */
export interface MeterSignals {
  caseId: string | null;
  visible: boolean;
  focused: boolean;
}

/** The meter. */
export class ActivityMeter {
  private open: {
    caseId: string;
    start: number;
    last: number;
    activeMs: number;
  } | null = null;
  private lastInput = Number.NEGATIVE_INFINITY;
  private lastTick: number | null = null;

  /**
   * @param config - Idle threshold and interval length.
   * @param createId - Makes an interval id (UUIDv7 in the app).
   */
  constructor(
    private readonly config: Pick<TrackerConfig, "idleMs" | "maxIntervalMs">,
    private readonly createId: () => string,
  ) {}

  /**
   * Records reader input (key, pointer, wheel).
   *
   * @param now - Time, ms.
   */
  input(now: number): void {
    this.lastInput = now;
  }

  /**
   * Measures the time since the last tick.
   *
   * @param now - Time, ms.
   * @param signals - The open case, visibility and focus now.
   * @returns Intervals that closed with this tick (zero or one; two when the case changed and the new
   *   one hit the cap at once, which cannot happen within one tick).
   */
  tick(now: number, signals: MeterSignals): ReadingInterval[] {
    const closed: ReadingInterval[] = [];
    const elapsed =
      this.lastTick === null ? 0 : Math.max(0, now - this.lastTick);
    this.lastTick = now;
    // A gap between ticks longer than the idle threshold (the computer slept, the browser froze
    // the tab) is time away: the interval ends at its last tick and reading starts again from now.
    const resumed = elapsed >= this.config.idleMs;
    const active =
      signals.caseId !== null &&
      signals.visible &&
      signals.focused &&
      now - this.lastInput < this.config.idleMs;
    if (
      this.open &&
      (resumed || !active || this.open.caseId !== signals.caseId)
    ) {
      const finished = this.close();
      if (finished) closed.push(finished);
    }
    if (!active || !signals.caseId) return closed;
    if (!this.open) {
      this.open = {
        caseId: signals.caseId,
        start: now,
        last: now,
        activeMs: 0,
      };
      return closed;
    }
    this.open.activeMs += elapsed;
    this.open.last = now;
    if (now - this.open.start >= this.config.maxIntervalMs) {
      const finished = this.close();
      if (finished) closed.push(finished);
      this.open = {
        caseId: signals.caseId,
        start: now,
        last: now,
        activeMs: 0,
      };
    }
    return closed;
  }

  /**
   * Closes the running interval (the page hides, the tracker stops).
   *
   * @returns The interval, or `null` when none ran or it held no active time.
   */
  close(): ReadingInterval | null {
    const open = this.open;
    this.open = null;
    if (!open || open.activeMs <= 0 || open.last <= open.start) return null;
    return {
      id: this.createId(),
      caseId: open.caseId,
      startedAt: new Date(open.start).toISOString(),
      endedAt: new Date(open.last).toISOString(),
      activeMs: Math.min(open.activeMs, open.last - open.start),
    };
  }
}

/**
 * Splits queued intervals into request batches.
 *
 * @param intervals - Queued intervals, oldest first.
 * @param size - Most per batch.
 * @returns Batches in order.
 */
export const batchesOf = <TItem>(
  intervals: readonly TItem[],
  size: number,
): TItem[][] => {
  const batches: TItem[][] = [];
  for (let index = 0; index < intervals.length; index += size)
    batches.push(intervals.slice(index, index + size));
  return batches;
};
