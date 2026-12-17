/**
 * @file The box that stops a control resizing itself.
 *
 * WHAT IT GUARDS. A control that renames itself — a two-step confirmation, a toggle
 * naming its state, an action settling into a message — changes width with its
 * label. On a settings row the control sits at the trailing edge, so that width
 * change moves the control out from under the pointer between the two clicks of a
 * confirmation and reflows the text beside it. This component's entire job is to
 * make the box as wide as the widest state before any of them is shown.
 *
 * WHY THE CASES LOOK THE WAY THEY DO. The reservation is invisible, and jsdom has no
 * layout, so nothing here can measure a pixel — and measuring one would test the
 * browser rather than the component. What CAN be asserted is the mechanism the width
 * comes from: every state's rendering is in the document, always, whichever one is
 * current. If that holds, the grid cell is sized against all of them; if it stops
 * holding, the reservation is gone and no assertion about pixels would have told us
 * sooner.
 *
 * THE SECOND PROMISE is that the reservation costs nothing to a reader who cannot
 * see it. The copies are laid out and nothing else: absent from the accessibility
 * tree, so a screen reader announces one button rather than four, and unreachable by
 * keyboard, so a hidden copy of a destructive action cannot be tabbed to and pressed.
 * A version of this component that reserved the width correctly and left the copies
 * exposed would look identical on screen and be worse than the defect it fixes.
 */

import { render, screen } from "@testing-library/react";
import SizeReserve from "@/components/sizereserve";

/** The size reserve keeps one width across states. */
describe("SizeReserve", () => {
  /**
   * BEHAVIOUR PINNED: the contents of the box are the same in every state, so the
   * width it takes is the same in every state.
   *
   * DEFECT GUARDED: a control that renders only its current state and therefore
   * resizes as the state changes — the original defect, and the one a reservation
   * that quietly stopped reserving would bring straight back.
   */
  it("keeps every state in the document whichever one is current, so the box cannot change size", () => {
    const states = {
      idle: <button>Clear saved data</button>,
      confirm: <button>Confirm — deletes saved drafts</button>,
      done: <span>Saved reporting data cleared</span>,
    };
    const { rerender, container } = render(
      <SizeReserve activeKey={"idle"} states={states} />,
    );
    const contentsWhileIdle = container.textContent;
    rerender(<SizeReserve activeKey={"confirm"} states={states} />);
    expect(container.textContent).toBe(contentsWhileIdle);
    rerender(<SizeReserve activeKey={"done"} states={states} />);
    expect(container.textContent).toBe(contentsWhileIdle);
  });

  /**
   * BEHAVIOUR PINNED: exactly one state is presented to the reader, and it is the
   * current one.
   *
   * DEFECT GUARDED: a reservation that leaks — four buttons announced where the
   * screen shows one, and three of them offering actions the reader cannot see. The
   * assertion is by ROLE, which is resolved against the accessibility tree, so it
   * fails the moment the hidden copies stop being hidden from it.
   */
  it("presents only the current state, so the copies are never announced or reachable", () => {
    const states = {
      idle: <button>Clear saved data</button>,
      confirm: <button>Confirm — deletes saved drafts</button>,
    };
    const { rerender } = render(
      <SizeReserve activeKey={"idle"} states={states} />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Clear saved data" }),
    ).toBeInTheDocument();

    rerender(<SizeReserve activeKey={"confirm"} states={states} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Confirm/ })).toBeInTheDocument();
  });
});
