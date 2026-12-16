/**
 * Surface pulses: the attribute set for one pulse on the named surface and removed when the ring's
 * animation ends.
 * Breaks if a pulse lands on the wrong element or stays behind.
 */
import { pulseSurface } from "@/modules/surface";

describe("pulseSurface", () => {
  it("marks the named surface for one pulse", () => {
    jest.useFakeTimers();
    document.body.innerHTML = `<div data-surface="pane.viewer"></div><div data-surface="pane.report"></div>`;
    expect(pulseSurface("pane.viewer")).toBe(true);
    jest.advanceTimersByTime(20);
    const viewer = document.querySelector('[data-surface="pane.viewer"]');
    expect(viewer).toHaveAttribute("data-voice-pulse");
    expect(
      document.querySelector('[data-surface="pane.report"]'),
    ).not.toHaveAttribute("data-voice-pulse");
    viewer?.dispatchEvent(new Event("animationend"));
    expect(viewer).not.toHaveAttribute("data-voice-pulse");
    jest.useRealTimers();
  });

  it("reports a surface that is not on screen", () => {
    document.body.innerHTML = "";
    expect(pulseSurface("pane.viewer")).toBe(false);
  });
});
