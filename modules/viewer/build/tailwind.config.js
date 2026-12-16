/**
 * @file Tailwind configuration of the embedded OHIF viewer.
 *
 * OHIF's app configuration (its `@ohif/ui` and `@ohif/ui-next` presets and theme, Tailwind's reset
 * included), as OHIF builds it; the content globs cover only the vendored sources and the extension.
 * Every rule, the reset too, reaches the viewer root only (`scopeCss.js`), never the host page.
 */
const path = require("path");

const OHIF_DIR = path.join(__dirname, "..", "ohif");

/** @type {import("tailwindcss").Config} */
module.exports = {
  presets: [require(path.join(OHIF_DIR, "platform/app/tailwind.config.js"))],
  content: [
    path.join(OHIF_DIR, "platform/*/src/**/*.{js,jsx,ts,tsx,css}"),
    path.join(OHIF_DIR, "extensions/*/src/**/*.{js,jsx,ts,tsx,css}"),
    path.join(OHIF_DIR, "modes/*/src/**/*.{js,jsx,ts,tsx,css}"),
    path.join(__dirname, "..", "..", "ohifext", "**/*.{ts,tsx}"),
  ],
};
