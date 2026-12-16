/**
 * @file The confirm question: its words and its two answers.
 *
 * Fails when the title, lead or warning is missing, when confirming does not report, or when
 * cancelling (button or Escape) does not report.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import Confirm from "@/components/confirm";

/**
 * Renders an open question.
 *
 * @returns The confirm and cancel mocks.
 */
const renderConfirm = () => {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  render(
    <Confirm
      open
      onConfirm={onConfirm}
      onCancel={onCancel}
      title={"Reset the demo data?"}
      lead={"Everything goes back."}
      warning={"This cannot be undone."}
      cancelLabel={"Keep my data"}
      confirmLabel={"Reset"}
    />,
  );
  return { onConfirm, onCancel };
};

describe("Confirm", () => {
  /** The question shows in full; fails when a part is lost. */
  it("asks its question with lead and warning", () => {
    renderConfirm();
    const dialog = screen.getByRole("dialog", { name: "Reset the demo data?" });
    expect(dialog).toHaveTextContent("Everything goes back.");
    expect(dialog).toHaveTextContent("This cannot be undone.");
  });

  /** Confirming reports once; fails when the act never starts. */
  it("reports a confirmation", () => {
    const { onConfirm } = renderConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  /** The cancel button and Escape both back out; fails when the reader is trapped. */
  it("reports a cancel by button and by Escape", () => {
    const { onCancel } = renderConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Keep my data" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
