/**
 * Fit-by-height count of skeleton items: how many whole items fill the visible part of a pane, and
 * the re-count when the pane resizes. Breaks if a sketch ends on a cut item, stops following the
 * pane's height, or leaves its observer connected after unmount.
 */
import { act, render } from "@testing-library/react";
import { fitCount, useSkeletonFit } from "@/components/skeleton/fit";

describe("fitCount", () => {
  it("counts whole items with gaps between them, never a cut last one", () => {
    expect(fitCount(100, 20, 4, 1)).toBe(4);
    expect(fitCount(116, 20, 4, 1)).toBe(5);
    expect(fitCount(115, 20, 4, 1)).toBe(4);
  });

  it("falls back to the minimum before layout or when nothing fits", () => {
    expect(fitCount(0, 20, 4, 2)).toBe(2);
    expect(fitCount(300, 0, 4, 3)).toBe(3);
    expect(fitCount(10, 20, 4, 1)).toBe(1);
  });
});

/** ResizeObserver stand-in that records its targets and lets a test fire a resize. */
class FakeObserver {
  static last: FakeObserver | null = null;
  targets = new Set<Element>();
  disconnected = false;
  constructor(private readonly callback: () => void) {
    FakeObserver.last = this;
  }
  observe(target: Element) {
    this.targets.add(target);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.disconnected = true;
    this.targets.clear();
  }
  fire() {
    this.callback();
  }
}

/** A sketch list whose items are drawn by the hook's count. */
const Sketch = () => {
  const { ref, count } = useSkeletonFit<HTMLDivElement>(2);
  return (
    <div ref={ref} data-testid={"box"} data-count={count}>
      {Array.from({ length: count }, (_unused, index) => (
        <span key={index} />
      ))}
    </div>
  );
};

describe("useSkeletonFit", () => {
  let viewportHeight = 200;
  const rect = (top: number, height: number) =>
    ({ top, height, bottom: top + height }) as DOMRect;

  beforeEach(() => {
    viewportHeight = 200;
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeObserver;
    jest
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset.testid === "viewport") return rect(0, viewportHeight);
        if (this.dataset.testid === "box") return rect(0, 0);
        return rect(0, 30);
      });
    jest
      .spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.testid === "viewport" ? viewportHeight : 0;
      });
  });

  afterEach(() => jest.restoreAllMocks());

  const mount = () =>
    render(
      <div data-testid={"viewport"} style={{ overflowY: "auto" }}>
        <Sketch />
      </div>,
    );

  it("draws as many items as the pane's height holds", () => {
    const { getByTestId } = mount();
    expect(getByTestId("box").dataset.count).toBe("6");
  });

  it("re-counts when the pane resizes", () => {
    const { getByTestId } = mount();
    viewportHeight = 95;
    act(() => FakeObserver.last?.fire());
    expect(getByTestId("box").dataset.count).toBe("3");
  });

  it("disconnects its observer on unmount", () => {
    const { unmount } = mount();
    const observer = FakeObserver.last;
    unmount();
    expect(observer?.disconnected).toBe(true);
  });
});
