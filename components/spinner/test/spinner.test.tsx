/**
 * @jest-environment node
 */
/**
 * Spinner: an announced status with the consumer's label. Breaks if a running action becomes silent
 * for screen readers.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { Spinner } from "@/components/spinner";

describe("spinner", () => {
  it("is a polite status carrying its label", () => {
    const markup = renderToStaticMarkup(<Spinner label={"Signing you in"} />);
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('aria-label="Signing you in"');
  });
});
