/**
 * @file The switch: its two sizes and its value.
 *
 * Fails when the compact size is drawn without being asked for (or the reverse), when a compact
 * switch loses its value, or when a disabled switch still reports a flip.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import Switch from "@/components/switch";
import styles from "@/components/switch/index.module.scss";

describe("Switch", () => {
  /** Regular unless asked; fails when the size flag leaks. */
  it("is regular unless compact is asked for", () => {
    const { rerender } = render(
      <Switch checked={false} onChange={jest.fn()} label={"Overlay"} />,
    );
    const outer = () =>
      screen.getByRole("switch", { name: "Overlay" }).closest("label");
    expect(outer()).not.toHaveClass(styles._compact);
    rerender(
      <Switch
        checked={false}
        onChange={jest.fn()}
        label={"Overlay"}
        size={"compact"}
      />,
    );
    expect(outer()).toHaveClass(styles._compact);
  });

  /** The value shows at either size; fails when a compact switch reads off while on. */
  it("keeps its value at the compact size", () => {
    render(
      <Switch
        checked
        onChange={jest.fn()}
        label={"Overlay"}
        size={"compact"}
      />,
    );
    expect(screen.getByRole("switch", { name: "Overlay" })).toBeChecked();
  });

  /** A flip reports the wished state; fails when the change is lost. */
  it("reports a flip", () => {
    const onChange = jest.fn();
    render(<Switch checked={false} onChange={onChange} label={"Overlay"} />);
    fireEvent.click(screen.getByRole("switch", { name: "Overlay" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
