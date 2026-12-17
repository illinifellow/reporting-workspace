/**
 * @file components/input: the single-line input and its clear button.
 *
 * The clear button must drive a CONTROLLED value back to empty through the consumer's own
 * `onChange`, never wipe an inner copy the consumer never learns about: a clear that only emptied
 * the box would leave a list filtered by a term the reader no longer sees. The controlled harness
 * holds the value in React state, so the assertion passes only after the full round trip. The
 * button is addressed by the name the call site supplies, since the component owns no wording.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import Input from "@/components/input";

/** The input's change and clear behaviour. */
describe("Input", () => {
  /** Pins `onChange` on typing; fails when changes are lost. */
  it("triggers onChange", () => {
    const handleChange = jest.fn();
    render(<Input label="Search" onChange={handleChange} />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "stenosis" },
    });
    expect(handleChange).toHaveBeenCalled();
  });

  /** Pins a named clear button for a value; fails when it is missing. */
  it("renders accessible clear button for non-empty value", () => {
    const handleChange = jest.fn();
    render(
      <Input
        name="search"
        value="abc"
        onChange={handleChange}
        clearInputAriaLabel={"Clear search"}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Clear search" }),
    ).toBeInTheDocument();
  });

  /** Pins clearing a controlled value; fails when the value stays. */
  it("clears controlled value when clear button is clicked", () => {
    const ControlledInput = () => {
      const [value, setValue] = useState("ACC-TWO");
      return (
        <Input
          name="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          clearInputAriaLabel={"Clear search"}
        />
      );
    };

    render(<ControlledInput />);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByRole("textbox")).toHaveValue("");
  });
});
