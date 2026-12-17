/**
 * @file components/radios: the option pills.
 *
 * Pins a press and Enter choosing an option, the per-option colour and text colour reaching the
 * pill as custom properties, and the reference value carrying its own class; each breaks silently
 * on screen (a pill that looks chosen but never reported, a colour that never applies).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import Radios from "@/components/radios";

/** The radios' selection, colour, highlight and chosen look. */
describe("Radios", () => {
  /** Pins selection on click; fails when the change is not reported. */
  it("selects option on click", () => {
    const handleChange = jest.fn();
    render(
      <Radios
        value={null}
        onChange={handleChange}
        options={{ present: { label: "Present" } }}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Present" }));
    expect(handleChange).toHaveBeenCalledWith("present");
  });

  /** Pins selection on Enter; fails when the keyboard cannot select. */
  it("selects option on Enter key", () => {
    const handleChange = jest.fn();
    render(
      <Radios
        value={null}
        onChange={handleChange}
        options={{ present: { label: "Present" } }}
      />,
    );
    fireEvent.keyDown(screen.getByRole("radio", { name: "Present" }), {
      key: "Enter",
    });
    expect(handleChange).toHaveBeenCalledWith("present");
  });

  /** Pins the option's colour in its style variable; fails when it is not passed. */
  it("applies option color to radio button style variable", () => {
    render(
      <Radios
        value={null}
        onChange={jest.fn()}
        options={{
          mild: { label: "Mild", color: "#3a753d" },
        }}
      />,
    );
    expect(screen.getByRole("radio", { name: "Mild" })).toHaveAttribute(
      "style",
      expect.stringContaining("--optionColor: #3a753d;"),
    );
  });

  // The Support form's urgent kinds are written in red before they are chosen, while a protyk grade
  // (a colour and no text colour) keeps the options' own ink. Breaks if the red text goes, or if a
  // grade starts writing its label in its hue.
  it("writes an unchosen option in its text colour only when one is given", () => {
    render(
      <Radios
        value={null}
        onChange={jest.fn()}
        options={{
          urgent: {
            label: "Urgent finding",
            color: "#ff0000",
            textColor: "#ff0000",
          },
          mild: { label: "Mild", color: "#00aa00" },
        }}
      />,
    );
    const urgent = screen.getByRole("radio", { name: "Urgent finding" });
    const mild = screen.getByRole("radio", { name: "Mild" });
    expect(urgent.style.getPropertyValue("--optionTextColor")).toBe("#ff0000");
    expect(urgent.className).toMatch(/_withTextColor/);
    expect(mild.style.getPropertyValue("--optionTextColor")).toBe("");
    expect(mild.className).not.toMatch(/_withTextColor/);
  });

  /** Pins the highlight class on the highlighted option; fails when it is missing. */
  it("marks highlighted option with dedicated class", () => {
    render(
      <Radios
        value={null}
        highlightValue={"present"}
        onChange={jest.fn()}
        options={{ present: { label: "Present" } }}
      />,
    );
    expect(screen.getByRole("radio", { name: "Present" })).toHaveClass(
      "_highlighted",
    );
  });
});
