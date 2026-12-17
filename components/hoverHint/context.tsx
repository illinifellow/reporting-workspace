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
 * Two ways in, one timing: a component spreads {@link useHoverHint} onto its target, and any
 * element anywhere (a table cell, a chip, a list row drawn in a loop) carries the attribute
 * `data-hint` with its text, caught by one delegated listener on the document; the browser's
 * native `title` tooltip is never used. `data-hint-clipped` beside it shows the hint only while
 * the element's own text is cut by its box (an ellipsis), so a hint that repeats visible text
 * appears only when the text is not whole.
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

/** Attribute carrying an element's hint text, read by the delegated listener. */
export const HINT_ATTRIBUTE = "data-hint";

/** Attribute that limits the hint to the moments the element's text is clipped. */
export const HINT_CLIPPED_ATTRIBUTE = "data-hint-clipped";

/** An element under the pointer or focus and the hint it carries. */
interface AttributeHint {
  element: Element;
  hint: string;
}

/**
 * Finds the nearest element at or above `target` carrying a hint attribute.
 *
 * @param target - The event's target; anything other than an element yields `null`.
 * @returns The element and its hint; `null` when none carries one, the text is empty, or the
 *   element asks for a hint only when clipped and its text is whole.
 */
const findAttributeHint = (
  target: EventTarget | null,
): AttributeHint | null => {
  const element =
    target instanceof Element ? target.closest(`[${HINT_ATTRIBUTE}]`) : null;
  const hint = element?.getAttribute(HINT_ATTRIBUTE);
  if (!element || !hint) return null;
  if (
    element.hasAttribute(HINT_CLIPPED_ATTRIBUTE) &&
    element.scrollWidth <= element.clientWidth
  )
    return null;
  return { element, hint };
};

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

  // Elements carrying `data-hint`: one listener per event on the document arms and clears their
  // hints through the same timing as the hook's targets. Moving inside the element keeps its
  // hint; moving to another element hands over to that one's hint, or to none.
  useEffect(() => {
    let current: AttributeHint | null = null;
    const enter = (event: Event) => {
      const next = findAttributeHint(event.target);
      if (next?.element === current?.element) return;
      if (current) dismissHint(current.hint);
      current = next;
      if (next) scheduleHint(next.hint);
    };
    const leave = (event: PointerEvent | FocusEvent) => {
      if (!current) return;
      const related = event.relatedTarget;
      if (related instanceof Node && current.element.contains(related)) return;
      dismissHint(current.hint);
      current = null;
    };
    document.addEventListener("pointerover", enter);
    document.addEventListener("pointerout", leave);
    document.addEventListener("focusin", enter);
    document.addEventListener("focusout", leave);
    return () => {
      document.removeEventListener("pointerover", enter);
      document.removeEventListener("pointerout", leave);
      document.removeEventListener("focusin", enter);
      document.removeEventListener("focusout", leave);
      if (current) dismissHint(current.hint);
    };
  }, [scheduleHint, dismissHint]);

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
