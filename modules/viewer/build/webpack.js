/**
 * @file Webpack settings that build the vendored OHIF viewer inside the Next app.
 *
 * `next.config.js` calls `applyViewerWebpack` from its `webpack` hook. What it settles:
 * - `@ohif/*` resolves to the vendored sources in `modules/viewer/ohif` (each package's `module`
 *   entry), `@ohif/app` to the side-effect-free `modules/viewer/ohifApp.ts`, and OHIF's app-level
 *   aliases (`@state`, `@routes`, `@components`, `@hooks`) to the vendored app;
 * - OHIF's global stylesheets load from OHIF's own components: Next's global-CSS rule is cloned for
 *   the vendored folder (Next allows global CSS only from `_app` or `node_modules`), with
 *   `ohifCssLoader.js` (Tailwind, `rem` at OHIF's root size, scoping to the viewer root) first in
 *   its chain;
 * - OHIF's PNG imports are plain asset URLs, as OHIF expects, instead of Next's image objects;
 * - the Node built-ins the Emscripten codecs mention are empty in the browser bundle.
 * Workers and wasm of the DICOM image loader and the codecs use webpack's own
 * `new Worker(new URL(...))` / `new URL(..., import.meta.url)` handling and need no rule.
 */
const fs = require("fs");
const path = require("path");
const YAML = require("yaml");

const VIEWER_DIR = path.join(__dirname, "..");
const OHIF_DIR = path.join(VIEWER_DIR, "ohif");
const APP_SRC = path.join(OHIF_DIR, "platform/app/src");

/** The module config the component reads too: root class of every viewer, OHIF's root font size. */
const {
  scopeClass: VIEWER_SCOPE_CLASS,
  ohifRootFontSize: OHIF_ROOT_FONT_SIZE,
} = YAML.parse(fs.readFileSync(path.join(VIEWER_DIR, "config.yaml"), "utf8"));

const OHIF_ALIASES = {
  "@ohif/app$": path.join(VIEWER_DIR, "ohifApp.ts"),
  "@ohif/app-src": APP_SRC,
  "@ohif/core": path.join(OHIF_DIR, "platform/core"),
  "@ohif/i18n": path.join(OHIF_DIR, "platform/i18n"),
  "@ohif/ui-next": path.join(OHIF_DIR, "platform/ui-next"),
  "@ohif/ui": path.join(OHIF_DIR, "platform/ui"),
  "@ohif/extension-default": path.join(OHIF_DIR, "extensions/default"),
  "@ohif/extension-cornerstone": path.join(OHIF_DIR, "extensions/cornerstone"),
  "@ohif/extension-cornerstone-dicom-seg": path.join(
    OHIF_DIR,
    "extensions/cornerstone-dicom-seg",
  ),
  "@ohif/mode-basic": path.join(OHIF_DIR, "modes/basic"),
  "@state": path.join(APP_SRC, "state"),
  "@routes": path.join(APP_SRC, "routes"),
  "@components": path.join(APP_SRC, "components"),
  "@hooks": path.join(APP_SRC, "hooks"),
};

const SAMPLE_GLOBAL_CSS = path.join(OHIF_DIR, "sample.css");
const SAMPLE_MODULE_CSS = path.join(OHIF_DIR, "sample.module.css");

/**
 * Tells whether a webpack rule condition matches a path.
 *
 * @param {unknown} condition - A `test` / `include` value: RegExp, string, function or array.
 * @param {string} file - Absolute path.
 * @returns {boolean} True on a match; false for conditions it cannot evaluate.
 */
const matches = (condition, file) => {
  if (condition instanceof RegExp) return condition.test(file);
  if (typeof condition === "string") return file.startsWith(condition);
  if (typeof condition === "function") return Boolean(condition(file));
  if (Array.isArray(condition))
    return condition.some((item) => matches(item, file));
  return false;
};

/**
 * Finds Next's pages-router global-CSS rule: the `oneOf` entry that loads a plain `.css` file only
 * from allowed places (`include` set).
 *
 * @param {import("webpack").RuleSetRule[]} rules - `config.module.rules`.
 * @returns {{ list: import("webpack").RuleSetRule[], index: number } | null} The `oneOf` list holding
 *   the rule and its position, or null when the build has none (the server build).
 */
const findGlobalCssRule = (rules) => {
  for (const rule of rules) {
    if (!rule || !Array.isArray(rule.oneOf)) continue;
    const index = rule.oneOf.findIndex(
      (entry) =>
        entry &&
        entry.include &&
        Array.isArray(entry.use) &&
        matches(entry.test, SAMPLE_GLOBAL_CSS) &&
        !matches(entry.test, SAMPLE_MODULE_CSS),
    );
    if (index !== -1) return { list: rule.oneOf, index };
  }
  return null;
};

/**
 * Excludes the vendored folder from Next's image loader so OHIF's PNG imports stay plain URLs.
 *
 * @param {import("webpack").RuleSetRule[]} rules - Rules to walk, `oneOf` lists included.
 * @returns {number} How many rules were changed.
 */
const excludeFromNextImages = (rules) =>
  rules.reduce((changed, rule) => {
    if (!rule || typeof rule !== "object") return changed;
    const nested = Array.isArray(rule.oneOf)
      ? excludeFromNextImages(rule.oneOf)
      : 0;
    if (String(rule.loader ?? "").includes("next-image-loader")) {
      rule.exclude = [
        ...(rule.exclude ? [].concat(rule.exclude) : []),
        OHIF_DIR,
      ];
      return changed + nested + 1;
    }
    return changed + nested;
  }, 0);

/**
 * Adds the viewer's webpack settings to Next's configuration.
 *
 * @param {import("webpack").Configuration} config - Next's webpack configuration, changed in place.
 * @param {{ isServer: boolean }} context - Next's webpack context; the server build gets only the
 *   aliases (the viewer is client-only and never rendered there).
 * @returns {import("webpack").Configuration} The same configuration.
 * @throws {Error} When the browser build has no global-CSS or image rule to adapt (Next changed).
 */
const applyViewerWebpack = (config, { isServer }) => {
  config.resolve.alias = { ...config.resolve.alias, ...OHIF_ALIASES };
  if (isServer) return config;
  const rules = config.module.rules;
  const globalCss = findGlobalCssRule(rules);
  if (!globalCss)
    throw new Error(
      "viewer webpack: Next's global CSS rule was not found; OHIF stylesheets cannot load",
    );
  // The OHIF loader runs first (last in `use`); a top-level CSS rule of our own would make Next
  // switch its built-in CSS support off.
  const { list, index } = globalCss;
  list.splice(index, 0, {
    ...list[index],
    include: OHIF_DIR,
    issuer: undefined,
    use: [
      ...list[index].use,
      {
        loader: path.join(__dirname, "ohifCssLoader.js"),
        options: {
          scopeClass: VIEWER_SCOPE_CLASS,
          rootFontSize: OHIF_ROOT_FONT_SIZE,
        },
      },
    ],
  });
  if (!excludeFromNextImages(rules))
    throw new Error(
      "viewer webpack: Next's image rule was not found; OHIF images would not load",
    );
  // OHIF's own build serves wasm files (polySeg, codecs) as URLs the libraries fetch.
  rules.push({ test: /\.wasm$/, type: "asset/resource" });
  rules.push({
    test: /\.(png|jpe?g|gif|webp)$/i,
    include: OHIF_DIR,
    type: "asset/resource",
  });
  config.resolve.fallback = {
    ...config.resolve.fallback,
    fs: false,
    path: false,
  };
  return config;
};

module.exports = { applyViewerWebpack, VIEWER_SCOPE_CLASS };
