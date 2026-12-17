/**
 * The hover-hint engine — the dwell timing, and the single active hint the
 * status bar reads.
 *
 * Every non-obvious control in the workstation explains itself through this
 * engine instead of a native browser tooltip, which makes the timing
 * load-bearing in both directions. Arm too eagerly and hints strobe across the
 * bar as the pointer crosses a toolbar. Clear too late — the case that actually
 * bites — and the bar is describing a control the reader is no longer
 * pointing at, which is worse than saying nothing.
 *
 * So: the hint appears only after the FULL dwell, never a tick before;
 * disappearing is immediate and owes nothing to a timer; a dwell interrupted
 * before it completes produces nothing however long you then wait; and a rapid
 * move from one control to the next re-arms on the new one without the outgoing
 * control's late `pointerleave` cancelling it. Keyboard focus arms the same
 * path and blur clears it, so the explanations exist for a reader working
 * without a mouse.
 *
 * A control given no hint text opts out entirely: the hook attaches nothing, so
 * no hint can ever appear for it and nothing has to be suppressed downstream.
 *
 * Harness: fake timers throughout — every case is about what has or has not
 * happened at a given millisecond.
 */

import { fireEvent, render, screen, act } from "@testing-library/react";
import {
  HoverHintProvider,
  useHoverHint,
  HOVER_HINT_DWELL_MS,
} from "@/components/hoverHint";
import { ActiveHint, ACTIVE_HINT_TESTID } from "@/test/activeHint";

/**
 * A control that opts into the hint system by spreading the hook onto itself.
 *
 * @param props - `testId` of the button and its optional `hint`.
 * @returns The button with the hook's handlers spread on it.
 */
const Target = ({ testId, hint }: { testId: string; hint?: string }) => (
  <button data-testid={testId} {...useHoverHint(hint)}>
    {testId}
  </button>
);

/**
 * Renders whatever the status bar would currently be showing.
 *
 * @param props - The hints of the two targets; none when absent.
 * @returns The render result.
 */
const renderHarness = (props: { hintA?: string; hintB?: string }) =>
  render(
    <HoverHintProvider>
      <Target testId={"a"} hint={props.hintA} />
      <Target testId={"b"} hint={props.hintB} />
      <ActiveHint />
    </HoverHintProvider>,
  );

/** The hint provider's dwell, leave, re-arm and focus timing. */
describe("HoverHintProvider timing", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  /** Pins the hint only after the full dwell; fails when it shows a tick early. */
  it("shows the hint only after the full 500ms dwell, not a tick before", () => {
    renderHarness({ hintA: "Undo the last change" });
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(499));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent("NONE");
    act(() => jest.advanceTimersByTime(1));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Undo the last change",
    );
  });

  /** Pins the hint hidden at once on leave; fails when it waits for a timer. */
  it("hides the hint immediately on leave, without waiting out any timer", () => {
    renderHarness({ hintA: "Undo the last change" });
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Undo the last change",
    );
    act(() => fireEvent.pointerLeave(screen.getByTestId("a")));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent("NONE");
  });

  /** Pins a pending hint cancelled by an early leave; fails when it still shows. */
  it("cancels a pending hint when the pointer leaves before the dwell elapses", () => {
    renderHarness({ hintA: "Undo the last change" });
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS - 10));
    act(() => fireEvent.pointerLeave(screen.getByTestId("a")));
    act(() => jest.advanceTimersByTime(1000));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent("NONE");
  });

  /** Pins the latest target winning a quick move; fails when the first target's hint shows. */
  it("re-arms on a rapid target-to-target move so the latest target wins", () => {
    renderHarness({ hintA: "Hint A", hintB: "Hint B" });
    // Dwell partway on A, then move onto B before A's dwell completes.
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(400));
    fireEvent.pointerEnter(screen.getByTestId("b"));
    // A's leave arrives AFTER B has armed; it must not cancel B's fresh dwell.
    act(() => fireEvent.pointerLeave(screen.getByTestId("a")));
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent("Hint B");
  });

  /** Pins focus arming and blur clearing; fails when the keyboard gets no hint. */
  it("also arms on keyboard focus and clears on blur", () => {
    renderHarness({ hintA: "Undo the last change" });
    fireEvent.focus(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Undo the last change",
    );
    act(() => fireEvent.blur(screen.getByTestId("a")));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent("NONE");
  });
});

