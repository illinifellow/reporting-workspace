/**
 * Native browser tooltips are replaced product-wide by the status-bar hover
 * hint, and the segment bar is the likeliest holdout: the reserved "all" tab is
 * unshifted by the collection with a plain string label and no hint, which is
 * exactly the shape that would fall through to a `title` attribute. A native
 * tooltip reappearing here is not cosmetic — it floats over the worklist,
 * obscures the cards beneath it and cannot be dismissed or styled, and it
 * duplicates whatever the status bar is already saying.
 *
 * The fixture therefore carries both shapes on purpose: a hint-less string tab
 * and a hinted one. The second guarantee is that the visible label remains each
 * tab's accessible name, so removing `title` did not leave a tab that a screen
 * reader announces as nothing.
 */

import { render, screen } from "@testing-library/react";
import SegmentTabs, {
  type CollectionSegmentTab,
} from "@/components/segmentTabs";

/** Segment tabs explain through the hint lane, never a native title. */
describe("SegmentTabs native-title invariant", () => {
  const segments: CollectionSegmentTab[] = [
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
