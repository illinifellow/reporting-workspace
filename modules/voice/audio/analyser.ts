/**
 * @file Real-microphone spectrum-analyser primitives for voice.
 *
 * The voice composer shows a LIVE spectrum of the microphone: pressing the mic
 * opens a real `getUserMedia` stream, feeds it to a Web Audio `AnalyserNode`, and
 * paints `getByteFrequencyData` as bars. Nature supplies the spectral tilt, the
 * formants and the syllabic envelope, so there is no synthetic model — this file
 * holds only the two things the raw analyser signal does NOT provide and the pure
 * glue around building/tearing down the audio graph:
 *   1. per-bin BALLISTICS (fast attack, slow release) — raw analyser frames
 *      flicker frame-to-frame; the classic attack/release smoothing is what makes
 *      a bar meter read as an analyser rather than noise;
 *   2. the byte→unit normalisation feeding those ballistics.
 * The min-height floor that keeps silence a hairline lives in the waveform strip.
 *
 * SCOPE — visualisation only. The audio never leaves the `AnalyserNode`: no
 * recording, no buffering, no upload, no recognition. Teardown ({@link teardownMicrophoneGraph})
 * stops every track (which clears the OS recording indicator) and disconnects the
 * nodes; the shared, gesture-born AudioContext is owned/reused elsewhere and is not
 * closed here (see {@link "@/modules/voice/audio/context"}).
 *
 * The graph builds on an injected, already-running context (browser-only Web Audio);
 * the ballistics and normalisation are pure and unit-tested. React and Redux are
 * absent here by design — the saga
 * owns the graph lifecycle, the component owns the paint ref.
 */

/** FFT size of the analyser; 256 → 128 frequency bins, a good match for the bar count. */
export const ANALYSER_FFT_SIZE = 256;
/** Analyser time smoothing (0..1); higher is calmer. Complements the ballistics. */
export const ANALYSER_SMOOTHING = 0.7;
/**
 * Per-frame release factor of the ballistics. Attack is instant (a bin jumps up
 * to a louder target); release decays a bin toward the target by this factor, so
 * bars fall gracefully instead of flickering — the defining analyser look.
 */
export const BALLISTICS_RELEASE = 0.86;

/**
 * Advances the per-bin ballistics one frame IN PLACE and returns the same
 * `levels` buffer (0..1 per bin), so a running loop allocates nothing.
 *
 * Fast attack: when the incoming byte is louder than the current level the level
 * snaps up to it. Slow release: otherwise the level decays by {@link BALLISTICS_RELEASE}
 * toward the target, never below it — bounded, monotone decay between attacks.
 *
 * @param levels - Ballistics state, one value (0..1) per bin; mutated in place.
 * @param bytes - Latest `getByteFrequencyData` output (0..255), same length as `levels`.
 * @param release - Release factor (default {@link BALLISTICS_RELEASE}).
 * @returns The same `levels` buffer, updated for this frame.
 * @throws RangeError When `bytes` and `levels` lengths differ.
 */
export const stepBallistics = (
  levels: number[],
  bytes: Uint8Array,
  release: number = BALLISTICS_RELEASE,
): number[] => {
  if (bytes.length !== levels.length)
    throw new RangeError(
      `stepBallistics: bytes (${bytes.length}) and levels (${levels.length}) must match.`,
    );
  for (let binIndex = 0; binIndex < levels.length; binIndex += 1) {
    const target = bytes[binIndex] / 255;
    const released = levels[binIndex] * release;
    levels[binIndex] = target > released ? target : released;
  }
  return levels;
};

/**
 * The live audio graph and its scratch buffers, held by the saga for the duration
 * of a listening session and torn down on stop/cancel.
 */
export interface MicrophoneGraph {
  /** The Web Audio context driving the analyser. */
  context: AudioContext;
  /** Source node wrapping the microphone `MediaStream`. */
  source: MediaStreamAudioSourceNode;
  /** The analyser exposing `getByteFrequencyData`. */
  analyser: AnalyserNode;
  /** The microphone stream (its tracks are stopped on teardown). */
  stream: MediaStream;
  /**
   * Reused byte buffer for `getByteFrequencyData` — never reallocated per frame.
   * Typed over a concrete `ArrayBuffer` (not the widened `ArrayBufferLike`) so it
   * satisfies the DOM `getByteFrequencyData` parameter without a cast.
   */
  bytes: Uint8Array<ArrayBuffer>;
  /** Reused ballistics state (0..1 per bin) pushed to the waveform each frame. */
  levels: number[];
}

/**
 * Builds the microphone → analyser graph on an ALREADY-RUNNING, injected context.
 * The source is NOT connected to the destination, so nothing is played back — the
 * analyser only observes. Buffers are sized to the analyser's `frequencyBinCount`
 * once.
 *
 * The context is INJECTED (not constructed here) on purpose: it must have been born
 * and resumed on the mic's click gesture (see {@link "@/modules/voice/audio/context"}),
 * because the autoplay policy leaves a context constructed off the gesture stack
 * `suspended` — and a suspended context yields all-zero frequency data (the frozen
 * strip). The saga resumes and asserts `state === "running"` before calling this.
 *
 * @param stream - A live microphone `MediaStream` from `getUserMedia`.
 * @param context - The gesture-born, running {@link AudioContext} to build on.
 * @returns The assembled {@link MicrophoneGraph}.
 */
export const createMicrophoneGraph = (
  stream: MediaStream,
  context: AudioContext,
): MicrophoneGraph => {
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = ANALYSER_FFT_SIZE;
  analyser.smoothingTimeConstant = ANALYSER_SMOOTHING;
  source.connect(analyser);
  const binCount = analyser.frequencyBinCount;
  return {
    context,
    source,
    analyser,
    stream,
    bytes: new Uint8Array(binCount),
    levels: new Array<number>(binCount).fill(0),
  };
};

/**
 * Tears the graph down: stops every microphone track (this is what clears the OS
 * recording indicator) and disconnects the analyser nodes. It deliberately does NOT
 * close the context — that context is the SHARED, gesture-born singleton owned by
 * {@link "@/modules/voice/audio/context"} and reused across sessions, so
 * closing it here would force a fresh construction next time and re-hit the
 * autoplay suspension. Idempotent and defensive so it is safe in a saga's
 * cancellation path.
 *
 * @param graph - The graph to dismantle, or `null` (no-op).
 */
export const teardownMicrophoneGraph = (
  graph: MicrophoneGraph | null,
): void => {
  if (!graph) return;
  for (const track of graph.stream.getTracks()) track.stop();
  // `disconnect()` is a safe no-op on an already-disconnected node per the Web
  // Audio spec, so no guard is needed here.
  graph.source.disconnect();
  graph.analyser.disconnect();
};
