"use client";
/**
 * @file components/hoverHint/hoverHintDisplay — the presentational hint readout.
 *
 * Renders the active hover-hint as an info `(i)` glyph plus its text, fading in
 * when a hint arrives and out when it clears. It is impersonal and reusable: it
 * takes the hint via prop and knows nothing about who raised it or where it is
 * mounted (the workstation status bar drops it into its centre slot).
 *
 * Whether it scrolls is decided by REAL measurement, not a length guess: the
 * reactive {@link useOverflowMeasure} hook compares the rendered text width to
 * the slot's available width and reports the overflow. If the text fits it stays
 * perfectly static; if it overflows it runs a slow, linear PING-PONG marquee —
 * dwell fully-readable at the start, scroll to reveal the tail, dwell at the end,
 * scroll back, repeat — with a gradient FADE MASK on whichever edge hides more
 * text. Because the measurement is reactive, resizing the status bar so the same
 * hint now fits (or now overflows) turns the marquee off/on live and resets it
 * cleanly. The marquee is driven imperatively (`requestAnimationFrame` writing
 * `transform: translateX`), so per-frame motion never re-renders React and stays
 * GPU-friendly; all timers are cancelled on unmount, on a hint change, and on an
 * overflow change.
 *
 * The fits-vs-overflows decision and the phase sequence live in the pure
 * {@link buildMarqueePlan}; measurement lives in {@link useOverflowMeasure}; this
 * component only wires them together and plays the plan.
 *
 * Key dependencies: React, `react-icons/md` (info glyph), {@link buildMarqueePlan},
 * {@link useOverflowMeasure}, the component CSS module.
 */
import { useEffect, useRef, useState } from "react";
import { MdInfoOutline } from "react-icons/md";
import { buildMarqueePlan } from "@/components/hoverHint/marqueePlan";
import { useOverflowMeasure } from "@/components/hoverHint/useOverflowMeasure";
import styles from "@/components/hoverHint/index.module.scss";

/**
 * Props for {@link HoverHintDisplay}.
 */
export interface HoverHintDisplayProps {
  /** Active hint text, or `null` when no hint is shown (fades the readout out). */
  hint: string | null;
  className?: string;
}

/**
 * Renders the active hint with a fade transition and an overflow-aware marquee.
 *
 * The last non-null text lingers while the readout fades out, so the words never
 * blink away before the opacity settles. The marquee effect re-keys on the hint
 * text, so a new hint always starts fresh at offset 0 with its own dwell.
 *
 * @param props - {@link HoverHintDisplayProps}.
 * @returns The hint readout element.
 */
export const HoverHintDisplay = ({
  hint,
  className,
}: HoverHintDisplayProps) => {
  /**
   * Text actually rendered. Held across a clear so the fade-out shows the words
   * it is fading, rather than emptying instantly.
   */
  const [displayedHint, setDisplayedHint] = useState<string | null>(hint);
  useEffect(() => {
    if (hint) setDisplayedHint(hint);
  }, [hint]);
  /** The clipping viewport that hosts the edge fade masks. */
  const viewportRef = useRef<HTMLSpanElement>(null);
  /** The scrolling text track translated by the marquee. */
  const trackRef = useRef<HTMLSpanElement>(null);
  /**
   * Live overflow of the text past its slot, re-measured on text change and on
   * any resize. Drives the fits-vs-scrolls decision from real widths, and makes
   * the marquee turn off/on when a resize changes whether the hint fits.
   */
  const overflowPx = useOverflowMeasure(viewportRef, trackRef, displayedHint);

  useEffect(() => {
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!hint || !viewport || !track) return;
    /** Handle of the in-flight scroll frame, or `null`. */
    let activeFrameId: number | null = null;
    /** Handle of the in-flight dwell timer, or `null`. */
    let activeTimerId: ReturnType<typeof setTimeout> | null = null;
    /** Cancels any scheduled frame/timer so a restart or unmount leaks nothing. */
    const clearScheduled = () => {
      if (activeFrameId !== null) cancelAnimationFrame(activeFrameId);
      if (activeTimerId !== null) clearTimeout(activeTimerId);
      activeFrameId = null;
      activeTimerId = null;
    };
    /** Toggles the edge fade masks that signal clipped text on each side. */
    const setEdgeFades = (showLeft: boolean, showRight: boolean) => {
      viewport.dataset.fadeLeft = showLeft ? "true" : "false";
      viewport.dataset.fadeRight = showRight ? "true" : "false";
    };
    /** Positions the track at `offsetPx` and updates both edge fades. */
    const applyOffset = (offsetPx: number) => {
      track.style.transform = `translateX(${-offsetPx}px)`;
      setEdgeFades(offsetPx > 0.5, offsetPx < overflowPx - 0.5);
    };
    const plan = buildMarqueePlan({
      overflowPx,
    });
    if (plan.kind === "static") {
      track.style.transform = "translateX(0px)";
      setEdgeFades(false, false);
      return;
    }
    let phaseIndex = 0;
    const runPhase = () => {
      const phase = plan.phases[phaseIndex % plan.phases.length];
      if (phase.type === "dwell") {
        applyOffset(phase.offsetPx);
        activeTimerId = setTimeout(() => {
          phaseIndex += 1;
          runPhase();
        }, phase.durationMs);
        return;
      }
      const startTime = performance.now();
      const stepFrame = (now: number) => {
        const progress =
          phase.durationMs <= 0
            ? 1
            : Math.min(1, (now - startTime) / phase.durationMs);
        const offsetPx =
          phase.fromOffsetPx +
          (phase.toOffsetPx - phase.fromOffsetPx) * progress;
        applyOffset(offsetPx);
        if (progress < 1) {
          activeFrameId = requestAnimationFrame(stepFrame);
          return;
        }
        phaseIndex += 1;
        runPhase();
      };
      activeFrameId = requestAnimationFrame(stepFrame);
    };
    runPhase();
    return clearScheduled;
  }, [hint, displayedHint, overflowPx]);

  return (
    <span
      className={
        className ? `${styles.hoverHint} ${className}` : styles.hoverHint
      }
      data-visible={hint ? "true" : "false"}
      aria-hidden={true}
    >
      <MdInfoOutline className={styles.hintIcon} />
      <span ref={viewportRef} className={styles.hintViewport}>
        <span ref={trackRef} className={styles.hintText}>
          {displayedHint}
        </span>
      </span>
    </span>
  );
};

export default HoverHintDisplay;
