/**
 * Jest transform for YAML imports: parses the file and exports its value, the way webpack's
 * `yaml-loader` serves it to the application. `default` is added non-enumerable, so strict config
 * schemas see only the file's own keys.
 */
const YAML = require("yaml");

module.exports = {
  /**
   * Cache key: the source plus this transformer's own code, so a change here invalidates the cache.
   *
   * @param {string} sourceText - The YAML source.
   * @returns {string} The key.
   */
  getCacheKey(sourceText) {
    return require("node:crypto")
      .createHash("sha256")
      .update(sourceText)
      .update(require("node:fs").readFileSync(__filename))
      .digest("hex");
  },
  /**
   * @param {string} sourceText - The YAML source.
   * @returns {{ code: string }} A CommonJS module exporting the parsed value as `default` too.
   */
  process(sourceText) {
    const serialized = JSON.stringify(YAML.parse(sourceText));
    return {
      code: `module.exports = ${serialized}; Object.defineProperty(module.exports, "default", { value: module.exports, enumerable: false });`,
    };
  },
};
