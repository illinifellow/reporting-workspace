/**
 * @file components/segmentTabs: tabs explain themselves through the dwell hint, never a native
 * `title`, and keep the visible label as their accessible name.
 *
 * A native tooltip would float over the list, could not be dismissed and would repeat the status
 * bar. The fixture carries a hint-less string tab (the shape most likely to fall back to `title`)
 * and a hinted one.
 */

import { render, screen } from "@testing-library/react";
import SegmentTabs, { type SegmentTab } from "@/components/segmentTabs";

/** Segment tabs explain through the hint lane, never a native title. */
describe("SegmentTabs native-title invariant", () => {
  const segments: SegmentTab[] = [
    { key: "__all__", label: "All", accent: "neutral", count: 5 },
    {
      key: "in_progress",
      label: "In progress",
      accent: "progress",
      count: 2,
      hint: "Studies you are currently working on.",
    },
  ];
  /** Pins no `title` on any tab; fails when a native tooltip appears. */
  it("emits no native title on any tab, including a string-labelled all tab with no hint", () => {
    render(
      <SegmentTabs
        segments={segments}
        activeKeys={["__all__"]}
        onSelect={() => {}}
      />,
    );
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    tabs.forEach((tab) => expect(tab.getAttribute("title")).toBeNull());
  });
  /** Pins the visible label as each tab's name; fails when the name differs. */
  it("keeps the visible label as each tab's accessible name", () => {
    render(
      <SegmentTabs
        segments={segments}
        activeKeys={["__all__"]}
        onSelect={() => {}}
      />,
    );
    expect(screen.getByRole("tab", { name: /All/ })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /In progress/ }),
    ).toBeInTheDocument();
  });
});

describe("SegmentTabs selection", () => {
  /** Pins the chosen tab and the select call; fails when a press is lost or the state is wrong. */
  it("marks the chosen tab and reports a press", () => {
    const onSelect = jest.fn();
    render(
      <SegmentTabs
        segments={[
          { key: "a", label: "A", accent: "info", count: 1 },
          { key: "b", label: "B", accent: "success", count: null },
        ]}
        activeKeys={["a"]}
        onSelect={onSelect}
      />,
    );
    expect(screen.getByRole("tab", { name: /A/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    screen.getByRole("tab", { name: "B" }).click();
    expect(onSelect).toHaveBeenCalledWith("b");
  });
});

describe("SegmentTabs variants", () => {
  /** Pins the calm form only on request; fails when the tone chips lose or gain it unasked. */
  it("draws the calm form only when asked", () => {
    const segments = [
      { key: "a", label: "A", accent: "info" as const, count: 1 },
    ];
    const { rerender } = render(
      <SegmentTabs segments={segments} activeKeys={[]} onSelect={() => {}} />,
    );
    expect(screen.getByRole("tablist")).not.toHaveClass("_calm");
    rerender(
      <SegmentTabs
        segments={segments}
        activeKeys={[]}
        onSelect={() => {}}
        variant={"calm"}
      />,
    );
    expect(screen.getByRole("tablist")).toHaveClass("_calm");
  });
});
