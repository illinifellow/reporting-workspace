/**
 * @file Tailwind configuration of the embedded OHIF viewer.
 *
 * OHIF's app configuration (its `@ohif/ui` and `@ohif/ui-next` presets and theme), as OHIF builds it, with two embedding
 * differences: the content globs cover only the vendored sources, and preflight is off so Tailwind's
 * reset never reaches the host page (the scoping of the remaining base rules is `scopeCss.js`).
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
  corePlugins: { preflight: false },
};
