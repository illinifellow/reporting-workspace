/**
 * @file Dismiss on outside: a press outside every surface closes, one inside, on an ignored
 * control or beyond the region does not. Breaks when a sheet stays open on an outside press,
 * closes on a press in its own box or a portalled floater, or a toggle closes and reopens it.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import {
  SURFACE_MARK,
  SURFACE_SELECTOR,
  useDismissOnOutside,
} from "@/components/dismiss";

/** A region with two surfaces, a gap between them, a toggle and, outside it, a floater. */
const Sheet = ({
  onDismiss,
  enabled = true,
}: {
  onDismiss: () => void;
  enabled?: boolean;
}) => {
  const region = useRef<HTMLDivElement>(null);
  useDismissOnOutside(
    () => region.current?.querySelectorAll(SURFACE_SELECTOR) ?? [],
    onDismiss,
    { enabled, within: () => region.current, ignore: "[data-toggle]" },
  );
  return (
    <>
      <div ref={region}>
        <nav {...SURFACE_MARK} data-testid={"nav"}>
          <button type={"button"}>{"Today"}</button>
        </nav>
        <span data-testid={"gap"} />
        <section {...SURFACE_MARK} data-testid={"pane"} />
        <button type={"button"} data-toggle={true} data-testid={"toggle"} />
        <button type={"button"} data-testid={"other"} />
      </div>
      <div data-testid={"floater"} />
    </>
  );
};

const press = (testId: string) =>
  fireEvent.pointerDown(screen.getByTestId(testId));

test("a press in the gap or on another control closes", () => {
  const onDismiss = jest.fn();
  render(<Sheet onDismiss={onDismiss} />);
  press("gap");
  press("other");
  expect(onDismiss).toHaveBeenCalledTimes(2);
});

test("a press inside a surface, on the toggle or in a floater beyond the region keeps it open", () => {
  const onDismiss = jest.fn();
  render(<Sheet onDismiss={onDismiss} />);
  fireEvent.pointerDown(screen.getByText("Today"));
  press("pane");
  press("toggle");
  press("floater");
  expect(onDismiss).not.toHaveBeenCalled();
});

test("a press that stops bubbling still closes, since the listener captures", () => {
  const onDismiss = jest.fn();
  render(<Sheet onDismiss={onDismiss} />);
  screen
    .getByTestId("other")
    .addEventListener("pointerdown", (event) => event.stopPropagation());
  press("other");
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

test("a closed sheet does not listen", () => {
  const onDismiss = jest.fn();
  render(<Sheet onDismiss={onDismiss} enabled={false} />);
  press("gap");
  expect(onDismiss).not.toHaveBeenCalled();
});
