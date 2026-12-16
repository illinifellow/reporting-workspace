/**
 * @file Draws the embedded OHIF at the root size it is written for.
 *
 * A PostCSS plugin for the vendored OHIF CSS (`modules/viewer/ohif`). OHIF's Tailwind utilities size
 * in `rem` against its own document's 16 px root; embedded, `rem` reads the host page's root, which
 * is smaller, and every padding, gap and font of the viewer would shrink with it. Each `rem` in a
 * declaration value becomes `px` at OHIF's root size, so the viewer measures as it does standalone.
 * Plain CommonJS: the webpack loader and the unit tests both load it.
 */

/** A number followed by `rem`, not part of a longer word. */
const REM = /(-?\d*\.?\d+)rem\b/g;

/**
 * Rewrites the `rem` lengths of one declaration value.
 *
 * @param {string} value - A declaration value, e.g. `calc(0.5rem + 2px)`.
 * @param {number} rootPx - OHIF's root font size in px.
 * @returns {string} The value with each `<n>rem` written as `<n * rootPx>px`; other units untouched.
 */
const remToPx = (value, rootPx) =>
  value.replace(REM, (_, amount) => `${Number(amount) * rootPx}px`);

/**
 * Builds the plugin.
 *
 * @param {{ rootPx: number }} options - `rootPx`: OHIF's root font size in px.
 * @returns {import("postcss").Plugin} The plugin; it rewrites declaration values in place.
 * @throws {Error} When `rootPx` is not a positive number.
 */
const createRemToPxPlugin = ({ rootPx }) => {
  if (!(typeof rootPx === "number" && rootPx > 0))
    throw new Error(
      `remToPx: expected a positive rootPx, received ${JSON.stringify(rootPx)}`,
    );
  return {
    postcssPlugin: "ohif-rem-to-px",
    Declaration(declaration) {
      if (declaration.value.includes("rem"))
        declaration.value = remToPx(declaration.value, rootPx);
    },
  };
};
createRemToPxPlugin.postcss = true;

module.exports = { createRemToPxPlugin, remToPx };
