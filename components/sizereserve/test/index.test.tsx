/**
 * SizeReserve keeps one width for every state of a slot. Breaks if an alternative stops being laid
 * out (the slot then shrinks and moves its neighbours) or if a hidden one becomes reachable by a
 * screen reader.
 */
import { render, screen } from "@testing-library/react";
import { SizeReserve } from "@/components/sizereserve";

describe("SizeReserve", () => {
  it("shows one alternative and keeps every other one laid out and hidden", () => {
    const { container } = render(
      <SizeReserve
        alternatives={{ idle: "Reset", pending: "Resetting…", done: "Done" }}
        shown={"pending"}
      />,
    );
    expect(screen.getByText("Resetting…")).toBeVisible();
    const hidden = container.querySelectorAll("[aria-hidden='true']");
    expect([...hidden].map((node) => node.textContent)).toEqual([
      "Reset",
      "Done",
    ]);
  });
});
