/**
 * @file The select: showing the value, picking, and refusing what cannot be picked.
 *
 * Fails when the control shows the wrong value or no placeholder, when a pick is not reported or
 * reported for the value already chosen, when a disabled option is pickable, or when a disabled
 * select opens.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Select, {
  selectChoiceEntry,
  type SelectOption,
} from "@/components/select";

/** Three planes, the last one unavailable. */
const OPTIONS: SelectOption[] = [
  { value: "axial", label: "Axial" },
  { value: "sagittal", label: "Sagittal" },
  { value: "coronal", label: "Coronal", disabled: true },
];

/**
 * Renders a select.
 *
 * @param value - Current value.
 * @param disabled - Whether it is inert.
 * @returns The `onChange` mock and the control.
 */
const renderSelect = (value: string | null, disabled = false) => {
  const onChange = jest.fn();
  render(
    <Select
      value={value}
      options={OPTIONS}
      onChange={onChange}
      label={"Plane"}
      placeholder={"Pick a plane"}
      disabled={disabled}
    />,
  );
  return { onChange, control: screen.getByRole("combobox", { name: "Plane" }) };
};

describe("Select", () => {
  /** The chosen label shows, the placeholder when none; fails when the face lies. */
  it("shows the chosen label, or the placeholder", () => {
    expect(renderSelect("sagittal").control).toHaveTextContent(/^Sagittal/);
  });

  /** Placeholder without a value; fails when an empty control gives no cue. */
  it("shows the placeholder without a value", () => {
    expect(renderSelect(null).control).toHaveTextContent(/^Pick a plane/);
  });

  /** A new pick is reported once and closes; fails when it is lost or the sheet stays. */
  it("reports a new pick and closes", async () => {
    const { onChange, control } = renderSelect("axial");
    fireEvent.click(control);
    fireEvent.click(screen.getByRole("option", { name: "Sagittal" }));
    expect(onChange).toHaveBeenCalledWith("sagittal");
    // The sheet unmounts once its exit motion has played.
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
  });

  /** A disabled option and the current value report nothing; fails on a spurious change. */
  it("ignores a disabled option and the current value", () => {
    const { onChange, control } = renderSelect("axial");
    fireEvent.click(control);
    fireEvent.click(screen.getByRole("option", { name: "Coronal" }));
    fireEvent.click(screen.getByRole("option", { name: "Axial" }));
    expect(onChange).not.toHaveBeenCalled();
  });

  /** A disabled select never opens; fails when its options appear. */
  it("stays shut when disabled", async () => {
    const { control } = renderSelect("axial", true);
    fireEvent.click(control);
    // The sheet unmounts once its exit motion has played.
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
  });

  /** Folded into a menu it keeps value and options; fails when the menu row loses them. */
  it("becomes a choice entry with the same options and value", () => {
    const entry = selectChoiceEntry({
      id: "plane",
      label: "Plane",
      options: OPTIONS,
      value: "axial",
      onChange: jest.fn(),
    });
    expect(entry.choice.value).toBe("axial");
    expect(Object.keys(entry.choice.options)).toEqual([
      "axial",
      "sagittal",
      "coronal",
    ]);
    expect(entry.choice.options.coronal.disabled).toBe(true);
  });
});
