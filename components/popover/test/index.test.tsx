/**
 * The floating note: it shows its content while a point is set and goes away when the point is
 * cleared. Catches a note that never opens, or one left on screen after the pointer moved off.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { Popover } from "@/components/popover";

describe("Popover", () => {
  it("shows its content at a point and hides once the point is cleared", async () => {
    const { rerender } = render(
      <Popover point={{ x: 40, y: 60 }}>{"Left and right disagree"}</Popover>,
    );
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "Left and right disagree",
    );
    rerender(<Popover point={null}>{null}</Popover>);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });

  it("renders nothing while closed", () => {
    render(<Popover point={null}>{"Hidden"}</Popover>);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
