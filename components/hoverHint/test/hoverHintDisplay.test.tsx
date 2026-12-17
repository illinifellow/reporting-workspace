/**
 * The hint readout — the status-bar lane that renders whatever hint is active,
 * the single place a workstation control's explanation is allowed to appear.
 *
 * Visibility rides a `data-visible` flag rather than mounting and unmounting,
 * and the last text is deliberately KEPT while the lane fades out: a lane that
 * emptied itself the instant the hint cleared would fade out blank, which the
 * eye reads as a flicker rather than as a dismissal. With no hint at all the
 * lane is invisible and empty — an idle status bar must not reserve a phantom
 * line of text.
 */

import { render, screen } from "@testing-library/react";
import { HoverHintDisplay } from "@/components/hoverHint";

/** The status bar's hint lane. */
describe("HoverHintDisplay", () => {
  /** Pins the glyph and text marked visible for a hint; fails when either is missing. */
  it("renders the info glyph and the hint text, marked visible, when a hint is set", () => {
    const { container } = render(<HoverHintDisplay hint={"Sign the report"} />);
    expect(screen.getByText("Sign the report")).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeInTheDocument();
    expect(container.firstChild).toHaveAttribute("data-visible", "true");
  });

  /** Pins the hidden, empty lane without a hint; fails when stale text shows. */
  it("is not visible and shows no text when there is no hint", () => {
    const { container } = render(<HoverHintDisplay hint={null} />);
    expect(container.firstChild).toHaveAttribute("data-visible", "false");
    expect(container.textContent).toBe("");
  });

  /** Pins the last text kept while fading; fails when it blanks before the fade. */
  it("keeps the last text while fading out (lingers after the hint clears)", () => {
    const { container, rerender } = render(
      <HoverHintDisplay hint={"Finalize the report"} />,
    );
    expect(screen.getByText("Finalize the report")).toBeInTheDocument();
    rerender(<HoverHintDisplay hint={null} />);
    expect(container.firstChild).toHaveAttribute("data-visible", "false");
    expect(screen.getByText("Finalize the report")).toBeInTheDocument();
  });
});