/** The hook without hint text. */
describe("useHoverHint with no hint text", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** Pins no handlers and no hint without text; fails when an empty hint is armed. */
  it("is a no-op: spreading it attaches no handlers and never shows a hint", () => {
    renderHarness({ hintA: undefined });
    const target = screen.getByTestId("a");
    fireEvent.pointerEnter(target);
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS * 2));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent("NONE");
  });
});

/**
 * A target removed while its hint is up (a menu closed by Escape) never gets a leave; its
 * hint must not stay in the status bar for whatever the reader points at next.
 */
describe("a target that goes away", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /**
   * Pins that an unmounted target takes its hint with it; fails when the hint outlives the control.
   */
  it("takes its hint with it", () => {
    const view = render(
      <HoverHintProvider>
        <Target testId={"a"} hint={"Reject is unavailable here"} />
        <ActiveHint />
      </HoverHintProvider>,
    );
    fireEvent.pointerEnter(screen.getByTestId("a"));
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Reject is unavailable here",
    );
    view.rerender(
      <HoverHintProvider>
        <ActiveHint />
      </HoverHintProvider>,
    );
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent("NONE");
  });
});

/**
 * Elements without a component of their own (table cells, chips drawn in a loop) carry their hint
 * as `data-hint`, caught by the provider's delegated listener. Breaks when such an element falls
 * back to nothing (the hint never shows), when the hint outlives the pointer leaving it, or when a
 * hint meant for cut text shows while the text is whole.
 */
describe("HoverHintProvider data-hint attribute", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  /** Pins the delegated path: dwell shows it, moving inside keeps it, leaving clears it. */
  it("shows an element's data-hint after the dwell and clears it on leave", () => {
    render(
      <HoverHintProvider>
        <span data-testid={"cell"} data-hint={"Received at 09:12"}>
          <b data-testid={"inner"}>{"3h"}</b>
        </span>
        <ActiveHint />
      </HoverHintProvider>,
    );
    fireEvent.pointerOver(screen.getByTestId("inner"));
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Received at 09:12",
    );
    act(() => {
      screen.getByTestId("inner").dispatchEvent(
        new MouseEvent("pointerout", {
          bubbles: true,
          relatedTarget: screen.getByTestId("cell"),
        }),
      );
    });
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "Received at 09:12",
    );
    act(() => {
      screen.getByTestId("cell").dispatchEvent(
        new MouseEvent("pointerout", {
          bubbles: true,
          relatedTarget: document.body,
        }),
      );
    });
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent("NONE");
  });

  /** Pins `data-hint-clipped`: whole text gives no hint, cut text gives one. */
  it("shows a clipped-only hint just while the text overflows its box", () => {
    render(
      <HoverHintProvider>
        <span
          data-testid={"line"}
          data-hint={"MRI lumbar spine WO contrast"}
          data-hint-clipped={""}
        >
          {"MRI lumbar spine WO contrast"}
        </span>
        <ActiveHint />
      </HoverHintProvider>,
    );
    const line = screen.getByTestId("line");
    fireEvent.pointerOver(line);
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent("NONE");
    act(() => {
      line.dispatchEvent(
        new MouseEvent("pointerout", {
          bubbles: true,
          relatedTarget: document.body,
        }),
      );
    });
    Object.defineProperty(line, "scrollWidth", {
      configurable: true,
      value: 300,
    });
    Object.defineProperty(line, "clientWidth", {
      configurable: true,
      value: 120,
    });
    fireEvent.pointerOver(line);
    act(() => jest.advanceTimersByTime(HOVER_HINT_DWELL_MS));
    expect(screen.getByTestId(ACTIVE_HINT_TESTID)).toHaveTextContent(
      "MRI lumbar spine WO contrast",
    );
  });
});
