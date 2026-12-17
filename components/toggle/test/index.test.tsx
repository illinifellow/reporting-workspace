/**
 * @file components/toggle: pins the switch's two sizes and its value.
 *
 * The compact size lets the same switch stand in a dense list beside meta-sized text. If the size
 * stops reaching the drawing, two surfaces show different controls for one setting; if a disabled
 * switch still reports a flip, the reader sets a value the consumer forbade. No pixels are checked:
 * the size is a class, and the stylesheet keys the whole drawing on it.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import Toggle from "@/components/toggle";
import styles from "@/components/toggle/index.module.scss";

describe("Toggle sizes", () => {
  /** Regular by default; fails when it draws compact unasked. */
  it("draws the regular size when no size is asked for", () => {
    render(<Toggle checked={false} onChange={jest.fn()} label={"Overlay"} />);
    expect(screen.getByLabelText("Overlay").closest("label")).not.toHaveClass(
      styles._compact,
    );
  });

  /** Compact on request; fails when the class is missing. */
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

  // The size says nothing about the value: a compact switch losing its state would read off while
  // the setting it drives was on.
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

describe("Toggle changes", () => {
  /** A flip reports the wished value; fails when the change is lost. */
  it("reports a flip", () => {
    const onChange = jest.fn();
    render(<Toggle checked={false} onChange={onChange} label={"Overlay"} />);
    fireEvent.click(screen.getByRole("switch", { name: "Overlay" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
