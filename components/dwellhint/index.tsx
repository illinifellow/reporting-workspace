"use client";
/**
 * @file Dwell hints: an element explains itself after the pointer (or focus) rests on it for
 * {@link DWELL_HINT_DELAY_MS}; the explanation is published to whatever reads
 * {@link useShownDwellHint} (the status bar), never as a native tooltip. Leaving clears it at once;
 * moving to another element re-arms the delay for the newest one.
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

/** How long the pointer or focus rests before a hint shows, ms. */
export const DWELL_HINT_DELAY_MS = 500;

/** Arm and clear a hint. */
interface DwellHintActions {
  /** Starts the delay for `hint`, replacing any pending one. */
  arm: (hint: string) => void;
  /** Cancels `hint` if pending and hides it if shown; other hints are left alone. */
  clear: (hint: string) => void;
}

/** The actions, stable for the provider's life. */
const ActionsContext = createContext<DwellHintActions | null>(null);

/** The hint on show, or `null`. */
const ShownContext = createContext<string | null>(null);

/** Handlers to spread on an element; empty without a hint or a provider. */
export interface DwellHintHandlers {
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

/**
 * Makes an element explain itself on dwell; an unmounting element or a changed text clears its hint.
 *
 * @param hint - The explanation; empty or absent: no handlers.
 * @returns Handlers to spread on the element.
 */
export const useDwellHint = (hint?: string | null): DwellHintHandlers => {
  const actions = useContext(ActionsContext);
  useEffect(
    () => () => {
      if (hint && actions) actions.clear(hint);
    },
    [hint, actions],
  );
  return useMemo<DwellHintHandlers>(
    () =>
      hint && actions
        ? {
            onPointerEnter: () => actions.arm(hint),
            onPointerLeave: () => actions.clear(hint),
            onFocus: () => actions.arm(hint),
            onBlur: () => actions.clear(hint),
          }
        : {},
    [hint, actions],
  );
};

/** @returns The hint on show, or `null` (always `null` outside a provider). */
export const useShownDwellHint = (): string | null => useContext(ShownContext);

/**
 * Holds the one shown hint and its pending delay for everything inside it.
 *
 * @param props.children - The subtree whose hints it publishes.
 * @returns The providers; the pending timer is cleared on unmount.
 */
export const DwellHintProvider = ({ children }: { children: ReactNode }) => {
  const [shown, setShown] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null);
  const stopTimer = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
  };
  const arm = useCallback((hint: string) => {
    stopTimer();
    pending.current = hint;
    timer.current = setTimeout(() => {
      timer.current = null;
      pending.current = null;
      setShown(hint);
    }, DWELL_HINT_DELAY_MS);
  }, []);
  const clear = useCallback((hint: string) => {
    if (pending.current === hint) stopTimer();
    setShown((current) => (current === hint ? null : current));
  }, []);
  useEffect(() => stopTimer, []);
  const actions = useMemo(() => ({ arm, clear }), [arm, clear]);
  return (
    <ActionsContext.Provider value={actions}>
      <ShownContext.Provider value={shown}>{children}</ShownContext.Provider>
    </ActionsContext.Provider>
  );
};
