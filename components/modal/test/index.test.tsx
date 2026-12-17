/**
 * The shared modal, and the first thing it must get right is that CLOSED MEANS
 * ABSENT: nothing rendered at all. A modal that merely hides still holds focus and
 * still covers the pane beneath it with an invisible scrim, which reads to the
 * reader as a pane that has stopped accepting clicks.
 *
 * The dismissal routes are pinned separately because they are separate code paths
 * and each has its own failure: Escape, and a press on the overlay outside the
 * content. Against them stands the case that must NOT close — a press on the
 * content itself. Without that guard, a press that begins inside the dialog and
 * drifts outward tears the dialog down mid-interaction, discarding whatever it was
 * confirming.
 *
 * The modal is controlled: it reports the intent and never closes itself. The
 * harness below is the consumer half of that contract, holding `open` in state so
 * the last test can prove the dialog leaves the DOM once the consumer acts on
 * `onClose` — a modal that removed itself would drift out of step with the state
 * its consumer still believes in.
 */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import Modal from "@/components/modal";

const ModalHarness = () => {
  const [open, setOpen] = useState(true);
  return (
    <Modal open={open} onClose={() => setOpen(false)} aria-label={"Harness"}>
      <p>Harness body</p>
    </Modal>
  );
};

/** The modal's rendering and its ways to close. */
describe("Modal", () => {
  /** Pins nothing rendered while closed; fails when a closed modal shows. */
  it("renders nothing while closed", () => {
    render(
      <Modal open={false} onClose={() => {}} aria-label={"x"}>
        <p>Body</p>
      </Modal>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Body")).not.toBeInTheDocument();
  });

  /** Pins the children inside a named dialog; fails when the dialog is missing. */
  it("renders children inside a dialog when open", () => {
    render(
      <Modal open onClose={() => {}} aria-label={"Test dialog"}>
        <p>Body</p>
      </Modal>,
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Body")).toBeInTheDocument();
  });

  /** Pins `onClose` on Escape; fails when Escape does nothing. */
  it("calls onClose on Escape", () => {
    const onClose = jest.fn();
    render(
      <Modal open onClose={onClose} aria-label={"x"}>
        <p>Body</p>
      </Modal>,
    );
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  /** Pins `onClose` on an overlay press; fails when the overlay does nothing. */
  it("calls onClose when the overlay is pressed", () => {
    const onClose = jest.fn();
    render(
      <Modal open onClose={onClose} aria-label={"x"}>
        <p>Body</p>
      </Modal>,
    );
    fireEvent.mouseDown(
      screen.getByRole("dialog").parentElement as HTMLElement,
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  /** Pins no close on a content press; fails when content closes the modal. */
  it("does not call onClose when content is pressed", () => {
    const onClose = jest.fn();
    render(
      <Modal open onClose={onClose} aria-label={"x"}>
        <button type={"button"}>Inside</button>
      </Modal>,
    );
    fireEvent.mouseDown(screen.getByRole("button", { name: "Inside" }));
    expect(onClose).not.toHaveBeenCalled();
  });

  /**
   * A dialog is a top-level surface, so nothing that happens inside it is an
   * interaction with the component that happened to render it.
   *
   * That is not automatic. `FloatingPortal` moves the dialog's DOM out of the
   * consumer's subtree, but React bubbles events through the COMPONENT tree, so
   * without containment every press inside the dialog — and every press on the
   * scrim — still reaches the consumer's own handlers. A clickable consumer then
   * acts on its own dialog: a clickable row closed its case whenever a dialog it
   * hosted was dismissed.
   *
   * The scrim is swept as well as the content, because the scrim is what a reader
   * presses to dismiss, and it is a child of the modal exactly like the content is.
   */
  it.each([
    ["the content", () => screen.getByRole("button", { name: "Inside" })],
    [
      "the scrim",
      () => screen.getByRole("dialog").parentElement as HTMLElement,
    ],
  ])(
    "keeps an interaction on %s from reaching the consumer's tree",
    (_area, target) => {
      const onHostEvent = jest.fn();
      render(
        <div
          onClick={onHostEvent}
          onDoubleClick={onHostEvent}
          onMouseDown={onHostEvent}
          onMouseUp={onHostEvent}
          onPointerDown={onHostEvent}
          onPointerUp={onHostEvent}
          onTouchStart={onHostEvent}
          onTouchEnd={onHostEvent}
          onContextMenu={onHostEvent}
          onKeyDown={onHostEvent}
          onKeyUp={onHostEvent}
          onFocus={onHostEvent}
        >
          <Modal open onClose={() => {}} aria-label={"x"}>
            <button type={"button"}>Inside</button>
          </Modal>
        </div>,
      );
      const element = target();
      // THE WHOLE SET, not a representative sample. A boundary that held the click
      // and leaked the long-press, the context menu, the keystroke or the focus is no
      // boundary — and that is exactly what the first version of it did.
      fireEvent.pointerDown(element);
      fireEvent.mouseDown(element);
      fireEvent.mouseUp(element);
      fireEvent.pointerUp(element);
      fireEvent.click(element);
      fireEvent.doubleClick(element);
      fireEvent.contextMenu(element);
      fireEvent.touchStart(element);
      fireEvent.touchEnd(element);
      fireEvent.keyDown(element, { key: "a" });
      fireEvent.keyUp(element, { key: "a" });
      fireEvent.focus(element);
      expect(onHostEvent).not.toHaveBeenCalled();
    },
  );

  /**
   * A header and a footer that stay put while the content moves. Both stand OUTSIDE the
   * scrolling box — that is what makes them stationary, and it is the whole of what this
   * test guards: a footer that is part of the content rides up out of sight with the list.
   *
   * The content is boxed separately inside the scroller so the scroller itself can stay
   * unpadded and draw its two edge casts across the panel's full width.
   *
   * What the arrangement is FOR cannot be seen here: jsdom has no layout, no sticky
   * resolution and no scroll timelines, so the casts are verified in a browser. What is
   * pinned here is the structure they rest on.
   */
  it("holds the header and the footer outside the scrolling body", () => {
    render(
      <Modal
        open
        onClose={() => {}}
        aria-label={"x"}
        header={<p>Head</p>}
        footer={<p>Foot</p>}
      >
        <p>Body</p>
      </Modal>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.children).toHaveLength(3);
    const [head, body, foot] = [...dialog.children] as HTMLElement[];
    // Above and below the scroller, in that order, so the reading order matches the screen.
    expect(within(head).getByText("Head")).toBeInTheDocument();
    expect(within(foot).getByText("Foot")).toBeInTheDocument();
    // Neither travels with the content.
    expect(within(body).getByText("Body")).toBeInTheDocument();
    expect(within(body).queryByText("Head")).not.toBeInTheDocument();
    expect(within(body).queryByText("Foot")).not.toBeInTheDocument();
    // The content sits in its own box inside the scroller, not directly in it.
    expect(within(body).getByText("Body").parentElement).not.toBe(body);
  });

  /**
   * A dialog that fills neither slot is the arrangement this component had before the
   * slots existed: one scrolling box holding everything. Nothing empty is rendered around
   * it, because an empty chrome row still carries the panel's inset and would open a gap
   * in every simple dialog in the product.
   */
  it("renders no chrome around the body when neither slot is filled", () => {
    render(
      <Modal open onClose={() => {}} aria-label={"x"}>
        <p>Body</p>
      </Modal>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.children).toHaveLength(1);
    expect(
      within(dialog.firstElementChild as HTMLElement).getByText("Body"),
    ).toBeInTheDocument();
  });

  /** Pins the dialog unmounted after the consumer closes it; fails when it lingers. */
  it("unmounts the dialog once the consumer closes it", async () => {
    render(<ModalHarness />);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  /** A modal that must be answered stays on Escape; fails when it slips away unanswered. */
  it("stays on Escape when not dismissible", () => {
    const onClose = jest.fn();
    render(
      <Modal open onClose={onClose} dismissible={false} aria-label={"x"}>
        <p>Body</p>
      </Modal>,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
});
