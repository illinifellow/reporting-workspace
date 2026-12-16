/**
 * The missing-value marker. Breaks if it stops naming itself for screen readers.
 */
import { render, screen } from "@testing-library/react";
import { NotAvailable } from "@/components/na";

describe("NotAvailable", () => {
  it("is announced by its label", () => {
    render(<NotAvailable label={"not available"} />);
    expect(screen.getByRole("img", { name: "not available" })).toBeTruthy();
  });
});
