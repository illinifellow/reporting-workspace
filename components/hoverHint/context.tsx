"use client";
/**
 * @file components/hoverHint/context — the contextual hover-hint engine.
 *
 * A small, additive, project-wide system that surfaces a one-line explanation of
 * a non-obvious control in the workstation STATUS BAR (never a tooltip under the
 * cursor) after the pointer DWELLS on it. It is intentionally built on React
 * context, not Redux: the active hint is ephemeral, high-frequency UI state that
 * must never touch the store architecture or trigger saga/selector traffic.
 *
 * The engine is split into two contexts so a hint change re-renders only the
 * single status-bar consumer, never the hundreds of hint TARGETS:
 *  - {@link HoverHintControlContext} carries the STABLE scheduling handlers that
 *    {@link useHoverHint} binds onto a target. It never changes identity, so a
 *    target does not re-render when some other element's hint appears.
 *  - {@link HoverHintValueContext} carries the currently-active hint text and is
 *    read only by the status-bar display via {@link useActiveHoverHint}.
 *
 * Timing is centralized in {@link HoverHintProvider}: entering a target arms a
 * {@link HOVER_HINT_DWELL_MS} delay and the hint only becomes active if the
 * pointer is still there when it elapses; leaving cancels a pending hint and
 * clears the active one immediately (the fade-out is a CSS concern of the
 * display). Rapid target-to-target moves re-arm cleanly — the latest target wins
 * — because a stale leave only clears the hint it actually owns.
 *
 * Key dependencies: React only. Mount {@link HoverHintProvider} high in the shell
 * so both the hint targets anywhere in the app and the status-bar consumer sit
 * inside it.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

/**
 * Dwell delay, in milliseconds, the pointer must rest on a target before its
 * hint becomes active. Long enough that brushing across controls never flashes
 * hints, short enough to feel responsive on a deliberate hover.
 */
export const HOVER_HINT_DWELL_MS = 500;

/**
 * The stable scheduling handlers a target uses to arm/cancel its own hint.
 *
 * Both take the target's hint text as identity so the provider can distinguish
 * which target a leave belongs to (latest-target-wins on rapid moves).
 */
interface HoverHintControl {
  /** Arms the dwell timer for `hint`, replacing any pending hint. */
  scheduleHint: (hint: string) => void;
  /** Cancels a pending `hint` and hides it if it is the one on screen. */
  dismissHint: (hint: string) => void;
}

/**
 * Context of stable scheduling handlers. Defaults to `null` so {@link useHoverHint}
 * degrades to a no-op when no provider is mounted (isolated renders, tests).
 */
const HoverHintControlContext = createContext<HoverHintControl | null>(null);

/**
 * Context of the currently-active hint text, or `null` when none is shown.
 * Only the status-bar display consumes it, so a hint change re-renders just that.
 */
const HoverHintValueContext = createContext<string | null>(null);

/**
 * Handler props produced by {@link useHoverHint}, spread onto a target element.
 *
 * Pointer enter/leave drive the hover path; focus/blur mirror them so keyboard
 * users get the same explanation. When the hook receives no hint text every
 * field is absent, so spreading the object is a safe no-op.
 */
export interface HoverHintHandlers {
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

/**
 * Binds a hint string to an element by returning handler props to spread onto it.
 *
 * Usage: `<Button {...useHoverHint(s["undoHint"])} aria-label={...} />`. The
 * element opts into the hint system purely by spreading these handlers — no other
 * wiring. When `hintText` is `undefined`/empty, or no {@link HoverHintProvider}
 * is present, the returned object is empty so the spread does nothing.
 *
 * The handlers are memoized on the hint text + control identity, so a target does
 * not re-render when an unrelated element's hint becomes active (the control
 * identity is stable).
 *
 * @param hintText - The explanation for this element, or `undefined` for no hint.
 * @returns Handler props to spread onto the target element.
 */
export const useHoverHint = (hintText?: string | null): HoverHintHandlers => {
  const control = useContext(HoverHintControlContext);
  // A target that goes away under the pointer (a menu closed by Escape, a row re-rendered)
  // never gets its leave: its hint would stay in the status bar for whatever comes next.
  useEffect(
    () => () => {
      if (hintText && control) control.dismissHint(hintText);
    },
    [hintText, control],
  );
  return useMemo<HoverHintHandlers>(() => {
    if (!hintText || !control) return {};
    return {
      onPointerEnter: () => control.scheduleHint(hintText),
      onPointerLeave: () => control.dismissHint(hintText),
      onFocus: () => control.scheduleHint(hintText),
      onBlur: () => control.dismissHint(hintText),
    };
  }, [hintText, control]);
};

/**
 * Returns the currently-active hint text, or `null` when no hint is shown.
 *
 * Read by the status-bar hint display so it can render/animate the active hint.
 *
 * @returns The active hint string, or `null`.
 */
export const useActiveHoverHint = (): string | null =>
  useContext(HoverHintValueContext);

/**
 * Props for {@link HoverHintProvider}.
 */
export interface HoverHintProviderProps {
  /** Subtree containing both the hint targets and the status-bar consumer. */
  children: ReactNode;
}

/**
 * Provides the hover-hint engine to its subtree and owns the dwell timing.
 *
 * Holds the single active-hint text and the pending-dwell bookkeeping. Exposes
 * stable {@link HoverHintControl} handlers (so targets never re-render on an
 * unrelated hint) and publishes the active hint through a separate value context
 * (so only the display re-renders). All timers are cleared on unmount.
 *
 * @param props - {@link HoverHintProviderProps}.
 * @returns The nested control/value context providers wrapping `children`.
 */
export const HoverHintProvider = ({ children }: HoverHintProviderProps) => {
  const [activeHint, setActiveHint] = useState<string | null>(null);
  /** Id of the pending dwell timer, or `null` when none is armed. */
  const dwellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Hint currently waiting out its dwell, or `null` when none is pending. */
  const pendingHintRef = useRef<string | null>(null);

  const scheduleHint = useCallback((hint: string) => {
    if (dwellTimerRef.current !== null) clearTimeout(dwellTimerRef.current);
    pendingHintRef.current = hint;
    dwellTimerRef.current = setTimeout(() => {
      dwellTimerRef.current = null;
      pendingHintRef.current = null;
      setActiveHint(hint);
    }, HOVER_HINT_DWELL_MS);
  }, []);

  const dismissHint = useCallback((hint: string) => {
    // Cancel a still-pending dwell only when it belongs to the leaving target, so
    // a stale leave cannot wipe a newer target's freshly-armed hint (latest wins).
    if (pendingHintRef.current === hint && dwellTimerRef.current !== null) {
      clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
      pendingHintRef.current = null;
    }
    // Hide only when the leaving target owns the on-screen hint; a newer target
    // that already replaced it must survive the older target's delayed leave.
    setActiveHint((current) => (current === hint ? null : current));
  }, []);

  /** Clears any armed dwell timer when the provider unmounts. */
  useEffect(
    () => () => {
      if (dwellTimerRef.current !== null) clearTimeout(dwellTimerRef.current);
    },
    [],
  );

  const control = useMemo<HoverHintControl>(
    () => ({ scheduleHint, dismissHint }),
    [scheduleHint, dismissHint],
  );
  return (
    <HoverHintControlContext.Provider value={control}>
      <HoverHintValueContext.Provider value={activeHint}>
        {children}
      </HoverHintValueContext.Provider>
    </HoverHintControlContext.Provider>
  );
};
