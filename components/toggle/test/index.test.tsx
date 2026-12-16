/**
 * @file components/toggle — pins the switch's two sizes.
 *
 * WHAT IT GUARDS. The compact size exists so the same switch can stand in a dense list — a menu
 * row, a toolbar dropdown — beside meta-sized text, and the DICOM viewer draws its own mirror of
 * it. If the size stops reaching the drawing, two surfaces silently show different controls for
 * the same setting, which is the thing the mirror exists to prevent. Nothing here checks pixels:
 * the size is a class, and the class is what the stylesheet keys the whole drawing on.
 */
import { render, screen } from "@testing-library/react";
import Toggle from "@/components/toggle";
import styles from "@/components/toggle/index.module.scss";

/** The toggle's sizes. */
describe("Toggle sizes", () => {
  /** Pins the regular size by default; fails when it is compact. */
  it("draws the regular size when no size is asked for", () => {
    render(<Toggle checked={false} onChange={jest.fn()} label={"Overlay"} />);
    expect(screen.getByLabelText("Overlay").closest("label")).not.toHaveClass(
      styles._compact,
    );
  });

  /** Pins the compact size on request; fails when the class is missing. */
  it("draws the compact size when it is asked for", () => {
    render(
      <Toggle
        checked={false}
        onChange={jest.fn()}
        label={"Overlay"}
        size={"compact"}
      />,
    );
    expect(screen.getByLabelText("Overlay").closest("label")).toHaveClass(
      styles._compact,
    );
  });

  // The size says nothing about the value: a compact switch that lost its state would read as
  // off while the setting it drives was on.
  it("keeps the value at either size", () => {
    render(
      <Toggle
        checked={true}
        onChange={jest.fn()}
        label={"Overlay"}
        size={"compact"}
      />,
    );
    expect(screen.getByLabelText("Overlay")).toBeChecked();
  });
});
