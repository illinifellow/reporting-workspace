/**
 * @file The text field: typing, clearing, the action button and the error.
 *
 * Fails when typed text is not reported, when the clear button shows on an empty or read-only
 * field or does not empty it, when the action does not run, or when an error message is lost.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { LuMic } from "react-icons/lu";
import TextField, { type TextFieldProps } from "@/components/textfield";

/**
 * A field holding its own value.
 *
 * @param props - Field props other than value and onChange.
 * @returns The field.
 */
const LiveField = (props: Partial<TextFieldProps>) => {
  const [value, setValue] = useState(props.value ?? "");
  return (
    <TextField
      ariaLabel={"Query"}
      clearLabel={"Clear"}
      {...props}
      value={value}
      onChange={setValue}
    />
  );
};

describe("TextField", () => {
  /** Typing shows and the clear button empties; fails when text sticks or the button is missing. */
  it("takes text and clears it", () => {
    render(<LiveField />);
    const input = screen.getByRole("textbox", { name: "Query" });
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    fireEvent.change(input, { target: { value: "L4" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(input).toHaveValue("");
  });

  /** A read-only field offers no clear button; fails when its text can be wiped. */
  it("offers no clear button when read-only", () => {
    render(<LiveField value={"L4"} readOnly />);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  /** The action runs; fails when its press is lost. */
  it("runs its action", () => {
    const onPress = jest.fn();
    render(<LiveField action={{ Icon: LuMic, label: "Dictate", onPress }} />);
    fireEvent.click(screen.getByRole("button", { name: "Dictate" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  /** An error message shows and marks the input invalid; fails when the reader is not told. */
  it("shows an error message", () => {
    render(<LiveField error={"Only Latin letters"} />);
    expect(screen.getByText("Only Latin letters")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Query" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});
