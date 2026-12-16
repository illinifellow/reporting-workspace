/**
 * @file Keeps the embedded OHIF stylesheets from styling the host app.
 *
 * A PostCSS plugin for the vendored OHIF CSS (`modules/viewer/ohif`). Class-led rules stay as they
 * are: the host styles itself through CSS Modules, so OHIF's global class names (Tailwind utilities,
 * `.ohif-scrollbar`) reach only OHIF markup, including the popovers OHIF portals into `<body>`.
 * Rules that would style the whole page are scoped to the viewer root class: element, attribute and
 * universal selectors get the root class in front, `html` and `body` become the root itself. Rules
 * that only declare custom properties (`:root` tokens, Tailwind's `--tw-*` defaults) stay global so
 * portalled OHIF content keeps its colours and transforms; their names do not overlap the host's.
 * Rules inside `@keyframes` and `@font-face` are untouched. Plain CommonJS: the webpack loader and
 * the unit tests both load it.
 */

/** Selectors that are the page itself and become the viewer root. */
const PAGE_SELECTOR = /^(html|body|:root)(?=$|[\s.:[>+~])/;

/**
 * Scopes one selector of a page-wide rule to the viewer root.
 *
 * @param {string} selector - One selector of a rule's selector list, e.g. `body`, `input[type=number]`.
 * @param {string} scopeClass - Root class without the dot, e.g. `ohifViewer`.
 * @returns {string} `html` / `body` / `:root` replaced by `.<scopeClass>`; a class-led selector as is;
 *   any other selector prefixed with `.<scopeClass> `.
 */
const scopeSelector = (selector, scopeClass) => {
  const trimmed = selector.trim();
  if (trimmed.startsWith(".")) return trimmed;
  if (PAGE_SELECTOR.test(trimmed))
    return trimmed.replace(PAGE_SELECTOR, `.${scopeClass}`);
  return `.${scopeClass} ${trimmed}`;
};

/**
 * Tells whether a rule only declares custom properties.
 *
 * @param {import("postcss").Rule} rule - The rule.
 * @returns {boolean} True when every declaration is a `--name`; false for an empty rule.
 */
const declaresOnlyCustomProperties = (rule) => {
  const declarations = rule.nodes.filter((node) => node.type === "decl");
  return (
    declarations.length > 0 &&
    declarations.length === rule.nodes.length &&
    declarations.every((declaration) => declaration.prop.startsWith("--"))
  );
};

/**
 * Tells whether a rule sits inside an at-rule whose children are not selectors.
 *
 * @param {import("postcss").Rule} rule - The rule.
 * @returns {boolean} True inside `@keyframes` (any vendor prefix) or `@font-face`.
 */
const isInsideNonSelectorAtRule = (rule) => {
  for (let parent = rule.parent; parent; parent = parent.parent)
    if (parent.type === "atrule" && /keyframes$|^font-face$/.test(parent.name))
      return true;
  return false;
};

/**
 * Builds the PostCSS plugin.
 *
 * @param {{ scopeClass: string }} options - `scopeClass`: viewer root class without the dot.
 * @returns {import("postcss").Plugin} The plugin; it rewrites selectors in place.
 * @throws {Error} When `scopeClass` is missing or not a plain class name.
 */
const createScopePlugin = ({ scopeClass }) => {
  if (!/^[A-Za-z][\w-]*$/.test(scopeClass ?? ""))
    throw new Error(
      `scopeCss: expected a plain class name as scopeClass, received ${JSON.stringify(scopeClass)}`,
    );
  return {
    postcssPlugin: "ohif-scope",
    Rule(rule) {
      if (isInsideNonSelectorAtRule(rule) || declaresOnlyCustomProperties(rule))
        return;
      rule.selectors = rule.selectors.map((selector) =>
        scopeSelector(selector, scopeClass),
      );
    },
  };
};
createScopePlugin.postcss = true;

module.exports = { createScopePlugin, scopeSelector };
