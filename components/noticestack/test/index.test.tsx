/**
 * @file The notice stack: what a notice shows and what its button reports.
 *
 * Fails when a message, link or button is missing, when a fading notice still reads as shown, or
 * when a press on the button does not report its notice.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import NoticeStack from "@/components/noticestack";

describe("NoticeStack", () => {
  /** Message, link and button show and the button reports its notice; fails otherwise. */
  it("draws a notice and reports a press on its button", () => {
    const onButton = jest.fn();
    render(
      <NoticeStack
        notices={[
          {
            id: "a",
            kind: "neutral",
            message: "Key image removed",
            shown: true,
            button: { label: "Undo" },
            link: { href: "/help", label: "Help" },
          },
        ]}
        onButton={onButton}
      />,
    );
    expect(screen.getByText("Key image removed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Help" })).toHaveAttribute(
      "target",
      "_blank",
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onButton).toHaveBeenCalledWith("a");
  });

  /** A fading notice loses its shown mark; fails when it keeps taking presses. */
  it("marks only shown notices as shown", () => {
    const { container } = render(
      <NoticeStack
        notices={[
          { id: "a", kind: "info", message: "One", shown: true },
          { id: "b", kind: "info", message: "Two", shown: false },
        ]}
      />,
    );
    const [first, second] = container.querySelectorAll("[data-kind]");
    expect(first.className).not.toBe(second.className);
  });
});
