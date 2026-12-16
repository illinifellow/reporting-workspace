/**
 * OHIF stylesheet scoping: page-wide OHIF rules must reach only the viewer root, while class rules
 * and custom-property tokens stay global for OHIF's portalled popovers. Breaks if OHIF styles leak
 * into the host page (body, inputs, headings) or if portalled OHIF content loses its tokens.
 */
import postcss from "postcss";
import {
  createScopePlugin,
  scopeSelector,
} from "@/modules/viewer/build/scopeCss";

const scope = (css: string) =>
  postcss([createScopePlugin({ scopeClass: "ohifViewer" })]).process(css, {
    from: undefined,
  }).css;

describe("scopeSelector", () => {
  it("turns the page into the root and prefixes element selectors", () => {
    expect(scopeSelector("body", "ohifViewer")).toBe(".ohifViewer");
    expect(scopeSelector("html.dark", "ohifViewer")).toBe(".ohifViewer.dark");
    expect(scopeSelector("input[type='number']", "ohifViewer")).toBe(
      ".ohifViewer input[type='number']",
    );
    expect(scopeSelector("*", "ohifViewer")).toBe(".ohifViewer *");
  });

  it("keeps class-led selectors", () => {
    expect(scopeSelector(".ohif-scrollbar:hover", "ohifViewer")).toBe(
      ".ohif-scrollbar:hover",
    );
  });
});

describe("scope plugin", () => {
  it("scopes declarations, keeps token-only rules, keyframes and font faces", () => {
    const out = scope(
      ":root{--primary:1 2% 3%}body{margin:0}h2,.row{color:red}" +
        "@keyframes spin{from{opacity:0}to{opacity:1}}@font-face{font-family:x;src:url(a.woff2)}",
    );
    expect(out).toContain(":root{--primary:1 2% 3%}");
    expect(out).toContain(".ohifViewer{margin:0}");
    expect(out).toContain(".ohifViewer h2,.row{color:red}");
    expect(out).toContain("from{opacity:0}");
    expect(out).toContain("@font-face{font-family:x");
  });

  it("refuses a scope class that is not a plain class name", () => {
    expect(() => createScopePlugin({ scopeClass: ".bad name" })).toThrow(
      /plain class name/,
    );
  });
});
