/**
 * @file modules/voice/audio/context — the gesture-born AudioContext seam.
 *
 * WHY THIS EXISTS: Chrome's autoplay policy only lets an `AudioContext` start (leave
 * the `suspended` state) when it is CONSTRUCTED and RESUMED from a real user-gesture
 * call stack — a click handler. A promise continuation is NOT a user gesture, so if
 * the context were built inside the saga (after `await getUserMedia(...)`, off the
 * click stack) it can stay `suspended`, and a suspended context's
 * `getByteFrequencyData` returns all zeros — the waveform sits frozen at the silence
 * floor while the slice already says `listening` (it was reported that the wave did not
 * react). So the mic's `onClick` calls {@link primeOnGesture}
 * SYNCHRONOUSLY on the gesture stack (construct-on-first-press, then resume), and the
 * saga later ADOPTS that already-running context via {@link getContext} — it never
 * constructs one itself.
 *
 * The context is a MODULE SINGLETON, created once on the first gesture and REUSED for
 * every subsequent session (re-creating it per session would run into the suspension
 * again). A `Window` / `AudioContext` is not serializable and cannot live in redux —
 * this is the small non-redux seam that carries it from the component to the saga,
 * exactly as {@link "@/modules/voice/audio/meter"} carries frames the other
 * way. Redux still owns the discrete state machine.
 */

/** The single reused AudioContext, created on the first mic gesture; `null` until then. */
let sharedAudioContext: AudioContext | null = null;

/**
 * The gesture-born AudioContext seam: the mic button primes the context on its
 * click; the saga reads it. See the file header for why construction/resume MUST
 * happen on the gesture stack.
 */
export const audioContextProvider = {
  /**
   * Constructs (first press) and resumes the shared AudioContext — MUST be called
   * SYNCHRONOUSLY from the mic button's `onClick`, i.e. on the user-gesture stack,
   * or the autoplay policy may leave it `suspended`. Idempotent: reuses the
   * existing context and re-resumes it on every start. A no-op returning `null`
   * where Web Audio is unavailable (SSR / jsdom), so callers stay safe there.
   *
   * @returns The primed context, or `null` when Web Audio is unavailable.
   */
  primeOnGesture(): AudioContext | null {
    if (typeof AudioContext === "undefined") return null;
    if (!sharedAudioContext) sharedAudioContext = new AudioContext();
    if (sharedAudioContext.state === "suspended")
      void sharedAudioContext.resume();
    return sharedAudioContext;
  },
  /**
   * Returns the context primed by the last {@link primeOnGesture}, for the saga to
   * adopt. `null` when none has been primed (or Web Audio is unavailable) — the
   * saga treats that as a loud failure rather than painting silence.
   *
   * @returns The shared context, or `null`.
   */
  getContext(): AudioContext | null {
    return sharedAudioContext;
  },
};
