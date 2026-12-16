/**
 * The microphone's audio graph and the ballistics that turn its spectrum into the
 * bars a radiologist watches while dictating.
 *
 * Nothing is transcribed today, so what this layer owes the product is honesty and
 * hygiene. Honesty: the meter must rise the instant the reader speaks and fall
 * smoothly rather than flickering, and it must never leave the drawable range — a
 * meter that sticks, overshoots or reads a stale level tells someone their words
 * are being heard when the microphone is dead, which is the one failure mode a
 * silent recorder has. Hygiene: tearing a session down stops every track and
 * disconnects every node, but must NOT close the AudioContext — that context is
 * born on a user gesture and shared across sessions, and a browser will not hand
 * out another without a fresh gesture, so closing it makes the next listening session
 * impossible to start.
 *
 * Harness: the Web Audio nodes are hand-built doubles rather than a mocked module,
 * so the wiring (source → analyser, the fixed FFT size and smoothing, the buffer
 * sized to the bin count) is asserted on real objects. `stepBallistics` mutates its
 * level array in place and returns it — the identity assertion is what pins that,
 * since the render loop reuses one array per frame.
 */

import {
  ANALYSER_FFT_SIZE,
  ANALYSER_SMOOTHING,
  BALLISTICS_RELEASE,
  createMicrophoneGraph,
  stepBallistics,
  teardownMicrophoneGraph,
  type MicrophoneGraph,
} from "@/modules/voice/audio/analyser";

/** The level meter's attack and release per frame. */
describe("stepBallistics", () => {
  /** Pins an instant rise to a louder byte, in place; fails when it lags or copies. */
  it("attacks instantly up to a louder byte", () => {
    const levels = [0, 0.1, 0.5];
    const result = stepBallistics(levels, new Uint8Array([255, 200, 128]));
    expect(result).toBe(levels);
    expect(result[0]).toBeCloseTo(1);
    expect(result[1]).toBeCloseTo(200 / 255);
    expect(result[2]).toBeCloseTo(128 / 255);
  });

  /**
   * Pins a release bounded by the release factor and the peak; fails when it drops too fast or
   * rises.
   */
  it("releases toward the target, bounded below by prev*release and never above the peak", () => {
    let levels = [1, 1, 1];
    const previous = [...levels];
    levels = stepBallistics(levels, new Uint8Array([0, 0, 0]));
    for (let index = 0; index < levels.length; index += 1) {
      // Bounded decay, asserted as a property rather than a literal: at least
      // prev*release, never above the greater of the previous level and the target.
      expect(levels[index]).toBeGreaterThanOrEqual(
        previous[index] * BALLISTICS_RELEASE - 1e-9,
      );
      expect(levels[index]).toBeLessThanOrEqual(Math.max(previous[index], 0));
      expect(levels[index]).toBeCloseTo(BALLISTICS_RELEASE);
    }
  });

  /** Pins every level within 0 to 1; fails when one leaves the range. */
  it("keeps every level within [0, 1] across repeated frames", () => {
    const levels = [0.9, 0.4, 0.2];
    for (let frame = 0; frame < 20; frame += 1) {
      stepBallistics(levels, new Uint8Array([10, 250, 0]));
      for (const level of levels) {
        expect(level).toBeGreaterThanOrEqual(0);
        expect(level).toBeLessThanOrEqual(1);
      }
    }
  });

  /** Pins a `RangeError` for buffers of different lengths; fails when it reads past one. */
  it("throws a RangeError when the buffers differ in length", () => {
    expect(() => stepBallistics([0, 0], new Uint8Array([0]))).toThrow(
      RangeError,
    );
  });
});

class FakeSourceNode {
  connect = jest.fn();
  disconnect = jest.fn();
}

class FakeAnalyserNode {
  fftSize = 0;
  smoothingTimeConstant = 0;
  disconnect = jest.fn();
  get frequencyBinCount() {
    return Math.floor(this.fftSize / 2);
  }
}

class FakeAudioContext {
  state: AudioContextState = "running";
  createMediaStreamSource = jest.fn(() => new FakeSourceNode());
  createAnalyser = jest.fn(() => new FakeAnalyserNode());
  resume = jest.fn(() => Promise.resolve());
  close = jest.fn(() => {
    this.state = "closed";
  });
}

/** Building the microphone graph. */
describe("createMicrophoneGraph", () => {
  /**
   * Pins source to analyser with the fixed FFT size and smoothing on the given context; fails when
   * either differs.
   */
  it("wires source → analyser with the fixed fft/smoothing on the injected running context", () => {
    const stream = { getTracks: () => [] } as unknown as MediaStream;
    const context = new FakeAudioContext();
    const graph = createMicrophoneGraph(
      stream,
      context as unknown as AudioContext,
    );
    expect(graph.context).toBe(context);
    expect(graph.analyser.fftSize).toBe(ANALYSER_FFT_SIZE);
    expect(graph.analyser.smoothingTimeConstant).toBe(ANALYSER_SMOOTHING);
    expect(graph.source.connect).toHaveBeenCalledWith(graph.analyser);
    expect(graph.bytes).toHaveLength(graph.analyser.frequencyBinCount);
    expect(graph.levels).toHaveLength(graph.analyser.frequencyBinCount);
    expect(graph.levels.every((value) => value === 0)).toBe(true);
    expect(graph.stream).toBe(stream);
  });
});

/** Tearing the microphone graph down. */
describe("teardownMicrophoneGraph", () => {
  /**
   * Pins every track stopped and nodes disconnected with the shared context kept; fails when the
   * mic stays live or the context closes.
   */
  it("stops every track and disconnects nodes WITHOUT closing the shared context", () => {
    const track = { stop: jest.fn() };
    const close = jest.fn();
    const graph = {
      context: { state: "running" as AudioContextState, close },
      source: { disconnect: jest.fn() },
      analyser: { disconnect: jest.fn() },
      stream: { getTracks: () => [track] },
      bytes: new Uint8Array(2),
      levels: [0, 0],
    } as unknown as MicrophoneGraph;
    teardownMicrophoneGraph(graph);
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(graph.source.disconnect).toHaveBeenCalledTimes(1);
    expect(graph.analyser.disconnect).toHaveBeenCalledTimes(1);
    // The gesture-born context is shared across sessions and is never closed here:
    // a browser grants another only on a fresh user gesture, so closing it would
    // make the reader's next listening session impossible to start.
    expect(close).not.toHaveBeenCalled();
  });

  /** Pins nothing done for a null graph; fails when it throws. */
  it("is a no-op for a null graph", () => {
    expect(() => teardownMicrophoneGraph(null)).not.toThrow();
  });
});
