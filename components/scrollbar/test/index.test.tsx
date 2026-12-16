/**
 * @file The floating scrollbar component on a real scroll box.
 *
 * The native bar is hidden by an attribute the component sets on the box it borrows, so the
 * attribute's life is the contract: missing while mounted, the box shows two bars; left behind
 * after unmount, the box has no bar at all and its end is out of reach. Also pinned: one thumb per
 * requested axis, and a loud failure when the box ref was never attached.
 */
import { act, render } from "@testing-library/react";
import { useRef } from "react";
import FloatingScrollbar from "@/components/scrollbar";
import { FLOATING_SCROLLBAR_ATTRIBUTE } from "@/components/scrollbar/engine";

/**
 * A scroll box decorated by a floating scrollbar.
 *
 * @param props - `axes`: which thumbs to draw; both when absent.
 * @returns The box.
 */
const ScrollBox = ({ axes }: { axes?: "both" | "vertical" | "horizontal" }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={boxRef} data-testid={"box"}>
      <div style={{ height: 2000 }}>content</div>
      <FloatingScrollbar scrollRef={boxRef} axes={axes} />
    </div>
  );
};

describe("FloatingScrollbar", () => {
  /** The box is marked while mounted; fails when its native bar would stay. */
  it("marks the box while mounted", () =>
    expect(
      render(<ScrollBox />)
        .getByTestId("box")
        .hasAttribute(FLOATING_SCROLLBAR_ATTRIBUTE),
    ).toBe(true));

  /** The mark leaves with the component; fails when the box is left without any bar. */
  it("removes the mark on unmount", () => {
    const { getByTestId, unmount } = render(<ScrollBox />);
    const box = getByTestId("box");
    act(() => unmount());
    expect(box.hasAttribute(FLOATING_SCROLLBAR_ATTRIBUTE)).toBe(false);
  });

  /** Two thumbs by default, one for a single axis; fails when the count differs. */
  it("draws a thumb per requested axis", () => {
    const { container, rerender } = render(<ScrollBox axes={"both"} />);
    const countGrips = () =>
      container.querySelectorAll("[aria-hidden] > div > div > div").length;
    expect(countGrips()).toBe(2);
    rerender(<ScrollBox axes={"vertical"} />);
    expect(countGrips()).toBe(1);
  });

  /** A missing box throws; fails when the component would mount as a silent no-op. */
  it("throws when the box ref is not attached", () => {
    const Detached = () => (
      <FloatingScrollbar scrollRef={useRef<HTMLDivElement>(null)} />
    );
    const silenceReact = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    expect(() => render(<Detached />)).toThrow(
      /scroll box, layer and stage refs must be attached/,
    );
    silenceReact.mockRestore();
  });
});
