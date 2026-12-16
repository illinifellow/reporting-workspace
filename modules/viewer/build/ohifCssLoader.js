/**
 * @file Webpack loader for the vendored OHIF stylesheets.
 *
 * Runs first in the CSS chain of every global `.css` file under `modules/viewer/ohif`. `@import`s are
 * inlined first (as OHIF's PostCSS setup does, so `url()`s resolve against the importing file). A file with
 * Tailwind directives (`@tailwind`, `@apply`, `theme()`) is compiled by Tailwind with the viewer's
 * Tailwind config (`tailwind.config.js` here: OHIF's presets and reset); then every file has its
 * `rem` lengths drawn at OHIF's own root size (`remToPx.js`) and is scoped to the viewer root by
 * `scopeCss.js`. The output is plain CSS for Next's loaders.
 *
 * Options: `scopeClass` - viewer root class without the dot (required); `rootFontSize` - OHIF's root
 * font size in px (required).
 */
const path = require("path");
const postcss = require("postcss");
const postcssImport = require("postcss-import");
const tailwindcss = require("tailwindcss");
const { createRemToPxPlugin } = require("./remToPx");
const { createScopePlugin } = require("./scopeCss");

const TAILWIND_CONFIG = path.join(__dirname, "tailwind.config.js");
const TAILWIND_DIRECTIVE = /@tailwind|@apply|theme\(/;

/**
 * @this {import("webpack").LoaderContext<{ scopeClass: string }>}
 * @param {string} source - The stylesheet source.
 * @returns {void} Answers through the async callback: the transformed CSS and its source map, or the
 *   PostCSS error naming the file.
 */
module.exports = function ohifCssLoader(source) {
  const callback = this.async();
  const { scopeClass, rootFontSize } = this.getOptions();
  const plugins = [
    postcssImport(),
    ...(TAILWIND_DIRECTIVE.test(source) ? [tailwindcss(TAILWIND_CONFIG)] : []),
    createRemToPxPlugin({ rootPx: rootFontSize }),
    createScopePlugin({ scopeClass }),
  ];
  postcss(plugins)
    .process(source, {
      from: this.resourcePath,
      to: this.resourcePath,
      map: { inline: false, annotation: false },
    })
    .then((result) => {
      result.messages.forEach((message) => {
        if (message.type === "dependency") this.addDependency(message.file);
        if (message.type === "dir-dependency")
          this.addContextDependency(message.dir);
      });
      callback(null, result.css, result.map.toJSON());
    })
    .catch((error) =>
      callback(
        new Error(`OHIF CSS failed in ${this.resourcePath}: ${error.message}`),
      ),
    );
};
