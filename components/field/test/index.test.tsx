/**
 * @file components/field: the single-line text control.
 *
 * Pins what breaks unseen: the unit staying outside the value, the trailing action button existing
 * only when wired and keeping typing alive while pressed, the clear button driving a CONTROLLED value
 * back to empty through the consumer's own `onChange`, the error edge and message, and a locked
 * input passing no change on.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import Field from "@/components/field";

describe("Field", () => {
  describe("input variant", () => {
    /** The unit after the value: a caption beside the number, never part of it. */
    describe("unit", () => {
      /** Pins the unit after a value and none on an empty field; fails when `12 mm` reaches the value or an empty field shows `mm`. */
      it("draws the unit after a held value only, outside the value", () => {
        const { container, rerender } = render(
          <Field
            unit={"mm"}
            inputProps={{ value: "12.3", onChange: () => undefined }}
          />,
        );
        const unit = container.querySelector(".unit");
        expect(unit?.textContent).toBe("12.3mm");
        expect(unit?.getAttribute("aria-hidden")).toBe("true");
        expect(unit?.querySelector(".unitText")?.textContent).toBe("12.3");
        expect(screen.getByRole("textbox")).toHaveProperty("value", "12.3");
        rerender(
          <Field
            unit={"mm"}
            inputProps={{ value: "", onChange: () => undefined }}
          />,
        );
        expect(container.querySelector(".unit")).toBeNull();
      });

      /** Pins no unit without the prop; fails when every input grows a caption. */
      it("draws nothing without a unit", () => {
        const { container } = render(
          <Field inputProps={{ value: "4", onChange: () => undefined }} />,
        );
        expect(container.querySelector(".unit")).toBeNull();
      });
    });

    /** The trailing action: a pressable glyph the consumer wires to its own command. */
    describe("trailing action", () => {
      /** A stand-in glyph. */
      const Glyph = () => <svg data-testid={"glyph"} />;

      /** Pins that the button exists only with both glyph and handler; fails when a stray button appears. */
      it("renders no action button without a glyph and handler", () => {
        const { container } = render(<Field actionLabel={"Measure"} />);
        expect(screen.queryByRole("button", { name: "Measure" })).toBeNull();
        expect(container.querySelector("._withAction")).toBeNull();
      });

      /** Pins the labelled button and its press; fails when the press is lost. */
      it("renders the labelled button and calls the handler", () => {
        const handlePress = jest.fn();
        const { container } = render(
          <Field
            actionIcon={Glyph}
            actionLabel={"Measure"}
            onActionPress={handlePress}
          />,
        );
        const button = screen.getByRole("button", { name: "Measure" });
        expect(button.getAttribute("aria-pressed")).toBe("false");
        expect(container.querySelector(".box._withAction")).not.toBeNull();
        fireEvent.click(button);
        expect(handlePress).toHaveBeenCalledTimes(1);
      });

      /** Pins the pressed state; fails when an active pick is not shown. */
      it("marks the active state", () => {
        render(
          <Field
            actionIcon={Glyph}
            actionLabel={"Measure"}
            onActionPress={jest.fn()}
            isActionActive
          />,
        );
        const button = screen.getByRole("button", { name: "Measure" });
        expect(button.getAttribute("aria-pressed")).toBe("true");
        expect(button.className).toContain("_active");
      });

      /** Pins the lock; fails when a locked field still starts a measurement. */
      it("disables the button on a disabled input", () => {
        render(
          <Field
            actionIcon={Glyph}
            actionLabel={"Measure"}
            onActionPress={jest.fn()}
            inputProps={{ disabled: true }}
          />,
        );
        expect(
          (screen.getByRole("button", { name: "Measure" }) as HTMLButtonElement)
            .disabled,
        ).toBe(true);
      });

      /** Pins that typing works while the action is active; fails when the pressed state blocks input. */
      it("keeps typing while active", () => {
        const handleChange = jest.fn();
        render(
          <Field
            actionIcon={Glyph}
            actionLabel={"Measure"}
            onActionPress={jest.fn()}
            isActionActive
            inputProps={{ onChange: handleChange }}
          />,
        );
        fireEvent.change(screen.getByRole("textbox"), {
          target: { value: "4" },
        });
        expect(handleChange).toHaveBeenCalled();
      });
    });

    /** Pins an input that forwards changes; fails when changes are lost. */
    it("renders an input element and forwards native changes", () => {
      const handleChange = jest.fn();
      render(<Field inputProps={{ onChange: handleChange }} />);
      const control = screen.getByRole("textbox");
      expect(control.tagName).toBe("INPUT");
      fireEvent.change(control, { target: { value: "stenosis" } });
      expect(handleChange).toHaveBeenCalled();
    });

    /**
     * Pins the named clear button that empties a controlled value; fails when clearing does
     * nothing.
     */
    it("shows an accessible clear button and clears a controlled value", () => {
      const Controlled = () => {
        const [value, setValue] = useState("ACC-TWO");
        return (
          <Field
            clearInputAriaLabel={"Clear search"}
            inputProps={{
              name: "search",
              value,
              onChange: (event) => setValue(event.target.value),
            }}
          />
        );
      };
      render(<Controlled />);
      fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
      expect(screen.getByRole("textbox")).toHaveValue("");
    });

    /** Pins the label and the leading icon; fails when either is missing. */
    it("renders a label and a leading icon", () => {
      const Icon = () => <svg data-testid="lead-icon" />;
      render(<Field label="Search" leftIcon={Icon} />);
      expect(screen.getByText("Search")).toBeInTheDocument();
      expect(screen.getByTestId("lead-icon")).toBeInTheDocument();
    });
  });

  describe("error state", () => {
    /** Pins the error flag and its message below the field; fails when either is missing. */
    it("flags the error state and renders a string message below the field", () => {
      const { container } = render(<Field error="Required field" />);
      expect(container.firstElementChild).toHaveClass("_error");
      expect(screen.getByText("Required field")).toBeInTheDocument();
    });

    /**
     * Pins the error flag without a message for `error={true}`; fails when a message slot renders.
     */
    it("flags the error state without a message when error is boolean", () => {
      const { container } = render(<Field error={true} />);
      expect(container.firstElementChild).toHaveClass("_error");
      expect(container.querySelector(".error")).toBeNull();
    });
  });
});

describe("read-only field", () => {
  /** Pins a read-only input without changes or clear button; fails when either appears. */
  it("a read-only input passes no change and offers no clear button", () => {
    const handleChange = jest.fn();
    render(
      <Field
        clearInputAriaLabel={"Clear search"}
        inputProps={{
          name: "search",
          value: "kept",
          readOnly: true,
          onChange: handleChange,
        }}
      />,
    );
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } });
    expect(handleChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  });
});
