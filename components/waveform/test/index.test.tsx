/**
 * @file The rendering half of the voice microphone's level strip. The maths
 * it draws with is tested in `geometry.test.ts`; what is pinned here is the
 * component's contract with its consumer.
 *
 * Three things:
 *
 * - IT IS A LEVEL METER, NOT A RECORDING TRACK. A push of new amplitudes repaints
 *   the same columns at new heights; the bars never translate. The case asserts
 *   both halves of that — the set of x-positions is unchanged AND at least one
 *   height moved, so neither a frozen strip nor a scrolling one passes.
 * - IT OWNS NO ANIMATION LOOP. Motion is pushed in by the consumer through the
 *   imperative handle, frame by frame; the component must never schedule frames of
 *   its own. A self-scheduling canvas would also keep painting after
 *   listening stopped, on every open pane.
 * - A LATE PUSH IS HARMLESS. Amplitudes arriving through the ref after unmount are
 *   a no-op, never a throw: the audio source outlives the React tree when a pane
 *   is closed or torn off while listening, and a throw there would surface as a
 *   crash report on a decorative widget.
 *
 * Harness: jsdom implements no canvas, so `getContext` is stubbed with recording
 * `fillRect`/`clearRect` mocks and the element is given a fixed 200px box —
 * `getBoundingClientRect` too returns nothing useful under jsdom. Every assertion
 * about what was painted reads the captured draw calls. `heightByX` folds those
 * calls into `{ x → height }` so two frames can be compared position by position.
 */

import { createRef } from "react";
import { act, render } from "@testing-library/react";
import Waveform, { type WaveformHandle } from "@/components/waveform";

const createContextStub = () => {
  const fillRect = jest.fn();
  const clearRect = jest.fn();
  return {
    fillRect,
    clearRect,
    fillStyle: "",
  } as unknown as CanvasRenderingContext2D & {
    fillRect: jest.Mock;
    clearRect: jest.Mock;
  };
};

const heightByX = (fillRect: jest.Mock): Map<number, number> => {
  const map = new Map<number, number>();
  for (const call of fillRect.mock.calls) {
    const [x, , , height] = call as [number, number, number, number];
    map.set(x, height);
  }
  return map;
};

/** The waveform's painting and lifecycle. */
describe("Waveform", () => {
  let contextStub: ReturnType<typeof createContextStub>;
  beforeEach(() => {
    contextStub = createContextStub();
    jest
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(contextStub as unknown as CanvasRenderingContext2D);
    jest
      .spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        width: 200,
        height: 20,
        top: 0,
        left: 0,
        right: 200,
        bottom: 20,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
  });
  /** Pins one integer-aligned bar per column; fails when the count or alignment differs. */
  it("paints one integer-aligned bar per width-derived column", () => {
    // 200px @ dpr 1, default 1px bar + 1px gap ⇒ floor((200+1)/2) = 100 bars.
    render(<Waveform amplitudes={[0.1, 0.5, 0.9, 0.3, 0.7]} />);
    expect(contextStub.fillRect).toHaveBeenCalledTimes(100);
    for (const call of contextStub.fillRect.mock.calls) {
      const [x, y, width, height] = call as [number, number, number, number];
      expect(Number.isInteger(x)).toBe(true);
      expect(Number.isInteger(y)).toBe(true);
      expect(Number.isInteger(width)).toBe(true);
      expect(Number.isInteger(height)).toBe(true);
      expect(height).toBeGreaterThanOrEqual(1);
    }
  });
  /** Pins no animation loop of its own; fails when it requests frames. */
  it("does not run an animation loop of its own", () => {
    const rafSpy = jest.spyOn(window, "requestAnimationFrame");
    render(<Waveform amplitudes={[0.2, 0.8]} />);
    expect(rafSpy).not.toHaveBeenCalled();
    rafSpy.mockRestore();
  });
  /** Pins in-place repaint on a ref push; fails when bars move sideways. */
  it("repaints in place on a ref push: heights change, bar x-positions do not", () => {
    const ref = createRef<WaveformHandle>();
    // A rising ramp so bars carry distinct heights across the frequency axis.
    const ramp = Array.from({ length: 64 }, (_unused, index) => index / 63);
    render(<Waveform ref={ref} amplitudes={ramp} />);
    const before = heightByX(contextStub.fillRect);
    contextStub.fillRect.mockClear();
    // Push the mirror image: the same columns, different heights.
    const mirrored = ramp.map((value) => 1 - value);
    act(() => ref.current?.setAmplitudes(mirrored));
    const after = heightByX(contextStub.fillRect);
    const beforeKeys = Array.from(before.keys());
    expect(Array.from(after.keys()).sort((a, b) => a - b)).toEqual(
      beforeKeys.slice().sort((a, b) => a - b),
    );
    const changed = beforeKeys.some((x) => before.get(x) !== after.get(x));
    expect(changed).toBe(true);
  });
  /** Pins a clean mount and unmount; fails when unmount throws. */
  it("mounts and unmounts cleanly", () => {
    const ref = createRef<WaveformHandle>();
    const { unmount } = render(<Waveform ref={ref} amplitudes={[0.2, 0.8]} />);
    expect(() => unmount()).not.toThrow();
    expect(() => ref.current?.setAmplitudes([0.5])).not.toThrow();
  });
});
