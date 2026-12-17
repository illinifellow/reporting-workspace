/**
 * @file The toast stack, the surface that tells the reader a save was refused,
 * a chunk failed to load, or a change was kept locally. It is purely presentational: the consumer decides which notifications
 * exist, which are mid-transition and whether the whole stack is suppressed, and
 * hands the finished list in. These cases pin that division, because a toast that
 * renders on its own terms is a toast that can hide a refusal.
 *
 * The load-bearing case is the link. A toast may offer a way out to an external
 * host (a downloads page); it must open in a new tab and hand the opened page no
 * handle back to this one. The workspace tab holds the report being written, so
 * navigating it away on a toast click loses that work.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import Notif, { type NotifEntry } from "@/components/notif";

const createNotificationFixture = (
  id: string,
  message: string,
  type: string,
  isVisible = true,
): NotifEntry => ({
  id,
  message,
  type,
  isVisible,
});

/** The notification stack's messages, links and details. */
describe("Notif", () => {
  /** Pins the handed notifications rendered; fails when one is missing. */
  it("renders the notifications it is handed", () => {
    render(
      <Notif
        notifications={[
          createNotificationFixture("notif-1", "Saved", "SUCCESS"),
          createNotificationFixture("notif-2", "Copied", "INFO"),
        ]}
      />,
    );
    expect(screen.getByText("Saved")).toBeInTheDocument();
    expect(screen.getByText("Copied")).toBeInTheDocument();
  });

  /**
   * A queue entry the consumer has marked not-yet-visible stays MOUNTED and keeps
   * its severity class, losing only the `_active` modifier — that is how the exit
   * transition is played before the entry is dropped. Mount it without the class,
   * or drop it outright, and a warning either flashes unstyled or never animates.
   */
  it("keeps semantic class without active modifier for a hidden queue entry", () => {
    render(
      <Notif
        notifications={[
          createNotificationFixture(
            "notif-hidden",
            "Hidden warning",
            "WARNING",
            false,
          ),
        ]}
      />,
    );
    const hiddenNotification = screen.getByText("Hidden warning").parentElement;
    expect(hiddenNotification).toHaveClass("_WARNING");
    expect(hiddenNotification).not.toHaveClass("_active");
  });

  /** Pins a clickable way out as a small button; fails when it is lost or takes this tab. */
  it("offers the notification's link as a button opening a new tab", () => {
    const open = jest.spyOn(window, "open").mockReturnValue(null);
    render(
      <Notif
        notifications={[
          {
            ...createNotificationFixture(
              "notif-update",
              "This desktop app is out of date.",
              "WARNING",
            ),
            link: {
              href: "https://downloads.example.test/workspace",
              label: "Get the latest version",
            },
          },
        ]}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Get the latest version" }),
    );
    // A toast link leaves for an external host: it must not take the workspace's tab
    // with it, nor hand the opened page a handle back to this one.
    expect(open).toHaveBeenCalledWith(
      "https://downloads.example.test/workspace",
      "_blank",
      expect.stringContaining("noopener"),
    );
    expect(screen.getByText(/out of date/)).toBeInTheDocument();
    open.mockRestore();
  });

  /** Pins a plain message without a stray action; fails when an empty button renders. */
  it("renders a plain message with no stray action when the notification carries none", () => {
    render(
      <Notif
        notifications={[
          createNotificationFixture("notif-1", "Saved", "SUCCESS"),
        ]}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  /**
   * Suppression is total, not merely visual: nothing is rendered at all. A stack
   * that only styled itself invisible would leave its live region announcing
   * arrivals to a screen reader while the consumer believed it silenced.
   */
  it("renders nothing when hidden", () => {
    const { container } = render(
      <Notif
        hidden={true}
        notifications={[
          createNotificationFixture("notif-1", "Saved", "SUCCESS"),
        ]}
      />,
    );
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
    expect(container.firstChild).toBeNull();
  });
  /**
   * Pins the message's own element and the folded, copyable detail; fails when the detail spills or
   * cannot be copied.
   */
  it("keeps the message in its own wrapping element and folds a detail under it, copying it on demand", () => {
    // jsdom has no clipboard; the test lends one for the copy to land on.
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.resolve() },
      configurable: true,
    });
    const writeText = jest
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined);
    const detail =
      "TypeError: Cannot read properties of null (reading 'isAttributeUsed')\nat publicAPI.setMapperShaderParameters (https://viewer.example/viewer-extension.js:1:1)";
    render(
      <Notif
        notifications={[
          {
            ...createNotificationFixture(
              "notif-1",
              "The study viewer ran into a problem.",
              "ERROR",
            ),
            detail: {
              text: detail,
              label: "Technical details",
              copyLabel: "Copy",
            },
          },
          createNotificationFixture("notif-2", "Saved", "SUCCESS"),
        ]}
      />,
    );
    const message = screen.getByText("The study viewer ran into a problem.");
    expect(message.tagName).toBe("SPAN");
    expect(message.textContent).not.toContain("TypeError");
    const fold = screen.getByText("Technical details").closest("details");
    expect(fold).not.toHaveAttribute("open");
    expect(fold?.querySelector("pre")?.textContent).toBe(detail);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(detail);
    expect(
      screen.getByText("Saved").closest("div")?.querySelector("details"),
    ).toBeNull();
  });
  /**
   * Pins each toast on a class of its own, apart from the stack's. The stack is a column that
   * centres its toasts on the cross axis; a toast that shared its class took that column too and
   * centred its own action under a wrapped message («Reload the page» under two lines of text).
   * Fails when a toast is drawn with the stack's class again.
   */
  it("draws each toast with a class of its own, never the stack's", () => {
    render(
      <Notif
        notifications={[
          {
            ...createNotificationFixture("notif-1", "Reload needed", "WARNING"),
            command: { label: "Reload the page" },
          },
        ]}
      />,
    );
    const stack = screen.getByText("Reload needed").closest("[aria-live]");
    const toast = screen.getByText("Reload needed").parentElement;
    expect(toast).not.toBe(stack);
    expect(toast).toHaveClass("toast");
    expect(toast).not.toHaveClass("notif");
    expect(stack).toHaveClass("notif");
  });
});
