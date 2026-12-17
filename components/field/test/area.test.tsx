/**
 * @file The multi-line field's chrome: the counter pill, its warning levels, its absence on a
 * read-only field, the status pill and the copy button. Catches a counter that warns at the wrong
 * count, one drawn on text nobody may type, and a copy button that copies something else.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import FieldArea, { fieldCounterLevel } from "@/components/field/area";

const body = (controlClassName: string) => (
  <textarea className={controlClassName} aria-label={"Body"} readOnly />
);

describe("FieldArea", () => {
  /** The counter warns past two thirds of the limit and errs at the limit. */
  it("levels the count against the limit", () => {
    expect(fieldCounterLevel(3000, 5000)).toBe("normal");
    expect(fieldCounterLevel(3400, 5000)).toBe("warn");
    expect(fieldCounterLevel(5000, 5000)).toBe("error");
  });

  /** An editable field draws `count/limit` with its level; a read-only one draws no counter. */
  it("draws the counter only while editable", () => {
    const counter = { count: 3400, limit: 5000, label: "3400 of 5000" };
    const { rerender } = render(
      <FieldArea counter={counter}>{body}</FieldArea>,
    );
    const meter = screen.getByRole("meter", { name: "3400 of 5000" });
    expect(meter.textContent).toBe("3400/5000");
    expect(meter.getAttribute("data-level")).toBe("warn");
    rerender(
      <FieldArea counter={counter} readOnly>
        {body}
      </FieldArea>,
    );
    expect(screen.queryByRole("meter")).toBeNull();
  });

  /** The status pill is drawn while its content is given, read-only or not. */
  it("draws the status pill", () => {
    render(
      <FieldArea readOnly statusAdornment={"Saving"}>
        {body}
      </FieldArea>,
    );
    expect(screen.getByText("Saving")).toBeTruthy();
  });

  /** The copy button writes the text read at the press and then names itself copied. */
  it("copies the text", async () => {
    const writeToClipboard = jest.fn(() => Promise.resolve());
    render(
      <FieldArea
        readOnly
        copy={{
          text: () => "Low back pain",
          writeToClipboard,
          copyLabel: "Copy",
          copiedLabel: "Copied",
        }}
      >
        {body}
      </FieldArea>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });
    expect(writeToClipboard).toHaveBeenCalledWith("Low back pain");
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });
});
