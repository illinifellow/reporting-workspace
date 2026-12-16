/**
 * Dwell hints: shown after the full delay and not a tick before, hidden at once on leave, a
 * pending hint cancelled by an early leave, the newest element winning a quick move, focus and
 * blur behaving like enter and leave, no handlers without text, and an unmounted element taking
 * its hint away. Breaks when hints flash on a passing pointer or linger after their element.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  DwellHintProvider,
  DWELL_HINT_DELAY_MS,
  useDwellHint,
} from "@/components/dwellhint";
import { ActiveHint, ACTIVE_HINT_TESTID } from "@/test/activeHint";

const Target = ({ id, hint }: { id: string; hint?: string }) => (
  <button data-testid={id} {...useDwellHint(hint)}>
    {id}
  </button>
);

const shown = () => screen.getByTestId(ACTIVE_HINT_TESTID);

const harness = (hintA?: string, hintB?: string) =>
  render(
    <DwellHintProvider>
      <Target id={"a"} hint={hintA} />
      <Target id={"b"} hint={hintB} />
      <ActiveHint />
    </DwellHintProvider>,
  );

describe("dwell hints", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  it("shows after the full delay and not before", () => {
    harness("Undo");
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(DWELL_HINT_DELAY_MS - 1));
    expect(shown()).toHaveTextContent("NONE");
    act(() => jest.advanceTimersByTime(1));
    expect(shown()).toHaveTextContent("Undo");
  });

  it("hides at once on leave", () => {
    harness("Undo");
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(DWELL_HINT_DELAY_MS));
    act(() => fireEvent.pointerLeave(screen.getByTestId("a")));
    expect(shown()).toHaveTextContent("NONE");
  });

  it("cancels a pending hint on an early leave", () => {
    harness("Undo");
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(DWELL_HINT_DELAY_MS - 10));
    act(() => fireEvent.pointerLeave(screen.getByTestId("a")));
    act(() => jest.advanceTimersByTime(1000));
    expect(shown()).toHaveTextContent("NONE");
  });

  it("lets the newest element win a quick move", () => {
    harness("Hint A", "Hint B");
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(400));
    fireEvent.pointerEnter(screen.getByTestId("b"));
    act(() => fireEvent.pointerLeave(screen.getByTestId("a")));
    act(() => jest.advanceTimersByTime(DWELL_HINT_DELAY_MS));
    expect(shown()).toHaveTextContent("Hint B");
  });

  it("arms on focus and clears on blur", () => {
    harness("Undo");
    fireEvent.focus(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(DWELL_HINT_DELAY_MS));
    expect(shown()).toHaveTextContent("Undo");
    act(() => fireEvent.blur(screen.getByTestId("a")));
    expect(shown()).toHaveTextContent("NONE");
  });

  it("does nothing without hint text", () => {
    harness();
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(DWELL_HINT_DELAY_MS * 2));
    expect(shown()).toHaveTextContent("NONE");
  });

  it("takes the hint away with its element", () => {
    const view = render(
      <DwellHintProvider>
        <Target id={"a"} hint={"Unavailable here"} />
        <ActiveHint />
      </DwellHintProvider>,
    );
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(DWELL_HINT_DELAY_MS));
    expect(shown()).toHaveTextContent("Unavailable here");
    view.rerender(
      <DwellHintProvider>
        <ActiveHint />
      </DwellHintProvider>,
    );
    expect(shown()).toHaveTextContent("NONE");
  });
});
