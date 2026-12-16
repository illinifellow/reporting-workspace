/**
 * FilterChips: no chip carries a native `title` (the hover hint explains instead), and the visible
 * text stays each chip's accessible name. Breaks when a browser tooltip returns over the list or
 * a chip is announced as nothing.
 */
import { render, screen } from "@testing-library/react";
import FilterChips, { type FilterChip } from "@/components/filterchips";

const CHIPS: FilterChip[] = [
  { key: "all", text: "All", tone: "neutral", count: 5 },
  {
    key: "open",
    text: "In progress",
    tone: "progress",
    count: 2,
    hint: "Studies being read.",
  },
];

describe("FilterChips", () => {
  it("puts no native title on any chip, hinted or not", () => {
    render(
      <FilterChips chips={CHIPS} selectedKeys={["all"]} onPick={() => {}} />,
    );
    const chips = screen.getAllByRole("tab");
    expect(chips).toHaveLength(2);
    chips.forEach((chip) => expect(chip.getAttribute("title")).toBeNull());
  });

  it("names each chip by its visible text", () => {
    render(
      <FilterChips chips={CHIPS} selectedKeys={["all"]} onPick={() => {}} />,
    );
    expect(screen.getByRole("tab", { name: /All/ })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /In progress/ }),
    ).toBeInTheDocument();
  });
});
