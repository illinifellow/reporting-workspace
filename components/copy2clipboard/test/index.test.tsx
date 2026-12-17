/**
 * The copyable token: an accession or a UID shown shortened while the full value goes to the
 * clipboard. Two things are guarded.
 *
 * FIRST, THE FULL VALUE IS COPIED, NOT WHAT IS DISPLAYED: a truncated UID pasted into a ticket
 * points at nothing, and the reader cannot notice because the token on screen looked right.
 *
 * SECOND, A COPY THAT DID NOT HAPPEN IS NEVER ACKNOWLEDGED: the tick appears only once the write
 * resolves. Both refusal shapes are exercised (the API missing, the API rejecting), and the
 * refusal must reach the consumer through `onCopyFailed`.
 *
 * Harness: the hint tests run on fake timers because the hint shows after a dwell; each restores
 * real timers in a `finally`.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import Copy2Clipboard from "@/components/copy2clipboard";
import { HoverHintProvider, HOVER_HINT_DWELL_MS } from "@/components/hoverHint";
import { ActiveHint, ACTIVE_HINT_TESTID } from "@/test/activeHint";

/** The writer a consumer hands in: the browser's own API, a refusal becomes a rejection. */
const writeToClipboard = async (text: string) =>
  navigator.clipboard.writeText(text);

beforeEach(() => {
  Object.assign(navigator, {
    clipboard: { writeText: jest.fn().mockResolvedValue(undefined) },
  });
});

/** Copying, its hint and its failure report. */
describe("Copy2Clipboard", () => {
  /** Pins the copied text and the button name; fails when other text is copied. */
  it("copies the given text", async () => {
    render(
      <Copy2Clipboard
        text={"ACC-100"}
        copyAriaLabel={"Copy ACC-100"}
        writeToClipboard={writeToClipboard}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Copy ACC-100" }),
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByText("ACC-100"));
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("ACC-100");
  });

  /** Pins the full payload copied with no native title; fails when the short text is copied. */
  it("copies the full payload and sets no native title when `full` is given", async () => {
    render(
      <Copy2Clipboard
        text={"e3f5"}
        full={"version-e3f5-1234-5678"}
        copyAriaLabel={"Copy version-e3f5-1234-5678"}
        writeToClipboard={writeToClipboard}
      />,
    );
    const token = screen.getByText("e3f5");
    await act(async () => {
      fireEvent.click(token);
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      "version-e3f5-1234-5678",
    );
    expect(token).not.toHaveAttribute("title");
  });

  /** Pins the payload in the status bar after the dwell; fails when it never shows. */
  it("shows the full payload in the status bar after the dwell", () => {
    jest.useFakeTimers();
    try {
      render(
        <HoverHintProvider>
          <Copy2Clipboard
            text={"e3f5"}
            full={"version-e3f5-1234-5678"}
            copyAriaLabel={"Copy version-e3f5-1234-5678"}
            writeToClipboard={writeToClipboard}
          />
          <ActiveHint />
        </HoverHintProvider>,
      );
      fireEvent.pointerEnter(screen.getByText("e3f5"));
      act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
      expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
        "version-e3f5-1234-5678",
      );
    } finally {
      act(() => jest.runOnlyPendingTimers());
      jest.useRealTimers();
    }
  });

  /** Pins a caller's hint over the payload; fails when the payload wins. */
  it("prefers the caller's hint over the payload", () => {
    jest.useFakeTimers();
    try {
      render(
        <HoverHintProvider>
          <Copy2Clipboard
            text={"1.2.3"}
            full={"1.2.3.4.5.6.7.8.9"}
            hint={"Copy the study UID"}
            copyAriaLabel={"Copy 1.2.3.4.5.6.7.8.9"}
            writeToClipboard={writeToClipboard}
          />
          <ActiveHint />
        </HoverHintProvider>,
      );
      fireEvent.pointerEnter(screen.getByText("1.2.3"));
      act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
      expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
        "Copy the study UID",
      );
    } finally {
      act(() => jest.runOnlyPendingTimers());
      jest.useRealTimers();
    }
  });

  /**
   * Captures the look of a confirmed copy, then requires both refusal shapes to look different;
   * fails the moment the tick shows regardless of the outcome.
   */
  it("never shows the copied confirmation when the copy did not happen", async () => {
    const originalClipboard = navigator.clipboard;
    render(
      <Copy2Clipboard
        text={"ACC-OK"}
        copyAriaLabel={"Copy ACC-OK"}
        writeToClipboard={writeToClipboard}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("ACC-OK"));
    });
    const confirmedLook = screen.getByRole("button", {
      name: "Copy ACC-OK",
    }).className;
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("ACC-OK");

    Object.assign(navigator, { clipboard: undefined });
    render(
      <Copy2Clipboard
        text={"ACC-GONE"}
        copyAriaLabel={"Copy ACC-GONE"}
        writeToClipboard={writeToClipboard}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("ACC-GONE"));
    });
    expect(
      screen.getByRole("button", { name: "Copy ACC-GONE" }).className,
    ).not.toBe(confirmedLook);

    Object.assign(navigator, { clipboard: originalClipboard });
    (navigator.clipboard.writeText as jest.Mock).mockRejectedValueOnce(
      new Error("denied"),
    );
    render(
      <Copy2Clipboard
        text={"ACC-DENIED"}
        copyAriaLabel={"Copy ACC-DENIED"}
        writeToClipboard={writeToClipboard}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("ACC-DENIED"));
    });
    expect(
      screen.getByRole("button", { name: "Copy ACC-DENIED" }).className,
    ).not.toBe(confirmedLook);
  });

  /** Pins `onCopyFailed` on a refusal; fails when the refusal is swallowed. */
  it("tells the consumer when the clipboard refused", async () => {
    const onCopyFailed = jest.fn();
    (navigator.clipboard.writeText as jest.Mock).mockRejectedValueOnce(
      new Error("denied"),
    );
    render(
      <Copy2Clipboard
        text={"ACC-DENIED"}
        copyAriaLabel={"Copy ACC-DENIED"}
        writeToClipboard={writeToClipboard}
        onCopyFailed={onCopyFailed}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("ACC-DENIED"));
    });
    expect(onCopyFailed).toHaveBeenCalledTimes(1);
  });

  /** Pins silence on success; fails when a success is reported as a failure. */
  it("reports no failure when the copy succeeded", async () => {
    const onCopyFailed = jest.fn();
    render(
      <Copy2Clipboard
        text={"ACC-FINE"}
        copyAriaLabel={"Copy ACC-FINE"}
        writeToClipboard={writeToClipboard}
        onCopyFailed={onCopyFailed}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("ACC-FINE"));
    });
    expect(onCopyFailed).not.toHaveBeenCalled();
  });

  /** Pins the glyph after the text by default and before it on request. */
  it("puts the glyph after the text by default and before it on request", () => {
    const { container, rerender } = render(
      <Copy2Clipboard
        text={"01/03/2026"}
        copyAriaLabel={"Copy 01/03/2026"}
        writeToClipboard={writeToClipboard}
      />,
    );
    const button = container.querySelector("button") as HTMLButtonElement;
    expect(button.className).not.toContain("_iconStart");
    rerender(
      <Copy2Clipboard
        text={"01/03/2026"}
        copyAriaLabel={"Copy 01/03/2026"}
        writeToClipboard={writeToClipboard}
        iconSide={"start"}
      />,
    );
    expect(button.className).toContain("_iconStart");
  });
});
