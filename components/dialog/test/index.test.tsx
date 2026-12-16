/**
 * @file The shared dialog: what it shows, and when it lets the reader leave.
 *
 * Fails when the header, body or footer go missing, when Escape does not close a dismissible
 * dialog, or when it closes a question that must be answered.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import Dialog from "@/components/dialog";

/**
 * Renders an open dialog.
 *
 * @param dismissible - Whether Escape may close it.
 * @returns The `onClose` mock.
 */
const renderDialog = (dismissible: boolean) => {
  const onClose = jest.fn();
  render(
    <Dialog
      open
      onClose={onClose}
      dismissible={dismissible}
      aria-label={"Question"}
      header={<h2>{"Title"}</h2>}
      footer={<button type={"button"}>{"Continue"}</button>}
    >
      <p>{"Body"}</p>
    </Dialog>,
  );
  return onClose;
};

describe("Dialog", () => {
  /** Header, body and footer render in a dialog role; fails when a slot is lost. */
  it("shows its header, body and footer as a dialog", () => {
    renderDialog(true);
    const dialog = screen.getByRole("dialog", { name: "Question" });
    expect(dialog).toHaveTextContent("Title");
    expect(dialog).toHaveTextContent("Body");
    expect(
      screen.getByRole("button", { name: "Continue" }),
    ).toBeInTheDocument();
  });

  /** Escape asks a dismissible dialog to close; fails when the reader is held in it. */
  it("closes on Escape when dismissible", () => {
    const onClose = renderDialog(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  /** Escape leaves a question that must be answered; fails when it slips away unanswered. */
  it("stays on Escape when not dismissible", () => {
    const onClose = renderDialog(false);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
});
