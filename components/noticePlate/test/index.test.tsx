/**
 * @file The notice plate, the one shape every inline notice takes (a strip row over the report, a
 * risk on a veil card, a shortcut conflict). These cases pin what a reader depends on: the tone
 * reaches the plate (it drives the tint, so a failure never reads as a neutral note), the close
 * glyph exists only when the consumer can close it and calls back once, and the actions render.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import NoticePlate from "@/components/noticePlate";

describe("NoticePlate", () => {
  /** The tone is on the plate, so its tint and glyph colour follow; omitted, the plate is neutral. */
  it("marks the plate with its tone, neutral by default", () => {
    const { container, rerender } = render(<NoticePlate title={"Saved"} />);
    expect(container.firstElementChild?.getAttribute("data-tone")).toBe(
      "neutral",
    );
    rerender(<NoticePlate tone={"error"} title={"Not saved"} />);
    expect(container.firstElementChild?.getAttribute("data-tone")).toBe(
      "error",
    );
  });

  /** A plate the reader cannot close shows no close glyph; one that can calls back once. */
  it("draws the close glyph only with a handler and calls it on press", () => {
    const onDismiss = jest.fn();
    const { rerender } = render(<NoticePlate title={"Note"} />);
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    rerender(
      <NoticePlate
        title={"Note"}
        onDismiss={onDismiss}
        dismissLabel={"Close"}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  /** The tone's glyph shows by default and `Icon={null}` removes it; actions and body render. */
  it("renders the glyph, body and actions as asked", () => {
    const { container, rerender } = render(
      <NoticePlate
        tone={"warn"}
        title={"Two commands share a key"}
        body={"Pick one"}
        actions={<button type={"button"}>{"Keep"}</button>}
      />,
    );
    expect(container.querySelector("svg")).not.toBeNull();
    expect(screen.getByText("Pick one")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep" })).toBeTruthy();
    rerender(<NoticePlate tone={"warn"} title={"Plain"} Icon={null} />);
    expect(container.querySelector("svg")).toBeNull();
  });
});
