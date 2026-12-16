/**
 * OHIF stylesheet root size: OHIF's `rem` lengths must measure as in its own 16 px document, not at
 * the host page's smaller root. Breaks if the embedded viewer's paddings, gaps and fonts shrink with
 * the host's root, or if other units are rewritten.
 */
import postcss from "postcss";
import { createRemToPxPlugin, remToPx } from "@/modules/viewer/build/remToPx";

describe("remToPx", () => {
  it("draws every rem at OHIF's root size, keeping other units", () => {
    expect(remToPx("calc(0.5rem + 2px) -0.25rem 1em 3rem", 16)).toBe(
      "calc(8px + 2px) -4px 1em 48px",
    );
  });

  it("leaves words that merely contain rem alone", () => {
    expect(remToPx("var(--premium)", 16)).toBe("var(--premium)");
  });

  it("rewrites the declarations of a stylesheet and nothing else", () => {
    const css = postcss([createRemToPxPlugin({ rootPx: 16 })]).process(
      ".p-2 { padding: 0.5rem; } .rem-label { width: 10px; }",
      { from: undefined },
    ).css;
    expect(css).toBe(".p-2 { padding: 8px; } .rem-label { width: 10px; }");
  });

  it("refuses a missing root size", () => {
    expect(() => createRemToPxPlugin({ rootPx: 0 })).toThrow(/positive rootPx/);
  });
});
